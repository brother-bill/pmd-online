import { describe, expect, it } from 'vitest';

import { DOJO_TILESET, dojoDungeonDef } from '../../../shared/config/dojo/dojo.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { RASCAL_CHASE_ID, STORY_RUNS } from './story-runs.config';
import { tutorialDungeonDef } from './tutorial.config';

/**
 * Every run outside the registry wears a tileset that is on the CDN, or
 * names one that is (2026-11-10: the Back Lanes' own atlas is not uploaded
 * and the run did not load). The registry's 104 tilesets are the ones the
 * CDN is known to carry (all 200 that day), so they are the yardstick: a
 * new story run with art of its own ships with a registry `fallbackTileset`
 * until the upload lands. The scene half, that the stand-in is what the
 * first floor is built on, is `story-run-tileset.spec.ts`.
 */
const SHIPPED = new Set(DUNGEON_REGISTRY.map(def => def.tileset));

describe('story and special runs wear a tileset the CDN carries', () => {
    it.each(Object.entries(STORY_RUNS))('%s: its own tileset is shipped, or its stand-in is', (_id, run) => {
        if (SHIPPED.has(run.def.tileset)) return;
        expect(run.fallbackTileset, `${run.def.tileset} is not a shipped tileset`).toBeDefined();
        expect(SHIPPED.has(run.fallbackTileset!)).toBe(true);
    });

    it('the Back Lanes stand in with Concealed Ruins until their own atlas is uploaded', () => {
        expect(STORY_RUNS[RASCAL_CHASE_ID].def.tileset).toBe('BackLanes');
        expect(STORY_RUNS[RASCAL_CHASE_ID].fallbackTileset).toBe('ConcealedRuins');
    });

    // The Pit, raids and story descents are registry defs by construction
    // (`pitSegmentDef`, `raidDungeonDef`, `storyDescentDungeon`); the
    // colosseum paints its arena and loads no tileset.
    it('the dojo and the tutorial wear registry tilesets', () => {
        expect(SHIPPED.has(DOJO_TILESET)).toBe(true);
        expect(SHIPPED.has(dojoDungeonDef().tileset)).toBe(true);
        expect(SHIPPED.has(tutorialDungeonDef().tileset)).toBe(true);
    });
});
