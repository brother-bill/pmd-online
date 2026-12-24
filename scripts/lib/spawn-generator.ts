/**
 * The spawn-table rules (doc 02 §5), without the files: which species can be
 * wild, where each fits, and the draw. `scripts/generate-spawn-tables.ts`
 * reads the Explorers of Sky guide, calls `generateSpawnTables` and writes
 * the result.
 */
import { Dex } from '@pkmn/dex';

import {
    dungeonLevel,
    rescaleFloorBand,
    type DungeonDef,
    type SpawnEntry,
} from '../../src/app/shared/config/dungeon-registry.ts';
import { hasSprite } from '../../src/app/shared/config/sprite-coverage.ts';
import { TAG_TYPES } from '../../src/app/shared/config/theme-types.ts';

const MAX_SPRITE_ID = 1025;
const POOL_MIN = 8;
const POOL_MAX = 12;
const EOS_TAIL = 4;
const BST_GUARDRAIL = 540;
const BST_GUARDRAIL_MIN_DL = 80;

/** A share of a dungeon's spawns that counts as meeting a species there properly, not as a rare sight. */
export const PROPER_SHARE = 0.04;
/** A species met properly in this many dungeons is passed over while others fit (#7679). */
export const PROPER_DUNGEONS_MAX = 3;

const EXCLUDED_TAGS = new Set([
    'Legendary',
    'Restricted Legendary',
    'Sub-Legendary',
    'Mythical',
    'Ultra Beast',
    'Paradox',
]);

/**
 * Paradox Pokémon, all four of them forms of a legendary, that `@pkmn/dex`
 * 0.10.10 gives no tag at all. Gouging Fire and Raging Bolt reached Future
 * Temporal Tower's wild table that way (owner 2026-12-23, #7679); the other
 * two have no sprite yet, which is all that kept them out.
 */
const UNTAGGED_LEGENDARIES = new Set(['Gouging Fire', 'Raging Bolt', 'Iron Boulder', 'Iron Crown']);

/** Never wild by our own choice, on land or on a line: legendaries, mythicals, Ultra Beasts and Paradox Pokémon. */
export function isNeverWild(species: { readonly name: string; readonly tags?: readonly string[] }): boolean {
    return UNTAGGED_LEGENDARIES.has(species.name) || (species.tags ?? []).some(tag => EXCLUDED_TAGS.has(tag));
}

export interface SpeciesInfo {
    name: string;
    num: number;
    types: string[];
    bst: number;
    /** 'basic' | 'mid' | 'final' | 'single' */
    stage: string;
}

