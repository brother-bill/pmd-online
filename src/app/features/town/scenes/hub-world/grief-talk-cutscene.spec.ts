import { describe, expect, it, vi } from 'vitest';
import type { CutsceneStage, StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { StoryScript } from '../../../story/lib/story-script';
import { LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import { GRIEF_GLYPHS, GRIEF_STAGING, griefTalkAnimations, playGriefTalk } from './act3-north-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';

/**
 * A3-4e "The grief talk" on the square's hill at night: the walker hidden,
 * the pair spawned side by side on the hill facing up (backs to the
 * camera), the Partner turning to the hero for the ask, and a glyph for
 * each answer `yveltal-question` recorded. Played on a real stage over the
 * square's ground (`square-stage-cases.ts`), which is also this file's
 * `// stage-audit` registration in `act3-north-cutscenes.ts`.
 */

const LINE = 'story.act3.grief';

interface Said {
    key: string;
    facing: Record<string, string>;
}

/** One run on `square`, with the player at its default spawn: what was said, facing whom, and the glyphs shown. */
async function run(question: string | null, square: SquareCase = SQUARE_CASES[0]) {
    const said: Said[] = [];
    const emotes: { species: string | undefined; glyph: string }[] = [];
    const dances: { species: string | undefined; at: string | undefined; opts: object }[] = [];
    const actors: StageActor[] = [];
    const setPlayerVisible = vi.fn();
    const removed: string[] = [];
    const result = await playOnSquare(square, square.layout.descriptor.spawnDefault, async ctx => {
        const stage = ctx['stage'] as CutsceneStage;
        const spawn = stage.spawn.bind(stage);
        stage.spawn = async (...args) => {
            const actor = await spawn(...args);
            if (actor) actors.push(actor);
            return actor;
        };
        const remove = stage.remove.bind(stage);
        stage.remove = actor => {
            removed.push(actor.cast.species);
            remove(actor);
        };
        const director = {
            wait: vi.fn(async () => undefined),
            emote: vi.fn(async (target: object, glyph: string) => {
                emotes.push({ species: actors.find(actor => actor.sprite === target)?.cast.species, glyph });
            }),
            dance: vi.fn(async (actor: StageActor, opts: object) => {
                dances.push({ species: actor.cast.species, at: said.at(-1)?.key, opts });
                return { hopped: false };
            }),
        };
        const say = async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : line.text;
                said.push({ key, facing: Object.fromEntries(actors.map(actor => [actor.cast.species, actor.direction])) });
                // As the real box does, once the line is up: after the record of who faced where.
                if (typeof line !== 'string') line.onShow?.();
            }
            return {};
        };
        await playGriefTalk({ ...ctx, director, say, setPlayerVisible } as unknown as Act2SquareContext, { question });
    });
    return { ...result, said, emotes, dances, actors, setPlayerVisible, removed };
}

const facingAt = (said: Said[], key: string) => said.find(line => line.key === key)?.facing;

