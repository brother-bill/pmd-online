#!/usr/bin/env python3
"""Decode untrusted images only. Native RGBA, full-animation dedupe, bounded pages.

Requires Pillow 11.3.0. No inbox scripts are imported or executed.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

ALBUMS = ('878-map-backgrounds', '879-animated-map-backgrounds', '908-animated-map-backgrounds-gif')
LIMIT = 4096


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')


def decode(path):
    with Image.open(path) as image:
        default = bool(image.info.get('default_image', False))
        frames, delays = [], []
        # Pillow seek composites disposal/blend; default APNG posters are not playback frames.
        for i in range(1 if default else 0, image.n_frames):
            image.seek(i)
            frames.append(image.convert('RGBA').copy())
            delays.append(image.info.get('duration', 0))
        if len(frames) > 1 and any(not math.isfinite(d) or d <= 0 for d in delays):
            raise ValueError(f'{path}: non-positive/non-finite animation delay')
        # A one-frame GIF is a still, regardless of its container delay.
        timing = delays if len(frames) > 1 else []
        hashes = [digest(f.tobytes()) for f in frames]
        identity = digest(json.dumps([frames[0].size, hashes, timing], separators=(',', ':')).encode())
        return frames, delays, hashes, identity, default


def pack(frames, prefix, staging):
    w, h = frames[0].size
    if max(w, h) > LIMIT:
        raise ValueError(f'{prefix}: native frame exceeds {LIMIT}px texture bound')
    cols, rows = LIMIT // w, LIMIT // h
    capacity = cols * rows
    pages, locations = [], []
    for start in range(0, len(frames), capacity):
        batch = frames[start:start + capacity]
        used_cols = min(cols, len(batch))
        size = (used_cols * w, math.ceil(len(batch) / used_cols) * h)
        sheet = Image.new('RGBA', size)
        atlas = {}
        page_index = len(pages)
        for local, frame in enumerate(batch):
            x, y = (local % used_cols) * w, (local // used_cols) * h
            # No mask: preserve RGB values in transparent pixels as well as alpha.
            sheet.paste(frame, (x, y))
            locations.append({'page': page_index, 'x': x, 'y': y})
            atlas[str(start + local)] = {
                'frame': {'x': x, 'y': y, 'w': w, 'h': h}, 'rotated': False, 'trimmed': False,
                'spriteSourceSize': {'x': 0, 'y': 0, 'w': w, 'h': h}, 'sourceSize': {'w': w, 'h': h},
            }
        image_key, atlas_key = f'{prefix}/page-{page_index}.png', f'{prefix}/page-{page_index}.json'
        target = staging / image_key
        target.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(target, compress_level=9)
        write_json(staging / atlas_key, {'frames': atlas, 'meta': {
            'image': target.name, 'format': 'RGBA8888', 'size': {'w': size[0], 'h': size[1]}, 'scale': '1',
        }})
        pages.append({'image': image_key, 'atlas': atlas_key, 'width': size[0], 'height': size[1]})
    return pages, locations


CLASSIFICATION_FIELDS = ('name', 'nameKey', 'placeId', 'tags')
CLASSIFICATION_IDENTITY = ('slug', 'source', 'sourceId', 'sourceGame', 'sourceAliases',
                           'image', 'width', 'height', 'sha256', 'frames')


def retain_classification(rows, previous):
    """Carry reviewed metadata only onto exactly the same recorded native export."""
    current = {row['slug']: row for row in rows}
    for old in previous:
        if old.get('sourceGame') != 'explorers':
            continue
        classified = (old.get('nameKey') is not None or bool(old.get('tags')) or
                      old.get('name') != old.get('sourceId') or
                      old.get('placeId') != f"eos-{old.get('sourceId', '').lower()}")
        if not classified:
            continue
        row = current.get(old['slug'])
        if row is None or any(row.get(field) != old.get(field) for field in CLASSIFICATION_IDENTITY):
            raise ValueError(f"Classification requires renewed native-source review: {old['slug']}")
        for field in CLASSIFICATION_FIELDS:
            if field in old:
                row[field] = json.loads(json.dumps(old[field]))


def build(inbox, root, rescue_manifest):
    staging = root / 'staging'
    previous_path = staging / 'feature/zone/manifest.json'
    previous = json.loads(previous_path.read_text())['zones'] if previous_path.exists() else []
    gallery = {g['album']: g for g in json.loads((root / 'gallery-evidence.json').read_text())}
    catalogue = json.loads((inbox / 'catalogue.json').read_text())
    manifest = json.loads(rescue_manifest.read_text())
    if len(manifest['zones']) != 69:
        raise ValueError('Expected the unchanged 69 Rescue Team rows')
    inventory, unique, eos, byte_groups = [], {}, [], {}
    for album in ALBUMS:
        for path in sorted((inbox / album).iterdir()):
            if path.suffix.lower() not in ('.png', '.gif'):
                continue
            raw = path.read_bytes()
            frames, delays, pixels, identity, default = decode(path)
            filename = f'{album}/{path.name}'
            source_hash = digest(raw)
            evidence = gallery[album]
            alias = {'filename': filename, 'sourceId': path.stem, 'sha256': source_hash,
                     'albumUrl': f'https://projectpokemon.org/home/gallery/album/{album}/'}
            if path.name in evidence.get('links', {}):
                alias['pageUrl'] = evidence['links'][path.name]
            variant = 'png-878' if album.startswith('878') else ('apng-879' if album.startswith('879') else 'gif-908')
            slug = f'eos-{path.stem.lower()}-{variant}'
            record = {**alias, 'bytes': len(raw), 'width': frames[0].width, 'height': frames[0].height,
                      'count': len(frames), 'defaultImage': default, 'durationsMs': delays,
                      'framePixelSha256': pixels, 'exportIdentity': identity}
            byte_groups.setdefault(source_hash, []).append(filename)
            if identity in unique:
                row = unique[identity]
                row['sourceAliases'].append(alias)
                record['aliasOf'] = row['slug']
            else:
                prefix = f'feature/zone/eos/{path.stem.lower()}-{variant}'
                image_key = f'{prefix}/frame0.png'
                target = staging / image_key
                target.parent.mkdir(parents=True, exist_ok=True)
                frames[0].save(target, compress_level=9)
                row = {'slug': slug, 'name': path.stem, 'group': album, 'kind': 'map-background',
                       'image': image_key, 'width': frames[0].width, 'height': frames[0].height,
                       'sha256': digest(target.read_bytes()), 'source': path.stem,
                       'sourceGame': 'explorers', 'sourceId': path.stem, 'placeId': f'eos-{path.stem.lower()}',
                       'tags': [], 'sourceAliases': [alias]}
                if len(frames) > 1:
                    pages, locations = pack(frames, prefix, staging)
                    row['frames'] = {'frameW': frames[0].width, 'frameH': frames[0].height,
                                     'count': len(frames), 'pages': pages, 'locations': locations, 'durationsMs': delays}
                unique[identity] = row
                eos.append(row)
            record['zoneSlug'] = row['slug']
            inventory.append(record)
    retain_classification(eos, previous)
    manifest['zones'].extend(eos)
    manifest['count'] = len(manifest['zones'])
    manifest['version'] = '2026-10-14-eos-1'
    manifest['source'] += '; Explorers of Sky: ProjectPokemon albums 878/879/908 (fetched 2026-10-13)'
    write_json(staging / 'feature/zone/manifest.json', manifest)
    animated = sum('frames' in r for r in eos)
    report = {'fetched': catalogue['fetched'], 'raw': len(inventory), 'rawBytes': sum(r['bytes'] for r in inventory),
              'uniqueBytePayloads': len(byte_groups), 'byteDuplicateGroups': [v for v in byte_groups.values() if len(v) > 1],
              'uniqueExports': len(eos), 'stills': len(eos) - animated, 'animations': animated,
              'records': inventory}
    write_json(root / 'inventory.json', report)
    # Contact previews alone are resized; all staged game assets retain native pixels.
    for start in range(0, len(eos), 20):
        sheet = Image.new('RGB', (1200, 900), '#202028')
        draw = ImageDraw.Draw(sheet)
        for local, row in enumerate(eos[start:start + 20]):
            x, y = (local % 4) * 300, (local // 4) * 180
            with Image.open(staging / row['image']) as image:
                image.thumbnail((288, 128), Image.Resampling.NEAREST)
                # Checkerboard reveals transparency in previews.
                checker = Image.new('RGBA', image.size, '#606060')
                d = ImageDraw.Draw(checker)
                for cx in range(0, image.width, 8):
                    for cy in range(0, image.height, 8):
                        if (cx // 8 + cy // 8) % 2: d.rectangle((cx, cy, cx + 7, cy + 7), fill='#404040')
                checker.alpha_composite(image)
                sheet.paste(checker.convert('RGB'), (x + 6, y + 4))
            draw.text((x + 6, y + 134), row['slug'], fill='white')
            draw.text((x + 6, y + 150), f"{row['width']}x{row['height']} {'animation' if 'frames' in row else 'still'} aliases:{len(row['sourceAliases'])}", fill='white')
        target = root / f'contact-sheets/{start // 20 + 1:02}.png'
        target.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(target)
    # Exact allowlist: only new EOS objects, plus a separately reviewable replacement manifest.
    outputs = [{'key': str(p.relative_to(staging)), 'bytes': p.stat().st_size, 'sha256': digest(p.read_bytes()),
                'operation': 'review-replacement' if str(p.relative_to(staging)) == 'feature/zone/manifest.json' else 'new'}
               for p in sorted(staging.rglob('*')) if p.is_file()]
    write_json(root / 'upload-allowlist.json', outputs)
    manual = []
    for output in outputs:
        if not output['key'].endswith('.png'): continue
        row = next(r for r in eos if output['key'].startswith(r['image'].rsplit('/', 1)[0] + '/'))
        contributors = [{'role': 'source host', 'credit': 'Project Pokémon'}]
        for alias in row['sourceAliases']:
            evidence = gallery[alias['filename'].split('/')[0]]
            for role in ('uploader', 'ripper'):
                if evidence.get(role):
                    credit = {'role': role, 'credit': evidence[role]}
                    if credit not in contributors: contributors.append(credit)
        manual.append({'path': output['key'], 'kind': 'art', 'contributors': contributors,
                       'missingRoles': ['artist', 'editor'] + ([] if any(c['role'] == 'ripper' for c in contributors) else ['ripper']),
                       'provenance': 'Explorers of Sky map render. ProjectPokemon hosts the download; uploader/ripper roles follow the recorded gallery evidence, not original art authorship. Native RGBA composited export; GIF delays are export timing, not verified game timing. Original game/art rights remain with their rights holders.',
                       'sha256': output['sha256'], 'sourceUrl': row['sourceAliases'][0].get('pageUrl', row['sourceAliases'][0]['albumUrl'])})
    write_json(root / 'attribution-rows.json', manual)
    print({k: report[k] for k in ('raw', 'rawBytes', 'uniqueBytePayloads', 'uniqueExports', 'stills', 'animations')})
    print(f'{len(outputs)} staged objects; {len(manual)} image credits')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--inbox', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--rescue-manifest', type=Path, required=True)
    args = parser.parse_args()
    build(args.inbox, args.output, args.rescue_manifest)
