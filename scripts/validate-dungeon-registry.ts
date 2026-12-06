/**
 * Content validation (design doc 02 §7) — must pass before content lock.
 *
 * Checks:
 *  - registry invariants: 104 entries, contiguous indexes, unique ids/tilesets
 *  - every boss species resolves in the dex and matches its recorded dex no
 *  - every spawn-table species resolves and has a sprite-range dex no (≤1025)
 *  - CDN: every tileset's dungeon-atlas.png/json exists (HEAD)
 *  - CDN: every boss dex number has a sprite manifest (HEAD)
 *
 * A sprite failure is a CONTENT DECISION (swap that boss's dungeon into the
 * bonus pool and renumber) — this script only reports, never auto-fixes.
 *
 * Run: node --experimental-strip-types scripts/validate-dungeon-registry.ts [--offline | --cdn-only]
 *   --offline   the registry, boss, spawn-table and pmd-contracts checks only
 *               (no request): `validate:content:offline`, which turbo caches
 *   --cdn-only  the CDN HEAD checks only: `validate:content:cdn`, never cached
 *   neither     both, as before
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 for offline runs (the same as --offline).
 */
import { Dex } from '@pkmn/dex';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { hasSprite } from '../src/app/shared/config/sprite-coverage.ts';
import { DEFAULT_BOARD_DUNGEONS } from '@singularity/pmd-contracts';
import { assetBase } from './assets/asset-base.ts';

const ARGS = new Set(process.argv.slice(2));
const OFFLINE = ARGS.has('--offline');
const CDN_ONLY = ARGS.has('--cdn-only');
if (OFFLINE && CDN_ONLY) {
    console.error('validate-dungeon-registry: --offline and --cdn-only are exclusive (neither runs both halves)');
    process.exit(2);
}
const SKIP_CDN = OFFLINE || process.env['SKIP_CDN'] === '1';
// Only a run that requests anything prints which tree it reads.
const ASSET_BASE = SKIP_CDN ? '' : assetBase();
const MAX_SPRITE_ID = 1025;
const POOL_MIN = 8;
const CONCURRENCY = 10;

const errors: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => errors.push(msg);
const warn = (msg: string) => warnings.push(msg);

if (!CDN_ONLY) {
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
            if (snap.id !== d.id || snap.index !== d.index) {
                fail(`pmd-contracts snapshot mismatch at ${i}: ${snap.id}/${snap.index} ≠ ${d.id}/${d.index}`);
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
            } else if (!hasSprite(species.num)) {
                fail(`${d.id}: spawn '${entry.species}' (dex ${species.num}) has no CDN sprite`);
            }
        }
    }
}

// ─── CDN checks ───

/**
 * HEAD with retries: a single CDN/network blip must not fail CI (2026-07-22:
 * PitfallValley1 — on the CDN since April — 404'd one run). Any !ok result
 * retries with backoff; only a result that repeats 3× counts as missing.
 */
async function headOk(url: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) return true;
        } catch {
            // network throw → retry
        }
    }
    return false;
}

async function runBatched(checks: Array<() => Promise<void>>): Promise<void> {
    for (let i = 0; i < checks.length; i += CONCURRENCY) {
        await Promise.all(checks.slice(i, i + CONCURRENCY).map(fn => fn()));
    }
}

if (!SKIP_CDN) {
    const checks: Array<() => Promise<void>> = [];

    for (const d of DUNGEON_REGISTRY) {
        checks.push(async () => {
            for (const ext of ['png', 'json']) {
                const url = `${ASSET_BASE}/tilesets/${d.tileset}/dungeon-atlas.${ext}`;
                if (!(await headOk(url))) fail(`${d.id}: tileset missing on CDN: ${url}`);
            }
        });
    }

    const bossDexNos = [...new Set(DUNGEON_REGISTRY.map(d => d.boss.dexNo))];
    for (const dexNo of bossDexNos) {
        const padded = String(dexNo).padStart(4, '0');
        checks.push(async () => {
            const url = `${ASSET_BASE}/sprites/${padded}/manifest.json`;
            if (!(await headOk(url))) {
                // Accepted fallback (content decision 2026-07-04): sprite-less
                // bosses render as the Substitute "?" Pokémon with real stats
                warn(`boss sprite missing: dex ${padded} — will render as Substitute (0000)`);
            }
        });
    }

    await runBatched(checks);
} else {
    console.log(`${OFFLINE ? '--offline' : 'SKIP_CDN=1'} — skipping tileset/sprite HEAD checks`);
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
const checked = CDN_ONLY
    ? `CDN content for ${DUNGEON_REGISTRY.length} dungeons`
    : SKIP_CDN
      ? `registry (${DUNGEON_REGISTRY.length} dungeons) and spawn tables (CDN not checked)`
      : `registry (${DUNGEON_REGISTRY.length} dungeons), spawn tables, and CDN content`;
console.log(`✓ ${checked} validated`);
