import { describe, expect, it } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { ACT3_NORTH_CAST, ACT3_NORTH_LINES } from '../hub-world/act3-north-cutscenes';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { OBSERVATORY_MAP } from './region-maps';
import { markFrom, type RegionStoryContext } from './region-story-staging';
import {
    OBSERVATORY_STORY_MARKS,
    charizardGoesMapAnimations,
    observatoryMapAnimations,
    observatorySpots,
    playCharizardGoesOnMap,
    playObservatoryOnMap,
    type ObservatoryAnchor,
} from './observatory-region-cutscenes';

/**
 * A3-7a, the Observatory, and A3-7c, Charizard goes, on the Observatory's
 * own map (R85; the file's `stage-audit` marker, and the staging kit's, name
 * this spec).
 *
 * - **Ground:** the real stage over the shipped map
 *   (`region-observatory.json`), from every arrival, with and without
 *   reduced motion; and the camp reachable from the road in at all.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const OBSERVATORY = regionCase(OBSERVATORY_MAP);
const anchorOf = (name: ObservatoryAnchor): StagePoint => regionAnchor(OBSERVATORY, name);
const C = ACT3_NORTH_CAST;
const A = ACT3_NORTH_LINES.observatory;
const G = ACT3_NORTH_LINES.charizardGoes;
const OBSERVATORY_KEYS = [...A.open, ...A.talk, ...A.doors].map(line => line.key);
const goesKeys = (dragon: 'reshiram' | 'zekrom') => [...G.open, ...G.talk, ...G[dragon], ...G.last, ...G.gone, ...G.stay].map(line => line.key);
const TEAM = [C.alakazam.species, C.tyranitar.species, C.charizard.species, C.cubchoo.species, 'Deino'];

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => OBSERVATORY.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('the Observatory keeps to the camp\'s ground', () => {
    it('arrives on the west path, clear of its walls, and the camp is reachable from there', () => {
        expect(anchorOf('spawn')).toEqual(OBSERVATORY_MAP.descriptor.spawnDefault);
        const grid = regionGrid(OBSERVATORY);
        // 2026-12-13: the fence's colliders reached past the drawn fence and
        // left a chute one walker wide between it and the tent, so nobody got
        // past the west path's pocket. The camp's own points are all reachable now.
        const camp = (['telescope', 'campfire', 'maps', 'pier', 'stair'] as const).filter(name => !onGround(grid, anchorOf(name as ObservatoryAnchor)));
        expect(camp).toEqual([]);
    });

    const plays = {
        'A3-7a': (ctx: RegionStoryContext) => playObservatoryOnMap(ctx),
        'A3-7c': (ctx: RegionStoryContext) => playCharizardGoesOnMap(ctx, { dragon: 'reshiram' }),
    };
    for (const [name, play] of Object.entries(plays)) {
        for (const still of [false, true]) {
            it(`${name}: ${still ? 'reduced motion: ' : ''}every walk and every spot is clear, from every arrival`, async () => {
                const run = (parts: StageRunParts) => play(groundContext(parts, still));
                expect(await regionSceneFaults(OBSERVATORY, run)).toEqual([]);
                const staged = await playOnRegion(OBSERVATORY, OBSERVATORY.arrivals[0], run);
                expect(staged.cast.map(actor => actor.species)).toEqual(expect.arrayContaining([HERO.species, PARTNER.species, ...TEAM]));
                const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
                if (still) expect(walked).toEqual([]);
                else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
            });
        }
    }

    it('marks the pair on ground the player can reach from the road in', () => {
        const grid = regionGrid(OBSERVATORY);
        const M = OBSERVATORY_STORY_MARKS;
        const spawn = anchorOf('spawn');
        const campfire = anchorOf('campfire');
        const marks = {
            'enter hero': markFrom(spawn, M.enter.hero),
            'enter partner': markFrom(spawn, M.enter.partner),
            'fire hero': markFrom(campfire, M.fire.hero),
            'fire partner': markFrom(campfire, M.fire.partner),
            'away hero': markFrom(campfire, M.away.hero),
            'away partner': markFrom(campfire, M.away.partner),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands Cubchoo and Deino where the map stands them between scenes, and the team round the fire', () => {
        const spots = observatorySpots(anchorOf);
        expect(spots.cubchoo).toEqual({ x: anchorOf('maps').x + 22, y: anchorOf('maps').y + 4 });
        expect(spots.deino).toEqual(anchorOf('campfire'));
        expect(spots.alakazam).toEqual(markFrom(anchorOf('telescope'), OBSERVATORY_STORY_MARKS.alakazam));
        expect(spots.charizard).toEqual(markFrom(anchorOf('campfire'), OBSERVATORY_STORY_MARKS.charizard));
        // Charizard across the fire from Alakazam.
        expect(spots.charizard!.x).toBeGreaterThan(spots.alakazam!.x);
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) =>
    regionStoryStaging({ anchor: name => OBSERVATORY.anchors.get(name) ?? null, ...opts });

describe('A3-7a, the Observatory, on the map', () => {
    it('says every line, in order, by day, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playObservatoryOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(OBSERVATORY_KEYS);
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(observatoryMapAnimations(run.raw.script));
        expect(run.grade).toEqual([]);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('walks the pair in by the west path to the fire before the first line', async () => {
        const run = staging();
        await playObservatoryOnMap(run.ctx);
        const campfire = anchorOf('campfire');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(anchorOf('spawn'), OBSERVATORY_STORY_MARKS.enter.hero));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(campfire, OBSERVATORY_STORY_MARKS.fire.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(campfire, OBSERVATORY_STORY_MARKS.fire.partner));
        expect(run.at(`walk:${PARTNER.species}`)).toBeLessThan(run.at(`say:${A.open[0].key}`));
        expect(run.at('player:hidden')).toBeGreaterThan(run.at(`spawn:${HERO.species}`));
    });

    it('fumes on every "not you", turns Tyranitar to him on "…Boss." and Cubchoo to the pair for the last word', async () => {
        const run = staging();
        await playObservatoryOnMap(run.ctx);
        const fumes = run.events.filter(event => event === `emote:${C.charizard.species}:💢`);
        expect(fumes).toHaveLength(4);
        const boss = 'story.act3.observatory.8';
        expect(run.at(`turn:${C.tyranitar.species}`)).toBeLessThan(run.at(`say:${boss}`));
        expect(run.at(`emote:${C.tyranitar.species}:…`)).toBeLessThan(run.at(`say:${boss}`));
        expect(run.at(`turn:${C.tyranitar.species}`)).toBeGreaterThan(run.at('say:story.act3.observatory.7'));
        expect(run.at(`emote:${C.cubchoo.species}:…`)).toBeGreaterThan(run.at('say:story.act3.observatory.11'));
        expect(run.at(`emote:${C.cubchoo.species}:…`)).toBeLessThan(run.at('say:story.act3.observatory.12'));
    });

    it('under reduced motion, places the pair and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playObservatoryOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.said).toEqual(OBSERVATORY_KEYS);
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.charizard.species, C.tyranitar.species, C.cubchoo.species] });
        await expect(playObservatoryOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(OBSERVATORY_KEYS);
    });

    it('strikes the set in `finally` when a beat throws, and stands the walker where the hero stood', async () => {
        const run = staging({ failOn: A.talk[3].key });
        await expect(playObservatoryOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'up');
    });
});

describe('A3-7c, Charizard goes, on the map', () => {
    it.each(['reshiram', 'zekrom'] as const)('says every line in order with the %s line, at dawn, and ends on the fade', async dragon => {
        const run = staging();
        await expect(playCharizardGoesOnMap(run.ctx, { dragon })).resolves.toBe(true);
        expect(run.said).toEqual(goesKeys(dragon));
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(charizardGoesMapAnimations(run.raw.script));
        // The dawn grade, struck with the set.
        expect(run.grade.length).toBeGreaterThan(0);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.events.at(-3)).toBe('fade-out');
    });

    it('finds the pair at the fire already, and Charizard flies off the top on "gone", over everything', async () => {
        const run = staging();
        await playCharizardGoesOnMap(run.ctx, { dragon: 'reshiram' });
        const campfire = anchorOf('campfire');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(campfire, OBSERVATORY_STORY_MARKS.fire.hero));
        const [, , charizardOpts] = run.stage.spawn.mock.calls.find(([species]) => species === C.charizard.species)!;
        expect((charizardOpts as { footing: string }).footing).toBe('air');
        const flight = run.at(`walk:${C.charizard.species}`);
        expect(flight).toBeGreaterThan(run.at(`say:${G.last.at(-1)!.key}`));
        const charizard = run.find(C.charizard.species)!;
        const from = observatorySpots(anchorOf).charizard!;
        expect(charizard.position).toEqual(markFrom(from, OBSERVATORY_STORY_MARKS.exit));
        expect(charizard.position.y).toBeLessThan(0);
        expect(charizard.alpha).toBe(0);
    });

    it('walks the pair away west on the last line, as it says', async () => {
        const run = staging();
        await playCharizardGoesOnMap(run.ctx, { dragon: 'zekrom' });
        const campfire = anchorOf('campfire');
        const lastLine = run.at(`say:${G.stay.at(-1)!.key}`);
        expect(run.events.lastIndexOf(`walk:${HERO.species}`)).toBeGreaterThan(run.at(`say:${G.stay[0].key}`));
        expect(run.events.lastIndexOf(`walk:${HERO.species}`)).toBeLessThan(lastLine);
        expect(run.find(HERO.species)!.position).toEqual(markFrom(campfire, OBSERVATORY_STORY_MARKS.away.hero));
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'left');
    });

    it('under reduced motion, nobody walks or flies: Charizard is simply gone on "gone"', async () => {
        const run = staging({ still: true });
        await expect(playCharizardGoesOnMap(run.ctx, { dragon: 'reshiram' })).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        const charizard = run.find(C.charizard.species)!;
        expect(charizard.position).toEqual(observatorySpots(anchorOf).charizard);
        expect(charizard.alpha).toBe(0);
        expect(run.said).toEqual(goesKeys('reshiram'));
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.charizard.species, C.alakazam.species, HERO.species] });
        await expect(playCharizardGoesOnMap(run.ctx, { dragon: 'reshiram' })).resolves.toBe(true);
        expect(run.said).toEqual(goesKeys('reshiram'));
    });

    it('strikes the set and the grade in `finally` when a beat throws', async () => {
        const run = staging({ failOn: G.gone[0].key });
        await expect(playCharizardGoesOnMap(run.ctx, { dragon: 'reshiram' })).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.events).not.toContain('fade-out');
    });
});
