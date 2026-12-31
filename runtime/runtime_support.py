"""Runtime staging, port checks, hashing, and MariaDB binary discovery helpers.

Shared by server-stack.py and backup-database.py. No original client/server
source file is ever modified; Java sources are staged into runtime/state/build-*.
"""
from __future__ import annotations
import hashlib
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import time

from room_compat import transform as transform_rooms, transform_sql

ROOT = Path(__file__).resolve().parents[1]
DB_VERSION = '10.11.15'
DB_SHA256 = '857224ef39f6c52a14073578b30416784434208e18e26e2a72797acc3d7f3965'
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def mariadb_search_dirs(tools_dir=None, db_version=None):
    """Return candidate MariaDB bin directories in priority order."""
    version = db_version or DB_VERSION
    dirs = []
    env_dir = os.environ.get('BOTS_MARIADB_DIR')
    if env_dir:
        p = Path(env_dir)
        dirs.append(p / 'bin')
        dirs.append(p)
    if tools_dir is not None:
        dirs.append(Path(tools_dir) / f'mariadb-{version}-winx64' / 'bin')
    dirs.append(ROOT / 'runtime' / 'tools' / 'mariadb' / f'mariadb-{version}-winx64' / 'bin')
    return dirs


def find_mariadb_tool(win_names, posix_names, tools_dir=None, db_version=None):
    """Locate a MariaDB CLI/daemon binary across portable dirs and system PATH."""
    for bin_dir in mariadb_search_dirs(tools_dir, db_version):
        if not bin_dir.is_dir():
            continue
        for name in (*win_names, *posix_names):
            candidate = bin_dir / name
            if candidate.is_file():
                return candidate
    for name in (*win_names, *posix_names):
        fallback = shutil.which(name)
        if fallback:
            return Path(fallback)
    return None


def sha(path):
    with open(path, 'rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def available(port, kind=socket.SOCK_STREAM):
    with socket.socket(socket.AF_INET, kind) as probe:
        probe.bind(('127.0.0.1', port))


def listening(port):
    with socket.socket() as probe:
        probe.settimeout(.2)
        return probe.connect_ex(('127.0.0.1', port)) == 0


def wait_port(port, process, seconds=30):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if process.poll() is not None:
            raise RuntimeError(f'Owned process exited before TCP{port} became ready')
        if listening(port):
            return
        time.sleep(.15)
    raise RuntimeError(f'TCP{port} startup deadline exceeded')


def run(command, cwd, **kwargs):
    return subprocess.run(
        [str(part) for part in command],
        cwd=cwd,
        check=True,
        creationflags=NO_WINDOW,
        timeout=90,
        **kwargs,
    )


def stage_project(name, package, session, result):
    original = ROOT / ('server/dev-' + name)
    stage = session / name
    shutil.copytree(original / 'src', stage / 'src')
    shutil.copytree(original / 'lib', stage / 'lib')
    shutil.copytree(original / 'configs', stage / 'configs')
    if (original / 'dungeons.txt').exists():
        shutil.copy2(original / 'dungeons.txt', stage / 'dungeons.txt')
    cfg = stage / 'configs/mysql.conf'
    cfg_text = re.sub(
        r'(?m)^MySQL_port=\d+',
        lambda _: f"MySQL_port={os.environ.get('BOTS_DB_PORT', '13306')}",
        cfg.read_text(),
    )
    for env_key, conf_key in (
        ('BOTS_DB_HOST', 'MySQL_ip'),
        ('BOTS_DB_USER', 'MySQL_id'),
        ('BOTS_DB_PASSWORD', 'MySQL_pw'),
        ('BOTS_DB_NAME', 'MySQL_db'),
    ):
        if env_key in os.environ:
            val = os.environ[env_key]
            cfg_text = re.sub(rf'(?m)^{conf_key}=.*$', lambda _, k=conf_key, v=val: f'{k}={v}', cfg_text)
    cfg.write_text(cfg_text)
    for source in (stage / 'src').rglob('*.java'):
        before = source.read_text(encoding='utf8')
        after = before
        if source.name == 'SQLDatabase.java':
            after = transform_sql(after)
        if name == 'channel' or (name == 'login' and source.name in ('ChannelServer.java', 'LoginServerConnection.java', 'RoomUDPServer.java')):
            after = transform_rooms(source.name, after)
        after = after.replace('new ServerSocket(this.port)', 'new ServerSocket(this.port, 50, InetAddress.getByName("127.0.0.1"))')
        after = after.replace('new DatagramSocket(11010)', 'new DatagramSocket(11010, InetAddress.getByName("127.0.0.1"))')
        after = after.replace('new DatagramSocket(11011)', 'new DatagramSocket(11011, InetAddress.getByName("127.0.0.1"))')
        if source.name == 'Main.java':
            if name == 'login':
                body = '''public static void main(String[] args) {
try {
    if (!java.awt.GraphicsEnvironment.isHeadless()) { gui = new LoginServerGUI(); gui.setVisible(true); }
    sql.start();
    if (sql.con == null) throw new IllegalStateException("Database connection failed");
    loginServer = new LoginServer(loginPort); loginServer.start();
    if (gui != null) gui.startUpdateTimer();
    ChannelServer.main();
} catch (Exception error) { error.printStackTrace(); System.exit(1); }
    }
}'''
            else:
                body = '''public static void main(String[] args) {
try {
    int ChannelPort = Integer.getInteger("bots.channel.port", 11002);
    String nullbyte = new String(ChannelServer.NULLBYTE, "ISO8859-1");
    for (int i=0; i<1372; i++) ChannelServer.longnullbyte += nullbyte;
    sql.start();
    if (sql.con == null) throw new IllegalStateException("Database connection failed");
    sql.prepareNativeCommerceSchema();
    ChannelServerConnection.roomPeers = new NativeRoomPeers(new DatagramSocket(11011, InetAddress.getByName("127.0.0.1")));
    ChannelServerConnection.roomPeers.start();
    channelServer = new ChannelServer(ChannelPort);
    if (!java.awt.GraphicsEnvironment.isHeadless()) { gui = new ChannelGameServerGUI(channelServer); gui.setVisible(true); }
    channelServer.start();
} catch (Exception error) { error.printStackTrace(); System.exit(1); }
    }
}'''
            after, count = re.subn(r'public static void main\(String\[\] args\)\s*\{[\s\S]*$', lambda _: body, after)
            if count != 1:
                raise RuntimeError(f'Main entrypoint staging failed: {source}')
        if after != before:
            source.write_text(after, encoding='utf8')
            relative = source.relative_to(stage)
            result['patches'].append({
                'component': name,
                'source': str(relative),
                'original_sha256': sha(original / relative),
                'staged_sha256': sha(source),
            })
    classes = stage / 'classes'
    classes.mkdir()
    sources = sorted((stage / 'src').rglob('*.java'))
    with open(stage / 'build.log', 'wb') as build_log:
        run(
            ['javac', '--release', '8', '-encoding', 'UTF-8', '-cp', stage / 'lib/mysql-connector-java-5.1.6-bin.jar', '-d', classes, *sources],
            stage,
            stdout=build_log,
            stderr=subprocess.STDOUT,
        )
    return stage, classes
