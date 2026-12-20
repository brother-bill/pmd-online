import { vi } from 'vitest';
import { enInstant } from '../../../../testing/en-pack';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneStage, StageActor, StagePoint } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import {
    handoutLine,
    playRewardScene,
    rewardSceneAnimations,
    rewardSceneSkip,
    thankerMarks,
} from './reward-scene';
import type {
    RewardSceneContext,
    RewardSceneSpec,
    RewardSceneStaging,
} from './reward-scene';
import { StoryScript } from './story-script';

/**
 * The reward scene's ORDER of beats (owner brief 2026-10-13): who speaks
 * when, that rewards are offered and taken one at a time in the order given,
 * that every taking chimes (the last one with the jingle), and that a grant
 * the caller hands over is made exactly once, before anything is offered.
 */

const SCRIPT = new StoryScript(
    { instant: (key, params) => enInstant(key, params as Record<string, unknown>) },
    {
        hero: { species: 'Charmander', dexNo: 4, name: 'Charmander' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
    },
);

const DEX: Record<string, number> = { Whismur: 293, Arcanine: 59, Growlithe: 58 };

/** Every observable thing the scene did, in order. */
type Beat =
    | { say: (string | StoryLine)[] }
    | { chime: boolean }
    | 'grant'
    | 'hold:start'
    | 'hold:end'
    | { emote: string }
    | 'flash'
    | { sparkle: number }
    | { spawn: string; at: StagePoint }
    | 'remove';

function harness(opts: { reducedMotion?: boolean; staged?: boolean; failSpawn?: string } = {}) {
    const beats: Beat[] = [];
    const actors: StageActor[] = [];
    const player = { x: 200, y: 100, displayHeight: 40 };

    const stage = {
        async spawn(species: string, at: StagePoint) {
            beats.push({ spawn: species, at: { ...at } });
            if (species === opts.failSpawn) return null;
            const sprite = { ...at };
            const actor = {
                sprite,
                setAlpha: vi.fn(),
                fadeTo: vi.fn(async () => undefined),
                walkTo: vi.fn(async (to: StagePoint) => {
                    sprite.x = to.x;
                    sprite.y = to.y;
                }),
                faceToward: vi.fn(),
                get position() {
                    return { x: sprite.x, y: sprite.y };
                },
            };
            actors.push(actor as unknown as StageActor);
            return actor as unknown as StageActor;
        },
        remove: () => beats.push('remove'),
    } as unknown as CutsceneStage;

    const director = {
        emote: async (_target: unknown, glyph: string) => void beats.push({ emote: glyph }),
        flashWhite: async () => void beats.push('flash'),
        sparkle: async (_target: unknown, count = 6) => void beats.push({ sparkle: count }),
    } as unknown as CutsceneDirector;

    const staging: RewardSceneStaging | null =
        opts.staged === false ? null : { stage, director, playerSprite: player };

    const ctx: RewardSceneContext = {
        script: SCRIPT,
        say: async lines => {
            beats.push({ say: lines });
            return {};
        },
        hold: async work => {
            beats.push('hold:start');
            try {
                return await work();
            } finally {
                beats.push('hold:end');
            }
        },
        speaker: species => ({ species, dexNo: DEX[species] ?? 0, name: species }),
        itemName: id => ({ oran_berry: 'Oran Berry', joy_seed: 'Joy Seed' })[id] ?? id,
        staging,
        reducedMotion: opts.reducedMotion ?? false,
        chime: last => void beats.push({ chime: last }),
    };
    return { beats, actors, ctx, player };
}

const SPEC: RewardSceneSpec = {
    thankers: [
        { species: 'Growlithe', lines: [{ key: 'story.reward.thanks.client.1' }] },
        {
            species: 'Arcanine',
            lines: [{ key: 'story.reward.thanks.rescued.1', emotion: 'Joyous' }],
        },
    ],
    narration: ['Growlithe tackles his grandfather.'],
    rewards: [
        { kind: 'money', amount: 700 },
        { kind: 'item', itemId: 'oran_berry' },
        { kind: 'rp', amount: 35 },
    ],
};

function said(beats: Beat[]): (string | StoryLine)[][] {
    return beats.flatMap(beat => (typeof beat === 'object' && 'say' in beat ? [beat.say] : []));
}

function textOf(line: string | StoryLine): string {
    return typeof line === 'string' ? line : line.text;
}

describe('playRewardScene', () => {
    it('reads the narration, then every thanker in order, each in their own voice', async () => {
        const { beats, ctx } = harness();
        await playRewardScene(ctx, SPEC);

        const [opening] = said(beats);
        expect(opening.map(textOf)).toEqual([
            'Growlithe tackles his grandfather.',
            enInstant('story.reward.thanks.client.1', { player: 'Charmander' }),
            enInstant('story.reward.thanks.rescued.1'),
        ]);
        const voices = opening.map(line => (typeof line === 'string' ? undefined : line.speaker));
        expect(voices).toEqual([
            undefined,
            { dexNo: 58, name: 'Growlithe', emotion: 'Happy', species: 'Growlithe' },
            { dexNo: 59, name: 'Arcanine', emotion: 'Joyous', species: 'Arcanine' },
        ]);
    });

    it('offers the rewards one per confirm, in order, chiming each — the jingle on the last', async () => {
        const { beats, ctx } = harness();
        const outcome = await playRewardScene(ctx, SPEC);

        const start = beats.indexOf('hold:start');
        const end = beats.indexOf('hold:end');
        const handout = beats.slice(start + 1, end).filter(
            beat => typeof beat === 'object' && ('say' in beat || 'chime' in beat),
        );
        expect(handout).toEqual([
            { say: [{ text: enInstant('story.reward.handout.money', { giver: 'Growlithe', amount: '700' }) }] },
            { chime: false },
            { say: [{ text: enInstant('story.reward.handout.item', { giver: 'Growlithe', item: 'Oran Berry' }) }] },
            { chime: false },
            { say: [{ text: enInstant('story.reward.handout.rp', { giver: 'Growlithe', amount: '35' }) }] },
            { chime: true },
        ]);
        expect(outcome).toEqual({ granted: true, accepted: SPEC.rewards });
    });

    it('celebrates once, after the last reward is taken and the box has let go', async () => {
        const { beats, ctx } = harness();
        await playRewardScene(ctx, SPEC);

        const end = beats.indexOf('hold:end');
        expect(beats.filter(beat => beat === 'flash')).toHaveLength(1);
        expect(beats.indexOf('flash')).toBeGreaterThan(end);
        // Small sparkles for the rewards before the last, one big one after
        const sparkles = beats.filter(
            (beat): beat is { sparkle: number } => typeof beat === 'object' && 'sparkle' in beat,
        );
        expect(sparkles.map(s => s.sparkle)).toEqual([6, 6, 12]);
    });

    it("Skip during the thanks ends the scene there: no handout, no flourish, the thankers leave, and a grant is still made", async () => {
        const { beats, ctx } = harness();
        const skip = rewardSceneSkip();
        const grant = vi.fn(async () => void beats.push('grant'));
        ctx.say = async lines => {
            beats.push({ say: lines });
            skip.skip();
            return {};
        };
        const outcome = await playRewardScene(ctx, { ...SPEC, grant, skip });

        expect(said(beats)).toHaveLength(1);
        expect(grant).toHaveBeenCalledTimes(1);
        expect(beats).not.toContain('flash');
        expect(beats.filter(beat => typeof beat === 'object' && 'chime' in beat)).toEqual([]);
        expect(beats.filter(beat => beat === 'remove')).toHaveLength(2);
        expect(outcome).toEqual({ granted: true, accepted: [] });
    });

    it('Skip mid-handout stops at the reward on screen: it is not counted as taken, and nothing more is offered', async () => {
        const { beats, ctx } = harness();
        const skip = rewardSceneSkip();
        let lines = 0;
        ctx.say = async batch => {
            beats.push({ say: batch });
            // The opening, then the first reward taken; Skip on the second.
            if (++lines === 3) skip.skip();
            return {};
        };
        const outcome = await playRewardScene(ctx, { ...SPEC, skip });

        expect(said(beats)).toHaveLength(3);
        expect(outcome.accepted).toEqual([SPEC.rewards[0]]);
        expect(beats.filter(beat => typeof beat === 'object' && 'chime' in beat)).toEqual([{ chime: false }]);
        expect(beats).not.toContain('flash');
    });

    it('a scene of a batch already skipped reads nothing', async () => {
        const { beats, ctx } = harness();
        const skip = rewardSceneSkip();
        skip.skip();
        const outcome = await playRewardScene(ctx, { ...SPEC, skip });
        expect(said(beats)).toEqual([]);
        expect(outcome.accepted).toEqual([]);
    });

    it('makes a handed-over grant exactly once, after the thanks and before the first offer', async () => {
        const { beats, ctx } = harness();
        const grant = vi.fn(async () => void beats.push('grant'));
        await playRewardScene(ctx, { ...SPEC, grant });

        expect(grant).toHaveBeenCalledTimes(1);
        const at = beats.indexOf('grant');
        const firstSay = beats.findIndex(beat => typeof beat === 'object' && 'say' in beat);
        expect(at).toBeGreaterThan(firstSay);
        expect(at).toBeLessThan(beats.indexOf('hold:start'));
    });

    it('offers nothing when the grant is refused, and the thankers still leave', async () => {
        const { beats, ctx } = harness();
        const outcome = await playRewardScene(ctx, { ...SPEC, grant: async () => false });

        expect(outcome).toEqual({ granted: false, accepted: [] });
        expect(said(beats)).toHaveLength(1);
        expect(beats.some(beat => typeof beat === 'object' && 'chime' in beat)).toBe(false);
        expect(beats.filter(beat => beat === 'remove')).toHaveLength(2);
    });

    it('stages every thanker in a row in front of the player, walking up from behind it', async () => {
        const { beats, ctx, actors, player } = harness();
        await playRewardScene(ctx, SPEC);

        const marks = thankerMarks(player, 2);
        const spawns = beats.filter(
            (beat): beat is { spawn: string; at: StagePoint } =>
                typeof beat === 'object' && 'spawn' in beat,
        );
        expect(spawns.map(s => s.spawn)).toEqual(['Growlithe', 'Arcanine']);
        for (const [i, s] of spawns.entries()) {
            expect(s.at.x).toBe(marks[i].x);
            expect(s.at.y).toBeGreaterThan(marks[i].y);
            expect(actors[i].walkTo).toHaveBeenCalledWith(marks[i]);
            expect(actors[i].faceToward).toHaveBeenCalledWith(player);
        }
        expect(marks[0].x + marks[1].x).toBe(2 * player.x);
        expect(beats.filter(beat => typeof beat === 'object' && 'emote' in beat)).toHaveLength(2);
    });

    it('under reduced motion: stands them on their marks, no emote, sparkle or flash — the sounds stay', async () => {
        const { beats, ctx, actors, player } = harness({ reducedMotion: true });
        await playRewardScene(ctx, SPEC);

        const marks = thankerMarks(player, 2);
        const spawns = beats.filter(
            (beat): beat is { spawn: string; at: StagePoint } =>
                typeof beat === 'object' && 'spawn' in beat,
        );
        expect(spawns.map(s => s.at)).toEqual(marks);
        for (const actor of actors) expect(actor.walkTo).not.toHaveBeenCalled();
        expect(
            beats.filter(
                beat =>
                    beat === 'flash' ||
                    (typeof beat === 'object' && ('sparkle' in beat || 'emote' in beat)),
            ),
        ).toEqual([]);
        expect(beats.filter(beat => typeof beat === 'object' && 'chime' in beat)).toHaveLength(3);
    });

    it('a thanker whose sprite will not load still speaks', async () => {
        const { beats, ctx } = harness({ failSpawn: 'Arcanine' });
        await playRewardScene(ctx, SPEC);

        expect(said(beats)[0]).toHaveLength(3);
        expect(beats.filter(beat => beat === 'remove')).toHaveLength(1);
    });

    it('plays as dialogue alone where there is no map to stage on', async () => {
        const { beats, ctx } = harness({ staged: false });
        const outcome = await playRewardScene(ctx, SPEC);

        expect(outcome.accepted).toEqual(SPEC.rewards);
        expect(beats.some(beat => typeof beat === 'object' && 'spawn' in beat)).toBe(false);
        expect(beats.includes('flash')).toBe(false);
    });

    it('with no rewards, is a thank-you: no handout line, no chime, no flourish', async () => {
        const { beats, ctx } = harness();
        await playRewardScene(ctx, { ...SPEC, rewards: [] });

        expect(said(beats)).toHaveLength(1);
        expect(beats.some(beat => typeof beat === 'object' && 'chime' in beat)).toBe(false);
        expect(beats.includes('flash')).toBe(false);
    });
});

describe('handoutLine', () => {
    it('names the giver, and says "for your team" when there is none', () => {
        const name = (id: string) => (id === 'joy_seed' ? 'Joy Seed' : id);
        expect(handoutLine(SCRIPT, { kind: 'item', itemId: 'joy_seed', count: 2 }, 'Audino', name).text).toBe(
            enInstant('story.reward.handout.items', { giver: 'Audino', item: 'Joy Seed', count: '2' }),
        );
        expect(handoutLine(SCRIPT, { kind: 'money', amount: 50 }, null, name).text).toBe(
            enInstant('story.reward.handout_anon.money', { amount: '50' }),
        );
        expect(handoutLine(SCRIPT, { kind: 'rp', amount: 30 }, null, name).text).toBe(
            enInstant('story.reward.handout_anon.rp', { amount: '30' }),
        );
    });
});

describe('rewardSceneAnimations', () => {
    it('declares each species once, with the walk set', () => {
        expect(
            rewardSceneAnimations({
                thankers: [
                    { species: 'Whismur', lines: [] },
                    { species: 'Whismur', lines: [] },
                ],
            }),
        ).toEqual([{ species: 'Whismur', animations: ['Idle', 'Walk'] }]);
    });
});
