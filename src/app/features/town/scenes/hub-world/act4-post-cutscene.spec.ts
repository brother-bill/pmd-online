import { describe, expect, it, vi } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, squareStationAt, type SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneAnimationDecl, CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { ACT4_SQUARE_CAST, CHIME_POST_CHOICE, act4PostAnimations, playPost, type ChimeVerdict } from './act4-square-cutscenes';
import { CHIME_POST_STATION } from './act2-square-cutscenes';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { StoryScript } from '../../../story/lib/story-script';

/**
 * A4-7b "The post", staged at the party post on the square (owner R5: a
 * point that was only boxes over the live square). Chime walks across the
 * square from the gate to the pair in front of the counter, Zangoose steps
 * out from behind it for the handover, Chime goes up onto the post, and the
 * post's own keeper is restaged as Chime.
 *
 * The cast is held to the square's ground on both squares and from every
 * arrival point (`squareSceneFaults`, this file's `stage-audit` marker in
 * `act4-square-cutscenes.ts`); the rest is read off one recorded run.
 */

const play = (verdict: ChimeVerdict | null) => (ctx: Record<string, unknown>) => playPost(ctx as unknown as Act3SquareContext, { verdict });

/** One run on a square, with the box, the stage and the keeper's hooks recorded. */
async function recordedRun(square: SquareCase, verdict: ChimeVerdict | null) {
    const order: string[] = [];
    const spawns: { species: string; at: StagePoint; opts: Record<string, unknown> }[] = [];
    const actors = new Map<string, StageActor>();
    const facingAtLine = new Map<string, Map<string, string>>();
    const directorCalls: { kind: string; species: string; line: string | undefined }[] = [];
    const sprites = new Map<unknown, string>();
    const playerVisible: boolean[] = [];
    let line: string | undefined;
    const director = {
        panTo: async () => undefined,
        emote: async (target: unknown) => void directorCalls.push({ kind: 'emote', species: sprites.get(target) ?? '?', line }),
        sparkle: async (target: unknown) => void directorCalls.push({ kind: 'sparkle', species: sprites.get(target) ?? '?', line }),
        wait: async () => undefined,
    };
    const { cast } = await playOnSquare(
        square,
        square.layout.descriptor.spawnDefault,
        async ctx => {
            const stage = ctx['stage'] as CutsceneStage;
            const ensureLoaded = stage.ensureLoaded.bind(stage);
            stage.ensureLoaded = async (decl?: CutsceneAnimationDecl) => {
                order.push('ensureLoaded');
                await ensureLoaded(decl);
            };
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, opts = {}) => {
                order.push(`spawn ${species}`);
                spawns.push({ species, at: { ...at }, opts: { ...opts } });
                const actor = await spawn(species, at, opts);
                if (actor) {
                    sprites.set(actor.sprite, species);
                    actors.set(species, actor);
                }
                return actor;
            };
            return play(verdict)({ ...ctx, director });
        },
        {
            say: async (lines: (string | StoryLine)[]) => {
                for (const entry of lines) {
                    if (typeof entry === 'string') continue;
                    line = entry.text;
                    entry.onShow?.();
                    facingAtLine.set(entry.text, new Map([...actors].map(([species, actor]) => [species, actor.direction])));
                    if (entry.choice) return { [CHIME_POST_CHOICE.id]: 'zangoose' };
                }
                return {};
            },
            setStationNpcVisible: (key: string, visible: boolean) => void order.push(`${key} ${visible ? 'shown' : 'hidden'}`),
            restagePost: async () => void order.push('restagePost'),
            setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
        },
    );
    return { cast, order, spawns, actors, facingAtLine, directorCalls, playerVisible };
}

