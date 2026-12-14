import { describe, expect, it, vi } from 'vitest';
import type { StoryLine, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { BossEncounterContext, WitnessedSceneSkip } from './boss-cutscene';
import {
    playKeeperIntro,
    playKeeperOutro,
    WITNESSED_SKIP_OPTIONS,
    WITNESSED_SKIP_PROMPT_KEY,
    type KeeperBeat,
    type KeeperMemory,
    type KeeperSceneSpec,
} from './keeper-scene';

/**
 * The skip for a key scene this save witnessed early (doc 68 §3.8: "when
 * they reach that point on their own, the scene is marked seen and offers a
 * skip, and their choices for it are asked then"). The boss floor hands the
 * offer over as `BossEncounterContext.witnessedSkip` (solo, the beat due,
 * witnessed: `party-story-witness.spec.ts`); here the Keeper runner asks it
 * once, before the scene, in the story box's own choice, and a skip drops
 * the blocks while every choice, the fight's hand-off and the reward stay.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const BOSS_TILE = { x: 5, y: 2 };

const line = (key: string): KeeperBeat => ({ who: 'keeper', key });

/** A scene with every block, both choices, a condition that reads an earlier choice, and a gift. */
const SCENE: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        line('intro.1'),
        { when: { choice: 'earlier', is: 'kind' }, lines: [line('intro.kind')], otherwise: [line('intro.plain')] },
        { emote: 'keeper', glyph: '!' },
        line('intro.2'),
    ],
    choice: {
        id: 'scene-ask',
        promptKey: 'ask',
        options: ['a', 'b'],
        replies: { a: [line('reply.a')], b: [line('reply.b')] },
    },
    challenge: [line('challenge.1')],
    outro: [line('outro.1')],
    outroChoice: {
        id: 'scene-after',
        promptKey: 'after-ask',
        options: ['x', 'y'],
        replies: { x: [line('after-reply.x')], y: [line('after-reply.y')] },
        skipWhen: { choice: 'earlier', is: 'asked-already' },
    },
    reward: { key: 'reward' },
    parting: [line('parting.1')],
    after: [line('after.1')],
};

/** Every block line the scene says when watched, in order (the save remembers nothing). */
const BLOCK_LINES = ['intro.1', 'intro.plain', 'intro.2', 'challenge.1', 'outro.1', 'parting.1', 'after.1'];

function part(x: number, y: number) {
    return { x, y, active: true, displayHeight: 24, setAlpha: vi.fn(), setPosition: vi.fn() };
}

function actor() {
    const sprite = part(tileToWorld(BOSS_TILE.x), tileToWorld(BOSS_TILE.y));
    return {
        sprite,
        shadow: part(sprite.x, sprite.y),
        driver: { playWalk: vi.fn(), setIdle: vi.fn(), playNamed: vi.fn(), hasAnimationInManifest: () => true, getAnimDurationMs: () => 300 },
        destroy: vi.fn(),
    };
}

