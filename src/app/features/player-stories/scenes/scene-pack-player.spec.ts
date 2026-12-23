import { describe, expect, it } from 'vitest';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, type ScenePack, type ScenePackBlock } from '@singularity/pmd-contracts';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PackSpeech } from '../lib/pack-speech';
import { ScenePackPlayer, type PackPartyHooks, type PackPartyPoint, type PackStage } from './scene-pack-player';

/**
 * The player's half above the stage (doc 90 §2, PS-5): lines that follow
 * one another share one box batch, a direction or a choice closes it, a
 * choice's answer goes back to the stepper, premises are asked first when
 * asked to be, a missing picture's words are said, and the stage comes down
 * however the sitting ends.
 */

const script = new StoryScript(
    { instant: (key: string) => `[${key}]` },
    { hero: { species: 'Pikachu', dexNo: 25, name: 'Pika' }, partner: { species: 'Eevee', dexNo: 133, name: 'Vee' } },
);

const say = (text: string): ScenePackBlock => ({ kind: 'line', who: 'narrator', say: { text } });

function pack(blocks: ScenePackBlock[], extra: Partial<ScenePack> = {}): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000000',
        title: { text: 'T' },
        lang: 'en',
        cast: [],
        premises: [],
        images: [],
        acts: [{ id: 'a', title: { text: 'A' }, scenes: [{ id: 's', title: { text: 'S' }, stage: { blank: true }, blocks }] }],
        start: { act: 'a', scene: 's' },
        ...extra,
    };
}

function harness(answers: Record<string, string> = {}, opts: { failOn?: string; activeFor?: number; onSay?: (lines: StoryLine[]) => void } = {}) {
    const log: string[] = [];
    const batches: StoryLine[][] = [];
    let calls = 0;
    const stage: PackStage = {
        setScene: async (_act, scene) => {
            log.push(`scene:${scene.id}`);
            return { missingPicture: scene.stage && 'image' in scene.stage ? { id: 'p', hash: '0'.repeat(64), alt: { text: 'A well' }, width: 320, height: 180 } : null };
        },
        direct: async block => {
            log.push(`do:${block.do}`);
            if (block.do === opts.failOn) throw new Error('stage broke');
        },
        speaking: line => log.push(`speaking:${line.text}`),
        strike: async () => void log.push('strike'),
    };
    const player = new ScenePackPlayer({
        say: async (lines): Promise<StoryTextResult> => {
            batches.push(lines);
            log.push(`say:${lines.map(line => line.text).join('|')}`);
            opts.onSay?.(lines);
            const picks: StoryTextResult = {};
            for (const line of lines) if (line.choice) picks[line.choice.id] = answers[line.choice.id] ?? line.choice.options[0]!.key;
            return picks;
        },
        stage,
        speech: new PackSpeech({ cast: [], lang: 'en' }, { script, teamName: 'Team T', speciesName: species => species }),
        isActive: () => opts.activeFor === undefined || calls++ < opts.activeFor,
    });
    return { player, log, batches };
}

