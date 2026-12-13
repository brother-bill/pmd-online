import { describe, expect, it } from 'vitest';
import { SCENE_PACK_FORMAT, SCENE_PACK_LIMITS, SCENE_PACK_VERSION } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackAct, ScenePackBlock, ScenePackScene } from '@singularity/pmd-contracts';
import { PackRuntime, packConditionHolds, premiseDefaults, resolvePremises, type PackStep } from './pack-runtime';

/**
 * The pure stepper (doc 90 §2, PS-5's acceptance): order and fall-through,
 * `goto` and `end`, the play cap that ends every loop, premises, pack flags,
 * choices and their memory, and a scene seen in the sitting. No Phaser and
 * no save: a pack in, steps out.
 */

const line = (text: string): ScenePackBlock => ({ kind: 'line', who: 'narrator', say: { text } });
const scene = (id: string, blocks: ScenePackBlock[]): ScenePackScene => ({ id, title: { text: id }, stage: { blank: true }, blocks });
const act = (id: string, scenes: ScenePackScene[]): ScenePackAct => ({ id, title: { text: id }, scenes });

function pack(acts: ScenePackAct[], extra: Partial<ScenePack> = {}): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000000',
        title: { text: 'Test' },
        lang: 'en',
        cast: [],
        premises: [],
        images: [],
        acts,
        start: { act: acts[0]!.id, scene: acts[0]!.scenes[0]!.id },
        ...extra,
    };
}

/** A step as a short word, so a whole sitting reads as one list. */
function word(step: PackStep): string {
    switch (step.kind) {
        case 'scene':
            return `scene:${step.scene.id}`;
        case 'line':
            return 'text' in step.block.say ? step.block.say.text : step.block.say.key;
        case 'direction':
            return `do:${step.block.do}`;
        case 'choice':
            return `choice:${step.block.id}`;
        case 'end':
            return `end:${step.reason}`;
    }
}

/** Play a sitting to its end, answering each choice from `answers` (by choice id; absent: the first option). */
function playAll(runtime: PackRuntime, answers: Record<string, string> = {}): string[] {
    const out: string[] = [];
    for (let guard = 0; guard < 100_000; guard++) {
        const step = runtime.next();
        out.push(word(step));
        if (step.kind === 'choice') runtime.answer(answers[step.block.id] ?? step.block.options[0]!.id);
        if (step.kind === 'end') return out;
    }
    throw new Error('the sitting never ended');
}

describe('PackRuntime: order', () => {
    it('plays the start scene, then falls through scene by scene and act by act, and finishes after the last', () => {
        const runtime = new PackRuntime(
            pack([act('a1', [scene('s1', [line('one')]), scene('s2', [line('two')])]), act('a2', [scene('s3', [line('three')])])]),
        );

        expect(playAll(runtime)).toEqual(['scene:s1', 'one', 'scene:s2', 'two', 'scene:s3', 'three', 'end:finished']);
        expect(runtime.endReason).toBe('finished');
        expect(runtime.next()).toEqual({ kind: 'end', reason: 'finished' });
    });

    it('starts where `start` says, skipping what comes before it', () => {
        const acts = [act('a1', [scene('s1', [line('one')]), scene('s2', [line('two')])])];
        expect(playAll(new PackRuntime(pack(acts, { start: { act: 'a1', scene: 's2' } })))).toEqual(['scene:s2', 'two', 'end:finished']);
    });

    it('stages an empty scene and moves on', () => {
        expect(playAll(new PackRuntime(pack([act('a', [scene('empty', []), scene('s', [line('hi')])])])))).toEqual([
            'scene:empty',
            'scene:s',
            'hi',
            'end:finished',
        ]);
    });

    it('hands directions over in order and keeps `set` to itself', () => {
        const blocks: ScenePackBlock[] = [
            { kind: 'direction', do: 'pause', ms: 100 },
            { kind: 'direction', do: 'set', flag: 'f' },
            { kind: 'direction', do: 'flash', times: 1 },
        ];
        expect(playAll(new PackRuntime(pack([act('a', [scene('s', blocks)])])))).toEqual(['scene:s', 'do:pause', 'do:flash', 'end:finished']);
    });

    it('jumps on `goto`, dropping the rest of the scene, and stops on `end`', () => {
        const runtime = new PackRuntime(
            pack([
                act('a', [
                    scene('s1', [line('before'), { kind: 'goto', act: 'b', scene: 's3' }, line('never')]),
                    scene('s2', [line('skipped')]),
                ]),
                act('b', [scene('s3', [line('landed'), { kind: 'end' }, line('after the end')]), scene('s4', [line('not reached')])]),
            ]),
        );
        expect(playAll(runtime)).toEqual(['scene:s1', 'before', 'scene:s3', 'landed', 'end:end']);
    });

    it('ends as broken on a `goto` to a scene the pack lacks', () => {
        const runtime = new PackRuntime(pack([act('a', [scene('s', [{ kind: 'goto', act: 'a', scene: 'gone' }])])]));
        expect(playAll(runtime)).toEqual(['scene:s', 'end:broken']);
    });
});

