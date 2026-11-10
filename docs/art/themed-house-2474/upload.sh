#!/usr/bin/env bash
# Publish the sixteen staged hero houses (#2474) to the asset bucket.
#
# OWNER-ONLY: this writes production R2 (`pmd-online-images`, served as
# https://assets.tahatime.com). Dry run by default; `--live` uploads.
#
#   cd apps/pmd-online
#   docs/art/themed-house-2474/upload.sh            # verify + plan, no writes
#   docs/art/themed-house-2474/upload.sh --live     # upload, then verify in the bucket
#
# What it does, in order, stopping on the first failure:
#   1. holds every staged file to the sha256 in accepted/acceptance.json;
#   2. refuses if any of the 64 keys already exists in the bucket (new keys
#      only, never an overwrite: a replaced key needs a purge, a new one none);
#   3. downloads the live objects/manifest.json, appends the 32 staged entries
#      (refusing a key it already lists) and bumps `count`;
#   4. uploads the 32 PNGs and 32 atlases, then the merged manifest LAST, so
#      no client is ever pointed at a sheet that is not there yet;
#   5. HEADs every uploaded key and writes publication.json (size, ETag,
#      local sha256) beside this script.
# Afterwards purge https://assets.tahatime.com/objects/manifest.json in the
# tahatime.com zone (Caching -> Purge -> Custom Purge by URL): the manifest is
# an existing key, so the edge keeps the old one for up to 30 days otherwise.
# Then, from apps/pmd-online: `pnpm run emit:objects-manifest` and commit the
# refreshed fixture.
set -euo pipefail

PROFILE="${PROFILE:-r2-prod}"
BUCKET="${BUCKET:-pmd-online-images}"
PREFIX="objects"
LIVE=0
[ "${1:-}" = "--live" ] && LIVE=1

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAGE="$HERE/staging/objects"
ACCEPT="$HERE/accepted/acceptance.json"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

command -v aws >/dev/null || { echo "aws CLI not found"; exit 1; }
[ -f "$ACCEPT" ] || { echo "no $ACCEPT: run pipeline/hero_houses.py build first"; exit 1; }

echo "== 1. staged bytes against acceptance.json"
python3 - "$STAGE" "$ACCEPT" "$WORK/keys.txt" <<'PY'
import hashlib, json, os, sys
stage, accept, out = sys.argv[1:4]
record = json.load(open(accept))
keys = []
for theme, design in record['designs'].items():
    for key, sheet in design['sheets'].items():
        for name, digest in ((sheet['png'], sheet['pngSha256']), (sheet['atlas'], sheet['atlasSha256'])):
            path = os.path.join(stage, name)
            got = hashlib.sha256(open(path, 'rb').read()).hexdigest()
            if got != digest:
                sys.exit(f'{name}: sha256 {got} != accepted {digest}')
            keys.append(name)
if len(keys) != 64:
    sys.exit(f'expected 64 staged files, acceptance.json lists {len(keys)}')
open(out, 'w').write('\n'.join(keys) + '\n')
print(f'ok: {len(keys)} files match')
PY

echo "== 2. none of the keys exists yet in s3://$BUCKET/$PREFIX/"
while read -r name; do
  if aws s3api head-object --profile "$PROFILE" --bucket "$BUCKET" --key "$PREFIX/$name" >/dev/null 2>&1; then
    echo "refusing: $PREFIX/$name already exists (this script never overwrites)"; exit 1
  fi
done < "$WORK/keys.txt"
echo "ok: all 64 keys are new"

echo "== 3. merge the live manifest"
aws s3 cp --profile "$PROFILE" "s3://$BUCKET/$PREFIX/manifest.json" "$WORK/live-manifest.json" >/dev/null
python3 - "$WORK/live-manifest.json" "$STAGE/manifest-entries.json" "$WORK/manifest.json" <<'PY'
import json, sys
live_path, entries_path, out = sys.argv[1:4]
live = json.load(open(live_path))
entries = json.load(open(entries_path))
have = {sheet['key'] for sheet in live['sheets']}
clash = [e['key'] for e in entries if e['key'] in have]
if clash:
    sys.exit(f'the live manifest already lists {clash}')
if live.get('count') != len(live['sheets']):
    sys.exit(f"live manifest count {live.get('count')} != {len(live['sheets'])} sheets")
live['sheets'] += entries
live['count'] = len(live['sheets'])
open(out, 'w').write(json.dumps(live, indent=2) + '\n')
print(f"ok: {len(have)} -> {live['count']} sheets")
PY

upload() { # local path, key, content type
  if [ "$LIVE" = 1 ]; then
    aws s3 cp --profile "$PROFILE" --content-type "$3" "$1" "s3://$BUCKET/$2" >/dev/null
    echo "uploaded $2"
  else
    echo "would upload $2 ($3)"
  fi
}

echo "== 4. upload (sheets and atlases, then the manifest)"
while read -r name; do
  case "$name" in
    *.png) upload "$STAGE/$name" "$PREFIX/$name" image/png ;;
    *.json) upload "$STAGE/$name" "$PREFIX/$name" application/json ;;
  esac
done < "$WORK/keys.txt"
upload "$WORK/manifest.json" "$PREFIX/manifest.json" application/json

if [ "$LIVE" != 1 ]; then
  echo "dry run: nothing written. Re-run with --live to publish."
  exit 0
fi

echo "== 5. verify in the bucket"
python3 - "$PROFILE" "$BUCKET" "$PREFIX" "$STAGE" "$WORK/keys.txt" "$WORK/manifest.json" "$HERE/publication.json" <<'PY'
import hashlib, json, os, subprocess, sys
profile, bucket, prefix, stage, keys_path, manifest, out = sys.argv[1:8]
rows = []
names = open(keys_path).read().split()
for name in names + ['manifest.json']:
    local = manifest if name == 'manifest.json' else os.path.join(stage, name)
    head = json.loads(subprocess.check_output([
        'aws', 's3api', 'head-object', '--profile', profile, '--bucket', bucket, '--key', f'{prefix}/{name}']))
    size = os.path.getsize(local)
    if head['ContentLength'] != size:
        sys.exit(f'{name}: bucket has {head["ContentLength"]} bytes, staged {size}')
    rows.append({'key': f'{prefix}/{name}', 'bytes': size, 'etag': head['ETag'].strip('"'),
                 'contentType': head.get('ContentType'), 'sha256': hashlib.sha256(open(local, 'rb').read()).hexdigest()})
json.dump({'bucket': bucket, 'objects': rows}, open(out, 'w'), indent=2)
print(f'ok: {len(rows)} objects verified; receipt {out}')
PY
echo "Now purge https://assets.tahatime.com/objects/manifest.json, then run pnpm run emit:objects-manifest."
