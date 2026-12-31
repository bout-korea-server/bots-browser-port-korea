"""Create a consistent logical backup of this package's live local database."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_support as support

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / 'runtime/state'


def main():
    marker = json.loads((STATE / 'database-identity.json').read_text(encoding='utf-8'))
    if marker.get('owner') != 'bots-browser-port' or not marker.get('schemaImported'):
        raise RuntimeError('No initialized package-owned database was identified.')
    if not support.listening(13306):
        raise RuntimeError('Start BOTS first to make a live logical backup.')
    dump = support.find_mariadb_tool(('mariadb-dump.exe', 'mysqldump.exe'), ('mariadb-dump', 'mysqldump'))
    if not dump:
        raise RuntimeError('MariaDB dump tool not found. Run: powershell -File runtime/acquire-mariadb.ps1')
    destination = STATE / 'backups'
    destination.mkdir(exist_ok=True)
    backup = destination / ('bout-evolution-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '.sql')
    incomplete = backup.with_suffix('.incomplete.sql')
    with incomplete.open('xb') as output:
        result = subprocess.run(
            [
                str(dump), '--no-defaults', '--protocol=TCP',
                '--host=127.0.0.1', '--port=13306', '--user=root',
                '--lock-all-tables', '--hex-blob', '--default-character-set=latin1',
                '--databases', 'bout_evolution',
            ],
            cwd=STATE,
            stdout=output,
            stderr=subprocess.PIPE,
            creationflags=support.NO_WINDOW,
            timeout=60,
        )
    if result.returncode:
        raise RuntimeError('Backup failed; incomplete output was retained at ' + str(incomplete))
    incomplete.rename(backup)
    metadata = {
        'createdAt': datetime.now(timezone.utc).isoformat(),
        'file': backup.name,
        'bytes': backup.stat().st_size,
        'sha256': hashlib.sha256(backup.read_bytes()).hexdigest(),
        'consistency': 'lock-all-tables (InnoDB and MyISAM)',
        'restoreTested': False,
    }
    backup.with_suffix('.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
    print('Consistent local database backup: ' + str(backup))
    print('Bytes: ' + str(backup.stat().st_size) + '. Keep this file private; it includes local account data.')


if __name__ == '__main__':
    main()
