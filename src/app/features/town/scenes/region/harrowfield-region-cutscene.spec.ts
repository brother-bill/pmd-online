import { describe, expect, it } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES } from '../hub-world/act4-square-cutscenes';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { HARROWFIELD_MAP } from './region-maps';
import { markFrom, type RegionStoryContext } from './region-story-staging';
import {
    APPLIN_CUE_KEY,
    HARROWFIELD_STORY_MARKS,
    harrowfieldAnimations,
    harrowfieldSpots,
    playHarrowfieldOnMap,
    type HarrowfieldAnchor,
} from './harrowfield-region-cutscene';

/**
 * A4-1a, Harrowfield, on its own map (R85; the file's `stage-audit` marker,
 * and the staging kit's, name this spec).
 *
 * - **Ground:** the real stage over the shipped map (`region-harrowfield.json`),
 *   from every arrival, with and without reduced motion.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const HARROWFIELD = regionCase(HARROWFIELD_MAP);
const anchorOf = (name: HarrowfieldAnchor): StagePoint => regionAnchor(HARROWFIELD, name);
const L = ACT4_SQUARE_LINES.harrowfield;
const ALL_KEYS = [...L.open, ...L.carrot, ...L.link, ...L.village].map(line => line.key);

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => HARROWFIELD.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('Harrowfield keeps to the village\'s ground', () => {
    it('arrives on the west road, clear of its walls (the spawn the reach flood starts from)', () => {
        expect(anchorOf('spawn')).toEqual(HARROWFIELD_MAP.descriptor.spawnDefault);
        // Throws when the arrival is inside a collider for the walker's 16 px feet box.
        expect(() => regionGrid(HARROWFIELD)).not.toThrow();
    });

    for (const still of [false, true]) {
        it(`${still ? 'reduced motion: ' : ''}every walk and every spot is clear, from every arrival`, async () => {
            const run = (parts: StageRunParts) => playHarrowfieldOnMap(groundContext(parts, still));
            expect(await regionSceneFaults(HARROWFIELD, run)).toEqual([]);
            const staged = await playOnRegion(HARROWFIELD, HARROWFIELD.arrivals[0], run);
            expect(staged.cast.map(actor => actor.species)).toEqual(
                expect.arrayContaining([HERO.species, PARTNER.species, ACT4_SQUARE_CAST.miltank.species, ACT4_SQUARE_CAST.skwovet.species, ACT4_SQUARE_CAST.applin.species]),
            );
            const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
            if (still) expect(walked).toEqual([]);
            else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
        });
    }

    it('marks the pair on ground the player can reach from the road in', () => {
        const grid = regionGrid(HARROWFIELD);
        const M = HARROWFIELD_STORY_MARKS;
        const spawn = anchorOf('spawn');
        const stone = anchorOf('stone');
        const marks = {
            'enter hero': markFrom(spawn, M.enter.hero),
            'enter partner': markFrom(spawn, M.enter.partner),
            'stone hero': markFrom(stone, M.stone.hero),
            'stone partner': markFrom(stone, M.stone.partner),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands the townsfolk where the map stands them between scenes', () => {
        expect(harrowfieldSpots(anchorOf)).toEqual({ miltank: anchorOf('miltank'), skwovet: anchorOf('skwovet'), applin: anchorOf('applin') });
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) =>
    regionStoryStaging({ anchor: name => HARROWFIELD.anchors.get(name) ?? null, ...opts });

describe('A4-1a, Harrowfield, on the map', () => {
    it('says every line, in order, by day, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playHarrowfieldOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(ALL_KEYS);
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(harrowfieldAnimations(run.raw.script));
        // A harvest day: no grade.
        expect(run.grade).toEqual([]);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('walks the pair in by the west road to the stone before the first line, the walker hidden behind them', async () => {
        const run = staging();
        await playHarrowfieldOnMap(run.ctx);
        const spawn = anchorOf('spawn');
        const stone = anchorOf('stone');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(spawn, HARROWFIELD_STORY_MARKS.enter.hero));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(stone, HARROWFIELD_STORY_MARKS.stone.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(stone, HARROWFIELD_STORY_MARKS.stone.partner));
        expect(run.at(`walk:${PARTNER.species}`)).toBeLessThan(run.at(`say:${L.open[0].key}`));
        expect(run.at('player:hidden')).toBeGreaterThan(run.at(`spawn:${HERO.species}`));
    });

    it('stands Miltank, Skwovet and Applin on their own spots, as posts', async () => {
        const run = staging();
        await playHarrowfieldOnMap(run.ctx);
        for (const member of [ACT4_SQUARE_CAST.miltank, ACT4_SQUARE_CAST.skwovet, ACT4_SQUARE_CAST.applin]) {
            const [, at, opts] = run.stage.spawn.mock.calls.find(([species]) => species === member.species)!;
            expect(at).toEqual(anchorOf(member.species.toLowerCase() as HarrowfieldAnchor));
            expect((opts as { footing: string }).footing).toBe('post');
        }
    });

    it('turns Miltank to the pair for the carrot, and the carrot goes in the bag as a sparkle off the stone to the Partner', async () => {
        const run = staging();
        await playHarrowfieldOnMap(run.ctx);
        const stone = anchorOf('stone');
        expect(run.at(`turn:${ACT4_SQUARE_CAST.miltank.species}`)).toBeLessThan(run.at(`say:${L.carrot[0].key}`));
        const offStone = run.at(`sparkle:${stone.x},${stone.y}`);
        const toPartner = run.at(`sparkle:${PARTNER.species}`);
        expect(offStone).toBeGreaterThan(run.at(`say:${L.carrot.at(-2)!.key}`));
        expect(toPartner).toBeGreaterThan(offStone);
        expect(toPartner).toBeLessThan(run.at(`say:${L.carrot.at(-1)!.key}`));
    });

    it('takes in Applin on the apple by the fence, and Applin answers with a "…"', async () => {
        const run = staging();
        await playHarrowfieldOnMap(run.ctx);
        const cue = run.at(`say:${APPLIN_CUE_KEY}`);
        const lastSkwovet = run.at(`say:${L.village[1].key}`);
        expect(run.events.slice(lastSkwovet, cue)).toContain('pan');
        const ellipsis = run.at(`emote:${ACT4_SQUARE_CAST.applin.species}:…`);
        expect(ellipsis).toBeGreaterThan(run.at(`say:${L.village.at(-3)!.key}`));
        expect(ellipsis).toBeLessThan(run.at(`say:${L.village.at(-2)!.key}`));
    });

    it('under reduced motion, places the pair at the stone and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playHarrowfieldOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.said).toEqual(ALL_KEYS);
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [ACT4_SQUARE_CAST.applin.species, ACT4_SQUARE_CAST.miltank.species] });
        await expect(playHarrowfieldOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(ALL_KEYS);
    });

    it('strikes the set in `finally` when a beat throws, and stands the walker where the hero stood', async () => {
        const run = staging({ failOn: L.village[0].key });
        await expect(playHarrowfieldOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'down');
    });
});