describe('ScenePackPlayer', () => {
    it('says consecutive lines as one batch, and a direction closes it', async () => {
        const { player, log } = harness();
        const result = await player.play(pack([say('one'), say('two'), { kind: 'direction', do: 'flash', times: 1 }, say('three')]));

        expect(log.filter(entry => !entry.startsWith('speaking:'))).toEqual(['scene:s', 'say:one|two', 'do:flash', 'say:three', 'strike']);
        expect(result.reason).toBe('finished');
        expect(result.blocksPlayed).toBe(4);
    });

    it('tells the stage who speaks each line before it is said', async () => {
        const { player, log } = harness();
        await player.play(pack([say('hi')]));
        expect(log.indexOf('speaking:hi')).toBeLessThan(log.indexOf('say:hi'));
    });

    it('asks a choice in the box, hands its answer to the stepper and plays its replies', async () => {
        const { player, log, batches } = harness({ c: 'b' });
        const result = await player.play(
            pack([
                say('before'),
                {
                    kind: 'choice',
                    id: 'c',
                    prompt: { text: 'Which?' },
                    asker: 'partner',
                    options: [
                        { id: 'a', label: { text: 'A' }, replies: [say('chose a')] },
                        { id: 'b', label: { text: 'B' }, replies: [say('chose b')] },
                    ],
                },
            ]),
        );
        expect(log.filter(entry => entry.startsWith('say:'))).toEqual(['say:before', 'say:Which?', 'say:chose b']);
        expect(batches[1]![0]!.choice).toEqual({ id: 'c', options: [{ key: 'a', label: 'A', lang: 'en' }, { key: 'b', label: 'B', lang: 'en' }] });
        expect(batches[1]![0]!.speaker).toMatchObject({ name: 'Vee', who: 'partner' });
        expect(result.choices.get('c')).toBe('b');
    });

    it('asks a `{ prompt }` as a one-option question in the box, never on the stage', async () => {
        const { player, log, batches } = harness();
        await player.play(pack([{ kind: 'direction', do: 'prompt', say: { key: 'k.show' }, answer: { key: 'k.go' } }]));
        expect(log).not.toContain('do:prompt');
        expect(batches[0]![0]).toEqual({ text: '[k.show]', choice: { id: 'prompt', options: [{ key: 'go', label: '[k.go]' }] } });
    });

    it('asks each premise first when told to, and keeps a default for one closed unanswered', async () => {
        const premises: ScenePack['premises'] = [
            { id: 'p1', prompt: { text: 'First?' }, options: [{ id: 'x', label: { text: 'X' } }, { id: 'y', label: { text: 'Y' } }], default: 'x' },
            { id: 'p2', prompt: { text: 'Second?' }, options: [{ id: 'm', label: { text: 'M' } }, { id: 'n', label: { text: 'N' } }], default: 'n' },
        ];
        const blocks: ScenePackBlock[] = [{ kind: 'branch', when: { premise: 'p1', is: 'y' }, then: [say('y it is')] }];
        const asked = harness({ p1: 'y' });
        const result = await asked.player.play(pack(blocks, { premises }), { premises: 'ask' });
        expect(asked.log.filter(entry => entry.startsWith('say:'))).toEqual(['say:First?', 'say:Second?', 'say:y it is']);
        expect(result.premises).toEqual(new Map([['p1', 'y'], ['p2', 'm']]));

        const given = harness();
        const silent = await given.player.play(pack(blocks, { premises }), { premises: { p1: 'y' } });
        expect(given.log.filter(entry => entry.startsWith('say:'))).toEqual(['say:y it is']);
        expect(silent.premises).toEqual(new Map([['p1', 'y'], ['p2', 'n']]));
    });

    it('says a missing picture\'s words when its scene comes up', async () => {
        const { player, log } = harness();
        const withPicture = pack([say('then')]);
        withPicture.acts[0]!.scenes[0]!.stage = { image: 'p' };
        await player.play(withPicture);
        expect(log.filter(entry => entry.startsWith('say:'))).toEqual(['say:[story.playerStories.player.pictureMissing]|A well', 'say:then']);
    });

    it('stops when the sitting is no longer active, and still strikes the stage', async () => {
        const { player, log } = harness({}, { activeFor: 3 });
        const result = await player.play(pack([say('a'), { kind: 'direction', do: 'flash', times: 1 }, say('b'), say('c')]));
        expect(result.reason).toBe('left');
        expect(log.at(-1)).toBe('strike');
        expect(log).not.toContain('say:b|c');
    });

    it('strikes the stage when a direction throws, and lets the error through', async () => {
        const { player, log } = harness({}, { failOn: 'shake' });
        await expect(player.play(pack([{ kind: 'direction', do: 'shake', strength: 'light' }]))).rejects.toThrow('stage broke');
        expect(log.at(-1)).toBe('strike');
    });

    it('ends at the play cap on a goto loop, saying what it said before', async () => {
        const { player } = harness();
        const loop = pack([say('again'), { kind: 'goto', act: 'a', scene: 's' }]);
        const result = await player.play(loop, { cap: 10 });
        expect(result.reason).toBe('cap');
        expect(result.blocksPlayed).toBe(10);
    });

    describe('with the party (doc 90 §9)', () => {
        const fork = (local: boolean): ScenePackBlock => ({
            kind: 'choice',
            id: 'way',
            prompt: { text: 'Which way?' },
            ...(local ? { local: true as const } : {}),
            options: [
                { id: 'left', label: { text: 'Left' }, replies: [say('went left')] },
                { id: 'right', label: { text: 'Right' }, replies: [say('went right')] },
            ],
        });

        function hooks(verdict = 'right', stopAt?: number) {
            const reached: PackPartyPoint[] = [];
            const votes: { id: string; visit: number }[] = [];
            let began: ReadonlyMap<string, string> | null = null;
            const party: PackPartyHooks = {
                begin: premises => {
                    began = premises;
                },
                reach: point => {
                    reached.push(point);
                    return Promise.resolve(stopAt === undefined || point.step < stopAt);
                },
                vote: (block, visit, line) => {
                    votes.push({ id: block.id, visit });
                    return { line, verdict: Promise.resolve(verdict) };
                },
            };
            return { party, reached, votes, began: () => began };
        }

        it('reaches each scene and choice with the blocks taken so far, and plays the vote\'s verdict over its own pick', async () => {
            const { player, log } = harness({ way: 'left' });
            const { party, reached, votes, began } = hooks('right');
            const result = await player.play(pack([say('one'), say('two'), fork(false)]), { party });

            expect(began()).toEqual(new Map());
            expect(reached).toEqual([{ scene: 's', step: 0 }, { scene: 's', step: 3 }]);
            expect(votes).toEqual([{ id: 'way', visit: 1 }]);
            expect(log.filter(entry => entry.startsWith('say:'))).toEqual(['say:one|two', 'say:Which way?', 'say:went right']);
            expect(result.choices.get('way')).toBe('right');
        });

        it('asks a local choice on this client alone: no vote', async () => {
            const { player, log } = harness({ way: 'left' });
            const { party, votes } = hooks('right');
            await player.play(pack([fork(true)]), { party });

            expect(votes).toEqual([]);
            expect(log).toContain('say:went left');
        });

        it('counts each time a looped choice is asked, so each is a new vote', async () => {
            const { player } = harness();
            const { party, votes } = hooks('left');
            await player.play(pack([fork(false), { kind: 'goto', act: 'a', scene: 's' }]), { party, cap: 9 });

            expect(votes.map(vote => vote.visit)).toEqual([1, 2, 3]);
        });

        it('stops where the party says to, and still strikes the stage', async () => {
            const { player, log } = harness();
            const { party } = hooks('left', 1);
            const result = await player.play(pack([say('one'), fork(false), say('never')]), { party });

            expect(result.reason).toBe('left');
            expect(log).not.toContain('say:Which way?');
            expect(log.at(-1)).toBe('strike');
        });

        it('ends a guest\'s sitting at the box it left from (Stop watching, doc 90 §9.1): no direction and no line after it', async () => {
            let left = false;
            const { player, log } = harness({}, { onSay: lines => (left ||= lines.some(line => line.text === 'one')) });
            const { party, reached } = hooks();
            const result = await player.play(pack([say('one'), say('two'), { kind: 'direction', do: 'flash', times: 1 }, say('three'), fork(false)]), {
                party: { ...party, left: () => left },
            });

            expect(result.reason).toBe('left');
            expect(log.filter(entry => entry.startsWith('say:') || entry.startsWith('do:'))).toEqual(['say:one|two']);
            expect(reached).toEqual([{ scene: 's', step: 0 }]);
            expect(log.at(-1)).toBe('strike');
        });

        it('leaves a party vote from its box without waiting for a verdict that is not coming', async () => {
            let left = false;
            const { player, log } = harness({}, { onSay: lines => (left ||= lines.some(line => line.text === 'Which way?')) });
            const party: PackPartyHooks = {
                reach: () => Promise.resolve(true),
                vote: (_block, _visit, line) => ({ line, verdict: new Promise<string>(() => undefined) }),
                left: () => left,
            };
            const result = await player.play(pack([fork(false), say('never')]), { party });

            expect(result.reason).toBe('left');
            expect(result.choices.size).toBe(0);
            expect(log).not.toContain('say:never');
            expect(log.at(-1)).toBe('strike');
        });
    });
});
