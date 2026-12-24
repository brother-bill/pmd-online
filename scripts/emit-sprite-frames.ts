/**
 * Freeze every roster sprite's FRAME SIZE (companion to `walker-body.ts`).
 *
 * A PMD frame is not 32×32. It is whatever `AnimData.xml` needed for that
 * species and that animation — Diglett walks in 24px, Articuno in 88px and
 * swings in 120×120 — and a walker whose Arcade body assumed one size could
 * not reach Kecleon on any of the others (the bug `walker-body.ts` documents).
 *
 * So the specs that prove "every station, every sprite size" need the real
 * sizes, and a spec may not read the CDN at runtime. This is the emitter for
 * that fixture, the same arrangement as `emit:map-obstacles` and
 * `measure:sprite-load --emit-fixture`: every number written here came off
 * assets.tahatime.com, none of it is modelled, and re-running it is how the
 * fixture follows a re-dump of the sprite art.
 *
 * The roster is the app's own `allPokemonList`, so a species added to the
 * game is a species this measures. Ids the CDN has no sprite for are recorded
 * as `missing` rather than skipped silently — that list is the same one
 * `audit:sprites` prints, and a fixture that quietly shrank would weaken the
 * largest-frame runs without anything going red.
 *
 * Run:
 *   pnpm run emit:sprite-frames
 *   ASSET_BASE_URL=... pnpm run emit:sprite-frames
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allPokemonList } from '../src/app/shared/config/pokemon.config.ts';
import type { SpriteFrameSizes } from '../src/testing/sprite-frames.ts';
import { assetBase } from './assets/asset-base.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';

const ASSET_BASE = assetBase();
const CONCURRENCY = 25;
const ROOT = join(import.meta.dirname, '..');

interface AnimationMeta {
    frame_width: number;
    frame_height: number;
}

interface Manifest {
    default_variant?: string;
    variants: Record<string, { animations: Record<string, AnimationMeta> }>;
}

/**
 * One species' sizes, measured on the DEFAULT variant.
 *
 * Shinies and forms are separate atlases but the same rig at the same frame
 * size — and a walker that swapped to one mid-session gets the body re-fit
 * from its own frame anyway, so the fixture stays one row per species.
 */
async function measure(id: string): Promise<{
    walk: [number, number];
    idle: [number, number];
    sleep: [number, number];
    max: [number, number];
} | null> {
    const res = await fetch(`${ASSET_BASE}/sprites/${id}/manifest.json`);
    if (!res.ok) return null;
    const manifest = (await res.json()) as Manifest;
    const variant =
        manifest.variants[substituteVariantOf({ id, variants: manifest.variants }) ?? manifest.default_variant ?? '0000'] ??
        Object.values(manifest.variants)[0];
    const anims = Object.values(variant?.animations ?? {});
    if (!anims.length) return null;
    const size = (anim?: AnimationMeta): [number, number] | null =>
        anim ? [anim.frame_width, anim.frame_height] : null;
    // Walk is what a hub walker is showing while it walks up to a station, so
    // it is the frame the reach runs use; `max` is the worst case any
    // animation can put on screen, which is what an attack flourish shows.
    const walk = size(variant.animations['Walk']) ?? size(variant.animations['Idle']);
    const idle = size(variant.animations['Idle']) ?? walk;
    if (!walk || !idle) return null;
    // The pose a sleeper lies in (SLEEP_POSE_ANIMATIONS, in the driver's
    // order): a camp resident asleep shows this frame, wider than its Idle
    // on a long-bodied species.
    const sleep =
        size(variant.animations['Sleep']) ??
        size(variant.animations['EventSleep']) ??
        size(variant.animations['Laying']) ??
        idle;
    return {
        walk,
        idle,
        sleep,
        max: [
            Math.max(...anims.map(a => a.frame_width)),
            Math.max(...anims.map(a => a.frame_height)),
        ],
    };
}

const ids = allPokemonList.map(p => p.id);
const sprites: SpriteFrameSizes['sprites'] = {};
const missing: string[] = [];

for (let i = 0; i < ids.length; i += CONCURRENCY) {
    await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async id => {
            try {
                const measured = await measure(id);
                if (measured) sprites[id] = measured;
                else missing.push(id);
            } catch {
                missing.push(id);
            }
        }),
    );
}

const ordered = Object.fromEntries(Object.entries(sprites).sort(([a], [b]) => a.localeCompare(b)));
const fixture: SpriteFrameSizes = {
    source: `${ASSET_BASE}/sprites/<id>/manifest.json`,
    sprites: ordered,
    missing: missing.sort(),
};

// One species per LINE. A thousand rows pretty-printed four-space is a
// quarter-megabyte of mostly bracket, and a diff nobody can read; this is the
// same file, greppable by id, at a quarter of the size.
const rows = Object.entries(fixture.sprites)
    .map(([id, frames]) => `        "${id}": ${JSON.stringify(frames)}`)
    .join(',\n');
const out = join(ROOT, 'src/testing/fixtures', 'sprite-frame-sizes.json');
writeFileSync(
    out,
    `{\n    "source": ${JSON.stringify(fixture.source)},\n` +
        `    "sprites": {\n${rows}\n    },\n` +
        `    "missing": ${JSON.stringify(fixture.missing)}\n}\n`,
);

const walks = Object.values(ordered).map(s => s.walk);
console.info(
    `sprite-frame-sizes.json: ${Object.keys(ordered).length} sprites ` +
        `(${missing.length} missing), Walk frames ` +
        `${Math.min(...walks.map(w => w[0]))}–${Math.max(...walks.map(w => w[0]))}px wide, ` +
        `${Math.min(...walks.map(w => w[1]))}–${Math.max(...walks.map(w => w[1]))}px tall → ${out}`,
);
