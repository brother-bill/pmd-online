import { describe, expect, it } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { stageDirection } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../../shared/types/grid';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { SquareWeather } from '../../../story/lib/square-weather';
import EN from '../../../../../../public/i18n/en.json';
import {
    ACT2_SHORE_LINES,
    SALTLIGHT_WINGULL,
    TWO_WEATHERS_MARKS,
    WINGULL_MESSENGER_ANIMATIONS,
    playTwoWeathers,
    twoWeathersAnimations,
    twoWeathersLanding,
} from './act2-shore-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';

/**
 * A2-3a "Two weathers" on the square (owner playtest 2026-11-29: the
 * narrator said a Wingull from Saltlight came, and nobody was on stage).
 * The Wingull flies in from the sea (south of the square), lands a step in
 * front of the pair, the pair turn to it, and it goes back out to sea before
 * they talk; the Partner stands beside the hero throughout.
 *
 * The cast is held to the square's ground on both squares and from every
 * arrival point (`squareSceneFaults`, the scene file's `stage-audit`
 * marker), and the rest is read off one recorded run.
 */

const play = (weather: SquareWeather) => (ctx: Record<string, unknown>) => playTwoWeathers(ctx as unknown as Act2SquareContext, weather);

interface Seen {
    key: string;
    wingull: StagePoint | null;
    partner: StagePoint | null;
    partnerFacing: Direction8 | null;
    walkerFacing: Direction8 | null;
}

/** One run on a square from its default spawn, with each line's staging recorded. */
async function recordedRun(square: SquareCase, opts: { reducedMotion: boolean; weather?: SquareWeather }) {
    const player = square.layout.descriptor.spawnDefault;
    const seen: Seen[] = [];
    const spawns: { species: string; at: StagePoint; footing?: string }[] = [];
    const removed: string[] = [];
    const live = new Map<string, StageActor>();
    let walkerFacing: Direction8 | null = null;
    const run = await playOnSquare(
        square,
        player,
        async ctx => {
            const stage = ctx['stage'] as CutsceneStage;
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, spawnOpts = {}) => {
                spawns.push({ species, at: { ...at }, footing: spawnOpts.footing });
                const actor = await spawn(species, at, spawnOpts);
                if (actor) live.set(species, actor);
                return actor;
            };
            const remove = stage.remove.bind(stage);
            stage.remove = (actor: StageActor) => {
                for (const [species, held] of live) {
                    if (held === actor) {
                        removed.push(species);
                        live.delete(species);
                    }
                }
                remove(actor);
            };
            return play(opts.weather ?? 'rain')(ctx);
        },
        {
            reducedMotion: () => opts.reducedMotion,
            facePlayer: (direction: Direction8) => void (walkerFacing = direction),
            say: async (lines: (string | StoryLine)[]) => {
                for (const line of lines) {
                    if (typeof line === 'string') continue;
                    line.onShow?.();
                    const wingull = live.get(SALTLIGHT_WINGULL.species);
                    const partner = live.get('Eevee');
                    seen.push({
                        key: line.text,
                        wingull: wingull ? { ...wingull.position } : null,
                        partner: partner ? { ...partner.position } : null,
                        partnerFacing: partner?.direction ?? null,
                        walkerFacing,
                    });
                }
                return {};
            },
        },
    );
    return { run, seen, spawns, removed, player };
}

const at = (seen: Seen[], key: string): Seen => {
    const found = seen.find(entry => entry.key === key);
    if (!found) throw new Error(`${key} was never said`);
    return found;
};

