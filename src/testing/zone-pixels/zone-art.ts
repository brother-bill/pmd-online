/**
 * Where the zone pixel GENERATOR reads the paintings from. Only
 * `*.derive.ts` files import this; no spec does (`no-art-reads.spec.ts`
 * fails one that names a source path), because the paintings are other
 * people's art and the unit suite has to pass without them.
 *
 * A painting is read by its CDN key (`feature/zone/waterfall-lake.png`,
 * `feature/zone/eos/d01p11a-png-878/frame0.png`), from the first of:
 *
 * 1. `PMD_ZONE_ART=cdn`: the asset CDN itself, each file cached under
 *    `local-assets/zone-art/<key>` (gitignored) so the next run is offline.
 * 2. `PMD_ZONE_ART_DIR=<dir>`: a CDN-shaped tree anywhere on disk.
 * 3. `local-assets/zone-art/` (that cache, or a mirror put there by hand).
 * 4. The staging trees the paintings were prepared in:
 *    `docs/reference/explorers-backgrounds/staging/` and
 *    `docs/reference/zone-paintings/staging/`. Since 2026-11-25 (epic 74)
 *    they hold only their `feature/zone/manifest.json`, no painting; the
 *    Explorers one is the 452-row manifest the allowlist pins.
 *
 * Every read is held to its byte pin (`zone-art-pins.ts`) before a deriver
 * sees it, so a fixture is never derived from a file the CDN does not serve.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../../app/shared/lib/wardrobe/wardrobe-art';
import type { PixelBuffer } from '../../app/core/scenes/district-kit/district-water-mask';
import { zoneArtPin } from './zone-art-pins';

/** The app root, whether vitest runs from it or from the superproject. */
export const APP_ROOT = ['.', 'apps/pmd-online'].map(base => resolve(process.cwd(), base))
    .find(root => existsSync(join(root, 'angular.json')))!;

const CDN = 'https://assets.tahatime.com/';
const CACHE = join(APP_ROOT, 'local-assets/zone-art');
// Explorers first: both trees hold a `feature/zone/manifest.json`, and the
// Explorers one (all 452 rows) is the file the CDN serves under that key.
const STAGING = ['docs/reference/explorers-backgrounds/staging', 'docs/reference/zone-paintings/staging'];

function downloadOnce(url: string): Promise<Buffer> {
    return new Promise((done, fail) => {
        get(url, response => {
            if (response.statusCode !== 200) {
                response.resume();
                fail(new Error(`${url} → HTTP ${response.statusCode}`));
                return;
            }
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => done(Buffer.concat(chunks)));
            response.on('error', fail);
        }).on('error', fail);
    });
}

/** A GET with three tries: one dropped socket in ~570 files is the network, not the CDN. */
async function download(url: string): Promise<Buffer> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await downloadOnce(url);
        } catch (error) {
            if (attempt >= 3 || /HTTP \d/.test(String(error))) throw error;
            await new Promise(done => setTimeout(done, 500 * attempt));
        }
    }
}

function localRoots(): string[] {
    const own = process.env['PMD_ZONE_ART_DIR'];
    return [...(own ? [resolve(own)] : []), CACHE, ...STAGING.map(dir => join(APP_ROOT, dir))];
}

/** Where a key would be read from on disk, or null; the CDN mode never answers here. */
export function localZoneArtPath(key: string): string | null {
    return localRoots().map(root => join(root, key)).find(existsSync) ?? null;
}

/** The bytes the CDN serves under `key`, held to their pin. */
export async function readZoneArt(key: string): Promise<Buffer> {
    let bytes: Buffer;
    const fromCdn = process.env['PMD_ZONE_ART'] === 'cdn';
    if (fromCdn) {
        bytes = await download(`${CDN}${key}`);
    } else {
        const path = localZoneArtPath(key);
        if (!path) {
            throw new Error(`${key}: no local copy (looked in ${localRoots().join(', ')}). `
                + 'Run with PMD_ZONE_ART=cdn to fetch it, or PMD_ZONE_ART_DIR=<a CDN-shaped tree>.');
        }
        bytes = readFileSync(path);
    }
    const pin = zoneArtPin(key);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== pin.sha256 || (pin.bytes !== undefined && bytes.length !== pin.bytes)) {
        throw new Error(`${key}: sha256 ${sha256} (${bytes.length} bytes) is not its pin ${pin.sha256}${pin.bytes ? ` (${pin.bytes} bytes)` : ''}`);
    }
    // Only bytes that match their pin are cached, so a later offline run never derives from a stale file.
    if (fromCdn) {
        mkdirSync(dirname(join(CACHE, key)), { recursive: true });
        writeFileSync(join(CACHE, key), bytes);
    }
    return bytes;
}

/** A painting decoded to RGBA, as `decodePng` gives the game's own readers. */
export async function readZonePainting(key: string): Promise<PixelBuffer & { data: Uint8ClampedArray }> {
    const image = decodePng(await readZoneArt(key), input => new Uint8Array(inflateSync(input)));
    return { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.length) };
}

/** A Rescue Team painting by its zone slug (`feature/zone/<slug>.png`). */
export function readRescuePainting(slug: string): Promise<PixelBuffer & { data: Uint8ClampedArray }> {
    return readZonePainting(`feature/zone/${slug}.png`);
}
