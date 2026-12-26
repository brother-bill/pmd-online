/**
 * Move-VFX coverage audit (design doc 30 §1.7).
 *
 * For every move Explorers of Sky shipped (`pmd-move-data.generated.ts`,
 * 465 rows), resolve what the game would actually render and report which
 * of the three tiers it lands in:
 *
 *   authored  — `PMD_MOVE_OVERRIDES` names a particleKey by hand
 *   inferred  — `Move_Name` happens to exist in `particle/manifest.json`
 *   fallback  — neither; the move's TYPE burst stands in
 *                (`shared/config/type-particle-fallback.ts`)
 *
 * Nothing should ever land in a fourth tier, and the script fails if
 * anything does: a move with no authored key, no inferred sheet and no
 * resolvable type fallback would render NOTHING, which is the exact bug
 * doc 30 §1.7 is about. It also fails if any row of the fallback table is
 * missing from the live manifest, so the table cannot rot silently, and
 * the same for the trap springs' bursts (`trap-spring-vfx.config.ts`).
 *
 * It then downloads every sheet and looks for what draws as a BOX instead of
 * an effect (`move-vfx-sheets.ts`): a frame with no transparency, or a
 * picture or atlas that disagrees with the manifest's frame size. Any of
 * those fails the run. A strip wider than a phone's GPU takes (4096 px) is
 * listed with the moves that draw it: such a phone drew it as black squares
 * until the loader folded it (`shared/lib/rendering/fold-sheet.ts`), and it
 * fails only when it cannot be folded.
 *
 * The resolution rules are NOT reimplemented here — `getPMDMove` and the
 * loader's own suffix/prefix matching are imported, so this measures the
 * shipped behaviour rather than a scraper's opinion of it. (That is why
 * this runs under `--experimental-transform-types` with the extension
 * resolver, unlike `audit-item-assets.ts`, which only wants literals.)
 *
 * Run: pnpm run audit:move-vfx
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com)
 */
import { PMD_MOVE_DATA } from '../src/app/shared/lib/pokemon-data/pmd-move-data.generated';
import { PMD_MOVE_OVERRIDES } from '../src/app/shared/lib/pokemon-data/pmd-move-overrides';
import { getPMDMove } from '../src/app/shared/lib/pokemon-data/pmd-move-adapter';
import { TYPE_PARTICLE_FALLBACK } from '../src/app/shared/config/type-particle-fallback';
import { TRAP_SPRING_FALLBACK_KEY, TRAP_SPRING_VFX } from '../src/app/features/dungeon/config/trap-spring-vfx.config';
import pngjs from 'pngjs';
import { assetBase } from './assets/asset-base.ts';
import { boxFaults, needsFolding, PHONE_TEXTURE_PX, type AtlasFrames } from './move-vfx-sheets.ts';

const ASSET_BASE = assetBase();

interface ParticleSheet {
    key: string;
    name: string;
    image: string;
    json: string;
    rows: number;
    frames_per_row: number;
    frame_width: number;
    frame_height: number;
}
interface ParticleManifest {
    count?: number;
    particles?: ParticleSheet[];
}

/** GET with retries — one CDN blip must not fail the audit. */
async function fetchWith<T>(url: string, read: (res: Response) => Promise<T>): Promise<T | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url);
            if (res.ok) return await read(res);
        } catch {
            // network throw → retry
        }
    }
    return null;
}
const fetchJson = <T>(url: string) => fetchWith(url, async res => (await res.json()) as T);

const manifest = await fetchJson<ParticleManifest>(`${ASSET_BASE}/particle/manifest.json`);
const sheets = manifest?.particles ?? [];
if (sheets.length < 600) {
    console.error(
        `✗ particle/manifest.json lists ${sheets.length} sheet(s), expected the full ~665 dump`,
    );
    process.exit(1);
}

const byKey = new Set(sheets.map(s => s.key));
const SUFFIXES = ['.None', '.Dir8', '.Dir5', '.Dir2', '.Dir1', '.Flip'];

