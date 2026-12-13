import { describe, expect, it } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES } from '../hub-world/act4-square-cutscenes';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { LASTLIGHT_MAP } from './region-maps';
import { MAP_LAMP, markFrom, type RegionStoryContext } from './region-story-staging';
import {
    LASTLIGHT_LAMP_BEATS,
    LASTLIGHT_STORY_MARKS,
    MASKS_BEFORE_THE_BOARD,
    lastlightMapAnimations,
    lastlightSpots,
    masksMapAnimations,
    playLastlightOnMap,
    playMasksOnMap,
    type LastlightAnchor,
} from './lastlight-region-cutscenes';

/**
 * A4-2a, Lastlight, and Kirlia's masks talk, on Lastlight's own map (R85;
 * the file's `stage-audit` marker, and the staging kit's, name this spec).
 *
 * - **Ground:** the real stage over the shipped map (`region-lastlight.json`),
 *   from every arrival, with and without reduced motion.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const LASTLIGHT = regionCase(LASTLIGHT_MAP);
const anchorOf = (name: LastlightAnchor): StagePoint => regionAnchor(LASTLIGHT, name);
const C = ACT4_SQUARE_CAST;
const L = ACT4_SQUARE_LINES.lastlight;
const K = ACT4_SQUARE_LINES.masks;
const LASTLIGHT_KEYS = [...L.open, ...L.lamp, ...L.board].map(line => line.key);
const MASKS_KEYS = [...K.open, ...K.talk].map(line => line.key);

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => LASTLIGHT.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('Lastlight keeps to the outpost\'s ground', () => {
    it('arrives on the west road, clear of its walls (the spawn the reach flood starts from)', () => {
        expect(anchorOf('spawn')).toEqual(LASTLIGHT_MAP.descriptor.spawnDefault);
        expect(() => regionGrid(LASTLIGHT)).not.toThrow();
    });

    const plays = { 'A4-2a': playLastlightOnMap, masks: playMasksOnMap };
    for (const [name, play] of Object.entries(plays)) {
        for (const still of [false, true]) {
            it(`${name}: ${still ? 'reduced motion: ' : ''}every walk and every spot is clear, from every arrival`, async () => {
                const run = (parts: StageRunParts) => play(groundContext(parts, still));
                expect(await regionSceneFaults(LASTLIGHT, run)).toEqual([]);
                const staged = await playOnRegion(LASTLIGHT, LASTLIGHT.arrivals[0], run);
                expect(staged.cast.map(actor => actor.species)).toEqual(expect.arrayContaining([HERO.species, PARTNER.species, C.kirlia.species]));
                const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
                if (still) expect(walked).toEqual([]);
                else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
            });
        }
    }

    it('marks the pair on ground the player can reach from the road in', () => {
        const grid = regionGrid(LASTLIGHT);
        const M = LASTLIGHT_STORY_MARKS;
        const spawn = anchorOf('spawn');
        const board = anchorOf('board');
        const marks = {
            'enter hero': markFrom(spawn, M.enter.hero),
            'enter partner': markFrom(spawn, M.enter.partner),
            'board hero': markFrom(board, M.board.hero),
            'board partner': markFrom(board, M.board.partner),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands Kirlia and Spiritomb where the map stands them between scenes, and Lampent by the lamp', () => {
        expect(lastlightSpots(anchorOf)).toEqual({
            kirlia: anchorOf('kirlia'),
            spiritomb: anchorOf('spiritomb'),
            lampent: markFrom(anchorOf('lamp'), LASTLIGHT_STORY_MARKS.lampent),
        });
    });

    it('lays the masks between the pair and the board, left to right as the line names them', () => {
        const board = anchorOf('board');
        const laid = MASKS_BEFORE_THE_BOARD.masks.map(mask => markFrom(board, mask.at));
        const pairY = markFrom(board, LASTLIGHT_STORY_MARKS.board.hero).y;
        for (const at of laid) {
            expect(at.y).toBeGreaterThan(board.y);
            expect(at.y).toBeLessThan(pairY);
        }
        expect(laid.map(at => at.x)).toEqual([...laid.map(at => at.x)].sort((a, b) => a - b));
        expect(MASKS_BEFORE_THE_BOARD.masks.map(mask => mask.prop)).toEqual(['maskCornerstone', 'maskWellspring', 'maskHearthflame']);
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) =>
    regionStoryStaging({ anchor: name => LASTLIGHT.anchors.get(name) ?? null, ...opts });

describe('A4-2a, Lastlight, on the map', () => {
    it('says every line, in order, at dusk, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playLastlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(LASTLIGHT_KEYS);
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(lastlightMapAnimations(run.raw.script));
        expect(run.grade.length).toBeGreaterThan(0);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('walks the pair in to the board before the first line, then takes the camera down the road to the lamp', async () => {
        const run = staging();
        await playLastlightOnMap(run.ctx);
        const board = anchorOf('board');
        expect(run.find(HERO.species)!.position).toEqual(markFrom(board, LASTLIGHT_STORY_MARKS.board.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(board, LASTLIGHT_STORY_MARKS.board.partner));
        const walked = run.at(`walk:${HERO.species}`);
        const firstLine = run.at(`say:${L.open[0].key}`);
        expect(walked).toBeLessThan(firstLine);
        expect(run.events.slice(walked, firstLine)).toContain('pan');
        // Lampent floats by the lamp: off the ground.
        const [, , lampentOpts] = run.stage.spawn.mock.calls.find(([species]) => species === C.lampent.species)!;
        expect((lampentOpts as { footing: string }).footing).toBe('air');
    });

    it('lights the lamp on "Lampent lights the lamp", Kirlia flinching, and leaves it burning', async () => {
        const run = staging();
        await playLastlightOnMap(run.ctx);
        const lights = run.at(`lamp:${LASTLIGHT_LAMP_BEATS.lit.peak}`);
        expect(lights).toBeGreaterThan(run.at(`say:${L.lamp[0].key}`));
        expect(lights).toBeLessThan(run.at(`say:${L.lamp[1].key}`));
        expect(run.at(`emote:${C.kirlia.species}:!`)).toBeGreaterThan(lights);
        expect(run.at(`emote:${C.kirlia.species}:!`)).toBeLessThan(run.at(`say:${L.lamp[1].key}`));
        expect(run.events).toContain(`lamp:${MAP_LAMP.burnAlpha}`);
        expect(run.at(`emote:${C.spiritomb.species}:♪`)).toBeLessThan(run.at(`say:${L.lamp.at(-1)!.key}`));
        // Struck with the set.
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
    });

    it('turns Kirlia to the pair at the board, and she feels something from the hero', async () => {
        const run = staging();
        await playLastlightOnMap(run.ctx);
        const feels = run.at(`emote:${C.kirlia.species}:?`);
        expect(feels).toBeGreaterThan(run.at('say:story.act4.lastlight.6'));
        expect(feels).toBeLessThan(run.at('say:story.act4.lastlight.7'));
        expect(run.events.slice(run.at(`say:${L.lamp.at(-1)!.key}`), run.at(`say:${L.board[0].key}`))).toContain(`turn:${C.kirlia.species}`);
    });

    it('under reduced motion, places the pair and cuts: no walk, no pan, the lamp steps on', async () => {
        const run = staging({ still: true });
        await expect(playLastlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.events).toContain(`lamp:${LASTLIGHT_LAMP_BEATS.lit.peak}`);
        expect(run.said).toEqual(LASTLIGHT_KEYS);
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.lampent.species, C.kirlia.species, C.spiritomb.species] });
        await expect(playLastlightOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(LASTLIGHT_KEYS);
    });

    it('strikes the set, the grade and the lamp in `finally` when a beat throws', async () => {
        const run = staging({ failOn: L.board[2].key });
        await expect(playLastlightOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'up');
    });
});

describe('Kirlia\'s masks talk, on the map', () => {
    it('says every line, in order, at dusk with the lamp burning, and ends on the fade', async () => {
        const run = staging();
        await expect(playMasksOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(MASKS_KEYS);
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(masksMapAnimations(run.raw.script));
        expect(run.grade.length).toBeGreaterThan(0);
        // Lit since A4-2a: it burns from the first beat.
        expect(run.at(`lamp:${MAP_LAMP.burnAlpha}`)).toBeLessThan(run.at(`say:${K.open[0].key}`));
        expect(run.events.at(-3)).toBe('fade-out');
    });

    it('lays the three masks before the board as the team lays them, and strikes them with the set', async () => {
        const run = staging();
        await playMasksOnMap(run.ctx);
        const board = anchorOf('board');
        const laid = MASKS_BEFORE_THE_BOARD.masks.map(mask => {
            const at = markFrom(board, mask.at);
            return `prop:${storyPropTextureKey(mask.prop)}@${at.x},${at.y}`;
        });
        for (const prop of laid) {
            expect(run.at(prop)).toBeGreaterThan(run.at(`walk:${HERO.species}`));
            expect(run.at(prop)).toBeLessThan(run.at(`say:${K.open[0].key}`));
        }
        expect(run.props.map(prop => prop.scale)).toEqual([0.6, 0.6, 0.6]);
        expect(run.props.every(prop => prop.destroyed)).toBe(true);
    });

    it('has Kirlia look down at the masks for "These aren\'t theirs", and the Partner answer her', async () => {
        const run = staging();
        await playMasksOnMap(run.ctx);
        const looks = run.at(`emote:${C.kirlia.species}:…`);
        expect(looks).toBeGreaterThan(run.at(`say:${K.talk[0].key}`));
        expect(looks).toBeLessThan(run.at(`say:${K.talk[1].key}`));
        const answer = run.at(`emote:${PARTNER.species}:!`);
        expect(answer).toBeGreaterThan(run.at(`say:${K.talk[1].key}`));
        expect(answer).toBeLessThan(run.at(`say:${K.talk[2].key}`));
    });

    it('still says every line when the masks will not load', async () => {
        const run = staging({ missing: ['Mask_'] });
        await expect(playMasksOnMap(run.ctx)).resolves.toBe(true);
        expect(run.props).toEqual([]);
        expect(run.said).toEqual(MASKS_KEYS);
    });

    it('under reduced motion, places the pair and cuts', async () => {
        const run = staging({ still: true });
        await expect(playMasksOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.said).toEqual(MASKS_KEYS);
    });

    it('strikes the set in `finally` when a beat throws', async () => {
        const run = staging({ failOn: K.talk[1].key });
        await expect(playMasksOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.props.every(prop => prop.destroyed)).toBe(true);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
    });
});