describe('playGriefTalk — A3-4e on the square’s hill at night', () => {
    for (const square of SQUARE_CASES) {
        it(`holds the pair to ${square.name}'s ground, from every arrival`, async () => {
            expect(await squareSceneFaults(square, ctx => playGriefTalk(ctx as unknown as Act2SquareContext, { question: 'deny' }))).toEqual([]);
            const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, ctx =>
                playGriefTalk(ctx as unknown as Act2SquareContext, { question: null }),
            );
            expect(cast.map(member => member.species).sort()).toEqual(['Eevee', 'Pikachu']);
        });
    }

    it('spawns the pair side by side on the hill, the hero on the left, both facing up (backs to the camera)', async () => {
        const square = SQUARE_CASES[0];
        const hill = square.anchors.get('hill') ?? square.layout.hillPoint;
        const { cast, said } = await run(null, square);
        const hero = cast.find(member => member.species === 'Pikachu')!;
        const partner = cast.find(member => member.species === 'Eevee')!;
        for (const [member, mark] of [
            [hero, GRIEF_STAGING.hero],
            [partner, GRIEF_STAGING.partner],
        ] as const) {
            expect(Math.hypot(member.spawn.x - (hill.x + mark.dx), member.spawn.y - (hill.y + mark.dy)), member.species).toBeLessThan(16);
        }
        expect(hero.spawn.x).toBeLessThan(partner.spawn.x);
        expect(facingAt(said, `${LINE}.open.1`)).toEqual({ Pikachu: 'up', Eevee: 'up' });
    });

    it('hides the walker for the scene and gives it back after', async () => {
        const { setPlayerVisible } = await run('silent');
        expect(setPlayerVisible.mock.calls).toEqual([[false], [true]]);
    });

    it('turns the Partner to the hero on the ask, and back to the night after the talk', async () => {
        const { said, actors } = await run(null);
        expect(facingAt(said, `${LINE}.1`)).toEqual({ Pikachu: 'up', Eevee: 'left' });
        expect(facingAt(said, `${LINE}.8`)).toEqual({ Pikachu: 'up', Eevee: 'left' });
        expect(actors.find(actor => actor.cast.species === 'Eevee')?.direction).toBe('up');
    });

    it('shows a glyph for each answer, over who it is about, and none when the question was never asked', async () => {
        const deny = await run('deny');
        expect(deny.emotes).toEqual([{ species: 'Eevee', glyph: GRIEF_GLYPHS.deny.glyph }]);
        expect(deny.said.map(line => line.key)).toContain(`${LINE}.deny.1`);
        expect(deny.said.map(line => line.key)).not.toContain(`${LINE}.silent.1`);

        const silent = await run('silent');
        expect(silent.emotes).toEqual([{ species: 'Pikachu', glyph: GRIEF_GLYPHS.silent.glyph }]);
        expect(silent.said.map(line => line.key)).toContain(`${LINE}.silent.1`);
        expect(silent.said.map(line => line.key)).not.toContain(`${LINE}.deny.1`);

        for (const question of [null, 'something-else']) {
            const none = await run(question);
            expect(none.emotes).toEqual([]);
            expect(none.said.map(line => line.key)).toEqual([
                `${LINE}.open.1`,
                `${LINE}.1`,
                `${LINE}.2`,
                `${LINE}.3`,
                `${LINE}.4`,
                `${LINE}.5`,
                `${LINE}.6`,
                `${LINE}.7`,
                `${LINE}.8`,
                `${LINE}.dance.0`,
                `${LINE}.dance.1`,
                `${LINE}.dance.2`,
                `${LINE}.dance.3`,
                `${LINE}.dance.4`,
            ]);
        }
    });

    it('turns the hero to the Partner for "somebody used to do that", and both back to the night after', async () => {
        const { said, actors } = await run(null);
        // A line's own cue runs after the record of who faced where: the next line shows the turn.
        expect(facingAt(said, `${LINE}.dance.3`)).toEqual({ Pikachu: 'up', Eevee: 'left' });
        expect(facingAt(said, `${LINE}.dance.4`)).toEqual({ Pikachu: 'right', Eevee: 'left' });
        expect(actors.find(actor => actor.cast.species === 'Pikachu')?.direction).toBe('up');
        expect(actors.find(actor => actor.cast.species === 'Eevee')?.direction).toBe('up');
    });

    it('has the hero do the little dance on the berries, and stop halfway', async () => {
        const { dances } = await run(null);
        // The square's context reads Reduce motion as on; halfway is the same either way.
        expect(dances).toEqual([{ species: 'Pikachu', at: `${LINE}.dance.0`, opts: { facing: 'up', reducedMotion: true, halfway: true } }]);
    });

    it('strikes the pair at the end', async () => {
        const { removed } = await run('deny');
        expect(removed.sort()).toEqual(['Eevee', 'Pikachu']);
    });

    it('declares the pair it stages, standing (nobody walks), and the little dance for the hero', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        expect(griefTalkAnimations(script)).toEqual([
            { species: 'Pikachu', animations: ['Idle', ...LITTLE_DANCE_ANIMATIONS] },
            { species: 'Eevee', animations: ['Idle'] },
        ]);
        const same = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Eevee', dexNo: 133, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        expect(griefTalkAnimations(same)).toEqual([{ species: 'Eevee', animations: ['Idle', ...LITTLE_DANCE_ANIMATIONS] }]);
    });
});