describe('A4-7b "The post": staged at the party post', () => {
    for (const square of SQUARE_CASES) {
        it(`keeps Chime, Zangoose and the pair to the ground on ${square.name}, from every arrival`, async () => {
            for (const verdict of ['forgive', 'blame', 'silent', null] as const) {
                expect(await squareSceneFaults(square, play(verdict)), String(verdict)).toEqual([]);
            }
        });
    }

    for (const square of SQUARE_CASES) {
        it(`stages Zangoose on the post, the pair before it and Chime from the gate, on ${square.name}`, async () => {
            const run = await recordedRun(square, 'forgive');
            const post = squareStationAt(square, CHIME_POST_STATION)!;
            expect(run.order.indexOf('ensureLoaded')).toBeLessThan(run.order.findIndex(entry => entry.startsWith('spawn')));
            expect(run.spawns.map(entry => entry.species).sort()).toEqual(['Chimecho', 'Eevee', 'Pikachu', 'Zangoose']);
            const zangoose = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.zangoose.species)!;
            expect(zangoose.opts['footing']).toBe('post');
            expect(zangoose.at).toEqual(post);
            const chime = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.chime.species)!;
            expect(chime.opts['post']).toEqual(post);
            expect(run.playerVisible).toEqual([false, true]);
            // Chime walked, and so did Zangoose (out to the handover).
            const walked = new Set(run.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species));
            expect([...walked].sort()).toEqual(['Chimecho', 'Zangoose']);
        });
    }

    it('hides the post\'s keeper while its stand-in acts, restages it as Chime, and shows it again before the count', async () => {
        const run = await recordedRun(SQUARE_CASES[0], 'silent');
        const hidden = run.order.indexOf(`${CHIME_POST_STATION} hidden`);
        const restaged = run.order.indexOf('restagePost');
        const shown = run.order.indexOf(`${CHIME_POST_STATION} shown`);
        expect(hidden).toBeGreaterThan(-1);
        expect(restaged).toBeGreaterThan(hidden);
        expect(shown).toBeGreaterThan(restaged);
        expect(run.order.filter(entry => entry === 'restagePost')).toHaveLength(1);
    });

    it('turns the pair to Chime as it arrives, a ♪ on its first chime, and the bell taken on the line that takes it', async () => {
        for (const [verdict, takes] of [
            ['forgive', 'story.act4.post.forgive.2'],
            ['blame', 'story.act4.post.blame.3'],
            ['silent', 'story.act4.post.silent.1'],
            [null, 'story.act4.post.silent.1'],
        ] as const) {
            const run = await recordedRun(SQUARE_CASES[0], verdict);
            expect(run.facingAtLine.get('story.act4.post.1')?.get('Eevee')).toBe('down');
            expect(run.directorCalls).toContainEqual({ kind: 'emote', species: 'Chimecho', line: 'story.act4.post.1' });
            expect(run.directorCalls).toContainEqual({ kind: 'sparkle', species: 'Eevee', line: takes });
            expect(run.directorCalls).toContainEqual({ kind: 'sparkle', species: 'Chimecho', line: 'story.act4.post.5' });
        }
    });

    it('declares Chime and Zangoose walking and the pair standing', () => {
        const script = new StoryScript({ instant: (key: string) => key }, { hero: { species: 'Pikachu', dexNo: 25, name: 'H' }, partner: { species: 'Eevee', dexNo: 133, name: 'P' } });
        expect(act4PostAnimations(script)).toEqual([
            { species: 'Chimecho', animations: ['Idle', 'Walk'] },
            { species: 'Zangoose', animations: ['Idle', 'Walk'] },
            { species: 'Pikachu', animations: ['Idle'] },
            { species: 'Eevee', animations: ['Idle'] },
        ]);
    });

    it('plays the lines over the square, staging nobody, on a map with no post', async () => {
        const said: string[] = [];
        const restagePost = vi.fn(async () => undefined);
        const { cast } = await playOnSquare(SQUARE_CASES[0], SQUARE_CASES[0].layout.descriptor.spawnDefault, play('forgive'), {
            npcAt: () => null,
            restagePost,
            say: async (lines: (string | StoryLine)[]) => {
                for (const entry of lines) if (typeof entry !== 'string') said.push(entry.text);
                return {};
            },
        });
        expect(cast).toEqual([]);
        expect(restagePost).toHaveBeenCalledTimes(1);
        expect(said.at(-1)).toBe('story.act4.post.close.1');
    });
});
