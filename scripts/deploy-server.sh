#!/usr/bin/env bash
# On the host, in the freshly created /home/unagi-release-XXXXXXXX directory.
# Arguments: expected archive SHA-256, full Git SHA, optional reviewed SQL names.
set -euo pipefail
export PATH=/opt/unagi-node/bin:/usr/bin:/bin
stage=$(pwd -P)
live=/home/unagi_app
[[ "$stage" =~ ^/home/unagi-release-[a-zA-Z0-9]{8}$ && "$1" =~ ^[0-9a-f]{64}$ && "$2" =~ ^[0-9a-f]{40}$ ]]
revision=$2
printf '%s  server.tar.gz\n' "$1" | sha256sum --check --quiet
shift 2
exec 9>/run/lock/unagi-deploy.lock
flock -n 9
systemctl is-active --quiet unagi
(cd "$live" && sha256sum --quiet -c .release.sha256)
test "$(node -p 'process.versions.node.split(".")[0]')" -ge 24
test ! -e backend && test ! -e shared
python3 - <<'PY'
import tarfile, pathlib
with tarfile.open('server.tar.gz') as tar:
    for item in tar:
        p = pathlib.PurePosixPath(item.name)
        if (p.is_absolute() or '..' in p.parts or any(s.startswith('.') for s in p.parts)
            or not (item.isdir() or item.isfile()) or p.parts[0] not in ('backend','shared')):
            raise SystemExit('Unexpected archive entry')
PY
test "$(gzip -dc server.tar.gz | git get-tar-commit-id || true)" = "$revision"
umask 022
tar --no-same-owner --no-same-permissions -xzf server.tar.gz
test -s backend/public/ui/orders.js
systemd-analyze verify --recursive-errors=no backend/scripts/unagi-monitor.service backend/scripts/unagi-monitor.timer
parts=(backend/sql backend/src backend/fixtures backend/scripts backend/test backend/public shared/www backend/package.json backend/package-lock.json)
find "${parts[@]}" -type f -print0 | sort -z | xargs -0 sha256sum > files.manifest
chmod 755 .
mkdir -p backend/.data/{menu-videos,menu-images}
chown -R unagi:unagi backend/.data
if cmp -s backend/package-lock.json "$live/backend/package-lock.json"; then
  ln -s "$live/backend/node_modules" backend/node_modules
else
  mkdir backend/node_modules
  chown unagi:unagi backend/node_modules
  (cd backend && sudo -u unagi env PATH="$PATH" npm ci --no-fund --no-audit --ignore-scripts)
  parts+=(backend/node_modules)
fi
scratch="unagi_check_$(date +%s)_$$"
sudo -u postgres createdb -O unagi -T template0 "$scratch"
trap 'sudo -u postgres dropdb "$scratch"' EXIT
(cd backend && sudo -u unagi env PATH="$PATH" PGDATABASE="$scratch" PGHOST=/var/run/postgresql node scripts/check-postgres.js)
if [[ -f "$live/backend/public/unagi-logo.jpg" && ! -e backend/public/unagi-logo.jpg ]]; then
  cp -p "$live/backend/public/unagi-logo.jpg" backend/public/
fi
sha256sum --quiet -c files.manifest
cd "$live"
sha256sum --quiet -c .release.sha256
for part in "${parts[@]}"; do
  test -e "$stage/$part" && test -e "$live/$part" || exit 1
  test "$(stat -c %d "$stage/$part")" = "$(stat -c %d "$live/$part")"
done
cd "$stage/backend"
sudo -u unagi env PATH="$PATH" node --input-type=module - "$scratch" "$@" <<'JS'
import assert from 'node:assert/strict';
import pg from 'pg';
import {migrate} from './src/migrations.js';
const [scratch,...allow]=process.argv.slice(2);
const connect=async database=>{
  const c=new pg.Client({host:'/var/run/postgresql',database});
  await c.connect(); return c;
};
const test=await connect(scratch), live=await connect('unagi');
async function ledger(c){
  return (await c.query('SELECT name,checksum FROM schema_migrations ORDER BY name')).rows;
}
try{
  const planned=await ledger(test);
  await live.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s'; LOCK TABLE schema_migrations IN EXCLUSIVE MODE");
  const before=await ledger(live);
  assert.deepEqual(planned.filter(p=>!before.some(b=>p.name===b.name)).map(p=>p.name),allow);
  assert.equal((await live.query("SELECT count(*) FROM bank_checkout WHERE status IN ('pending','initializing')")).rows[0].count,'0');
  if(allow.length)await migrate({transaction:fn=>fn(live)});
  assert.deepEqual(await ledger(live),planned);
  await live.query('COMMIT');
}catch(error){
  await live.query('ROLLBACK');throw error;
}finally{await live.end();await test.end();}
JS
cd "$stage"
# A change confined to tests or tooling must not interrupt active clients.
restart=0
for part in backend/src backend/sql backend/public backend/package.json backend/package-lock.json shared/www; do
  if ! diff -qr "$live/$part" "$stage/$part" >/dev/null; then restart=1; break; fi
done
if [[ "$restart" = 0 ]]; then
  parts=(backend/test backend/scripts backend/fixtures)
fi
swapped=()
restore_code() {
  trap - ERR
  cd "$stage"
  for part in "${swapped[@]}"; do
    if [[ "$part" = backend/sql && $# -gt 0 ]]; then continue; fi
    mv --exchange --no-copy -T "$part" "$live/$part"
  done
  if [[ "$restart" = 1 ]]; then systemctl restart unagi; fi
  echo 'Publication failed. Inspect the migration ledger and service before retrying.' >&2
  exit 1
}
trap 'restore_code "$@"' ERR
for part in "${parts[@]}"; do
  mv --exchange --no-copy -T "$part" "$live/$part"
  swapped+=("$part")
done
cd "$live"
sha256sum --quiet -c "$stage/files.manifest"
if [[ "$restart" = 1 ]]; then
  systemctl restart unagi
  sleep 2
else
  echo "Runtime unchanged, keeping service online"
fi
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 https://newapp.unagirolls.com/health | grep -q '"status":"ok"'
systemctl is-active --quiet unagi
curl -fsS https://newapp.unagirolls.com/assets/app.js | cmp - backend/public/app.js
curl -fsS https://newapp.unagirolls.com/assets/ui/orders.js | cmp - backend/public/ui/orders.js
curl -fsS https://newsite.unagirolls.com/shop/app.js | cmp - shared/www/app.js
for asset in checkout.js menu-view.js orders-view.js basket-view.js address-view.js; do
  curl -fsS "https://newsite.unagirolls.com/shop/$asset" | cmp - "shared/www/$asset"
done
trap - ERR
install -m 644 "$stage/files.manifest" .release.sha256
echo "$revision" > .release.commit
echo "Verified $revision"
