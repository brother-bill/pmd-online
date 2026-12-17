import { RescueThanksJournalSchema, settledThanksPastKeep } from '@singularity/pmd-contracts';
import type {
    RescueThanks,
    RescueThanksGift,
    RescueThanksJournal,
    RescueThanksJournalEntry,
} from '@singularity/pmd-contracts';

/**
 * The rescue thank-you journal (`pmdProfile.rescueThanksJournal`, #2027):
 * the durable half of a gift that crosses the server, kept as pure state
 * transitions so every step is unit-tested without a database.
 *
 * Two directions, one rule each:
 *
 * - **Send** — the rescued player's gift leaves the bag or purse only once
 *   the server has ACCEPTED it. The intent is written before the request,
 *   with the `requestId` the request carries, so a lost response is
 *   recovered from the sender receipt (`GET /pmd/rescues/:id/thanks`)
 *   rather than guessed: `intent` → `accepted` → (`debiting` →) `debited`.
 * - **Receive** — the rescuer's gift is added once per thanks id, however
 *   many times the collect call fails and is retried: `queued` → `applied`
 *   → `collected`. `applied` is written in the same profile write as a Poké
 *   credit, and after the item grant's own once-bound for an item, so a
 *   retried collect finds `applied` and adds nothing.
 *
 * A settled entry (a send at `debited`, a receive at `collected`) is pruned
 * once the contract's keep window (`RESCUE_THANKS_KEEP_DAYS`) has passed
 * since its last update (`withoutSettled`, on each hub visit); an unfinished
 * one is kept however old. A journal that does not parse — a newer build's
 * phase, a hand-edited save — is refused whole: nothing is sent, credited,
 * pruned or overwritten on top of it.
 */

export type SendEntry = Extract<RescueThanksJournalEntry, { direction: 'send' }>;
export type ReceiveEntry = Extract<RescueThanksJournalEntry, { direction: 'receive' }>;

/** The journal as stored, or `null` when it cannot be trusted. */
export function readThanksJournal(raw: unknown): RescueThanksJournal | null {
    if (raw === undefined || raw === null) return {};
    const parsed = RescueThanksJournalSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
}

export function sendKey(jobId: number, requestId: string): string {
    return `send:${jobId}:${requestId}`;
}

export function receiveKey(thanksId: number): string {
    return `receive:${thanksId}`;
}

/** The `PendingGrantStore` id an item thank-you is placed under (the contract's). */
export function thanksGrantId(thanksId: number): string {
    return `rescue-thanks:${thanksId}`;
}

/** This job's send entry, if one was ever started. At most one is kept. */
export function sendEntryFor(journal: RescueThanksJournal, jobId: number): SendEntry | null {
    for (const entry of Object.values(journal)) {
        if (entry.direction === 'send' && entry.jobId === jobId) return entry;
    }
    return null;
}

/** Every send that has not reached `debited`, oldest first. */
export function unfinishedSends(journal: RescueThanksJournal): SendEntry[] {
    return Object.values(journal)
        .filter((entry): entry is SendEntry => entry.direction === 'send' && entry.phase !== 'debited')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Received gifts already in the bag or purse whose collect has not landed. */
export function uncollectedReceipts(journal: RescueThanksJournal): ReceiveEntry[] {
    return Object.values(journal)
        .filter((entry): entry is ReceiveEntry => entry.direction === 'receive' && entry.phase === 'applied')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function withEntry(
    journal: RescueThanksJournal,
    entry: RescueThanksJournalEntry,
): RescueThanksJournal {
    const key = entry.direction === 'send'
        ? sendKey(entry.jobId, entry.requestId)
        : receiveKey(entry.thanksId);
    return { ...journal, [key]: entry };
}

/** Drop an intent the server never kept (refused, or another send won). */
export function withoutSend(journal: RescueThanksJournal, entry: SendEntry): RescueThanksJournal {
    const { [sendKey(entry.jobId, entry.requestId)]: _dropped, ...rest } = journal;
    return rest;
}

/**
 * The journal without its settled receipts past the keep window
 * (`settledThanksPastKeep`): the same object when there are none, so a
 * caller can tell a pass that dropped nothing and skip the write.
 */
export function withoutSettled(journal: RescueThanksJournal, nowMs: number): RescueThanksJournal {
    const stale = settledThanksPastKeep(journal, nowMs);
    if (stale.length === 0) return journal;
    const dropped = new Set(stale);
    return Object.fromEntries(Object.entries(journal).filter(([key]) => !dropped.has(key)));
}

export function sendIntent(
    jobId: number,
    requestId: string,
    gift: RescueThanksGift,
    now: string,
): SendEntry {
    return {
        direction: 'send',
        jobId,
        requestId,
        gift,
        thanksId: null,
        phase: 'intent',
        createdAt: now,
        updatedAt: now,
    };
}

export function queuedReceipt(thanks: RescueThanks, now: string): ReceiveEntry {
    return {
        direction: 'receive',
        jobId: thanks.jobId,
        thanksId: thanks.id,
        fromName: thanks.fromName,
        teamName: thanks.teamName,
        gift: thanks.gift,
        phase: 'queued',
        createdAt: now,
        updatedAt: now,
    };
}

/**
 * Re-validate one entry before it is written. The service only builds
 * entries from these helpers, so a failure here is a bug — and writing a
 * journal the cloud save would then refuse is the worse of the two.
 */
export function checkedEntry<T extends RescueThanksJournalEntry>(entry: T): T {
    const parsed = RescueThanksJournalSchema.safeParse(
        { [entry.direction === 'send' ? sendKey(entry.jobId, entry.requestId) : receiveKey(entry.thanksId)]: entry },
    );
    if (!parsed.success) throw new Error(`invalid rescue thanks journal entry: ${parsed.error.message}`);
    return entry;
}
