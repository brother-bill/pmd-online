import { isRecord } from '../../../shared/lib/util/is-record';
import type { PmdPendingGrant } from '../database/database.service';
import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * The runs that ended on this device, by the name the save lists them under
 * (`runs-over.ts`), with what only this device knows of each:
 *
 * - what its bag's leftovers are owed under (`bagOwedId`) and when it ended,
 *   so a cloud save that has the whole of that bag, home or still in the run,
 *   is not added to (`PendingGrantStore.forget`);
 * - whether a copy that says it ended has left here (`told`), answered or
 *   not. From then on a cloud save's word that it is over can be this
 *   device's own, which does not count what was never in a copy, so nothing
 *   is given up on that word.
 *
 * localStorage, for `last-synced.ts`'s reason: a restore replaces the save,
 * and this is about the one it replaced. With no account in the key, since a
 * name is one run's. A note that is not there keeps today's rule: what is
 * owed stays owed.
 */
export const ENDED_HERE_KEY = 'pmd.sync.endedHere';

/** As many as the save lists (`RUNS_OVER_KEPT`). About 5 KB. */
const ENDED_HERE_KEPT = 64;

export interface EndedHere {
    readonly name: string;
    /** `bagOwedId` of its bag with no item, or null when nothing of it can be owed. */
    readonly owed: string | null;
    /** When all of it was home or owed: a later run on the same seed can owe under the same id. */
    readonly at: string;
    readonly told?: true;
}

export function readEndedHere(): EndedHere[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(slotScopedKey(ENDED_HERE_KEY)) ?? '[]') as unknown;
        return Array.isArray(parsed) ? parsed.filter(isNote) : [];
    } catch {
        return [];
    }
}

/**
 * The first time this build finds a save on the device, its parked runs are an
 * older build's, which cannot say which visit of a party's run each is:
 * `nameless` is to take their names (`runs-over.ts`). Once, as long as the
 * notes can be kept.
 */
export async function namesRunsHere(nameless: () => Promise<void>): Promise<void> {
    try {
        if (localStorage.getItem(slotScopedKey(ENDED_HERE_KEY)) !== null) return;
    } catch {
        /* unreadable: as the first time, every time */
    }
    await nameless();
    write([]);
}

function isNote(value: unknown): value is EndedHere {
    return isRecord(value) && typeof value['name'] === 'string' && typeof value['at'] === 'string'
        && (value['owed'] === null || typeof value['owed'] === 'string');
}

function write(notes: readonly EndedHere[]): void {
    const key = slotScopedKey(ENDED_HERE_KEY);
    try {
        localStorage.setItem(key, JSON.stringify(notes.slice(-ENDED_HERE_KEPT)));
    } catch {
        try {
            // Full or disabled. An old note that does not say `told` would give something up: none is better
            localStorage.removeItem(key);
        } catch {
            /* nothing readable is left either */
        }
    }
}

/** A run brought back by a restore can end here twice; the word that left here the first time is still out there. */
export function noteEndedHere(note: Omit<EndedHere, 'told'>): void {
    const notes = readEndedHere();
    const told = notes.some(({ name, told: before }) => name === note.name && before);
    write([...notes.filter(({ name }) => name !== note.name), { ...note, ...(told ? { told: true as const } : {}) }]);
}

/** A copy of the save that lists these runs as over is leaving this device. */
export function noteEndedTold(names: ReadonlySet<string>): void {
    const notes = readEndedHere();
    if (notes.some(note => names.has(note.name) && !note.told)) {
        write(notes.map(note => (names.has(note.name) ? { ...note, told: true as const } : note)));
    }
}

export function toldEnded(): ReadonlySet<string> {
    return new Set(readEndedHere().filter(note => note.told).map(note => note.name));
}

/** Is a ledger row what had no room of that run's bag? */
export function owedByRun({ owed, at }: EndedHere): (grant: Pick<PmdPendingGrant, 'id' | 'createdAt'>) => boolean {
    return ({ id, createdAt }) => owed !== null && id.startsWith(owed) && createdAt <= at;
}
