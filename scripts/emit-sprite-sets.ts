/**
 * Freeze what every sprite manifest on the CDN OFFERS: its default variant,
 * the variants it carries (by manifest key and name) and, per variant, which
 * of the core animations it lacks. Companion to `sprite-sets.spec.ts`
 * (`src/app/sprite-sets.spec.ts`), which asks of it whether every species a
 * player can meet or own draws a complete sprite (player report 2026-12-03:
 * Gimmighoul rendered broken, because its manifest names a `default_variant`,
 * the Chest form, that it does not carry).
 *
 * A spec may not read the CDN, so this is the emitter for that fixture, the
 * same arrangement as `emit:sprite-frames`: every entry here came off
 * assets.tahatime.com, and re-running it is how the fixture follows a
 * re-dump of the sprite art. Atlas GEOMETRY (a JSON that cuts its sheet in
 * the wrong places) is `audit:sprite-atlases`, not this.
 *
 * The ids are every dex sprite directory, 0001..1025, not a roster: the
 * spec decides who has to be complete. A 404 is recorded as `missing`.
 *
 * It also re-writes the game's altcolor table from the new fixture
 * (`altcolor-looks.generated.ts`, `scripts/lib/altcolor-looks.ts`), so the
 * looks offered at Chansey follow the same sync.
 *
 * Run:
 *   pnpm run emit:sprite-sets
 *   ASSET_BASE_URL=... pnpm run emit:sprite-sets
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_SPRITE_ANIMATIONS, coreDirectionGaps, coreGaps } from '../src/testing/sprite-sets.ts';
import type { SpriteSetEntry, SpriteSets } from '../src/testing/sprite-sets.ts';
import { assetBase } from './assets/asset-base.ts';
import { writeAltcolorLooks } from './lib/altcolor-looks.ts';

const ASSET_BASE = assetBase();
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;
const RETRIES = 2;
const ROOT = join(import.meta.dirname, '..');

interface Manifest {
    default_variant?: string;
    variants: Record<string, {
        animations?: Record<string, { available_directions?: string[] }>;
        metadata?: { name?: string };
    }>;
}

async function fetchManifest(id: string): Promise<Manifest | null> {
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(`${ASSET_BASE}/sprites/${id}/manifest.json`);
            if (res.status === 404 || res.status === 403) return null;
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return (await res.json()) as Manifest;
        } catch (error) {
            // A flaky edge must not turn into a "missing" sprite in a fixture.
            if (attempt >= RETRIES) throw new Error(`sprites/${id}/manifest.json: ${String(error)}`);
        }
    }
}

function summarize(manifest: Manifest): SpriteSetEntry {
    const variants: Record<string, string> = {};
    const gaps: Record<string, string[]> = {};
    const directionGaps: Record<string, Record<string, string[]>> = {};
    for (const [key, variant] of Object.entries(manifest.variants ?? {})) {
        variants[key] = variant.metadata?.name ?? key;
        const lacks = coreGaps(Object.keys(variant.animations ?? {}));
        if (lacks.length > 0) gaps[key] = lacks;
        const facings = coreDirectionGaps(variant.animations ?? {});
        if (Object.keys(facings).length > 0) directionGaps[key] = facings;
    }
    return {
        default: manifest.default_variant ?? '0000',
        variants,
        ...(Object.keys(gaps).length > 0 ? { gaps } : {}),
        ...(Object.keys(directionGaps).length > 0 ? { directionGaps } : {}),
    };
}

const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => String(i + 1).padStart(4, '0'));
const sprites: Record<string, SpriteSetEntry> = {};
const missing: string[] = [];

for (let i = 0; i < ids.length; i += CONCURRENCY) {
    await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async id => {
            const manifest = await fetchManifest(id);
            if (manifest) sprites[id] = summarize(manifest);
            else missing.push(id);
        }),
    );
}

const fixture: SpriteSets = {
    source: `${ASSET_BASE}/sprites/<id>/manifest.json`,
    animations: Object.keys(CORE_SPRITE_ANIMATIONS),
    sprites: Object.fromEntries(Object.entries(sprites).sort(([a], [b]) => a.localeCompare(b))),
    missing: missing.sort(),
};

// One species per line, as `sprite-frame-sizes.json`: greppable by id, and a
// re-dump's diff names the species that changed.
const rows = Object.entries(fixture.sprites)
    .map(([id, entry]) => `        "${id}": ${JSON.stringify(entry)}`)
    .join(',\n');
const out = join(ROOT, 'src/testing/fixtures', 'sprite-sets.json');
writeFileSync(
    out,
    `{\n    "source": ${JSON.stringify(fixture.source)},\n` +
        `    "animations": ${JSON.stringify(fixture.animations)},\n` +
        `    "sprites": {\n${rows}\n    },\n` +
        `    "missing": ${JSON.stringify(fixture.missing)}\n}\n`,
);

const noDefault = Object.entries(fixture.sprites).filter(([, e]) => !e.variants[e.default]).map(([id]) => id);
const gapped = Object.values(fixture.sprites).filter(e => e.gaps).length;
const turned = Object.values(fixture.sprites).filter(e => e.directionGaps).length;
console.info(
    `sprite-sets.json: ${Object.keys(fixture.sprites).length} manifests (${missing.length} missing), ` +
        `${noDefault.length} without their default variant (${noDefault.join(', ')}), ` +
        `${gapped} with a variant short of a core animation, ` +
        `${turned} with a core sheet short of a direction → ${out}`,
);

const looks = writeAltcolorLooks(fixture);
console.info(`altcolor-looks.generated.ts: ${looks.forms} altcolor forms over ${looks.species} species`);
