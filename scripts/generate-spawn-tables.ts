/**
 * Spawn-table generator (design doc 02 §5).
 *
 * Produces each dungeon's weighted species pool from rules:
 *   1. type affinity from the dungeon's theme tags
 *   2. evolution-stage band by dungeon level
 *   3. BST guardrail (>540 only in DL 80+)
 *   4. pool size 8–12, weighted, with low-weight rares
 *   5. no legendaries/mythicals/UBs/paradox in wild spawns
 * plus a full-coverage pass: every eligible species appears somewhere.
 *
 * Output is committed as generated data (hand-tuning allowed):
 *   src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts
 *
 * Run: node --experimental-strip-types scripts/generate-spawn-tables.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';
import {
    DUNGEON_REGISTRY,
    dungeonLevel,
    rescaleFloorBand,
    type DungeonDef,
    type SpawnEntry,
    type ThemeTag,
} from '../src/app/features/dungeon/config/dungeon-registry.ts';
import { hasSprite } from '../src/app/features/dev-tools/config/sprite-coverage.ts';
import { readFaqSource } from './faq-source.ts';

const MAX_SPRITE_ID = 1025;
const POOL_MIN = 8;
const POOL_MAX = 12;
const BST_GUARDRAIL = 540;
const BST_GUARDRAIL_MIN_DL = 80;

const TAG_TYPES: Record<ThemeTag, string[]> = {
    forest: ['Bug', 'Grass', 'Normal', 'Flying'],
    meadow: ['Normal', 'Fairy', 'Grass', 'Flying'],
    jungle: ['Grass', 'Bug', 'Poison', 'Fighting'],
    grass: ['Grass', 'Normal', 'Bug'],
    ice: ['Ice'],
    electric: ['Electric'],
    fire: ['Fire'],
    water: ['Water'],
    cave: ['Rock', 'Ground', 'Poison', 'Dark'],
    rock: ['Rock', 'Ground'],
    crystal: ['Rock', 'Psychic', 'Fairy'],
    mountain: ['Rock', 'Fighting', 'Flying', 'Ground'],
    desert: ['Ground', 'Rock', 'Dark'],
    steel: ['Steel', 'Rock'],
    ruin: ['Ghost', 'Psychic', 'Rock', 'Steel'],
    sky: ['Flying', 'Dragon'],
    spooky: ['Ghost', 'Dark'],
    space: ['Psychic', 'Dragon', 'Steel'],
    poison: ['Poison', 'Bug'],
};

const EXCLUDED_TAGS = new Set([
    'Legendary',
    'Restricted Legendary',
    'Sub-Legendary',
    'Mythical',
    'Ultra Beast',
    'Paradox',
]);

interface SpeciesInfo {
    name: string;
    num: number;
    types: string[];
    bst: number;
    /** 'basic' | 'mid' | 'final' | 'single' */
    stage: string;
}

// ─── deterministic PRNG (stable regeneration) ───

