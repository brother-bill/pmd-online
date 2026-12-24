/**
 * The one data set behind the static dungeon and Pokémon pages (#5123):
 * `pages/dungeons/` and `pages/pokemon/` are two views of it, so both read
 * it from here and can never disagree about who lives where.
 *
 * Everything is read from the game's own modules, never copied:
 *
 *   - the dungeons, their floors, level, rank and weather from
 *     `DUNGEON_REGISTRY` and its helpers (`recommendedLevel`, `rankBand`,
 *     `weatherPoolFor`), the names through `dungeonName` over en.json;
 *   - who spawns where from `DUNGEON_SPAWN_TABLES`, read the way
 *     `DungeonRunService.buildEnemyPool` reads it (a band is the dungeon's
 *     own regular floors, and an entry with no band is on every one);
 *   - a species' dex number, types, base stat total and evolution stage from
 *     `getPMDSpecies` (the engine's adapter over `pmdGenerations`);
 *   - the recruit rules from `recruitment.ts` over `PMD_RECRUIT_DATA`, called
 *     with exactly the arguments `TurnEngine.tryWildRecruit` passes, and the
 *     boss revisit chance from `bossRecruitChance`;
 *   - the portrait from `data/species-portraits.json`
 *     (`pnpm run generate:site-portraits`) on the production CDN.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import { environment } from '../../../../src/environments/environment.prod.ts';
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { PMD_RECRUIT_DATA } from '../../../../src/app/features/dungeon/lib/progression/pmd-recruit-data.generated.ts';
import {
    bossRecruitChance,
    recruitBase,
    recruitLevelBand,
    wildRecruitChance,
    type PMDRecruitData,
} from '../../../../src/app/features/dungeon/lib/progression/recruitment.ts';
import { PARTNER_CANDIDATES } from '../../../../src/app/features/story/config/partner-registry.ts';
import {
    DUNGEON_REGISTRY,
    dungeonName,
    rankBand,
    recommendedLevel,
    weatherPoolFor,
    type BossDef,
    type DungeonDef,
} from '../../../../src/app/shared/config/dungeon-registry.ts';
import { getPMDSpecies } from '../../../../src/app/shared/lib/pokemon-data/pmd-species-adapter.ts';
import { MAX_LEVEL } from '../../../../src/app/shared/types/pokemon.ts';
import { LIMITS } from '../../core/check.ts';

/** The dungeon hub's path; each dungeon is `/wiki/dungeons/<id>/`. */
export const DUNGEONS_PATH = '/wiki/dungeons/';
/** The Pokémon hub's path; each species is `/wiki/pokemon/<slug>/`. */
export const POKEMON_PATH = '/wiki/pokemon/';
/** Where both hubs sit (`pages/contents/`). */
export const WIKI_CONTENTS_PATH = '/wiki/contents/';

/** The site name as the page titles end in it. */
export const WIKI_TITLE_SUFFIX = ' | PMD Online Wiki';

/** A SpriteCollab portrait's own size, in px. */
export const PORTRAIT_SOURCE_PX = 40;
/** The size a page draws it at: twice its own, pixelated by site.css. */
export const PORTRAIT_PX = PORTRAIT_SOURCE_PX * 2;

// ─── English text ───

type Pack = { readonly [key: string]: string | Pack };

const EN_PACK = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../../public/i18n/en.json', import.meta.url)), 'utf8'),
) as Pack;

/** en.json's row for a dotted key, or the key itself (what `TranslateService.instant` says for a miss). */
export function enText(key: string): string {
    let node: string | Pack | undefined = EN_PACK;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || !Object.hasOwn(node, part)) return key;
        node = node[part];
    }
    return typeof node === 'string' ? node : key;
}

// ─── Floors ───

/** An inclusive range of regular floors, 1-based. */
export type FloorBand = readonly [number, number];

/** `B3F`, as the game names a floor. */
export function floorName(floor: number): string {
    return `B${floor}F`;
}

/** `B1F–B3F`, or `B2F` for a one-floor band. */
export function bandName([from, to]: FloorBand): string {
    return from === to ? floorName(from) : `${floorName(from)}–${floorName(to)}`;
}

/** The bands sorted and merged where they overlap or touch. */
export function mergeBands(bands: readonly FloorBand[]): FloorBand[] {
    const sorted = [...bands].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out: [number, number][] = [];
    for (const [from, to] of sorted) {
        const last = out.at(-1);
        if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
        else out.push([from, to]);
    }
    return out;
}

// ─── Slugs ───

