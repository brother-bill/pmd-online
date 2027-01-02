/**
 * Content validation (design doc 02 §7) — must pass before content lock.
 *
 * Checks:
 *  - registry invariants: 104 entries, contiguous indexes, unique ids/tilesets
 *  - every boss species resolves in the dex and matches its recorded dex no
 *  - every spawn-table species resolves, has a sprite-range dex no (≤1025) and a
 *    CDN sprite, or stands as the Substitute doll on purpose (`SPRITELESS_WILD`)
 *  - CDN: every tileset's dungeon-atlas.png/json exists (HEAD), deeper sections' included
 *  - CDN: every boss dex number has a sprite manifest (HEAD)
 *
 * A sprite failure is a CONTENT DECISION (swap that boss's dungeon into the
 * bonus pool and renumber) — this script only reports, never auto-fixes.
 *
 * Run: node --experimental-strip-types scripts/validate-dungeon-registry.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 for offline runs.
 */
import { Dex } from '@pkmn/dex';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { hasSprite } from '../src/app/shared/config/sprite-coverage.ts';
import { SPRITELESS_WILD } from '../src/app/shared/config/substitute-art.ts';
import { DEFAULT_BOARD_DUNGEONS } from '@singularity/pmd-contracts';
import { assetBase } from './assets/asset-base.ts';
import { defaultCdnClient, describeAnswer, isUnchecked } from './assets/cdn-retry.ts';

const ASSET_BASE = assetBase();
const SKIP_CDN = process.env['SKIP_CDN'] === '1';
const MAX_SPRITE_ID = 1025;
const POOL_MIN = 8;
const CONCURRENCY = 10;

const errors: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => errors.push(msg);
const warn = (msg: string) => warnings.push(msg);

// ─── registry invariants ───

if (DUNGEON_REGISTRY.length !== 104) {
    fail(`registry has ${DUNGEON_REGISTRY.length} entries, expected 104`);
}
DUNGEON_REGISTRY.forEach((d, i) => {
    if (d.index !== i + 1) fail(`index gap at position ${i}: ${d.id} has index ${d.index}`);
});
const ids = new Set<string>();
const tilesets = new Set<string>();
for (const d of DUNGEON_REGISTRY) {
    if (ids.has(d.id)) fail(`duplicate id: ${d.id}`);
    ids.add(d.id);
    if (tilesets.has(d.tileset)) fail(`duplicate tileset: ${d.tileset} (${d.id})`);
    tilesets.add(d.tileset);

    const species = Dex.species.get(d.boss.species);
    if (!species?.exists) {
        fail(`${d.id}: boss species '${d.boss.species}' not found in dex`);
    } else if (species.num !== d.boss.dexNo) {
        fail(`${d.id}: boss dexNo ${d.boss.dexNo} ≠ dex num ${species.num} for ${d.boss.species}`);
    }
    if (d.boss.dexNo < 1 || d.boss.dexNo > MAX_SPRITE_ID) {
        fail(`${d.id}: boss dexNo ${d.boss.dexNo} outside sprite range 1..${MAX_SPRITE_ID}`);
    }
}

// ─── pmd-contracts parity (doc 09: server board-gen uses the snapshot) ───

if (DEFAULT_BOARD_DUNGEONS.length !== DUNGEON_REGISTRY.length) {
    fail(
        `pmd-contracts DEFAULT_BOARD_DUNGEONS has ${DEFAULT_BOARD_DUNGEONS.length} entries, registry has ${DUNGEON_REGISTRY.length} — regenerate the snapshot`,
    );
} else {
    DUNGEON_REGISTRY.forEach((d, i) => {
        const snap = DEFAULT_BOARD_DUNGEONS[i];
        if (snap.id !== d.id || snap.index !== d.index || snap.floors !== d.floors) {
            fail(`pmd-contracts snapshot mismatch at ${i}: ${snap.id}/${snap.index}/${snap.floors}F ≠ ${d.id}/${d.index}/${d.floors}F`);
        }
    });
}

