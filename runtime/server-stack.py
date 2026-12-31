"""Persistent local BOTS services, with owned-process cleanup and no OS service.

First run initializes only runtime/state/database. Later runs preserve its data.
Java servers are staged into runtime/state/build-* on startup.
"""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_support as support

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT/'runtime/state'
GATEWAY_CHANNEL_PORT = 11003


SEED_CLEANUP_TABLES = (
    'bout_characters',
    'bout_inventory',
    'bout_packdays',
    'bout_stash',
    'bout_itemdur',
)
SEED_SAMPLE_NAMES = "('Auron3','WebPilot','megadrixfire','mega')"


def seed_cleanup_sql(existing_tables):
    present = {name.strip().lower() for name in existing_tables if name and name.strip()}
    lines = [
        f"DELETE FROM {table} WHERE name IN {SEED_SAMPLE_NAMES};"
        for table in SEED_CLEANUP_TABLES
        if table in present
    ]
    return ('\n'.join(lines) + '\n').encode('ascii') if lines else b''


def disable_default_test_account_sql():
    return (
        "UPDATE bout_users SET banned=1, online=0, current_ip='' "
        "WHERE LOWER(username)='test' AND password='test' AND banned=0;\n"
    ).encode('ascii')


def prune_old_builds(state_dir, keep=3, current_build=None):
    state_path = Path(state_dir)
    if not state_path.exists():
        return []
    keep_count = max(0, int(keep))
    current_resolved = Path(current_build).resolve() if current_build is not None else None
    builds = [entry for entry in state_path.iterdir() if entry.is_dir() and entry.name.startswith('build-')]
    builds.sort(key=lambda p: (p.name, p.stat().st_mtime), reverse=True)
    kept = set()
    if current_resolved is not None:
        for b in builds:
            if b.resolve() == current_resolved:
                kept.add(b.resolve())
                break
    for b in builds:
        if len(kept) >= keep_count:
            break
        kept.add(b.resolve())
    removed = []
    for b in builds:
        if b.resolve() not in kept:
            shutil.rmtree(b, ignore_errors=True)
            removed.append(b.name)
    return removed


