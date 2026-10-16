import { RescueThanksJournalSchema } from '@singularity/pmd-contracts';
import {
    checkedEntry,
    queuedReceipt,
    readThanksJournal,
    receiveKey,
    sendEntryFor,
    sendIntent,
    sendKey,
    thanksGrantId,
    uncollectedReceipts,
    unfinishedSends,
    withEntry,
    withoutSend,
} from './rescue-thanks-journal';

const NOW = '2026-10-16T12:00:00.000Z';
const REQUEST = '6cc67019-fc4d-4e88-a080-1fc395a1a1f1';
const OTHER_REQUEST = '0b8a1c5e-6f0f-4e43-9d4b-1c2f0a9e7d11';

describe('rescue thank-you journal', () => {
    it('reads an absent journal as empty and refuses one it cannot parse', () => {
        expect(readThanksJournal(undefined)).toEqual({});
        expect(readThanksJournal(null)).toEqual({});
        // A phase this build does not know: fail closed, never act on it
        const newer = { [sendKey(7, REQUEST)]: { ...sendIntent(7, REQUEST, { kind: 'poke', amount: 5 }, NOW), phase: 'refunded' } };
        expect(readThanksJournal(newer)).toBeNull();
        // A key that does not match its entry
        expect(readThanksJournal({ 'send:8:x': sendIntent(7, REQUEST, { kind: 'poke', amount: 5 }, NOW) })).toBeNull();
    });

    it('keys entries the contract way and builds only entries the contract accepts', () => {
        const intent = sendIntent(7, REQUEST, { kind: 'item', itemId: 'oran_berry' }, NOW);
        const receipt = queuedReceipt(
            { id: 9, jobId: 7, fromName: 'Brave Charizard #4821', teamName: 'Lampkeepers', gift: { kind: 'poke', amount: 50 }, createdAt: NOW },
            NOW,
        );
        const journal = withEntry(withEntry({}, intent), receipt);
        expect(Object.keys(journal)).toEqual([`send:7:${REQUEST}`, 'receive:9']);
        expect(RescueThanksJournalSchema.safeParse(journal).success).toBe(true);
        expect(receiveKey(9)).toBe('receive:9');
        expect(thanksGrantId(9)).toBe('rescue-thanks:9');
        expect(() => checkedEntry({ ...intent, phase: 'accepted' as const })).toThrow(/thanks ID/);
    });

    it('finds the one send for a job, lists the unfinished ones, and drops an intent', () => {
        const first = sendIntent(7, REQUEST, { kind: 'poke', amount: 5 }, NOW);
        const done = { ...sendIntent(8, OTHER_REQUEST, { kind: 'poke', amount: 5 }, NOW), phase: 'debited' as const, thanksId: 3 };
        const journal = withEntry(withEntry({}, first), done);
        expect(sendEntryFor(journal, 7)).toEqual(first);
        expect(sendEntryFor(journal, 99)).toBeNull();
        expect(unfinishedSends(journal)).toEqual([first]);
        expect(withoutSend(journal, first)).toEqual({ [sendKey(8, OTHER_REQUEST)]: done });
    });

    it('lists only received gifts that were added but not yet collected', () => {
        const base = queuedReceipt(
            { id: 4, jobId: 1, fromName: 'A', teamName: 'T', gift: { kind: 'poke', amount: 5 }, createdAt: NOW },
            NOW,
        );
        const applied = { ...base, phase: 'applied' as const };
        const collected = { ...base, thanksId: 5, phase: 'collected' as const };
        const journal = withEntry(withEntry(withEntry({}, { ...base, thanksId: 6 }), applied), collected);
        expect(uncollectedReceipts(journal)).toEqual([applied]);
    });
});