/**
 * `ParticleLoaderService.resolveAllParticleKeys` + `resolveParticleKey`,
 * against the live manifest: exact key, then the suffix family, then the
 * multi-part prefix family (`Petal_Dance` → `Petal_Dance_Back`, …).
 */
function resolve(shortKey: string): string[] {
    const prefixed = sheets.filter(s => s.name === shortKey || s.name.startsWith(shortKey + '_'));
    if (prefixed.length > 0) return prefixed.map(s => s.key);
    if (byKey.has(shortKey)) return [shortKey];
    for (const suffix of SUFFIXES) {
        if (byKey.has(shortKey + suffix)) return [shortKey + suffix];
    }
    return [];
}

// The fallback table is the floor under everything below — verify it first
const rottenFallbacks = Object.entries(TYPE_PARTICLE_FALLBACK).filter(
    ([, key]) => resolve(key).length === 0,
);
if (rottenFallbacks.length > 0) {
    console.error('✗ type-particle-fallback.ts names sheets the CDN does not have:');
    for (const [type, key] of rottenFallbacks) console.error(`  - ${type} → ${key}`);
    process.exit(1);
}

// The trap springs' bursts (doc 30 §1.2) ride the same channel. A rotted row
// still plays its fallback hit, so nothing else would report it.
const rottenTrapBursts = Object.entries({ ...TRAP_SPRING_VFX, fallback: TRAP_SPRING_FALLBACK_KEY }).filter(
    ([, key]) => resolve(key).length === 0,
);
if (rottenTrapBursts.length > 0) {
    console.error('✗ trap-spring-vfx.config.ts names sheets the CDN does not have:');
    for (const [trap, key] of rottenTrapBursts) console.error(`  - ${trap} → ${key}`);
    process.exit(1);
}

// An authored key that no longer names a sheet is a silent demotion to the
// type fallback — the move still renders, so nothing else would report it.
const rottenOverrides = Object.entries(PMD_MOVE_OVERRIDES)
    .filter(([, o]) => o.particleKey && resolve(o.particleKey).length === 0)
    .map(([id, o]) => `${id} → ${o.particleKey}`);

const moveIds = Object.keys(PMD_MOVE_DATA);
if (moveIds.length < 400) {
    console.error(`✗ only ${moveIds.length} PMD moves found — the generated table is stale`);
    process.exit(1);
}

const authored: string[] = [];
const inferred: string[] = [];
const fallback: { name: string; type: string; key: string }[] = [];
const invisible: string[] = [];
/** Fallback counts per type — where the override table pays back most. */
const byType = new Map<string, number>();
/** The moves that draw each sheet, by the sheet's key. */
const movesBySheet = new Map<string, string[]>();
const draws = (name: string, keys: string[]) => {
    for (const key of keys) movesBySheet.set(key, [...(movesBySheet.get(key) ?? []), name]);
};

for (const id of moveIds) {
    const move = getPMDMove(id);
    const layers = move.particleKey ? resolve(move.particleKey) : [];
    if (layers.length > 0) {
        if (PMD_MOVE_OVERRIDES[id]?.particleKey) authored.push(move.name);
        else inferred.push(move.name);
        draws(move.name, layers);
        continue;
    }
    if (move.particleFallbackKey && resolve(move.particleFallbackKey).length > 0) {
        draws(move.name, resolve(move.particleFallbackKey));
        fallback.push({ name: move.name, type: move.type, key: move.particleFallbackKey });
        byType.set(move.type, (byType.get(move.type) ?? 0) + 1);
        continue;
    }
    invisible.push(move.name);
}

const total = moveIds.length;
const pct = (n: number) => ((n / total) * 100).toFixed(1).padStart(5);