function harness(opts: { skip?: WitnessedSceneSkip; answer?: 'watch' | 'skip'; choices?: Record<string, string> } = {}) {
    const said: string[] = [];
    const skipAsks: StoryLine[] = [];
    const recorded: Record<string, string> = {};
    const memory: KeeperMemory = {
        getChoice: async id => opts.choices?.[id] ?? null,
        setChoice: async (id, option) => void (recorded[id] = option),
    };
    const director = {
        rumble: vi.fn(() => 0),
        wait: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        fadeToWhite: vi.fn(async () => undefined),
        fadeFromWhite: vi.fn(async () => undefined),
        stripeWipe: vi.fn(async () => undefined),
        clearStripes: vi.fn(),
        exclaim: vi.fn(async () => undefined),
        emote: vi.fn(async () => undefined),
        sparkle: vi.fn(async () => undefined),
        panTo: vi.fn(async () => undefined),
    };
    const tweens = {
        add: vi.fn((config: { onComplete?: () => void }) => config.onComplete?.()),
        killTweensOf: vi.fn(),
    };
    const partyChoice = vi.fn(async (asked: { step: string; optionKeys: string[] }) => asked.optionKeys[1]);
    const awardMoney = vi.fn();
    const passWithoutFight = vi.fn(async () => undefined);
    const say = vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
        const result: StoryTextResult = {};
        for (const entry of lines) {
            if (typeof entry === 'string') continue;
            if (entry.choice?.id === 'witnessed-skip') {
                skipAsks.push(entry);
                result[entry.choice.id] = opts.answer ?? 'watch';
                continue;
            }
            said.push(entry.text);
        }
        return result;
    });
    const ctx = {
        director,
        music: { play: vi.fn(), stop: vi.fn(async () => undefined) },
        sfx: { play: vi.fn(async () => undefined) },
        player: {
            sprite: part(tileToWorld(5), tileToWorld(5)),
            turnLocked: false,
            direction: 'up',
            currentGridPosition: { x: 5, y: 5 },
            cinematicWalkTo: vi.fn(async () => undefined),
            cinematicStandAt: vi.fn(),
            cinematicPlayOnce: vi.fn(async () => undefined),
            preloadAnimations: vi.fn(async () => undefined),
            face: vi.fn(),
        },
        playerDexNo: HERO.dexNo,
        boss: { species: 'Raikou', dexNo: 243 },
        dungeonId: 'test',
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        say,
        partyChoice,
        spawnLoneBoss: vi.fn(async () => actor()),
        spawn: vi.fn(async () => actor()),
        passWithoutFight,
        awardMoney,
        storyRewardOwed: () => true,
        dungeonLevel: 50,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: BOSS_TILE,
        scene: { tweens, cameras: { main: { stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn(), fadeOut: vi.fn() } } },
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
        reducedMotion: () => true,
        ...(opts.skip ? { witnessedSkip: opts.skip } : {}),
    } as unknown as BossEncounterContext;
    return { ctx, memory, said, skipAsks, recorded, partyChoice, awardMoney, passWithoutFight, director, say };
}

/** The whole scene, intro then outro, on one offer, as the boss floor plays it. */
async function playScene(h: ReturnType<typeof harness>, spec: KeeperSceneSpec = SCENE): Promise<void> {
    await playKeeperIntro(h.ctx, spec, h.memory);
    if (!spec.pass) await playKeeperOutro(h.ctx, spec, h.memory);
}

