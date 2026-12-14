import type { LedgerCast, LedgerEntry } from './scene-ledger';
import { sceneSuggestLines } from './scene-suggest-lines';

const NIB: LedgerCast = { species: 'pichu', dexNo: 172, name: 'Nib' };

describe('sceneSuggestLines (#6273)', () => {
    it('lists every line, prompt, option, reply and both sides of a branch once each, in script order', () => {
        const scene: LedgerEntry[] = [
            { kind: 'line', who: 'narrator', key: 'story.t.open' },
            { kind: 'line', who: 'hero', key: 'story.t.think', thought: true },
            {
                kind: 'choice',
                choiceId: 'c1',
                promptKey: 'story.t.ask',
                who: NIB,
                options: [
                    {
                        id: 'yes',
                        labelKey: 'story.t.opt.yes',
                        replies: [
                            { kind: 'line', who: NIB, key: 'story.t.reply.yes' },
                            { kind: 'line', who: 'partner', key: 'story.t.reply.both' },
                        ],
                    },
                    {
                        id: 'no',
                        labelKey: 'story.t.opt.no',
                        // The same closing line under both options: listed once, under the first.
                        replies: [{ kind: 'line', who: 'partner', key: 'story.t.reply.both' }],
                    },
                ],
            },
            {
                kind: 'branch',
                when: { flag: 'met-nib' },
                then: [{ kind: 'line', who: NIB, key: 'story.t.again' }],
                otherwise: [
                    { kind: 'line', who: NIB, key: 'story.t.first' },
                    // A line on both sides of the branch, and one the scene already said.
                    { kind: 'line', who: 'narrator', key: 'story.t.open' },
                ],
            },
            { kind: 'branch', when: { beat: 'act1.x' }, then: [{ kind: 'line', who: { voice: 'story.voice.all' }, key: 'story.t.cheer' }] },
        ];

        const rows = sceneSuggestLines(scene);

        expect(rows.map(row => [row.kind, row.key])).toEqual([
            ['line', 'story.t.open'],
            ['line', 'story.t.think'],
            ['prompt', 'story.t.ask'],
            ['option', 'story.t.opt.yes'],
            ['line', 'story.t.reply.yes'],
            ['line', 'story.t.reply.both'],
            ['option', 'story.t.opt.no'],
            ['line', 'story.t.again'],
            ['line', 'story.t.first'],
            ['line', 'story.t.cheer'],
        ]);
    });

    it('carries the speaker and the thought mark; an option is the player’s own answer, with no speaker', () => {
        const rows = sceneSuggestLines([
            { kind: 'line', who: 'hero', key: 'story.t.think', thought: true },
            {
                kind: 'choice',
                choiceId: 'c1',
                promptKey: 'story.t.ask',
                who: NIB,
                options: [{ id: 'ok', labelKey: 'story.t.opt.ok', replies: [] }],
            },
        ]);

        expect(rows).toEqual([
            { key: 'story.t.think', kind: 'line', who: 'hero', thought: true },
            { key: 'story.t.ask', kind: 'prompt', who: NIB, thought: false },
            { key: 'story.t.opt.ok', kind: 'option', who: null, thought: false },
        ]);
    });

    it('is empty for a scene with no entries', () => {
        expect(sceneSuggestLines([])).toEqual([]);
    });
});
