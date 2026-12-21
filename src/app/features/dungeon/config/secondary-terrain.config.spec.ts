import { describe, expect, it } from 'vitest';
import { DUNGEON_REGISTRY, getDungeonById, tilesetForFloor } from '../../../shared/config/dungeon-registry';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import type { SecondaryTerrainKind } from '../lib/turn-system/terrain-traversal';
import { STORY_RUNS } from '../../story/config/story-runs.config';
import {
    CHASM_TILESETS,
    DEFAULT_SECONDARY_TERRAIN,
    LAVA_TILESETS,
    STILL_SECONDARY_TILESETS,
    secondaryTerrainFor,
} from './secondary-terrain.config';

/**
 * The tileset decides what a secondary tile is (Discord 2026-12-12: "a lot
 * of tiles that should be water are considered chasms"). The audit that
 * read every tileset's art is `docs/audit/probe-secondary-terrain-art.mjs`;
 * this pins its verdicts for the registry, so a row that changes what its
 * pools are changes here too.
 */

/** Every tileset a registry dungeon wears, its deeper sections included. */
function tilesetsOf(def: DungeonDef): string[] {
    return [def.tileset, ...(def.tilesetSections ?? []).map(section => section.tileset)];
}

function dungeon(id: string): DungeonDef {
    const def = getDungeonById(id);
    if (!def) throw new Error(`no registry dungeon ${id}`);
    return def;
}

/**
 * The 19 dungeons whose pools changed kind on 2026-12-19, when the rule
 * moved from theme tags to tilesets, with the kind each plays as now.
 */
const CHANGED: Readonly<Record<string, SecondaryTerrainKind>> = {
    // Drawn as water; the sky or space tag had made them chasms.
    'pitfall-valley': 'water',
    'northern-range': 'water',
    'meteor-cave': 'water',
    'temporal-tower': 'water',
    'sky-peak-summit': 'water',
    'hidden-land': 'water',
    'sky-peak-pass': 'water',
    'wyvern-hill': 'water',
    'sky-peak-7th-pass': 'water',
    'spacial-cliffs': 'water',
    'solar-cave': 'water',
    'moonlit-courtyard': 'water',
    'hidden-highland': 'water',
    'future-temporal-tower': 'water',
    // Drawn as water (a hot spring, a teal pool); the fire tag had made them lava.
    'steam-cave': 'water',
    'golden-chamber': 'water',
    // Drawn as a black void; no tag made them anything but water.
    'chasm-cave': 'chasm',
    'chasm-cave-depths': 'chasm',
    'mystery-jungle-depths': 'chasm',
};

describe('secondaryTerrainFor', () => {
    it('reads the tileset: the lava and void tables, and water for every other one', () => {
        expect(secondaryTerrainFor('MtBlaze')).toBe('lava');
        expect(secondaryTerrainFor('SkyTower')).toBe('chasm');
        expect(secondaryTerrainFor('ChasmCave1')).toBe('chasm');
        expect(secondaryTerrainFor('MoonlitCourtyard')).toBe('water');
        expect(secondaryTerrainFor('TinyWoods')).toBe('water');
    });

    it('a floor with no tileset (a debug floor, no run) is the PMD default, water', () => {
        expect(DEFAULT_SECONDARY_TERRAIN).toBe('water');
        expect(secondaryTerrainFor(null)).toBe('water');
        expect(secondaryTerrainFor(undefined)).toBe('water');
        expect(secondaryTerrainFor('')).toBe('water');
    });

    it('the 19 dungeons the audit changed play as their art, on every floor', () => {
        for (const [id, kind] of Object.entries(CHANGED)) {
            const def = dungeon(id);
            for (const tileset of tilesetsOf(def)) {
                expect(secondaryTerrainFor(tileset), `${id} on ${tileset}`).toBe(kind);
            }
        }
    });

    it('the rows that kept their kind: every volcano is lava, and the true drops are chasms', () => {
        for (const id of ['mt-blaze', 'deep-dark-crater', 'magma-cavern', 'magma-cavern-pit', 'dark-crater']) {
            expect(secondaryTerrainFor(dungeon(id).tileset), id).toBe('lava');
        }
        for (const id of ['sky-tower', 'spacial-rift', 'the-nightmare']) {
            for (const tileset of tilesetsOf(dungeon(id))) {
                expect(secondaryTerrainFor(tileset), `${id} on ${tileset}`).toBe('chasm');
            }
        }
    });

    it('a deeper section reads its own tileset, so a dungeon keeps one kind across its split', () => {
        const temporal = dungeon('temporal-tower');
        expect(tilesetForFloor(temporal, 1)).toBe('TemporalTower');
        expect(tilesetForFloor(temporal, temporal.floors)).toBe('TemporalSpire');
        expect(secondaryTerrainFor(tilesetForFloor(temporal, temporal.floors))).toBe('water');
    });

    it('the story runs read their own tilesets the same way', () => {
        const kinds = Object.values(STORY_RUNS).map(run => [run.def.tileset, secondaryTerrainFor(run.def.tileset)]);
        expect(kinds).toContainEqual(['SkyTower', 'chasm']);
        expect(kinds).toContainEqual(['BackLanes', 'water']);
    });

    it('every table row is a tileset a registry dungeon wears (no typo goes quietly to water)', () => {
        const worn = new Set(DUNGEON_REGISTRY.flatMap(tilesetsOf));
        for (const tileset of [...CHASM_TILESETS, ...LAVA_TILESETS, ...STILL_SECONDARY_TILESETS]) {
            expect(worn.has(tileset), tileset).toBe(true);
        }
        expect([...LAVA_TILESETS].filter(t => CHASM_TILESETS.has(t))).toEqual([]);
    });

    it('how many registry dungeons play each kind (19 moved on 2026-12-19)', () => {
        const count = { water: 0, lava: 0, chasm: 0 };
        for (const def of DUNGEON_REGISTRY) count[secondaryTerrainFor(def.tileset)]++;
        expect(count).toEqual({ water: DUNGEON_REGISTRY.length - 11, lava: 5, chasm: 6 });
    });
});