def find_db_binaries(tools_dir=None, db_version=None):
    candidates = {
        'installer': (('mariadb-install-db.exe', 'mysql_install_db.exe'), ('mariadb-install-db', 'mysql_install_db')),
        'daemon': (('mariadbd.exe', 'mysqld.exe'), ('mariadbd', 'mysqld')),
        'mysql': (('mariadb.exe', 'mysql.exe'), ('mariadb', 'mysql')),
        'admin': (('mariadb-admin.exe', 'mysqladmin.exe'), ('mariadb-admin', 'mysqladmin')),
    }
    return {
        key: support.find_mariadb_tool(win_names, posix_names, tools_dir=tools_dir, db_version=db_version)
        for key, (win_names, posix_names) in candidates.items()
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--stop', action='store_true')
    parser.add_argument('--status', action='store_true')
    parser.add_argument('--with-web', action='store_true')
    parser.add_argument('--public', action='store_true', help='Bind web server to 0.0.0.0 for LAN/tunnel play (DB/Java remain 127.0.0.1)')
    args = parser.parse_args()
    status_path = STATE/'status.json'
    stop_path = STATE/'stop.request'
    def clean_orphans(force=False):
        if not status_path.exists():
            return
        try:
            st = json.loads(status_path.read_text(encoding='utf-8'))
            sup_pid = st.get('pid')
            sup_alive = False
            if sup_pid:
                try:
                    os.kill(sup_pid, 0)
                    sup_alive = True
                except OSError:
                    sup_alive = False
            if force or not sup_alive:
                for child_pid in st.get('children', []):
                    try:
                        os.kill(child_pid, signal.SIGTERM)
                    except OSError:
                        pass
                if force or not sup_alive:
                    try:
                        status_path.unlink()
                    except OSError:
                        pass
        except Exception:
            pass

    if args.stop:
        STATE.mkdir(parents=True, exist_ok=True)
        stop_path.write_text('stop owned services', encoding='utf-8')
        clean_orphans(force=True)
        print('Requested graceful stop of this package\'s owned services.')
        return
    if args.status:
        status=json.loads(status_path.read_text()) if status_path.exists() else {'state':'stopped'}
        ports = [13306, 11000, 11002]
        if status.get('gatewayChannelPort'):
            ports.extend([status['gatewayChannelPort'], 4173])
        if status.get('state')=='ready' and not all(support.listening(port) for port in ports):
            status.update(state='stale',note='Saved status survived a shutdown; services are not all listening. Run Start BOTS.bat.')
        print(json.dumps(status,indent=2))
        return
    clean_orphans(force=False)
    db_host = os.environ.get('BOTS_DB_HOST', '127.0.0.1')
    db_port = int(os.environ.get('BOTS_DB_PORT', '13306'))
    db_user = os.environ.get('BOTS_DB_USER', 'root')
    db_password = os.environ.get('BOTS_DB_PASSWORD', '')
    db_name = os.environ.get('BOTS_DB_NAME', 'bout_evolution')
    external_db = os.environ.get('BOTS_EXTERNAL_DB') == '1'
    db_env = os.environ.copy()
    if db_password:
        db_env['MYSQL_PWD'] = db_password
    else:
        db_env.pop('MYSQL_PWD', None)
    db_conn_args = [
        '--no-defaults', '--protocol=TCP',
        f'--host={db_host}', f'--port={db_port}', f'--user={db_user}',
    ]
    base_tcp = (11000, 11002) if external_db else (db_port, 11000, 11002)
    tcp_ports = (*base_tcp, GATEWAY_CHANNEL_PORT, 4173) if args.with_web else base_tcp
    udp_ports = (11010,11011)
    for protocol, kind, ports in (('TCP', support.socket.SOCK_STREAM, tcp_ports),
                                  ('UDP', support.socket.SOCK_DGRAM, udp_ports)):
        for port in ports:
            try:
                support.available(port, kind)
            except OSError as error:
                parser.exit(1, f'BOTS cannot bind local {protocol} port {port}. {error}\n')
    db_bins = find_db_binaries()
    installer = db_bins['installer']
    daemon = db_bins['daemon']
    mysql = db_bins['mysql']
    admin_bin = db_bins['admin']
    if not external_db and not all((installer,daemon,mysql)):
        raise RuntimeError('MariaDB binaries not found. Run: powershell -File runtime/acquire-mariadb.ps1 (or install MariaDB on PATH, or set BOTS_EXTERNAL_DB=1).')
    STATE.mkdir(parents=True, exist_ok=True)
    stop_path.unlink(missing_ok=True)
    database = STATE/'database'
    marker = STATE/'database-identity.json'
    fresh = (not external_db) and (not database.exists())
    if not external_db and not fresh and not marker.exists():
        raise RuntimeError('Existing database without package identity. Refusing to initialize or overwrite it.')
    children = []
    child_names = []
    logs = []
    db_child = None
    result = {'state':'starting','pid':os.getpid(),'binding':'127.0.0.1','databasePort':db_port,'externalDb':external_db,'patches':[]}
    login_env = os.environ.copy()
    channel_env = login_env.copy()
    channel_env.pop('BOTS_GATEWAY_CHANNEL_KEY', None)
    if args.with_web:
        channel_env['BOTS_GATEWAY_CHANNEL_KEY'] = secrets.token_hex(32)
        result['gatewayChannelPort'] = GATEWAY_CHANNEL_PORT
    def save():
        status_path.write_text(json.dumps(result,indent=2),encoding='utf-8')
    def stopping(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stopping)
    try:
        save()
        if not external_db:
            if fresh:
                support.run([installer,f'--datadir={database}',f'--port={db_port}'],STATE,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env=db_env)
                marker.write_text(json.dumps({'owner':'bots-browser-port','version':1,'schemaImported':False}),encoding='utf-8')
            db_log = (STATE/'database.log').open('ab');logs.append(db_log)
            db = subprocess.Popen([str(daemon),'--no-defaults',f'--datadir={database}',f'--port={db_port}','--bind-address=127.0.0.1','--skip-name-resolve'],cwd=STATE,stdout=db_log,stderr=subprocess.STDOUT,creationflags=support.NO_WINDOW,env=db_env)
            db_child = db
            children.append(db);child_names.append('mariadb');support.wait_port(db_port,db)
            identity = json.loads(marker.read_text())
            if not identity.get('schemaImported'):
                with (ROOT/'server/install.sql').open('rb') as sql:
                    support.run([mysql,*db_conn_args,'--default-character-set=latin1'],STATE,stdin=sql,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env=db_env)
                # Strip legacy sample seed rows from install.sql while preserving user accounts/characters created later.
                tables_out = support.run(
                    [mysql,*db_conn_args,'-N','-B',db_name],
                    STATE,
                    input=b"SHOW TABLES;\n",
                    stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=db_env,
                ).stdout.decode('ascii', errors='ignore').splitlines()
                cleanup_sql = seed_cleanup_sql(tables_out)
                if cleanup_sql:
                    support.run(
                        [mysql,*db_conn_args,db_name],
                        STATE,
                        input=cleanup_sql,
                        stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env=db_env,
                    )
                identity['schemaImported']=True
                identity['sqlSha256']=support.sha(ROOT/'server/install.sql')
                marker.write_text(json.dumps(identity,indent=2),encoding='utf-8')
        # All local Java listeners are stopped at this point. Clear transient
        # connection flags, while preserving accounts, characters and inventory.
        if mysql is not None:
            support.run([mysql,*db_conn_args,db_name],STATE,input=b"UPDATE bout_users SET online=0,current_ip='' WHERE current_ip LIKE '127.%';",stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env=db_env)
            if args.public and os.environ.get('BOTS_ALLOW_TEST_ACCOUNT') != '1':
                support.run([mysql,*db_conn_args,db_name],STATE,input=disable_default_test_account_sql(),stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env=db_env)
                print('[security] Public mode: disabled default test/test account if present (set BOTS_ALLOW_TEST_ACCOUNT=1 to override).', flush=True)
        # Per-startup staging is unique. No source tree or prior database is replaced.
        stage_root = STATE/('build-'+time.strftime('%Y%m%d-%H%M%S')+'-'+str(os.getpid()))
        stage_root.mkdir()
        prune_old_builds(STATE, keep=3, current_build=stage_root)
        for name,package in [('login','LoginServer'),('channel','ChannelServer')]:
            stage,classes = support.stage_project(name,package,stage_root,result)
            # Persistent operation does not record credential-bearing protocol dumps.
            if name == 'login':
                source = stage/'src/LoginServer/LoginServerConnection.java'
                content=source.read_text(encoding='utf-8')
                content=content.replace('new Dump.In(this.socket.getInputStream(), "tcp11000")','this.socket.getInputStream()')
                content=content.replace('new Dump.Out(this.socket.getOutputStream(), "tcp11000")','this.socket.getOutputStream()')
                content=content.replace('Dump.line("usuario=\'" + this.user + "\' senha=\'" + this.pass + "\'");','Dump.line("login request received (credentials redacted)");')
                source.write_text(content,encoding='utf-8')
                result['patches'].append({'component':'login','source':'src/LoginServer/LoginServerConnection.java','purpose':'credential dump redaction','original_sha256':support.sha(ROOT/'server/dev-login/src/LoginServer/LoginServerConnection.java'),'staged_sha256':support.sha(source)})
                sources=sorted((stage/'src').rglob('*.java'))
                support.run(['javac','--release','8','-encoding','UTF-8','-cp',stage/'lib/mysql-connector-java-5.1.6-bin.jar','-d',classes,*sources],stage,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
            output=(stage/'process.log').open('ab');logs.append(output)
            child=subprocess.Popen(['java','-Dfile.encoding=ISO-8859-1','-Djava.awt.headless=true','-cp',str(classes)+os.pathsep+str(stage/'lib/mysql-connector-java-5.1.6-bin.jar'),package+'.Main'],cwd=stage,stdout=output,stderr=subprocess.STDOUT,creationflags=support.NO_WINDOW,env=channel_env if name=='channel' else login_env)
            children.append(child);child_names.append(name);support.wait_port(11000 if name=='login' else 11002,child)
        if args.with_web:
            support.wait_port(GATEWAY_CHANNEL_PORT, child)
            output=(STATE/'browser-service.log').open('ab');logs.append(output)
            web_env = channel_env.copy()
            if args.public:
                web_env['BOTS_PUBLIC_PLAY'] = '1'
                web_env['BOTS_TRUST_PROXY'] = '1'
                web_env['BOTS_WEB_HOST'] = '0.0.0.0'
            child=subprocess.Popen(['node','server.mjs'],cwd=ROOT/'web',stdout=output,stderr=subprocess.STDOUT,creationflags=support.NO_WINDOW,env=web_env)
            children.append(child);child_names.append('web');support.wait_port(4173,child)
            with urllib.request.urlopen('http://127.0.0.1:4173/api/health',timeout=3) as response:
                if json.load(response).get('service')!='bots-browser-port':
                    raise RuntimeError('The managed gateway did not report ready.')
        result.update(state='ready',children=[p.pid for p in children],build=str(stage_root),publicWeb=bool(args.public))
        save();print(f'BOTS local services ready. Login11000, game11002, database{db_port}; loopback only.',flush=True)
        if args.with_web:
            if args.public:
                print('Open http://127.0.0.1:4173/ (register at /register). Stop BOTS.bat stops these services.',flush=True)
            else:
                print('Open http://127.0.0.1:4173/ (local test account: test / test). Stop BOTS.bat stops these services.',flush=True)
            if args.public:
                try:
                    lan_ip = support.socket.gethostbyname(support.socket.gethostname())
                    if lan_ip and not lan_ip.startswith('127.'):
                        print(f'Public/LAN Web URL: http://{lan_ip}:4173/', flush=True)
                except Exception:
                    pass
        while not stop_path.exists():
            crashed = [(name, p.returncode) for name, p in zip(child_names, children) if p.poll() is not None]
            if crashed:
                detail = ', '.join(f'{name} (exit {code})' for name, code in crashed)
                raise RuntimeError(f'An owned service stopped ({detail}); see runtime/state logs.')
            time.sleep(.3)
    except KeyboardInterrupt:
        pass
    except Exception as error:
        result.update(state='failed',error=str(error));raise
    finally:
        for child in reversed(children):
            if child.poll() is None:
                if db_child is not None and child is db_child:
                    if admin_bin:
                        try:
                            subprocess.run([str(admin_bin),*db_conn_args,'shutdown'],cwd=STATE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=support.NO_WINDOW,timeout=10,env=db_env)
                            child.wait(timeout=10)
                        except (subprocess.SubprocessError,OSError):pass
                    if child.poll() is not None:continue
                child.terminate()
                try:child.wait(timeout=10)
                except subprocess.TimeoutExpired:child.kill();child.wait(timeout=5)
        for stream in logs:stream.close()
        if result['state']!='failed':result['state']='stopped'
        result['ownedProcessesStopped']=all(child.poll() is not None for child in children)
        save()

if __name__=='__main__':main()