describe('PackRuntime: the play cap', () => {
    const loop = () =>
        pack([act('a', [scene('s1', [line('again'), { kind: 'goto', act: 'a', scene: 's2' }]), scene('s2', [{ kind: 'goto', act: 'a', scene: 's1' }])])]);

    it(`ends a goto loop at SCENE_PACK_LIMITS.playedBlocks (${SCENE_PACK_LIMITS.playedBlocks}) blocks, never one more`, () => {
        const runtime = new PackRuntime(loop());
        const steps = playAll(runtime);
        expect(steps.at(-1)).toBe('end:cap');
        expect(runtime.blocksPlayed).toBe(SCENE_PACK_LIMITS.playedBlocks);
        // Every third block played is a line: s1's line and goto, s2's goto.
        expect(steps.filter(step => step === 'again')).toHaveLength(Math.ceil(SCENE_PACK_LIMITS.playedBlocks / 3));
    });

    it('counts nested blocks, gotos and skipped choices, and honors a lower cap', () => {
        const blocks: ScenePackBlock[] = [
            { kind: 'branch', when: { flag: 'nope' }, then: [], otherwise: [line('a'), line('b')] },
            { kind: 'choice', id: 'c', prompt: { text: 'Skip me?' }, skipWhen: { not: { flag: 'nope' } }, options: [{ id: 'o', label: { text: 'O' }, replies: [] }] },
            line('c'),
            line('d'),
        ];
        const runtime = new PackRuntime(pack([act('a', [scene('s', blocks)])]), { cap: 4 });
        // branch, a, b, the skipped choice: four, and `c` would be the fifth.
        expect(playAll(runtime)).toEqual(['scene:s', 'a', 'b', 'end:cap']);
        expect(runtime.blocksPlayed).toBe(4);
    });

    it('lets a sitting of exactly the cap finish on its own', () => {
        const runtime = new PackRuntime(pack([act('a', [scene('s', [line('a'), line('b')])])]), { cap: 2 });
        expect(playAll(runtime)).toEqual(['scene:s', 'a', 'b', 'end:finished']);
    });
});

describe('PackRuntime: premises', () => {
    const premises: ScenePack['premises'] = [
        {
            id: 'side',
            prompt: { text: 'Whose side?' },
            options: [
                { id: 'zapdos', label: { text: 'Zapdos' } },
                { id: 'moltres', label: { text: 'Moltres' } },
                { id: 'none', label: { text: 'Nobody' } },
            ],
            default: 'none',
        },
        { id: 'met', prompt: { text: 'Met?' }, options: [{ id: 'yes', label: { text: 'Yes' } }, { id: 'no', label: { text: 'No' } }], default: 'no' },
    ];
    const blocks: ScenePackBlock[] = [
        { kind: 'branch', when: { premise: 'side', is: 'zapdos' }, then: [line('thunder')], otherwise: [line('quiet')] },
        { kind: 'branch', when: { premise: 'met', is: 'yes' }, then: [line('again')] },
    ];
    const withPremises = () => pack([act('a', [scene('s', blocks)])], { premises });

    it('plays each premise at its default when nobody picks', () => {
        expect(premiseDefaults(withPremises())).toEqual(new Map([['side', 'none'], ['met', 'no']]));
        expect(playAll(new PackRuntime(withPremises()))).toEqual(['scene:s', 'quiet', 'end:finished']);
    });

    it('plays the answers picked, and drops a pick that is not an option or not a premise', () => {
        expect(playAll(new PackRuntime(withPremises(), { premises: { side: 'zapdos', met: 'yes' } }))).toEqual([
            'scene:s',
            'thunder',
            'again',
            'end:finished',
        ]);
        expect(resolvePremises(withPremises(), { side: 'articuno', met: 'yes', stray: 'x' })).toEqual(new Map([['side', 'none'], ['met', 'yes']]));
    });

    it('reads no inherited key as a pick', () => {
        expect(resolvePremises(withPremises(), Object.create({ side: 'zapdos' }) as Record<string, string>).get('side')).toBe('none');
    });
});