describe('A2-3a two weathers: the Wingull from Saltlight is on stage', () => {
    for (const square of SQUARE_CASES) {
        for (const reducedMotion of [false, true]) {
            it(`${square.name}${reducedMotion ? ', reduced motion' : ''}: the cast keeps to the square's ground from every arrival`, async () => {
                const overrides = { reducedMotion: () => reducedMotion };
                expect(await squareSceneFaults(square, play('rain'), overrides)).toEqual([]);
                const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, play('sun'), overrides);
                expect(cast.map(actor => actor.species).sort()).toEqual(['Eevee', 'Wingull']);
            });
        }
    }

    const square = SQUARE_CASES[0];

    it('flies in from the sea side, lands a step in front of the pair, on the map, and the pair turn to it', async () => {
        const { seen, spawns, player } = await recordedRun(square, { reducedMotion: false });
        const land = { x: player.x + TWO_WEATHERS_MARKS.land.x, y: player.y + TWO_WEATHERS_MARKS.land.y };
        const flight = spawns.find(entry => entry.species === SALTLIGHT_WINGULL.species);
        expect(flight?.footing).toBe('air');
        // From the south (the sea), past where it lands, and from the east.
        expect(flight?.at.y).toBeGreaterThan(land.y);
        expect(flight?.at.x).toBeGreaterThan(land.x);

        // Not there for the town's lines; there for the note.
        expect(at(seen, ACT2_SHORE_LINES.weathers.town[0].key).wingull).toBeNull();
        const note = at(seen, ACT2_SHORE_LINES.weathers.note[0].key);
        expect(note.wingull).toEqual(land);
        expect(note.wingull!.x).toBeGreaterThanOrEqual(0);
        expect(note.wingull!.y).toBeGreaterThanOrEqual(0);
        expect(note.wingull!.x).toBeLessThanOrEqual(square.width);
        expect(note.wingull!.y).toBeLessThanOrEqual(square.height);
        // The receivers face it.
        expect(note.partner).toEqual({ x: player.x + TWO_WEATHERS_MARKS.partner.x, y: player.y + TWO_WEATHERS_MARKS.partner.y });
        expect(note.partnerFacing).toBe(stageDirection(land.x - note.partner!.x, land.y - note.partner!.y));
        expect(note.walkerFacing).toBe(stageDirection(land.x - player.x, land.y - player.y));
    });

    it('goes back out to sea before the pair talk, and nobody is left on stage', async () => {
        const { seen, removed } = await recordedRun(square, { reducedMotion: false });
        const close = ACT2_SHORE_LINES.weathers.close;
        const first = at(seen, close[0].key);
        expect(first.wingull).toBeNull();
        // The pair turned to each other, and "(squinting up)" at the sky.
        expect(first.partnerFacing).toBe('left');
        expect(first.walkerFacing).toBe('right');
        expect(at(seen, close[close.length - 1].key).partnerFacing).toBe('up');
        expect(removed.sort()).toEqual(['Eevee', 'Wingull']);
    });

    it('under reduced motion is simply there where it lands, and simply gone', async () => {
        const { seen, spawns, run, player } = await recordedRun(square, { reducedMotion: true });
        const land = { x: player.x + TWO_WEATHERS_MARKS.land.x, y: player.y + TWO_WEATHERS_MARKS.land.y };
        expect(spawns.find(entry => entry.species === SALTLIGHT_WINGULL.species)?.at).toEqual(land);
        expect(run.cast.find(actor => actor.species === SALTLIGHT_WINGULL.species)?.walks).toEqual([]);
        expect(at(seen, ACT2_SHORE_LINES.weathers.note[0].key).wingull).toEqual(land);
        expect(at(seen, ACT2_SHORE_LINES.weathers.close[0].key).wingull).toBeNull();
    });

    it('lands clear of the story box where the camera is held by the map edge (the walker just in from the south road)', () => {
        const scene = (worldView: object) => ({ scene: { cameras: { main: { worldView } } } }) as unknown as Pick<Act2SquareContext, 'scene'>;
        const south = square.arrivals.reduce((low, arrival) => (arrival.y > low.y ? arrival : low));
        // The view at zoom 3 (1080 / 3 world px tall), held by the map's bottom edge.
        const held = { x: 0, y: square.height - 360, width: 640, height: 360 };
        const landing = twoWeathersLanding(scene(held), south);
        expect(landing.y).toBeLessThanOrEqual(held.y + held.height * TWO_WEATHERS_MARKS.clearShare);
        expect(landing.x).toBe(south.x + TWO_WEATHERS_MARKS.land.x);
        // In the middle of the screen it is the plain step south of the pair.
        const mid = { x: 300, y: 300 };
        expect(twoWeathersLanding(scene({ x: 0, y: 120, width: 640, height: 360 }), mid)).toEqual({
            x: mid.x + TWO_WEATHERS_MARKS.land.x,
            y: mid.y + TWO_WEATHERS_MARKS.land.y,
        });
    });

    it('loads only what the Wingull sheet has (flight, landing hop, stand), and the Partner standing', () => {
        const decl = twoWeathersAnimations({ cast: { partner: { species: 'Eevee' } } } as never);
        expect(decl).toEqual([
            { species: 'Wingull', animations: ['Idle', 'Walk', 'Hop'] },
            { species: 'Eevee', animations: ['Idle'] },
        ]);
        expect(WINGULL_MESSENGER_ANIMATIONS).not.toContain('Shake');
    });

    it('the narrator no longer tells an arrival the player sees', () => {
        const note = (EN as { story: { act2: { weathers: { note: Record<string, string> } } } }).story.act2.weathers.note['1'];
        expect(note).not.toMatch(/lands/);
        expect(note).toMatch(/Wingull/);
    });
});
