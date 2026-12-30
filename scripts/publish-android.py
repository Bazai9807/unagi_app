"""Publish a built preview APK over SSH. Requires paramiko; no passwords stored."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import paramiko

root = Path(__file__).resolve().parents[1]
apk = root / 'app/build/outputs/apk/debug/app-debug.apk'
sdk = Path(os.environ.get('ANDROID_HOME', str(Path.home() / 'AppData/Local/Android/Sdk')))
aapt = sorted(sdk.glob('build-tools/*/aapt.exe'))[-1]
badging = subprocess.check_output([str(aapt), 'dump', 'badging', 'app/build/outputs/apk/debug/app-debug.apk'], cwd=root, text=True, encoding='utf-8')
package, code, version = re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging).groups()
if package != 'ru.unagi.mobile.preview':
    raise SystemExit('Only the preview package can use this release channel')
data = apk.read_bytes()
manifest = dict(packageName=package, versionCode=int(code), versionName=version,
                apk=f'/updates/android/unagi-{code}.apk', sha256=hashlib.sha256(data).hexdigest(), size=len(data))
client = paramiko.SSHClient()
client.load_system_host_keys()
client.connect(os.environ.get('UNAGI_SSH_HOST','31.177.108.30'), username='root', timeout=15)
try:
    with client.open_sftp() as sftp:
        base = '/var/www/unagi/updates/android/'
        try:
            with sftp.open(base+'latest.json') as f: previous=json.loads(f.read())
        except FileNotFoundError: previous=None
        if previous and (previous['versionCode'] > int(code) or
                         (previous['versionCode'] == int(code) and previous['sha256'] != manifest['sha256'])):
            raise SystemExit('Increase versionCode before publishing changed APK')
        sftp.put(str(apk), base+f'unagi-{code}.apk.part')
        sftp.posix_rename(base+f'unagi-{code}.apk.part',base+f'unagi-{code}.apk')
        sftp.chmod(base+f'unagi-{code}.apk',0o644)
        with sftp.open(base+'latest.json.part','w') as f: f.write(json.dumps(manifest))
        sftp.posix_rename(base+'latest.json.part',base+'latest.json')
        sftp.chmod(base+'latest.json',0o644)
finally: client.close()
print(f'Published {package} {version} ({code}); SHA256 {manifest["sha256"]}')