/** A species' path segment: `Mr. Mime` → `mr-mime`, `Farfetch’d` → `farfetchd`, `Flabébé` → `flabebe`. */
export function speciesSlug(species: string): string {
    return species
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/['’.]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

export function speciesPath(species: string): string {
    return `${POKEMON_PATH}${speciesSlug(species)}/`;
}

export function dungeonPath(id: string): string {
    return `${DUNGEONS_PATH}${id}/`;
}

// ─── Dungeons ───

/** A species in one dungeon: the floors it spawns on. */
export interface DungeonSpawn {
    species: string;
    bands: FloorBand[];
}

export interface DungeonFacts {
    def: DungeonDef;
    /** English, through `dungeonName` over en.json. */
    name: string;
    path: string;
    /** Regular floors before the boss floor. */
    floors: number;
    /** The boss floor's number (`floors + 1`). */
    bossFloor: number;
    recommendedLevel: number;
    rank: string;
    /** English weather names (`dungeon.hud.weather.*`), in the pool's order; empty for clear skies. */
    weather: string[];
    boss: BossDef;
    /** Every species of the spawn table, by the floor it first appears on, then table order. */
    spawns: DungeonSpawn[];
    previous: DungeonFacts | null;
    next: DungeonFacts | null;
}

function spawnsOf(def: DungeonDef): DungeonSpawn[] {
    const bySpecies = new Map<string, FloorBand[]>();
    for (const entry of DUNGEON_SPAWN_TABLES[def.id] ?? []) {
        if (entry.weight <= 0) continue;
        const band: FloorBand = entry.floors ?? [1, def.floors];
        const list = bySpecies.get(entry.species) ?? [];
        list.push(band);
        bySpecies.set(entry.species, list);
    }
    const spawns = [...bySpecies].map(([species, bands]) => ({ species, bands: mergeBands(bands) }));
    // A stable sort: species that start on the same floor keep the table's order.
    return spawns.sort((a, b) => a.bands[0][0] - b.bands[0][0]);
}

function buildDungeons(): DungeonFacts[] {
    const list: DungeonFacts[] = [...DUNGEON_REGISTRY]
        .sort((a, b) => a.index - b.index)
        .map(def => ({
            def,
            name: dungeonName(enText, def),
            path: dungeonPath(def.id),
            floors: def.floors,
            bossFloor: def.floors + 1,
            recommendedLevel: recommendedLevel(def.index),
            rank: rankBand(def.index),
            weather: weatherPoolFor(def).map(weather => enText(`dungeon.hud.weather.${weather}`)),
            boss: def.boss,
            spawns: spawnsOf(def),
            previous: null,
            next: null,
        }));
    list.forEach((dungeon, i) => {
        dungeon.previous = list[i - 1] ?? null;
        dungeon.next = list[i + 1] ?? null;
    });
    return list;
}

// ─── Recruiting ───

/** A range of leader levels that share one level bonus (`recruitLevelBand`). */
export interface LevelBand {
    from: number;
    to: number;
    /** The wild recruit chance at this band with no other bonus, 0..1. */
    chance: number;
}

export interface WildRecruit {
    /** Where the base rate comes from: the Explorers of Sky table, or the engine's estimate for a species it lacks. */
    source: 'table' | 'estimate';
    /** `recruitBase`'s answer, what the engine rolls against. */
    data: PMDRecruitData;
    /** The base stat total the estimate reads. */
    bst: number;
    /** True when the species evolves from another (the estimate takes 10% off). */
    evolved: boolean;
    /** The chance at each leader-level band, no other bonus; one band when the rate cannot be raised. */
    levels: LevelBand[];
}

export interface BossRecruit {
    dungeon: DungeonFacts;
    /** False for a group fight (`boss.count` above 1): no revisit roll, `maybeRecruitBoss` offers only its shiny members. */
    recruitable: boolean;
}

/** The leader levels where `recruitLevelBand` changes, as ranges up to `MAX_LEVEL`. */
export function leaderLevelBands(): { from: number; to: number }[] {
    const bands: { from: number; to: number }[] = [];
    for (let level = 1; level <= MAX_LEVEL; level++) {
        const last = bands.at(-1);
        if (last && recruitLevelBand(level) === recruitLevelBand(last.from)) last.to = level;
        else bands.push({ from: level, to: level });
    }
    return bands;
}

/** The boss revisit chance with no bonus, and its cap (`bossRecruitChance`). */
export const BOSS_RECRUIT = Object.freeze({
    base: bossRecruitChance(),
    cap: bossRecruitChance({ rankBonus: 1 }),
});

function wildRecruitFor(species: string): WildRecruit {
    const info = getPMDSpecies(species);
    // TurnEngine.tryWildRecruit's own arguments: id, base stat total (300
    // for a species the dex lacks), and whether it evolves from something.
    const id = info?.id ?? '';
    const bst = info ? Object.values(info.baseStats).reduce((sum, value) => sum + value, 0) : 300;
    const opts = { hasPrevo: info?.hasPrevo ?? false };
    const data = recruitBase(id, bst, PMD_RECRUIT_DATA, opts);
    const fixedRate = data.fixed || !data.boostable;
    const bands = fixedRate ? [{ from: 1, to: MAX_LEVEL }] : leaderLevelBands();
    return {
        source: Object.hasOwn(PMD_RECRUIT_DATA, id) ? 'table' : 'estimate',
        data,
        bst,
        evolved: opts.hasPrevo,
        levels: bands.map(band => ({ ...band, chance: wildRecruitChance(id, bst, band.from, PMD_RECRUIT_DATA, opts) })),
    };
}

// ─── Species ───

export interface SpeciesFacts {
    /** As the sources spell it (`Mr. Mime`, `Squawkabilly-Blue`). */
    name: string;
    path: string;
    dexNo: number;
    types: string[];
    /** `portraits/<dex>/…png` under the CDN, or null for none (the page says so in words). */
    portrait: string | null;
    /** Every dungeon it spawns in, in quest order, with its floors there. */
    foundIn: { dungeon: DungeonFacts; bands: FloorBand[] }[];
    /** Every dungeon it is the boss of. */
    bossOf: BossRecruit[];
    /** One of the partners offered after the personality quiz (`PARTNER_CANDIDATES`). */
    partner: boolean;
    /** How a wild one joins; null when no spawn table has it. */
    wild: WildRecruit | null;
}

const PORTRAITS = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../data/species-portraits.json', import.meta.url)), 'utf8'),
) as Record<string, string | null>;

/** The snapshot's row: a relative path, or null when the snapshot has none (or no row at all). */
export function portraitRow(species: string): string | null {
    const row = Object.hasOwn(PORTRAITS, species) ? PORTRAITS[species] : null;
    return typeof row === 'string' ? row : null;
}

/** A portrait path on the production CDN. */
export function portraitUrl(row: string): string {
    return `${environment.assetBaseUrl}/${row}`;
}

function buildSpecies(dungeons: readonly DungeonFacts[]): SpeciesFacts[] {
    const names = new Set<string>();
    for (const dungeon of dungeons) for (const spawn of dungeon.spawns) names.add(spawn.species);
    for (const dungeon of dungeons) names.add(dungeon.boss.species);
    for (const partner of PARTNER_CANDIDATES) names.add(partner);

    const partners = new Set(PARTNER_CANDIDATES);
    const list: SpeciesFacts[] = [];
    for (const name of names) {
        const info = getPMDSpecies(name);
        const foundIn = dungeons.flatMap(dungeon =>
            dungeon.spawns.filter(spawn => spawn.species === name).map(spawn => ({ dungeon, bands: spawn.bands })),
        );
        list.push({
            name,
            path: speciesPath(name),
            dexNo: info?.num ?? 0,
            types: info ? [...info.types] : [],
            portrait: portraitRow(name),
            foundIn,
            bossOf: dungeons
                .filter(dungeon => dungeon.boss.species === name)
                .map(dungeon => ({ dungeon, recruitable: (dungeon.boss.count ?? 1) <= 1 })),
            partner: partners.has(name),
            wild: foundIn.length > 0 ? wildRecruitFor(name) : null,
        });
    }
    return list.sort((a, b) => a.dexNo - b.dexNo || a.name.localeCompare(b.name));
}

export interface WikiData {
    /** Every registry dungeon, in quest order. */
    dungeons: DungeonFacts[];
    /** Every species a page is written for, by dex number then name. */
    species: SpeciesFacts[];
    dungeonById: ReadonlyMap<string, DungeonFacts>;
    speciesByName: ReadonlyMap<string, SpeciesFacts>;
}

let cached: WikiData | null = null;

/** The data set, built once per process. */
export function wikiData(): WikiData {
    if (cached) return cached;
    const dungeons = buildDungeons();
    const species = buildSpecies(dungeons);
    cached = {
        dungeons,
        species,
        dungeonById: new Map(dungeons.map(dungeon => [dungeon.def.id, dungeon])),
        speciesByName: new Map(species.map(entry => [entry.name, entry])),
    };
    return cached;
}

// ─── Words ───

/** `8.2%`, `−10%`, `0.5%`: one decimal at most, a real minus sign. */
export function percent(fraction: number): string {
    const tenths = Math.round(fraction * 1000);
    if (tenths === 0) return '0%';
    const text = (Math.abs(tenths) / 10).toFixed(1).replace(/\.0$/, '');
    return `${tenths < 0 ? '−' : ''}${text}%`;
}

/** `a`, `a and b`, `a, b and c`. */
export function listWords(words: readonly string[]): string {
    if (words.length <= 1) return words.join('');
    return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** `Bidoof`, or `Bidoof ×2` for a group fight. */
export function bossLabel(boss: BossDef): string {
    return (boss.count ?? 1) > 1 ? `${boss.species} ×${boss.count}` : boss.species;
}

/**
 * The first candidate whose length the check accepts (`LIMITS.description`),
 * richest first, so a long name drops a fact rather than failing the build.
 */
/** The first candidate within the check's title range: the longest phrasing that fits, then shorter ones. */
export function fitTitle(candidates: readonly string[]): string {
    const { min, max } = LIMITS.title;
    const fit = candidates.find(text => text.length >= min && text.length <= max);
    if (!fit) throw new Error(`no title fits ${min}-${max} characters: ${JSON.stringify(candidates)}`);
    return fit;
}

export function fitDescription(candidates: readonly string[]): string {
    const { min, max } = LIMITS.description;
    const fit = candidates.find(text => text.length >= min && text.length <= max);
    if (!fit) throw new Error(`no description fits ${min}-${max} characters: ${JSON.stringify(candidates)}`);
    return fit;
}