console.log(`Move VFX coverage — ${total} PMD moves against ${sheets.length} particle sheets\n`);
console.log(`  authored  ${String(authored.length).padStart(4)}  ${pct(authored.length)}%  hand-written particleKey (pmd-move-overrides.ts)`);
console.log(`  inferred  ${String(inferred.length).padStart(4)}  ${pct(inferred.length)}%  Move_Name matched a real sheet`);
console.log(`  fallback  ${String(fallback.length).padStart(4)}  ${pct(fallback.length)}%  type burst stands in (doc 30 §1.7)`);
console.log(`  INVISIBLE ${String(invisible.length).padStart(4)}  ${pct(invisible.length)}%  nothing would render`);

if (fallback.length > 0) {
    console.log('\nFallbacks by type — the queue for pmd-move-overrides.ts:');
    for (const [type, count] of [...byType].sort((a, b) => b[1] - a[1])) {
        console.log(`  ${type.padEnd(9)} ${String(count).padStart(4)}  → ${TYPE_PARTICLE_FALLBACK[type]}`);
    }
}

if (process.argv.includes('--list') && fallback.length > 0) {
    console.log('\nEvery move on a fallback:');
    for (const row of fallback) console.log(`  ${row.name.padEnd(24)} ${row.type.padEnd(9)} → ${row.key}`);
}

// The pictures themselves: whatever would draw as a box.
const boxes: string[] = [];
const queue = [...sheets];
await Promise.all(Array.from({ length: 16 }, async () => {
    for (let sheet = queue.shift(); sheet; sheet = queue.shift()) {
        const base = `${ASSET_BASE}/particle/`;
        const [atlas, picture] = await Promise.all([
            fetchJson<{ frames: AtlasFrames }>(base + encodeURIComponent(sheet.json)),
            fetchWith(base + encodeURIComponent(sheet.image), async res => Buffer.from(await res.arrayBuffer())),
        ]);
        const faults = atlas && picture
            ? boxFaults(sheet, atlas.frames, pngjs.PNG.sync.read(picture))
            : ['its picture or atlas did not load'];
        for (const fault of faults) boxes.push(`${sheet.key}: ${fault}`);
    }
}));

const wide = sheets.filter(needsFolding).sort((a, b) => a.key.localeCompare(b.key));
console.log(`\n${wide.length} sheet(s) over ${PHONE_TEXTURE_PX}px, folded by the loader on a GPU that stops there:`);
for (const sheet of wide) {
    const size = `${sheet.frame_width * sheet.frames_per_row}x${sheet.frame_height * sheet.rows}`;
    const types = Object.entries(TYPE_PARTICLE_FALLBACK).filter(([, key]) => resolve(key).includes(sheet.key));
    const users = [...(movesBySheet.get(sheet.key) ?? []), ...types.map(([type]) => `the ${type} type burst`)];
    console.log(`  ${sheet.key.padEnd(30)} ${size.padEnd(9)} ${users.join(', ') || '(no move)'}`);
}

if (boxes.length > 0) {
    console.error(`\n✗ ${boxes.length} fault(s) that draw a box instead of an effect:`);
    for (const row of boxes.sort()) console.error(`  - ${row}`);
    process.exit(1);
}
if (rottenOverrides.length > 0) {
    console.error(
        `\n✗ ${rottenOverrides.length} authored particleKey(s) name no sheet on the CDN ` +
            '(they are silently on the type fallback):',
    );
    for (const row of rottenOverrides) console.error(`  - ${row}`);
    process.exit(1);
}
if (invisible.length > 0) {
    console.error(`\n✗ ${invisible.length} move(s) would render NOTHING — doc 30 §1.7 regression:`);
    for (const name of invisible) console.error(`  - ${name}`);
    process.exit(1);
}
console.log('\n✓ every PMD move resolves to something that renders');
console.log(`✓ none of the ${sheets.length} sheets draws a box, and every wide one folds`);
console.log(`✓ all ${Object.keys(TRAP_SPRING_VFX).length} trap spring bursts name a real sheet`);
console.log(`✓ all ${Object.values(PMD_MOVE_OVERRIDES).filter(o => o.particleKey).length} authored particleKeys still name a real sheet`);
