import { describe, expect, it } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { BELL_RING_SFX } from '../../../dungeon/scenes/keeper-scenes.act4';
import { ACT2_LANDING_CAST, ACT2_LANDING_LINES } from '../district/act2-landing-cutscenes';
import { ACT2_SALTLIGHT_EPILOGUE_CAST, ACT2_SALTLIGHT_EPILOGUE_LINES } from '../district/act2-saltlight-epilogue';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { SALTLIGHT_LAMP_POINT, SALTLIGHT_MAP } from './region-maps';
import { markFrom, type RegionStoryContext } from './region-story-staging';
import {
    SALTLIGHT_STORY_MARKS,
    playSaltlightEpilogueOnMap,
    playSaltlightOnMap,
    saltlightAnimations,
    saltlightEpilogueAnimations,
    saltlightSpots,
    type SaltlightAnchor,
} from './saltlight-region-cutscenes';

/**
 * Saltlight's two story scenes on its own map, A2-1a and A2-5e (R85; the
 * file's `stage-audit` marker, and the staging kit's, name this spec).
 *
 * - **Ground:** the real stage over the shipped map (`region-saltlight.json`,
 *   `src/testing/region-stage-cases.ts`), from every arrival, with and without
 *   reduced motion: the pair and Ampharos walk and stand where the player
 *   could; the townsfolk stand on their own spots.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const SALTLIGHT = regionCase(SALTLIGHT_MAP);
const anchorOf = (name: SaltlightAnchor): StagePoint => regionAnchor(SALTLIGHT, name);
const SCENES = [
    ['A2-1a', playSaltlightOnMap],
    ['A2-5e', playSaltlightEpilogueOnMap],
] as const;

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => SALTLIGHT.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

const keysOf = (...tables: readonly (readonly { key: string }[])[]) => tables.flat().map(line => line.key);

describe('Saltlight\'s scenes keep to the hamlet\'s ground', () => {
    for (const [name, play] of SCENES) {
        for (const still of [false, true]) {
            it(`${name}${still ? ', reduced motion' : ''}: every walk and every spot is clear, from every arrival`, async () => {
                const run = (parts: StageRunParts) => play(groundContext(parts, still));
                expect(await regionSceneFaults(SALTLIGHT, run)).toEqual([]);
                const staged = await playOnRegion(SALTLIGHT, SALTLIGHT.arrivals[0], run);
                // Somebody was staged, so an early return cannot pass for clean ground.
                expect(staged.cast.map(actor => actor.species)).toEqual(expect.arrayContaining([HERO.species, PARTNER.species, ACT2_LANDING_CAST.lanturn.species]));
                const walked = staged.cast.filter(actor => actor.walks.length > 0);
                if (still) expect(walked).toEqual([]);
                else expect(walked.length).toBeGreaterThan(0);
            });
        }
    }

    it('marks every walker on ground the player can reach from the road in', () => {
        const grid = regionGrid(SALTLIGHT);
        const M = SALTLIGHT_STORY_MARKS;
        const corsola = anchorOf('corsola');
        const boats = anchorOf('boats');
        const marks = {
            'enter hero': markFrom(corsola, M.enter.hero),
            'enter partner': markFrom(corsola, M.enter.partner),
            'watch hero': markFrom(boats, M.watch.hero),
            'watch partner': markFrom(boats, M.watch.partner),
            'watchBack hero': markFrom(boats, M.watchBack.hero),
            'watchBack partner': markFrom(boats, M.watchBack.partner),
            shore: markFrom(boats, M.shore),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands the townsfolk where the map stands them between scenes', () => {
        const spots = saltlightSpots(anchorOf);
        const lighthouse = anchorOf('lighthouse');
        const lanturn = SALTLIGHT_MAP.pois.find(poi => poi.id === 'lighthouse')!.npcs![0];
        expect(spots.lanturn).toEqual({ x: lighthouse.x + (lanturn.dx ?? 0), y: lighthouse.y + (lanturn.dy ?? 0) });
        expect(spots.corsola).toEqual(anchorOf('corsola'));
        expect(spots.wingulls).toHaveLength(2);
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) =>
    regionStoryStaging({ anchor: name => SALTLIGHT.anchors.get(name) ?? null, ...opts });

describe('A2-1a, Saltlight, on the map', () => {
    const L = ACT2_LANDING_LINES.saltlight;

    it('says every line, in order, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playSaltlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(keysOf(L.open, L.lit, L.out, L.hook));
        expect(run.events).toContain('fade-out');
        // The region fades back in at home, not here.
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('loads the cast first, grades the map to dusk and hides the walker behind the pair', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(saltlightAnimations(run.raw.script));
        expect(run.grade.length).toBeGreaterThan(0);
        expect(run.at('player:hidden')).toBeGreaterThan(run.at(`spawn:${HERO.species}`));
    });

    it('walks the pair along the beach to the water\'s edge, before the first line', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        const corsola = anchorOf('corsola');
        const boats = anchorOf('boats');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(corsola, SALTLIGHT_STORY_MARKS.enter.hero));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(boats, SALTLIGHT_STORY_MARKS.watch.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(boats, SALTLIGHT_STORY_MARKS.watch.partner));
        expect(run.at(`walk:${HERO.species}`)).toBeLessThan(run.at(`say:${L.open[0].key}`));
    });

    it('stands Lanturn, Corsola and both Wingulls on their own spots, as posts', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        const spots = saltlightSpots(anchorOf);
        const spawned = (species: string) => run.stage.spawn.mock.calls.filter(([s]) => s === species).map(([, at, o]) => ({ at, footing: (o as { footing: string }).footing }));
        expect(spawned(ACT2_LANDING_CAST.lanturn.species)).toEqual([{ at: spots.lanturn, footing: 'post' }]);
        expect(spawned(ACT2_LANDING_CAST.corsola.species)).toEqual([{ at: spots.corsola, footing: 'post' }]);
        expect(spawned(ACT2_LANDING_CAST.wingull.species)).toEqual(spots.wingulls.map(at => ({ at, footing: 'post' })));
    });

    it('lights the lamp on the tower before Lanturn says "Lit", and puts it out before the second bell\'s lines', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        // The lamp is ON the map, over the painted lantern room.
        expect(run.lamp.length).toBe(2);
        const lit = run.events.findIndex(event => event === 'lamp:0.5');
        const out = run.events.findIndex((event, i) => i > lit && event === 'lamp:0');
        expect(lit).toBeGreaterThan(run.at(`say:${L.open.at(-1)!.key}`));
        expect(lit).toBeLessThan(run.at(`say:${L.lit[0].key}`));
        expect(out).toBeGreaterThan(run.at(`say:${L.lit.at(-1)!.key}`));
        expect(out).toBeLessThan(run.at(`say:${L.out[0].key}`));
        expect(SALTLIGHT_LAMP_POINT).toEqual({ x: 590, y: 68 });
    });

    it('takes in the Wingulls and Corsola for their lines, a Wingull cheering first', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        const cheer = run.at(`emote:${ACT2_LANDING_CAST.wingull.species}:!`);
        expect(cheer).toBeGreaterThan(run.at(`say:${L.lit[0].key}`));
        expect(cheer).toBeLessThan(run.at(`say:${L.lit[1].key}`));
        expect(run.events.slice(run.at(`say:${L.lit[0].key}`), cheer)).toContain('pan');
    });

    it('turns Lanturn to the pair for the second bell, and ends on the Partner\'s "!"', async () => {
        const run = staging();
        await playSaltlightOnMap(run.ctx);
        const turn = run.events.lastIndexOf(`turn:${ACT2_LANDING_CAST.lanturn.species}`, run.at(`say:${L.out[0].key}`));
        expect(turn).toBeGreaterThan(-1);
        expect(run.at(`emote:${PARTNER.species}:!`)).toBeGreaterThan(run.at(`say:${L.hook.at(-1)!.key}`));
    });

    it('under reduced motion, places the pair at the water\'s edge and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playSaltlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.find(HERO.species)!.position).toEqual(markFrom(anchorOf('boats'), SALTLIGHT_STORY_MARKS.watch.hero));
        expect(run.said).toEqual(keysOf(L.open, L.lit, L.out, L.hook));
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [ACT2_LANDING_CAST.lanturn.species, ACT2_LANDING_CAST.wingull.species] });
        await expect(playSaltlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(keysOf(L.open, L.lit, L.out, L.hook));
    });

    it('strikes the set in `finally` when a beat throws, and rejects without fading out', async () => {
        const run = staging({ failOn: L.out[0].key });
        await expect(playSaltlightOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
        // The walker stands where the hero stood, free to walk the hamlet.
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'up-right');
    });
});

describe('A2-5e, Ampharos goes to Saltlight, on the map', () => {
    const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
    const AMPHAROS = ACT2_SALTLIGHT_EPILOGUE_CAST.ampharos.species;

    it('says every line, in order, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playSaltlightEpilogueOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(keysOf(L.open, L.why, L.meet, L.lit, L.bell, L.watch, L.thanks, L.close));
        expect(run.events).toContain('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(saltlightEpilogueAnimations(run.raw.script));
    });

    it('walks Ampharos along the beach past the pair to the water\'s edge, while the box opens', async () => {
        const run = staging();
        await playSaltlightEpilogueOnMap(run.ctx);
        const boats = anchorOf('boats');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === AMPHAROS)![1]).toEqual(markFrom(anchorOf('corsola'), SALTLIGHT_STORY_MARKS.enter.hero));
        // The walk starts before the open's first line; the pair watch from a step back.
        expect(run.at(`walk:${AMPHAROS}`)).toBeLessThan(run.at(`say:${L.open[0].key}`));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(boats, SALTLIGHT_STORY_MARKS.watchBack.hero));
        expect(run.events.filter(event => event === `walk:${HERO.species}`)).toEqual([]);
    });

    it('lights the lamp with a spark off Ampharos, rings the second bell, and the lamp holds', async () => {
        const run = staging();
        await playSaltlightEpilogueOnMap(run.ctx);
        const spark = run.at(`sparkle:${AMPHAROS}`);
        const lit = run.at('lamp:0.6');
        expect(spark).toBeGreaterThan(run.at(`say:${L.meet.at(-1)!.key}`));
        expect(lit).toBeLessThan(run.at(`say:${L.lit[0].key}`));
        const bell = run.at(`sfx:${BELL_RING_SFX}`);
        expect(bell).toBeGreaterThan(run.at(`say:${L.lit.at(-1)!.key}`));
        expect(bell).toBeLessThan(run.at(`say:${L.bell[0].key}`));
        // A dip, and back up: it never goes out.
        const after = run.events.slice(bell).filter(event => event.startsWith('lamp:'));
        expect(after).not.toContain('lamp:0');
        expect(after.at(-1)).not.toBe('lamp:0');
    });

    it('turns Lanturn to Ampharos with a "!" for its first line', async () => {
        const run = staging();
        await playSaltlightEpilogueOnMap(run.ctx);
        expect(run.at(`emote:${ACT2_SALTLIGHT_EPILOGUE_CAST.lanturn.species}:!`)).toBeLessThan(run.at(`say:${L.meet[0].key}`));
    });

    it('sends Ampharos home the way he came on the close, and the pair look up the coast for the last line', async () => {
        const run = staging();
        await playSaltlightEpilogueOnMap(run.ctx);
        const ampharos = run.find(AMPHAROS)!;
        expect(ampharos.walkTo).toHaveBeenCalledTimes(2);
        expect(ampharos.walkTo.mock.calls[1][0]).toEqual(markFrom(anchorOf('corsola'), SALTLIGHT_STORY_MARKS.enter.hero));
        expect(run.find(PARTNER.species)!.direction).toBe('up-right');
    });

    it('under reduced motion, stands Ampharos at the water\'s edge and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playSaltlightEpilogueOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === AMPHAROS)![1]).toEqual(markFrom(anchorOf('boats'), SALTLIGHT_STORY_MARKS.shore));
        expect(run.find(AMPHAROS)!.alpha).toBe(0);
    });

    it('strikes the set in `finally` when a beat throws', async () => {
        const run = staging({ failOn: L.bell[0].key });
        await expect(playSaltlightEpilogueOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.events).not.toContain('fade-out');
    });
});
