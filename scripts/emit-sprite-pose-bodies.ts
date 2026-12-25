/**
 * Freeze what a sprite really DRAWS, pose by pose (`sprite-pose-bodies.json`).
 *
 * A PMD frame is padded: Jirachi idles in a 40×48 frame and lies asleep in a
 * 24×48 one, and the body inside either is a good deal smaller. A spec that
 * asks "do these two Pokémon overlap on screen?" (`square-actors.spec.ts`)
 * needs the body, not the frame, and may not read the CDN at runtime. So
 * this measures every opaque pixel of every frame of a species' Idle, Walk
 * and sleep pose (Sleep, else EventSleep, else Laying: `SLEEP_POSE_ANIMATIONS`)
 * on its default variant, all eight directions (and Idle facing down alone,
 * `idleDown`: a counter's keeper never turns), and records how far the body
 * reaches from the frame's centre, which is the point a sprite is drawn at:
 * `halfWidth` either side, `up` and `down`. The same measurement
 * `residentBody` (`camp-residents.ts`) takes at run time, kept per pose.
 *
 * Ids come from the command line and are MERGED into the fixture, so the
 * spec that is missing a species prints the exact command to run:
 *
 *   pnpm run emit:sprite-pose-bodies -- 0385 0131
 *   pnpm run emit:sprite-pose-bodies -- --all     (re-measure every row)
 *   ASSET_BASE_URL=... pnpm run emit:sprite-pose-bodies -- 0385
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import type { PoseBody, SpritePoseBodies } from '../src/testing/sprite-pose-bodies.ts';
import { assetBase } from './assets/asset-base.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';

const ASSET_BASE = assetBase();
const OUT = join(import.meta.dirname, '..', 'src/testing/fixtures', 'sprite-pose-bodies.json');
const SLEEP_POSES = ['Sleep', 'EventSleep', 'Laying'] as const;

interface AnimationMeta {
    frame_width: number;
    frame_height: number;
    files?: { Anim?: { image?: string } };
}

interface Manifest {
    default_variant?: string;
    variants: Record<string, { animations: Record<string, AnimationMeta> }>;
}

/** `downOnly`: the sheet's first row, the down-facing one, which is all a counter's keeper ever shows. */
async function measurePose(id: string, variant: string, anim: AnimationMeta | undefined, name: string, downOnly = false): Promise<PoseBody | null> {
    if (!anim) return null;
    const res = await fetch(`${ASSET_BASE}/sprites/${id}/${variant}/${anim.files?.Anim?.image ?? `${name}-Anim.png`}`);
    if (!res.ok) return null;
    const image = decodePng(new Uint8Array(await res.arrayBuffer()), data => new Uint8Array(inflateSync(data)));
    const fw = anim.frame_width;
    const fh = anim.frame_height;
    let halfWidth = 0;
    let up = 0;
    let down = 0;
    let seen = false;
    const rows = downOnly ? Math.min(fh, image.height) : image.height;
    for (let fy = 0; fy + fh <= rows; fy += fh) {
        for (let fx = 0; fx + fw <= image.width; fx += fw) {
            for (let y = 0; y < fh; y++) {
                for (let x = 0; x < fw; x++) {
                    if (image.data[((fy + y) * image.width + fx + x) * 4 + 3] === 0) continue;
                    seen = true;
                    halfWidth = Math.max(halfWidth, fw / 2 - x, x + 1 - fw / 2);
                    up = Math.max(up, fh / 2 - y);
                    down = Math.max(down, y + 1 - fh / 2);
                }
            }
        }
    }
    return seen ? { halfWidth, up, down } : null;
}

async function measure(id: string): Promise<SpritePoseBodies['sprites'][string] | null> {
    const res = await fetch(`${ASSET_BASE}/sprites/${id}/manifest.json`);
    if (!res.ok) return null;
    const manifest = (await res.json()) as Manifest;
    const variant = substituteVariantOf({ id, variants: manifest.variants }) ?? manifest.default_variant ?? '0000';
    const anims = manifest.variants[variant]?.animations ?? {};
    const walk = await measurePose(id, variant, anims['Walk'], 'Walk');
    // A species with no Idle stands in Walk (`ANIMATION_FALLBACKS`).
    const idle = (await measurePose(id, variant, anims['Idle'], 'Idle')) ?? walk;
    const idleDown = (await measurePose(id, variant, anims['Idle'], 'Idle', true)) ?? (await measurePose(id, variant, anims['Walk'], 'Walk', true));
    const sleepName = SLEEP_POSES.find(name => anims[name]);
    // No sleep pose: the body stands in Idle (`SquareSleeper`'s no-fallback case).
    const sleep = (sleepName ? await measurePose(id, variant, anims[sleepName], sleepName) : null) ?? idle;
    if (!idle || !idleDown || !walk || !sleep) return null;
    return { idle, idleDown, walk, sleep };
}

const previous: SpritePoseBodies = existsSync(OUT)
    ? (JSON.parse(readFileSync(OUT, 'utf8')) as SpritePoseBodies)
    : { source: '', sprites: {} };
const args = process.argv.slice(2).filter(arg => arg !== '--');
const ids = args.includes('--all') ? Object.keys(previous.sprites) : args;
if (!ids.length) {
    console.error('usage: pnpm run emit:sprite-pose-bodies -- <dex id>... | --all');
    process.exit(2);
}

const sprites = { ...previous.sprites };
const failed: string[] = [];
for (const id of ids) {
    const measured = await measure(id.padStart(4, '0'));
    if (measured) sprites[id.padStart(4, '0')] = measured;
    else failed.push(id);
}

const rows = Object.entries(sprites)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, poses]) => `        "${id}": ${JSON.stringify(poses)}`)
    .join(',\n');
const source = `${ASSET_BASE}/sprites/<id>/<default variant>/{Idle,Walk,Sleep|EventSleep|Laying}-Anim.png, every opaque pixel of every frame (idleDown: the Idle sheet's down row), from the frame's centre`;
writeFileSync(OUT, `{\n    "source": ${JSON.stringify(source)},\n    "sprites": {\n${rows}\n    }\n}\n`);
console.info(`sprite-pose-bodies.json: ${ids.length - failed.length} measured, ${Object.keys(sprites).length} rows → ${OUT}`);
if (failed.length) {
    console.error(`no sprite on the CDN for: ${failed.join(' ')}`);
    process.exit(1);
}
