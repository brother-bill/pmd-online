import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import type { BossEncounterContext } from './boss-cutscene';
import { keeperSceneKeys, playKeeperIntro, playKeeperOutro, type KeeperSceneSpec } from './keeper-scene';
import {
    LATIAS_FIRST,
    LATIAS_HOME_CHOICE_ID,
    LATIAS_REVISIT,
    LATIAS_WILD_FIRST,
    LATIAS_WILD_REVISIT,
} from './keeper-scenes.act2';
import en from '../../../../../public/i18n/en.json';

/**
 * A2-2b, Pitfall Valley (doc 68 §2.4), matched to the café (A2-2a,
 * `act2-cafe-cutscene.spec.ts`): Latias is waiting in plain sight, speaks
 * with her own face, and asks her question after the test, and neither her
 * invisible staging nor the café's old wording comes back.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const LATIAS = { rosterId: 'boss', species: 'Latias', dexNo: 380, level: 30 };

/** Every director/music/sfx call resolves at once: only the lines and the sprite matter. */
function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

/** The Phaser scene a mood pokes (camera, tweens): every call returns another, and a tween completes at once. */
function deepNoop(): unknown {
    const target = () => undefined;
    return new Proxy(target, {
        get: (_t, prop) => {
            if (prop === 'then') return undefined;
            if (prop === Symbol.toPrimitive) return () => 0;
            return deepNoop();
        },
        apply: () => deepNoop(),
    });
}

interface Said {
    key: string;
    speaker: string | undefined;
    thought?: boolean;
}

function harness(pick: 'stay' | 'come' = 'stay') {
    const said: Said[] = [];
    const sprite = { x: 0, y: 0, active: true, setAlpha: vi.fn() };
    const shadow = { x: 0, y: 0, setAlpha: vi.fn() };
    const latias = { sprite, shadow, destroy: vi.fn() };
    const spawnLoneBoss = vi.fn(async () => latias);
    const setChoice = vi.fn(async () => undefined);
    const ctx = {
        director: noop(),
        music: noop(),
        sfx: noop(),
        player: { sprite: {}, turnLocked: false, cinematicWalkTo: async () => undefined, face: () => undefined },
        playerDexNo: HERO.dexNo,
        boss: LATIAS,
        dungeonId: 'pitfall-valley',
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        say: async (lines: (string | StoryLine)[]) => {
            for (const line of lines) if (typeof line !== 'string') said.push({ key: line.text, speaker: line.speaker?.name, ...(line.thought ? { thought: true } : {}) });
            return {};
        },
        partyChoice: async (asked: { promptKey: string; optionKeys: string[]; speaker?: { name?: string } }) => {
            said.push({ key: asked.promptKey, speaker: asked.speaker?.name });
            return asked.optionKeys.includes(pick) ? pick : asked.optionKeys[0];
        },
        spawnLoneBoss,
        spawn: async () => null,
        passWithoutFight: async () => undefined,
        awardMoney: vi.fn(),
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: deepNoop(),
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
    } as unknown as BossEncounterContext;
    return { ctx, said, latias, spawnLoneBoss, setChoice, memory: { setChoice } };
}

const keyOf = (line: unknown): string[] => (line && typeof line === 'object' && 'key' in line ? [(line as { key: string }).key] : []);

