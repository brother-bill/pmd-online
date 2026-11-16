/**
 * Cut the Dungeon Gate's thumbnails (doc 69 §10.2 D3, ticket G7): one
 * 128x96 PNG per tileset, from that tileset's own atlas, into
 * `feature/gate/thumb/<tileset>.png` for the operator to upload. Nothing is
 * uploaded from here.
 *
 * The cut is `composeGateThumb` (`src/app/features/dungeon/lib/gate/gate-thumb.ts`),
 * which the unit spec checks; this file is only the I/O around it.
 *
 * Run:
 *   pnpm run gate:thumbs                       # atlases from the live CDN
 *   pnpm run gate:thumbs -- --from <dir>       # <dir>/<Tileset>/dungeon-atlas.{png,json}
 *   pnpm run gate:thumbs -- --out <dir>        # default: dist/gate-thumbs
 *   pnpm run gate:thumbs -- TinyWoods MtBlaze  # only these tilesets
 *
 * Then upload (operator step, `feature/` is the hand-managed prefix):
 *   aws s3 cp dist/gate-thumbs/feature/gate/thumb/ s3://pmd-online-images/feature/gate/thumb/ \
 *     --recursive --profile r2-prod --content-type image/png \
 *     --cache-control "public, max-age=31536000, immutable"
 * and set `GATE_THUMBS_PUBLISHED = true` in gate-thumb.ts.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { DUNGEON_REGISTRY } from '../src/app/features/dungeon/config/dungeon-registry.ts';
import {
    composeGateThumb,
    gateThumbPath,
    gateThumbTilesets,
    type ThumbAtlasFrames,
    type ThumbFrame,
    type ThumbImage,
} from '../src/app/features/dungeon/lib/gate/gate-thumb.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';

const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');

interface Args {
    from: string | null;
    out: string;
    only: string[];
}

function parseArgs(argv: readonly string[]): Args {
    const args: Args = { from: null, out: join(import.meta.dirname, '..', 'dist/gate-thumbs'), only: [] };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--from') args.from = argv[++i] ?? null;
        else if (arg === '--out') args.out = argv[++i] ?? args.out;
        else if (arg !== '--') args.only.push(arg);
    }
    return args;
}

async function readAsset(args: Args, tileset: string, file: string): Promise<Uint8Array> {
    if (args.from) return new Uint8Array(readFileSync(join(args.from, tileset, file)));
    const url = `${ASSET_BASE}/tilesets/${tileset}/${file}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

/** TexturePacker hash, array, or Phaser multi-atlas: all three name a `frame` per filename. */
function framesOf(json: unknown): ThumbAtlasFrames {
    const out: Record<string, ThumbFrame> = {};
    const take = (name: unknown, entry: unknown): void => {
        const frame = (entry as { frame?: ThumbFrame } | undefined)?.frame;
        if (typeof name === 'string' && frame) out[name] = frame;
    };
    const root = json as { frames?: unknown; textures?: { frames?: unknown }[] };
    const lists = root.textures ? root.textures.map(texture => texture.frames) : [root.frames];
    for (const frames of lists) {
        if (Array.isArray(frames)) for (const entry of frames) take((entry as { filename?: unknown }).filename, entry);
        else if (frames && typeof frames === 'object') for (const [name, entry] of Object.entries(frames)) take(name, entry);
    }
    return out;
}

function chunk(type: string, body: Uint8Array): Buffer {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
    return Buffer.concat([head, body, crc]);
}

/** An 8-bit RGBA PNG, filter 0 on every row. */
function encodePng(image: ThumbImage): Buffer {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(image.width, 0);
    ihdr.writeUInt32BE(image.height, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const raw = Buffer.alloc((image.width * 4 + 1) * image.height);
    for (let y = 0; y < image.height; y++) {
        raw[y * (image.width * 4 + 1)] = 0;
        Buffer.from(image.data.buffer, image.data.byteOffset + y * image.width * 4, image.width * 4).copy(
            raw,
            y * (image.width * 4 + 1) + 1,
        );
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', new Uint8Array(0)),
    ]);
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const all = gateThumbTilesets(DUNGEON_REGISTRY);
    const tilesets = args.only.length > 0 ? all.filter(name => args.only.includes(name)) : all;
    const written: string[] = [];
    const failed: string[] = [];
    for (const tileset of tilesets) {
        try {
            const [png, json] = await Promise.all([
                readAsset(args, tileset, 'dungeon-atlas.png'),
                readAsset(args, tileset, 'dungeon-atlas.json'),
            ]);
            const atlas = decodePng(png, data => new Uint8Array(inflateSync(data)));
            const frames = framesOf(JSON.parse(new TextDecoder().decode(json)));
            const thumb = composeGateThumb({ width: atlas.width, height: atlas.height, data: atlas.data }, frames);
            const path = gateThumbPath(tileset);
            const target = join(args.out, path);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, encodePng(thumb));
            written.push(path);
        } catch (error) {
            failed.push(`${tileset}: ${String(error)}`);
        }
    }
    console.log(`Wrote ${written.length} thumbnails under ${args.out}. Upload list:`);
    for (const path of written) console.log(`  ${path}`);
    if (failed.length > 0) {
        console.error(`\n${failed.length} failed (the gate keeps its fallback for these):`);
        for (const line of failed) console.error(`  ${line}`);
        process.exitCode = 1;
    }
}

void main();
