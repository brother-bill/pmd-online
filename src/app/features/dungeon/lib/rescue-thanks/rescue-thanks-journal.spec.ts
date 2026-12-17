import { RESCUE_THANKS_KEEP_DAYS, RescueThanksJournalSchema } from '@singularity/pmd-contracts';
import type { RescueThanksJournal } from '@singularity/pmd-contracts';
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
    withoutSettled,
} from './rescue-thanks-journal';
import type { ReceiveEntry, SendEntry } from './rescue-thanks-journal';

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

    describe('withoutSettled', () => {
        const DAY_MS = 24 * 60 * 60 * 1000;
        const NOW_MS = Date.parse(NOW);
        /** An ISO stamp `days` before NOW. */
        const ago = (days: number) => new Date(NOW_MS - days * DAY_MS).toISOString();
        const PAST = ago(RESCUE_THANKS_KEEP_DAYS + 1);
        const INSIDE = ago(RESCUE_THANKS_KEEP_DAYS - 1);
        const ANCIENT = ago(365);

        const send = (jobId: number, requestId: string, phase: SendEntry['phase'], updatedAt: string): SendEntry => ({
            ...sendIntent(jobId, requestId, { kind: 'poke', amount: 5 }, ANCIENT),
            phase,
            thanksId: phase === 'intent' ? null : 100 + jobId,
            updatedAt,
        });
        const receive = (thanksId: number, phase: ReceiveEntry['phase'], updatedAt: string): ReceiveEntry => ({
            ...queuedReceipt(
                { id: thanksId, jobId: 1, fromName: 'A', teamName: 'T', gift: { kind: 'poke', amount: 5 }, createdAt: ANCIENT },
                ANCIENT,
            ),
            phase,
            updatedAt,
        });
        const journalOf = (...entries: (SendEntry | ReceiveEntry)[]): RescueThanksJournal =>
            entries.reduce<RescueThanksJournal>((journal, entry) => withEntry(journal, checkedEntry(entry)), {});

        it('drops each settled phase once past the keep window, and keeps it inside', () => {
            const oldDebited = send(1, REQUEST, 'debited', PAST);
            const freshDebited = send(2, OTHER_REQUEST, 'debited', INSIDE);
            const oldCollected = receive(3, 'collected', PAST);
            const freshCollected = receive(4, 'collected', INSIDE);
            const journal = journalOf(oldDebited, freshDebited, oldCollected, freshCollected);

            const kept = withoutSettled(journal, NOW_MS);

            expect(kept).toEqual(journalOf(freshDebited, freshCollected));
            expect(RescueThanksJournalSchema.safeParse(kept).success).toBe(true);
            // The input is not touched
            expect(Object.keys(journal)).toHaveLength(4);
        });

        it('keeps every unfinished phase however old', () => {
            const journal = journalOf(
                send(1, REQUEST, 'intent', ANCIENT),
                send(2, REQUEST, 'accepted', ANCIENT),
                send(3, REQUEST, 'debiting', ANCIENT),
                receive(4, 'queued', ANCIENT),
                receive(5, 'delivering', ANCIENT),
                receive(6, 'applied', ANCIENT),
            );

            expect(withoutSettled(journal, NOW_MS)).toBe(journal);
        });

        it('gives back the same object when nothing is dropped', () => {
            const journal = journalOf(send(1, REQUEST, 'debited', INSIDE), receive(2, 'collected', INSIDE));
            expect(withoutSettled(journal, NOW_MS)).toBe(journal);
            const empty: RescueThanksJournal = {};
            expect(withoutSettled(empty, NOW_MS)).toBe(empty);
            // A clock that cannot be read drops nothing
            const stale = journalOf(receive(3, 'collected', PAST));
            expect(withoutSettled(stale, Number.NaN)).toBe(stale);
        });
    });
});