describe('the skip for a witnessed Keeper scene (doc 68 §3.8)', () => {
    it('with no offer (a party, a scene never witnessed), nothing is asked and the scene plays in full', async () => {
        const h = harness();
        await playScene(h);
        expect(h.skipAsks).toEqual([]);
        expect(h.said.filter(text => BLOCK_LINES.includes(text))).toEqual(BLOCK_LINES);
    });

    it('asks once, before the scene, as a two-option story box choice: watch first, then skip', async () => {
        const skip: WitnessedSceneSkip = { skipped: null };
        const h = harness({ skip, answer: 'watch' });
        await playScene(h);
        expect(h.skipAsks).toHaveLength(1);
        const [asked] = h.skipAsks;
        expect(asked.text).toBe(WITNESSED_SKIP_PROMPT_KEY);
        expect(asked.choice?.options.map(option => option.key)).toEqual([...WITNESSED_SKIP_OPTIONS]);
        expect(asked.choice?.options.map(option => option.label)).toEqual([
            `${WITNESSED_SKIP_PROMPT_KEY}-opt.watch`,
            `${WITNESSED_SKIP_PROMPT_KEY}-opt.skip`,
        ]);
        // It is the first box of the scene: before the Keeper's first line.
        expect(h.say.mock.calls[0][0]).toEqual([asked]);
        expect(skip.skipped).toBe(false);
        // Asked through this client's own box, never the party vote.
        expect(h.partyChoice.mock.calls.map(([asked]) => asked.step)).toEqual(['scene-ask', 'scene-after']);
    });

    it('watch plays the scene unchanged', async () => {
        const plain = harness();
        await playScene(plain);
        const watched = harness({ skip: { skipped: null }, answer: 'watch' });
        await playScene(watched);
        expect(watched.said).toEqual(plain.said);
        expect(watched.recorded).toEqual(plain.recorded);
        expect(watched.director.emote).toHaveBeenCalledTimes(plain.director.emote.mock.calls.length);
    });

    it('skip drops every block, and still asks and records each choice, says its reply, hands over to the fight and pays the gift', async () => {
        const skip: WitnessedSceneSkip = { skipped: null };
        const h = harness({ skip, answer: 'skip' });
        await playScene(h);
        expect(skip.skipped).toBe(true);
        expect(h.skipAsks).toHaveLength(1);
        // No block line and no block staging (the intro's `{ emote }`).
        expect(h.said.filter(text => BLOCK_LINES.includes(text))).toEqual([]);
        expect(h.director.emote).not.toHaveBeenCalled();
        // Both choices are this save's to make, and recorded on it.
        expect(h.partyChoice.mock.calls.map(([asked]) => asked.step)).toEqual(['scene-ask', 'scene-after']);
        expect(h.recorded).toEqual({ 'scene-ask': 'b', 'scene-after': 'y' });
        // The answer's reply is new to this save, so it is said; and the gift.
        expect(h.said).toEqual(['reply.b', 'after-reply.y', 'reward']);
        expect(h.awardMoney).toHaveBeenCalledTimes(1);
        // The intro still ends on the fight's white, with the stripes.
        expect(h.director.stripeWipe).toHaveBeenCalledTimes(1);
    });

    it('a skipped scene still reads the save for a choice it may not ask', async () => {
        const h = harness({ skip: { skipped: null }, answer: 'skip', choices: { earlier: 'asked-already' } });
        await playScene(h);
        expect(h.partyChoice.mock.calls.map(([asked]) => asked.step)).toEqual(['scene-ask']);
        expect(h.recorded).toEqual({ 'scene-ask': 'b' });
    });

    it('the outro asks when its intro never did, and only once', async () => {
        const skip: WitnessedSceneSkip = { skipped: null };
        const h = harness({ skip, answer: 'skip' });
        await playKeeperOutro(h.ctx, SCENE, h.memory);
        expect(h.skipAsks).toHaveLength(1);
        expect(h.said).toEqual(['after-reply.y', 'reward']);
        await playKeeperOutro(h.ctx, SCENE, h.memory);
        expect(h.skipAsks).toHaveLength(1);
    });

    it('a passed scene skipped: its choices and gift, then the floor passes', async () => {
        const passed: KeeperSceneSpec = { ...SCENE, pass: true };
        const h = harness({ skip: { skipped: null }, answer: 'skip' });
        await playScene(h, passed);
        expect(h.said).toEqual(['reply.b', 'after-reply.y', 'reward']);
        expect(h.recorded).toEqual({ 'scene-ask': 'b', 'scene-after': 'y' });
        expect(h.passWithoutFight).toHaveBeenCalledTimes(1);
    });
});

// Not the skip: the runner's line mapping, on this file's harness.
describe("the Keeper runner hands a line's voice to the story box (StoryLine.voice, doc 71 §5)", () => {
    it('says a bound line bound and a free line free, and a line with no voice with none', async () => {
        const voiced: KeeperSceneSpec = {
            mood: 'calm',
            intro: [{ who: 'keeper', key: 'intro.bound', voice: 'bound' }],
            challenge: [{ who: 'keeper', key: 'challenge.plain' }],
            outro: [
                { who: 'keeper', key: 'outro.free', voice: 'free' },
                { who: 'keeper', key: 'outro.thought', voice: 'free', thought: true },
            ],
        };
        const h = harness();
        await playScene(h, voiced);
        const lines = h.say.mock.calls.flatMap(([batch]) => batch).filter((entry): entry is StoryLine => typeof entry !== 'string');
        const voiceOf = (key: string) => lines.find(entry => entry.text === key);
        expect(voiceOf('intro.bound')?.voice).toBe('bound');
        expect(voiceOf('outro.free')?.voice).toBe('free');
        expect(voiceOf('outro.thought')).toMatchObject({ voice: 'free', thought: true });
        expect(voiceOf('challenge.plain')).toBeDefined();
        expect(voiceOf('challenge.plain')).not.toHaveProperty('voice');
    });
});