describe('A2-2b, Latias at Pitfall Valley (doc 68 §2.4)', () => {
    it('places Latias in plain sight on the ledge, never faded out', async () => {
        const { ctx, latias, spawnLoneBoss } = harness();
        await playKeeperIntro(ctx, LATIAS_FIRST);
        expect(spawnLoneBoss).toHaveBeenCalledWith({ x: 5, y: 2 });
        expect(latias.sprite.setAlpha).not.toHaveBeenCalledWith(0);
        expect(latias.shadow.setAlpha).not.toHaveBeenCalledWith(0);
        for (const spec of [LATIAS_FIRST, LATIAS_REVISIT, LATIAS_WILD_FIRST, LATIAS_WILD_REVISIT]) expect(spec.mood).not.toBe('unseen');
    });

    it('says the test in order, with Latias speaking as herself', async () => {
        const { ctx, said } = harness();
        await playKeeperIntro(ctx, LATIAS_FIRST);
        const expected = [...LATIAS_FIRST.intro, ...LATIAS_FIRST.challenge].flatMap(keyOf);
        expect(said.map(line => line.key)).toEqual(expected);
        expect(said.filter(line => /\.latias\.first\.(intro\.[2468]|challenge\.1)$/.test(line.key)).map(line => line.speaker)).toEqual(
            Array(4).fill('Latias'),
        );
        expect(said.find(line => line.key.endsWith('intro.3'))?.speaker).toBe('Pal');
        expect(said.find(line => line.key.endsWith('intro.5'))?.speaker).toBe('Hero');
    });

    for (const pick of ['stay', 'come'] as const) {
        it(`asks her question after the test, and "${pick}" plays its whole reply and is recorded`, async () => {
            const { ctx, said, memory, setChoice } = harness(pick);
            await playKeeperOutro(ctx, LATIAS_FIRST, memory);
            const replies = LATIAS_FIRST.outroChoice!.replies[pick];
            const expected = [
                ...LATIAS_FIRST.outro.flatMap(keyOf),
                'story.keeper.latias.first.ask',
                ...replies.flatMap(keyOf),
                'story.keeper.latias.first.reward',
            ];
            expect(said.map(line => line.key)).toEqual(expected);
            expect(said.find(line => line.key === 'story.keeper.latias.first.ask')?.speaker).toBe('Latias');
            expect(setChoice).toHaveBeenCalledWith(LATIAS_HOME_CHOICE_ID, pick);
        });
    }

    it("plays the hero's thought before her question as a thought, in the hero's own box (doc 14 §4a)", async () => {
        const { ctx, said } = harness();
        await playKeeperOutro(ctx, LATIAS_FIRST, harness().memory);
        const thoughts = said.filter(line => line.thought);
        expect(thoughts).toEqual([{ key: 'story.keeper.latias.first.outro.3', speaker: 'Hero', thought: true }]);
        // Thought, then asked: the thought is the last thing before the question.
        const asked = said.findIndex(line => line.key === 'story.keeper.latias.first.ask');
        expect(said[asked - 1]).toEqual(thoughts[0]);
    });

    it('keeps her question and both answers word for word (doc 68 §2.4)', () => {
        const first = en.story.keeper.latias.first;
        expect(first.outro['2']).toBe('He told me to stay home. He said it was because he loves me.');
        expect(first.ask).toBe('Should I stay?');
        expect(first['ask-opt'].stay).toBe("Stay. He's right to want you safe.");
        expect(first['ask-opt'].come).toBe('Come with us.');
        // The consequences Northern Range reads: she keeps a cup poured for him, or she comes along.
        expect(first.reply.stay['2']).toContain('cup of tea poured for him');
        // "Come" says where she will be, since she is not in the party on the
        // way up (Act 2 review 2026-11-29: "right behind you" left the team
        // asking where she was): at the gray's edge, which Latios's floor
        // repeats when she sweeps in.
        expect(first.reply.come['3']).toContain('wait at its edge');
        expect(en.story.keeper.latios.first.come['0']).toContain('where she said she');
    });

    it("holds her to the café's promise before she asks, and says why she stays when she does (Act 2 review 2026-11-29)", () => {
        const first = en.story.keeper.latias.first;
        expect(first.outro['1b']).toContain('At the café');
        expect(first.reply.stay['1b']).toContain('Are you sure?');
        expect(first.reply.stay['1c']).toContain('he asked me to stay');
        // Latios's floor says it again for a player who skipped her floor.
        expect(en.story.keeper.latios.first.stay['2']).toContain('you asked her to stay');
    });

    it('never says she is unseen, names her brother, or uses the old café wording', () => {
        const scenes: KeeperSceneSpec[] = [LATIAS_FIRST, LATIAS_REVISIT, LATIAS_WILD_FIRST, LATIAS_WILD_REVISIT];
        const lookup = (key: string): string =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en) as string;
        const forbidden = [
            'unseen',
            'invisible',
            "can't see",
            "won't see",
            'voice from the café',
            'cold room',
            'graypatch',
            'politest',
            'ghost',
            'latios',
        ];
        for (const spec of scenes) {
            for (const key of keeperSceneKeys(spec)) {
                const text = lookup(key);
                expect(typeof text, key).toBe('string');
                for (const word of forbidden) expect(text.toLowerCase(), `${key}: "${word}"`).not.toContain(word);
            }
        }
    });
});