/** One row of the Explorers of Sky guide, on that game's own floor numbers. */
export interface EosSpawn {
    floors: readonly [number, number];
    species: string;
    level: number;
    weight: number;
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

export function buildSpeciesTable(): SpeciesInfo[] {
    const out: SpeciesInfo[] = [];
    for (const species of Dex.species.all()) {
        if (!species.exists) continue;
        if (species.num < 1 || species.num > MAX_SPRITE_ID) continue;
        if (!hasSprite(species.num)) continue; // sprite-less species would render as Substitute
        if (species.name !== species.baseSpecies) continue; // base formes only (sprites are by dex num)
        if (species.isNonstandard && species.isNonstandard !== 'Past') continue;
        if (isNeverWild(species)) continue;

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

/** Normalize a dungeon name for matching (strip spaces/punctuation, lowercase). */
export function normName(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The species at `PROPER_SHARE` or more of a table's spawns: weight over the total on each floor, averaged over the floors. */
export function properSpecies(table: readonly SpawnEntry[], floors: number): string[] {
    const sums = new Map<string, number>();
    for (let floor = 1; floor <= floors; floor++) {
        const live = table.filter(e => !e.floors || (floor >= e.floors[0] && floor <= e.floors[1]));
        const total = live.reduce((sum, e) => sum + e.weight, 0);
        for (const e of live) sums.set(e.species, (sums.get(e.species) ?? 0) + e.weight / total);
    }
    return [...sums].filter(([, sum]) => sum / floors >= PROPER_SHARE).map(([species]) => species);
}

// ─── generation ───

export interface GeneratedSpawnTables {
    readonly tables: Record<string, SpawnEntry[]>;
    readonly eosBlended: number;
    readonly rescued: number;
    /** Species no dungeon's types fit: they need a row by hand. */
    readonly orphans: readonly SpeciesInfo[];
    readonly warnings: readonly string[];
}

/** Every dungeon's table. `eosSpawns` is keyed by `normName` of the Explorers of Sky dungeon. */
export function generateSpawnTables(
    registry: readonly DungeonDef[],
    speciesTable: readonly SpeciesInfo[],
    eosSpawns: Readonly<Record<string, readonly EosSpawn[]>>,
): GeneratedSpawnTables {
    const tables: Record<string, SpawnEntry[]> = {};
    const assigned = new Set<string>();
    const warnings: string[] = [];

    // The Explorers of Sky cores first: they are fixed, so the species they
    // show properly count against the limit wherever the dungeon is.
    //
    // Unified format (doc 16): when a dungeon's name matches an Explorers of
    // Sky dungeon, its faithful per-floor bands are the CORE (A). The bands
    // are that game's floor numbers, mapped onto THIS dungeon's authored
    // length by proportion (`rescaleFloorBand`), so a dungeon shorter than its
    // namesake still reaches the deep species and a longer one is not left
    // with only the tail on its last floors.
    const cores = new Map<string, SpawnEntry[]>();
    const properIn = new Map<string, number>();
    const countProper = (table: readonly SpawnEntry[], floors: number): void => {
        for (const species of properSpecies(table, floors)) properIn.set(species, (properIn.get(species) ?? 0) + 1);
    };
    for (const dungeon of registry) {
        const eos = eosSpawns[normName(dungeon.displayName)];
        if (!eos?.length) continue;
        const eosFloors = Math.max(...eos.map(e => e.floors[1]));
        const core = eos.map(e => ({
            species: e.species,
            weight: e.weight,
            level: e.level,
            floors: rescaleFloorBand(e.floors, eosFloors, dungeon.floors),
        }));
        for (const entry of core) assigned.add(entry.species);
        cores.set(dungeon.id, core);
        countProper(core, dungeon.floors);
    }

    for (const dungeon of registry) {
        const dl = dungeonLevel(dungeon.index);
        const rng = mulberry32(hashString(dungeon.id));
        const shuffled = speciesTable
            .filter(info => eligibleForDungeon(info, dungeon, dl))
            .map(info => ({ info, sort: rng() }))
            .sort((a, b) => a.sort - b.sort)
            .map(c => c.info);

        // A core gets a small type-matched newer-gen TAIL (B) so gen 5+ mons
        // still appear: about 1% each, so the limit does not concern it.
        const core = cores.get(dungeon.id);
        if (core) {
            const coreNames = new Set(core.map(e => e.species));
            const tail = shuffled.filter(info => !coreNames.has(info.name)).slice(0, EOS_TAIL);
            for (const info of tail) assigned.add(info.name);
            tables[dungeon.id] = [...core, ...tail.map(info => ({ species: info.name, weight: 1 }))];
            continue;
        }

        // Species already met properly in enough dungeons go to the back of
        // the line: they are taken only when nothing else is left.
        const met = (info: SpeciesInfo): boolean => (properIn.get(info.name) ?? 0) >= PROPER_DUNGEONS_MAX;
        const pool = [...shuffled.filter(info => !met(info)), ...shuffled.filter(met)].slice(0, POOL_MAX);
        if (pool.length < POOL_MIN) {
            warnings.push(`${dungeon.id} (DL ${dl}, tags ${dungeon.themeTags.join('/')}) has only ${pool.length} candidates`);
        }

        // Weights: bulk of the pool common, then uncommon, last two rare
        tables[dungeon.id] = pool.map((info, i) => {
            const weight = i < pool.length - 4 ? 10 : i < pool.length - 2 ? 5 : 1;
            assigned.add(info.name);
            return { species: info.name, weight };
        });
        countProper(tables[dungeon.id], dungeon.floors);
    }

    // ─── coverage pass: every eligible species must land somewhere (§5) ───

    let rescued = 0;
    for (const info of speciesTable.filter(candidate => !assigned.has(candidate.name))) {
        // best dungeon: type match required, DL band fit preferred, and among
        // ties pick the smallest table so orphans spread instead of piling up
        let best: { dungeon: DungeonDef; score: number } | null = null;
        for (const dungeon of registry) {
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

    return {
        tables,
        eosBlended: cores.size,
        rescued,
        orphans: speciesTable.filter(info => !assigned.has(info.name)),
        warnings,
    };
}

const BASE_HEADER = `// AUTO-GENERATED by scripts/generate-spawn-tables.ts (doc 02 §5). Do not edit:
// regenerating overwrites this file. A hand edit is a row in dungeon-spawn-overrides.ts,
// and the game reads dungeon-spawn-tables.generated.ts, which has both.
import type { SpawnEntry } from '../../../shared/config/dungeon-registry';

export const BASE_SPAWN_TABLES: Readonly<Record<string, readonly SpawnEntry[]>> = {
`;

/** The text of `dungeon-spawn-tables.base.generated.ts`, one row to a line. */
export function renderBaseTables(tables: Readonly<Record<string, readonly SpawnEntry[]>>): string {
    const blocks = Object.entries(tables).map(([id, table]) =>
        `    ${JSON.stringify(id)}: [\n${table.map(entry => `        ${JSON.stringify(entry)},\n`).join('')}    ],\n`);
    return `${BASE_HEADER}${blocks.join('')}};\n`;
}
