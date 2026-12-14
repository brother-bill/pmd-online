import { describe, expect, it } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES } from '../hub-world/act3-square-cutscenes';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { REGION_STORY_HERO as HERO, REGION_STORY_PARTNER as PARTNER, regionStoryScript, regionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import { HALFTURN_MAP } from './region-maps';
import { markFrom, type RegionStoryContext } from './region-story-staging';
import { HALFTURN_STORY_MARKS, halfturnMapAnimations, halfturnSpots, playHalfturnOnMap, type HalfturnAnchor } from './halfturn-region-cutscene';

/**
 * A3-1a, Halfturn, on its own map (R85; the file's `stage-audit` marker,
 * and the staging kit's, name this spec).
 *
 * - **Ground:** the real stage over the shipped map (`region-halfturn.json`),
 *   from every arrival, with and without reduced motion.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const HALFTURN = regionCase(HALFTURN_MAP);
const anchorOf = (name: HalfturnAnchor): StagePoint => regionAnchor(HALFTURN, name);
const L = ACT3_SQUARE_LINES.halfturn;
const ALL_KEYS = [...L.open, ...L.ferry, ...L.town].map(line => line.key);
const C = ACT3_SQUARE_CAST;

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => HALFTURN.anchors.get(name) ?? null,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('Halfturn keeps to the village\'s ground', () => {
    it('arrives on the jetty, clear of its rails (the spawn the reach flood starts from)', () => {
        expect(anchorOf('spawn')).toEqual(HALFTURN_MAP.descriptor.spawnDefault);
        expect(() => regionGrid(HALFTURN)).not.toThrow();
    });

    for (const still of [false, true]) {
        it(`${still ? 'reduced motion: ' : ''}every walk and every spot is clear, from every arrival`, async () => {
            const run = (parts: StageRunParts) => playHalfturnOnMap(groundContext(parts, still));
            expect(await regionSceneFaults(HALFTURN, run)).toEqual([]);
            const staged = await playOnRegion(HALFTURN, HALFTURN.arrivals[0], run);
            expect(staged.cast.map(actor => actor.species)).toEqual(
                expect.arrayContaining([HERO.species, PARTNER.species, C.lapras.species, C.hoothoot.species, C.slowpoke.species]),
            );
            const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
            if (still) expect(walked).toEqual([]);
            else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
        });
    }

    it('marks the pair on ground the player can reach from the jetty', () => {
        const grid = regionGrid(HALFTURN);
        const M = HALFTURN_STORY_MARKS;
        const spawn = anchorOf('spawn');
        const sundial = anchorOf('sundial');
        const marks = {
            'jetty hero': markFrom(spawn, M.jetty.hero),
            'jetty partner': markFrom(spawn, M.jetty.partner),
            'plaza hero': markFrom(sundial, M.plaza.hero),
            'plaza partner': markFrom(sundial, M.plaza.partner),
        };
        expect(Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([mark]) => mark)).toEqual([]);
    });

    it('stands the townsfolk where the map stands them between scenes', () => {
        expect(halfturnSpots(anchorOf)).toEqual({ lapras: anchorOf('lapras'), hoothoot: anchorOf('hoothoot'), slowpoke: anchorOf('slowpoke') });
    });
});

// ─── staging: a recording stage ───

const staging = (opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) =>
    regionStoryStaging({ anchor: name => HALFTURN.anchors.get(name) ?? null, ...opts });

describe('A3-1a, Halfturn, on the map', () => {
    it('says every line, in order, at noon, and ends on the fade the region holds for the way home', async () => {
        const run = staging();
        await expect(playHalfturnOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(ALL_KEYS);
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(halfturnMapAnimations(run.raw.script));
        // Noon, and noon again: no grade.
        expect(run.grade).toEqual([]);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('sets the pair down on the jetty, Lapras sighing beside it, then walks them up to the plaza', async () => {
        const run = staging();
        await playHalfturnOnMap(run.ctx);
        const spawn = anchorOf('spawn');
        const sundial = anchorOf('sundial');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(spawn, HALFTURN_STORY_MARKS.jetty.hero));
        expect(run.at(`emote:${C.lapras.species}:…`)).toBeLessThan(run.at(`say:${L.open[0].key}`));
        expect(run.at(`turn:${C.lapras.species}`)).toBeLessThan(run.at(`say:${L.ferry[0].key}`));
        // Lapras has its say on the jetty; the walk up is after it, before the town's lines.
        const walk = run.at(`walk:${HERO.species}`);
        expect(walk).toBeGreaterThan(run.at(`say:${L.ferry.at(-1)!.key}`));
        expect(walk).toBeLessThan(run.at(`say:${L.town[0].key}`));
        expect(run.find(HERO.species)!.position).toEqual(markFrom(sundial, HALFTURN_STORY_MARKS.plaza.hero));
        expect(run.find(PARTNER.species)!.position).toEqual(markFrom(sundial, HALFTURN_STORY_MARKS.plaza.partner));
        expect(run.at('player:hidden')).toBeGreaterThan(run.at(`spawn:${HERO.species}`));
    });

    it('stands Lapras, Hoothoot and Slowpoke on their own spots, as posts', async () => {
        const run = staging();
        await playHalfturnOnMap(run.ctx);
        for (const member of [C.lapras, C.hoothoot, C.slowpoke]) {
            const [, at, opts] = run.stage.spawn.mock.calls.find(([species]) => species === member.species)!;
            expect(at).toEqual(anchorOf(member.species.toLowerCase() as HalfturnAnchor));
            expect((opts as { footing: string }).footing).toBe('post');
        }
    });

    it('turns Hoothoot and Slowpoke to the pair for their lines, and the Partner up to the sundial for the last', async () => {
        const run = staging();
        await playHalfturnOnMap(run.ctx);
        const [hoothoot, slowpoke] = L.town;
        expect(run.at(`turn:${C.hoothoot.species}`)).toBeLessThan(run.at(`say:${hoothoot.key}`));
        expect(run.at(`emote:${C.hoothoot.species}:…`)).toBeLessThan(run.at(`say:${hoothoot.key}`));
        expect(run.at(`turn:${C.slowpoke.species}`)).toBeGreaterThan(run.at(`say:${hoothoot.key}`));
        expect(run.at(`turn:${C.slowpoke.species}`)).toBeLessThan(run.at(`say:${slowpoke.key}`));
        const lookUp = run.at(`emote:${PARTNER.species}:!`);
        expect(lookUp).toBeGreaterThan(run.at(`say:${L.town.at(-2)!.key}`));
        expect(lookUp).toBeLessThan(run.at(`say:${L.town.at(-1)!.key}`));
        expect(run.find(PARTNER.species)!.direction).toBe('up');
    });

    it('under reduced motion, places the pair and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playHalfturnOnMap(run.ctx)).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.events).toContain('cut');
        expect(run.find(HERO.species)!.position).toEqual(markFrom(anchorOf('sundial'), HALFTURN_STORY_MARKS.plaza.hero));
        expect(run.said).toEqual(ALL_KEYS);
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.lapras.species, C.slowpoke.species, PARTNER.species] });
        await expect(playHalfturnOnMap(run.ctx)).resolves.toBe(true);
        expect(run.said).toEqual(ALL_KEYS);
    });

    it('strikes the set in `finally` when a beat throws, and stands the walker where the hero stood', async () => {
        const run = staging({ failOn: L.town[1].key });
        await expect(playHalfturnOnMap(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'up');
    });
});