function hashString(s: string): number {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ─── species table ───

function buildSpeciesTable(): SpeciesInfo[] {
    const out: SpeciesInfo[] = [];
    for (const species of Dex.species.all()) {
        if (!species.exists) continue;
        if (species.num < 1 || species.num > MAX_SPRITE_ID) continue;
        if (!hasSprite(species.num)) continue; // sprite-less species would render as Substitute
        if (species.name !== species.baseSpecies) continue; // base formes only (sprites are by dex num)
        if (species.isNonstandard && species.isNonstandard !== 'Past') continue;
        const tags = (species.tags ?? []) as string[];
        if (tags.some(t => EXCLUDED_TAGS.has(t))) continue;

        const bst = Object.values(species.baseStats).reduce((a, b) => a + b, 0);
        const hasPrevo = !!species.prevo;
        const hasEvos = (species.evos ?? []).length > 0;
        const stage = !hasPrevo && !hasEvos ? 'single' : !hasPrevo ? 'basic' : hasEvos ? 'mid' : 'final';

        out.push({ name: species.name, num: species.num, types: [...species.types], bst, stage });
    }
    return out;
}

/** Doc 02 §5 rule 2 (+ single-stage species banded by BST). */
function stageAllowsDL(info: SpeciesInfo, dl: number): boolean {
    switch (info.stage) {
        case 'basic':
            return dl < 20;
        case 'mid':
            return dl >= 15 && dl <= 55;
        case 'final':
            return dl >= 45;
        case 'single':
            if (info.bst <= 350) return true;
            if (info.bst <= 450) return dl >= 20;
            return dl >= 45;
        default:
            return false;
    }
}

function eligibleForDungeon(info: SpeciesInfo, dungeon: DungeonDef, dl: number): boolean {
    if (info.bst > BST_GUARDRAIL && dl < BST_GUARDRAIL_MIN_DL) return false;
    if (!stageAllowsDL(info, dl)) return false;
    const typePool = new Set(dungeon.themeTags.flatMap(tag => TAG_TYPES[tag]));
    return info.types.some(t => typePool.has(t));
}

// ─── generation ───

const scriptDir = dirname(fileURLToPath(import.meta.url));

/** Normalise a dungeon name for matching (strip spaces/punctuation, lowercase). */
function normName(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Parse the EoS per-floor spawn tables (docs/faq/dungeon-pokemon.txt) into the
 * unified format's building blocks: for each dungeon, ordered entries with an
 * explicit floor band, level, and %→weight. Boss-floor lists ("Game does not
 * use this list") and unresolvable species are skipped.
 */
interface EosSpawn {
    floors: readonly [number, number];
    species: string;
    level: number;
    weight: number;
}
function parseEosSpawns(): Record<string, EosSpawn[]> {
    const lines = readFaqSource('dungeon-pokemon.txt').split(/\r?\n/);
    const out: Record<string, EosSpawn[]> = {};
    let key: string | null = null;
    let floors: readonly [number, number] | null = null;
    let skip = false;
    for (const line of lines) {
        const nameM = /^\*{5,}(.+?)\*{5,}\s*$/.exec(line.trim());
        if (nameM) {
            key = normName(nameM[1]);
            out[key] ??= [];
            floors = null;
            skip = false;
            continue;
        }
        const floorM = /^Floors?\s+(\d+)(?:-(\d+))?/.exec(line.trim());
        if (floorM) {
            floors = [Number(floorM[1]), Number(floorM[2] ?? floorM[1])];
            skip = /Game does not use/i.test(line);
            continue;
        }
        if (skip || !key || !floors) continue;
        // "  Shellder       LV  1    25.00%     9 xp"  ([E]/[W] form tag stripped)
        const rowM = /^\s*([A-Za-z0-9'.\-]+(?:\s+[A-Za-z0-9'.\-]+)*?)\s*(?:\[[EW]\])?\s+LV\s*(\d+)\s+([\d.]+)%/.exec(line);
        if (!rowM) continue;
        const sp = Dex.species.get(rowM[1].trim());
        if (!sp?.exists || !hasSprite(sp.num)) continue;
        out[key].push({
            floors,
            species: sp.name,
            level: Number(rowM[2]),
            weight: Math.max(1, Math.round(Number(rowM[3]))),
        });
    }
    return out;
}

const speciesTable = buildSpeciesTable();
const eosSpawns = parseEosSpawns();
const tables: Record<string, SpawnEntry[]> = {};
const assigned = new Set<string>();
let eosBlended = 0;

for (const dungeon of DUNGEON_REGISTRY) {
    const dl = dungeonLevel(dungeon.index);
    const rng = mulberry32(hashString(dungeon.id));

    const candidates = speciesTable
        .filter(info => eligibleForDungeon(info, dungeon, dl))
        .map(info => ({ info, sort: rng() }))
        .sort((a, b) => a.sort - b.sort)
        .map(c => c.info);

    // Unified format (doc 16): when this dungeon's name matches an Explorers of
    // Sky dungeon, use its faithful per-floor bands as the CORE (A), then blend
    // a small type-matched newer-gen TAIL (B) so gen 5+ mons still appear.
    //
    // The EoS bands are that game's floor numbers. They are mapped onto THIS
    // dungeon's authored length by proportion (`rescaleFloorBand`), so a
    // dungeon shorter than its namesake still reaches the deep species and a
    // longer one is not left with only the tail on its last floors.
    const eos = eosSpawns[normName(dungeon.displayName)];
    if (eos && eos.length) {
        const eosFloors = Math.max(...eos.map(e => e.floors[1]));
        const core: SpawnEntry[] = eos.map(e => {
            assigned.add(e.species);
            return {
                species: e.species,
                weight: e.weight,
                level: e.level,
                floors: rescaleFloorBand(e.floors, eosFloors, dungeon.floors),
            };
        });
        const coreNames = new Set(eos.map(e => e.species));
        const tail: SpawnEntry[] = candidates
            .filter(info => !coreNames.has(info.name))
            .slice(0, 4)
            .map(info => {
                assigned.add(info.name);
                return { species: info.name, weight: 1 };
            });
        tables[dungeon.id] = [...core, ...tail];
        eosBlended++;
        continue;
    }

    const pool = candidates.slice(0, POOL_MAX);
    if (pool.length < POOL_MIN) {
        console.warn(
            `⚠ ${dungeon.id} (DL ${dl}, tags ${dungeon.themeTags.join('/')}) has only ${pool.length} candidates`,
        );
    }

    // Weights: bulk of the pool common, then uncommon, last two rare
    tables[dungeon.id] = pool.map((info, i) => {
        const weight = i < pool.length - 4 ? 10 : i < pool.length - 2 ? 5 : 1;
        assigned.add(info.name);
        return { species: info.name, weight };
    });
}

// ─── coverage pass: every eligible species must land somewhere (§5) ───

const orphans = speciesTable.filter(info => !assigned.has(info.name));
let rescued = 0;
for (const info of orphans) {
    // best dungeon: type match required, DL band fit preferred, and among
    // ties pick the smallest table so orphans spread instead of piling up
    let best: { dungeon: DungeonDef; score: number } | null = null;
    for (const dungeon of DUNGEON_REGISTRY) {
        const dl = dungeonLevel(dungeon.index);
        const typePool = new Set(dungeon.themeTags.flatMap(tag => TAG_TYPES[tag]));
        if (!info.types.some(t => typePool.has(t))) continue;
        if (info.bst > BST_GUARDRAIL && dl < BST_GUARDRAIL_MIN_DL) continue;
        const bandFit = stageAllowsDL(info, dl) ? 2 : 1;
        const score = bandFit * 1000 - tables[dungeon.id].length;
        if (!best || score > best.score) best = { dungeon, score };
    }
    if (best) {
        tables[best.dungeon.id].push({ species: info.name, weight: 1 });
        assigned.add(info.name);
        rescued++;
    }
}

const stillOrphaned = speciesTable.filter(info => !assigned.has(info.name));

// ─── emit ───

const header = `// AUTO-GENERATED by scripts/generate-spawn-tables.ts (doc 02 §5).
// Hand-tuning is allowed and expected — regenerating overwrites this file.
import type { SpawnEntry } from './dungeon-registry';

export const DUNGEON_SPAWN_TABLES: Record<string, SpawnEntry[]> = `;

const outPath = join(scriptDir, '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts');
writeFileSync(outPath, header + JSON.stringify(tables, null, 4) + ';\n');

console.log(`Species considered: ${speciesTable.length}`);
console.log(`EoS-blended dungeons (faithful core + newer-gen tail): ${eosBlended}`);
console.log(`Assigned in first pass: ${assigned.size - rescued}, orphans rescued: ${rescued}`);
console.log(`Wrote ${Object.keys(tables).length} dungeon tables → ${outPath}`);
if (stillOrphaned.length > 0) {
    console.log(`\n✗ ${stillOrphaned.length} species need MANUAL assignment (no type-matching dungeon):`);
    for (const info of stillOrphaned) {
        console.log(`  - ${info.name} (${info.types.join('/')}, BST ${info.bst}, ${info.stage})`);
    }
    process.exitCode = 1;
}