describe('PackRuntime: flags, choices and scenes seen', () => {
    it('raises a flag with `set` and reads it later, across a goto', () => {
        const runtime = new PackRuntime(
            pack([
                act('a', [
                    scene('s1', [{ kind: 'direction', do: 'set', flag: 'lamp' }, { kind: 'goto', act: 'a', scene: 's2' }]),
                    scene('s2', [{ kind: 'branch', when: { flag: 'lamp' }, then: [line('lit')], otherwise: [line('dark')] }]),
                ]),
            ]),
        );
        expect(playAll(runtime)).toEqual(['scene:s1', 'scene:s2', 'lit', 'end:finished']);
        expect([...runtime.memory.flags]).toEqual(['lamp']);
    });

    it('asks a choice, plays the picked replies, remembers the answer, and a later branch reads it', () => {
        const blocks: ScenePackBlock[] = [
            {
                kind: 'choice',
                id: 'way',
                prompt: { text: 'Which way?' },
                options: [
                    { id: 'left', label: { text: 'Left' }, replies: [line('to the left')] },
                    { id: 'right', label: { text: 'Right' }, replies: [line('to the right'), { kind: 'goto', act: 'a', scene: 'far' }] },
                ],
            },
            { kind: 'branch', when: { choice: 'way', is: 'left' }, then: [line('left again')] },
        ];
        const acts = [act('a', [scene('s', blocks), scene('far', [{ kind: 'branch', when: { choice: 'way', is: 'right' }, then: [line('far right')] }])])];

        const left = new PackRuntime(pack(acts));
        expect(playAll(left, { way: 'left' })).toEqual(['scene:s', 'choice:way', 'to the left', 'left again', 'scene:far', 'end:finished']);
        expect(left.memory.choices.get('way')).toBe('left');

        expect(playAll(new PackRuntime(pack(acts)), { way: 'right' })).toEqual(['scene:s', 'choice:way', 'to the right', 'scene:far', 'far right', 'end:finished']);
    });

    it('reads an answer it does not offer as its first option, and refuses to step past an unanswered choice', () => {
        const runtime = new PackRuntime(
            pack([act('a', [scene('s', [{ kind: 'choice', id: 'c', prompt: { text: 'Pick' }, options: [{ id: 'one', label: { text: '1' }, replies: [] }, { id: 'two', label: { text: '2' }, replies: [] }] }])])]),
        );
        runtime.next();
        const step = runtime.next();
        expect(step.kind).toBe('choice');
        expect(runtime.waitingChoice?.id).toBe('c');
        expect(() => runtime.next()).toThrow(/waiting for an answer/);
        expect(runtime.answer('nonsense')).toBe('one');
        expect(() => runtime.answer('two')).toThrow(/no choice is waiting/);
        expect(runtime.next()).toEqual({ kind: 'end', reason: 'finished' });
    });

    it('skips a choice whose `skipWhen` holds and records nothing for it', () => {
        const runtime = new PackRuntime(
            pack(
                [act('a', [scene('s', [
                    { kind: 'choice', id: 'shore', prompt: { text: 'Shore?' }, skipWhen: { premise: 'asked', is: 'yes' }, options: [{ id: 'o', label: { text: 'O' }, replies: [line('reply')] }] },
                    line('after'),
                ])])],
                { premises: [{ id: 'asked', prompt: { text: 'Asked?' }, options: [{ id: 'yes', label: { text: 'Y' } }, { id: 'no', label: { text: 'N' } }], default: 'yes' }] },
            ),
        );
        expect(playAll(runtime)).toEqual(['scene:s', 'after', 'end:finished']);
        expect(runtime.memory.choices.size).toBe(0);
    });

    it('takes the newer answer when a looped choice is asked again', () => {
        const runtime = new PackRuntime(
            pack([act('a', [scene('s', [
                { kind: 'choice', id: 'c', prompt: { text: 'Again?' }, options: [{ id: 'yes', label: { text: 'Y' }, replies: [{ kind: 'goto', act: 'a', scene: 's' }] }, { id: 'no', label: { text: 'N' }, replies: [] }] },
            ])])]),
        );
        let asked = 0;
        for (;;) {
            const step = runtime.next();
            if (step.kind === 'choice') runtime.answer(++asked < 3 ? 'yes' : 'no');
            if (step.kind === 'end') break;
        }
        expect(asked).toBe(3);
        expect(runtime.memory.choices.get('c')).toBe('no');
    });

    it('marks a scene seen when it starts, and a branch reads it', () => {
        const runtime = new PackRuntime(
            pack([act('a', [
                scene('s1', [{ kind: 'branch', when: { seen: 's2' }, then: [line('back'), { kind: 'end' }], otherwise: [line('first')] }]),
                scene('s2', [{ kind: 'goto', act: 'a', scene: 's1' }]),
            ])]),
        );
        expect(playAll(runtime)).toEqual(['scene:s1', 'first', 'scene:s2', 'scene:s1', 'back', 'end:end']);
        expect([...runtime.memory.seen].sort()).toEqual(['s1', 's2']);
    });
});

describe('packConditionHolds', () => {
    const memory = {
        premises: new Map([['p', 'a']]),
        flags: new Set(['f']),
        choices: new Map([['c', 'x']]),
        seen: new Set(['s']),
    };

    it('reads each kind, and `all` and `not` over them', () => {
        expect(packConditionHolds({ flag: 'f' }, memory)).toBe(true);
        expect(packConditionHolds({ flag: 'g' }, memory)).toBe(false);
        expect(packConditionHolds({ premise: 'p', is: 'a' }, memory)).toBe(true);
        expect(packConditionHolds({ choice: 'c', is: 'y' }, memory)).toBe(false);
        expect(packConditionHolds({ seen: 's' }, memory)).toBe(true);
        expect(packConditionHolds({ all: [{ flag: 'f' }, { seen: 's' }] }, memory)).toBe(true);
        expect(packConditionHolds({ all: [{ flag: 'f' }, { not: { seen: 's' } }] }, memory)).toBe(false);
    });
});
