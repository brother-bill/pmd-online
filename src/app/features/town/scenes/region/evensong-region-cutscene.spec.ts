import { describe, expect, it, vi } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, EVENSONG_DANCE_LINE, evensongAnimations } from '../hub-world/act4-square-cutscenes';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { EVENSONG_LAMPS, EVENSONG_MAP } from './region-maps';
import { MAP_LAMP, markFrom, type RegionStoryContext } from './region-story-staging';
import {
    EVENSONG_DANCE_FACING,
    EVENSONG_LAMP_BEATS,
    EVENSONG_LAMP_ORDER,
    EVENSONG_STORY_MARKS,
    evensongMapAnimations,
    evensongSpots,
    playEvensongOnMap,
    type EvensongAnchor,
} from './evensong-region-cutscene';
import type { BlankLanternAnswer } from '../hub-world/act4-square-cutscenes';

/**
 * A4-7c, Evensong, on the town's own map (R85, #6903; the file's
 * `stage-audit` marker names this spec).
 *
 * - **Ground:** the real stage over the shipped map (`region-evensong.json`),
 *   from every arrival, with and without reduced motion.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const EVENSONG = regionCase(EVENSONG_MAP);
const anchorOf = (name: EvensongAnchor): StagePoint => regionAnchor(EVENSONG, name);
const C = ACT4_SQUARE_CAST;
const L = ACT4_SQUARE_LINES.evensong;
const keysOf = (lantern: BlankLanternAnswer | null) =>
    [...L.open, ...L.lane, ...L.lamps, ...L.step, ...L.tower, ...(lantern ? L[lantern] : []), ...L.river].map(line => line.key);
const LANTERNS = ['name', 'song', 'fit'] as const;

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => EVENSONG.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('Evensong keeps to the town\'s ground', () => {
    it('arrives on the lane in from the square, clear of its walls (the spawn the reach flood starts from)', () => {
        expect(anchorOf('spawn')).toEqual(EVENSONG_MAP.descriptor.spawnDefault);
        expect(() => regionGrid(EVENSONG)).not.toThrow();
    });

    for (const still of [false, true]) {
        it(`${still ? 'reduced motion: ' : ''}every walk and every spot is clear, from every arrival`, async () => {
            const run = (parts: StageRunParts) => playEvensongOnMap(groundContext(parts, still), { lantern: 'song' });
            expect(await regionSceneFaults(EVENSONG, run)).toEqual([]);
            const staged = await playOnRegion(EVENSONG, EVENSONG.arrivals[0], run);
            expect(staged.cast.map(actor => actor.species)).toEqual(
                expect.arrayContaining([HERO.species, PARTNER.species, C.slurpuff.species, C.persian.species, C.togekiss.species, C.chime.species, C.whiscash.species]),
            );
            const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
            if (still) expect(walked).toEqual([]);
            else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
        });
    }

    it('marks the pair, and Persian, on ground the player can reach from the lane in', () => {
        const grid = regionGrid(EVENSONG);
        const M = EVENSONG_STORY_MARKS;
        const spawn = anchorOf('spawn');
        const bakery = anchorOf('bakery');
        const step = anchorOf('step');
        const marks = {
            'enter hero': markFrom(spawn, M.enter.hero),
            'enter partner': markFrom(spawn, M.enter.partner),
            'bakery hero': markFrom(bakery, M.bakery.hero),
            'bakery partner': markFrom(bakery, M.bakery.partner),
            'step hero': markFrom(step, M.step.hero),
            'step partner': markFrom(step, M.step.partner),
            persian: markFrom(bakery, M.persian),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands the townsfolk where the map stands them between scenes, and Persian off the bakery', () => {
        expect(evensongSpots(anchorOf)).toEqual({
            slurpuff: { x: anchorOf('bakery').x + 16, y: anchorOf('bakery').y },
            togekiss: anchorOf('step'),
            whiscash: anchorOf('river'),
            chime: anchorOf('tower'),
            persian: markFrom(anchorOf('bakery'), EVENSONG_STORY_MARKS.persian),
        });
    });

    it('lights every one of the town\'s lamps once, west to east down the lane', () => {
        const order = [...EVENSONG_LAMP_ORDER.persian, ...EVENSONG_LAMP_ORDER.hill];
        expect([...order].sort()).toEqual(EVENSONG_LAMPS.map(lamp => lamp.id).sort());
        const xs = order.map(id => EVENSONG_LAMPS.find(lamp => lamp.id === id)!.light.x);
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
    });

    it('loads what the painting\'s telling loads, and walks for the pair', () => {
        const script = regionStoryScript();
        const declared = evensongMapAnimations(script);
        const partner = declared.find(row => row.species === PARTNER.species)!;
        const painted = evensongAnimations(script).find(row => row.species === PARTNER.species)!;
        expect(partner.animations).toEqual(expect.arrayContaining([...painted.animations, 'Walk']));
        expect(declared.find(row => row.species === HERO.species)!.animations).toContain('Walk');
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) => {
    const run = regionStoryStaging({ anchor: name => EVENSONG.anchors.get(name) ?? null, ...opts });
    run.ctx.playScoreCue = vi.fn(() => void run.events.push('score-cue'));
    return run;
};

describe('A4-7c, Evensong, on the map', () => {
    it('says every line once, in order, at dusk, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playEvensongOnMap(run.ctx, { lantern: null })).resolves.toBe(true);
        expect(run.said).toEqual(keysOf(null));
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(evensongMapAnimations(run.raw.script));
        expect(run.grade.length).toBeGreaterThan(0);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('says the `blank-lantern` line for its answer only, after the tower and before the river', async () => {
        for (const lantern of LANTERNS) {
            const run = staging();
            await expect(playEvensongOnMap(run.ctx, { lantern })).resolves.toBe(true);
            expect(run.said, lantern).toEqual(keysOf(lantern));
            for (const other of LANTERNS.filter(answer => answer !== lantern)) expect(run.said).not.toContain(L[other][0].key);
        }
    });

    it('walks the pair in to the bakery before the first line', async () => {
        const run = staging();
        await playEvensongOnMap(run.ctx, { lantern: null });
        const walked = run.at(`walk:${HERO.species}`);
        const firstLine = run.at(`say:${L.open[0].key}`);
        expect(walked).toBeGreaterThan(-1);
        expect(walked).toBeLessThan(firstLine);
        // The camera goes with them (the pan starts with the walk).
        expect(run.events.slice(run.at(`spawn:${HERO.species}`), firstLine)).toContain('pan');
        expect(run.find(HERO.species)).toBeDefined();
        const bakery = anchorOf('bakery');
        const heroWalk = run.find(HERO.species)!.walkTo.mock.calls[0][0];
        expect(heroWalk).toEqual(markFrom(bakery, EVENSONG_STORY_MARKS.bakery.hero));
    });

    it('has the Partner do the little dance on "takes the bun, bites", facing Slurpuff, and nobody else', async () => {
        for (const still of [false, true]) {
            const run = staging({ still });
            await playEvensongOnMap(run.ctx, { lantern: null });
            const danceKey = L.lane[EVENSONG_DANCE_LINE].key;
            expect(run.events.filter(event => event.startsWith('dance:'))).toEqual([`dance:${PARTNER.species}`]);
            // A line's cue runs just before it is said.
            expect(run.at(`dance:${PARTNER.species}`)).toBe(run.at(`say:${danceKey}`) - 1);
            expect(run.director.dance).toHaveBeenCalledWith(expect.anything(), { facing: EVENSONG_DANCE_FACING, reducedMotion: still });
            // Slurpuff is to the west of the Partner's mark: 'left' faces the bun.
            expect(evensongSpots(anchorOf).slurpuff!.x).toBeLessThan(markFrom(anchorOf('bakery'), EVENSONG_STORY_MARKS.bakery.partner).x);
        }
    });

    it('lights the lamps door by door on the lamps lines, leaves them burning, and strikes them with the set', async () => {
        const run = staging();
        // Each lamp's coming up is one wait of its own length on the director's clock.
        run.director.wait.mockImplementation(async (ms: number) => void run.events.push(`wait:${ms}`));
        await playEvensongOnMap(run.ctx, { lantern: null });
        const lit = run.events.flatMap((event, i) => (event === `wait:${EVENSONG_LAMP_BEATS.lit.inMs}` ? [i] : []));
        expect(lit).toHaveLength(EVENSONG_LAMPS.length);
        const west = EVENSONG_LAMP_ORDER.persian.length;
        // The west doors before Persian's line; the rest before the hill road's.
        expect(Math.max(...lit.slice(0, west))).toBeLessThan(run.at(`say:${L.lamps[0].key}`));
        expect(Math.min(...lit.slice(west))).toBeGreaterThan(run.at(`say:${L.lamps[0].key}`));
        expect(Math.max(...lit.slice(west))).toBeLessThan(run.at(`say:${L.lamps[1].key}`));
        // Not before the lane's last line: the lamps are the lamps lines'.
        expect(Math.min(...lit)).toBeGreaterThan(run.at(`say:${L.lane.at(-1)!.key}`));
        expect(run.events).toContain(`lamp:${MAP_LAMP.burnAlpha}`);
        // A glow and a core for each.
        expect(run.lamp).toHaveLength(EVENSONG_LAMPS.length * 2);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
    });

    it('cues the score before the tower\'s line, once', async () => {
        const run = staging();
        await playEvensongOnMap(run.ctx, { lantern: 'name' });
        expect(run.ctx.playScoreCue).toHaveBeenCalledTimes(1);
        expect(run.at('score-cue')).toBeGreaterThan(run.at(`say:${L.step.at(-1)!.key}`));
        expect(run.at('score-cue')).toBeLessThan(run.at(`say:${L.tower[0].key}`));
    });

    it('walks the pair on to the blue step before the someone small speaks, and Togekiss turns to them', async () => {
        const run = staging();
        await playEvensongOnMap(run.ctx, { lantern: null });
        const step = anchorOf('step');
        expect(run.find(HERO.species)!.position).toEqual(markFrom(step, EVENSONG_STORY_MARKS.step.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(step, EVENSONG_STORY_MARKS.step.partner));
        const walks = run.events.flatMap((event, i) => (event === `walk:${HERO.species}` ? [i] : []));
        expect(walks).toHaveLength(2);
        expect(walks[1]).toBeGreaterThan(run.at(`say:${L.lamps.at(-1)!.key}`));
        expect(walks[1]).toBeLessThan(run.at(`say:${L.step[0].key}`));
        expect(run.events.slice(run.at(`say:${L.step[0].key}`), run.at(`say:${L.step[1].key}`))).toContain(`turn:${C.togekiss.species}`);
    });

    it('under reduced motion, places the pair and cuts: no walk, no pan, the lamps step on', async () => {
        const run = staging({ still: true });
        await expect(playEvensongOnMap(run.ctx, { lantern: 'fit' })).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.events).toContain(`lamp:${EVENSONG_LAMP_BEATS.lit.peak}`);
        expect(run.said).toEqual(keysOf('fit'));
        // Placed straight on the bakery marks, then the step's.
        const [, heroStart] = run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)!;
        expect(heroStart).toEqual(markFrom(anchorOf('bakery'), EVENSONG_STORY_MARKS.bakery.hero));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(anchorOf('step'), EVENSONG_STORY_MARKS.step.hero));
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.slurpuff.species, C.persian.species, C.togekiss.species, C.chime.species, C.whiscash.species, PARTNER.species] });
        await expect(playEvensongOnMap(run.ctx, { lantern: 'song' })).resolves.toBe(true);
        expect(run.said).toEqual(keysOf('song'));
        expect(run.director.dance).not.toHaveBeenCalled();
    });

    it('stands the walker back, restores the camera, and strikes the set, the grade and the lamps in `finally` when a beat throws', async () => {
        const run = staging({ failOn: L.step[3].key });
        await expect(playEvensongOnMap(run.ctx, { lantern: null })).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.grade.every(part => part.destroyed)).toBe(true);
        expect(run.lamp.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalledTimes(1);
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'down');
    });
});