// ─── spawn tables ───

for (const d of DUNGEON_REGISTRY) {
    const table = DUNGEON_SPAWN_TABLES[d.id];
    if (!table) {
        fail(`${d.id}: no spawn table — run generate-spawn-tables`);
        continue;
    }
    if (table.length < POOL_MIN) fail(`${d.id}: spawn pool has only ${table.length} entries`);
    for (const entry of table) {
        const species = Dex.species.get(entry.species);
        if (!species?.exists) {
            fail(`${d.id}: spawn species '${entry.species}' not found in dex`);
        } else if (species.num < 1 || species.num > MAX_SPRITE_ID) {
            fail(`${d.id}: spawn '${entry.species}' dex ${species.num} outside sprite range`);
        } else if (!hasSprite(species.num) && !SPRITELESS_WILD.has(entry.species)) {
            fail(`${d.id}: spawn '${entry.species}' (dex ${species.num}) has no CDN sprite`);
        }
    }
}

// ─── CDN checks ───

/**
 * HEAD through `scripts/assets/cdn-retry.ts`: a single CDN/network blip must
 * not fail CI (2026-07-22: PitfallValley1, on the CDN since April, 404'd one
 * run), so only a miss that repeats counts, and a 429 from the CDN's rate
 * limit is waited out. A file that never got an answer fails as "not
 * checked", never as missing.
 */
const cdn = defaultCdnClient();

async function runBatched(checks: Array<() => Promise<void>>): Promise<void> {
    for (let i = 0; i < checks.length; i += CONCURRENCY) {
        await Promise.all(checks.slice(i, i + CONCURRENCY).map(fn => fn()));
    }
}

if (!SKIP_CDN) {
    const checks: Array<() => Promise<void>> = [];

    for (const d of DUNGEON_REGISTRY) {
        // The dungeon's own tileset and each deeper section's (#7034).
        for (const tileset of [d.tileset, ...(d.tilesetSections ?? []).map(section => section.tileset)]) {
            checks.push(async () => {
                for (const ext of ['png', 'json']) {
                    const url = `${ASSET_BASE}/tilesets/${tileset}/dungeon-atlas.${ext}`;
                    const answer = await cdn.request(url);
                    if (answer.kind === 'absent') fail(`${d.id}: tileset missing on CDN: ${url}`);
                    else if (isUnchecked(answer)) fail(`${d.id}: tileset ${describeAnswer(answer)}: ${url}`);
                }
            });
        }
    }

    const bossDexNos = [...new Set(DUNGEON_REGISTRY.map(d => d.boss.dexNo))];
    for (const dexNo of bossDexNos) {
        const padded = String(dexNo).padStart(4, '0');
        checks.push(async () => {
            const url = `${ASSET_BASE}/sprites/${padded}/manifest.json`;
            const answer = await cdn.request(url);
            // A missing boss sprite only warns (below), so one that could not be checked does too.
            if (isUnchecked(answer)) warn(`boss sprite dex ${padded} ${describeAnswer(answer)}: ${url}`);
            else if (answer.kind === 'absent') {
                // Accepted fallback (content decision 2026-07-04): sprite-less
                // bosses render as the Substitute "?" Pokémon with real stats
                warn(`boss sprite missing: dex ${padded} — will render as Substitute (0000)`);
            }
        });
    }

    await runBatched(checks);
} else {
    console.log('SKIP_CDN=1 — skipping tileset/sprite HEAD checks');
}

// ─── report ───

if (warnings.length > 0) {
    console.warn(`⚠ ${warnings.length} warning(s):`);
    for (const w of warnings) console.warn(`  - ${w}`);
}
if (errors.length > 0) {
    console.error(`\n✗ ${errors.length} content validation failure(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
}
console.log(`✓ registry (${DUNGEON_REGISTRY.length} dungeons), spawn tables, and CDN content validated`);
