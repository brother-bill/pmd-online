import { activeSaveSlot } from '../../../core/services/save-slots/save-slot-pointer';
import { readPendingRestore, readSaveOwner } from '../../../core/services/sync/save-owner';
import { isRecord } from '../../../shared/lib/util/is-record';
import { mintId } from '../../../shared/lib/util/mint-id';
import type { HomeVisibility } from '../../../shared/lib/home-snapshot/home-snapshot';

/**
 * Who may visit, as the player last set it here, and whether the server has
 * confirmed it (doc 22 §6.2). `HomeService` writes it before it sends a
 * change and clears `pending` only on the answer to that very change, so a
 * request that got no answer is sent again later, a reload in between or not.
 *
 * ## localStorage, one key per account
 *
 * Not the save: the note is about an ACCOUNT's copy on the server, and a
 * save can be restored, reset, parked or swapped for another account's while
 * the note must stay (and stay with the account it belongs to). A field on
 * the home or a new `pmdLocal` kind would also cost a schema bump. A key of
 * its own per account means two tabs, or two accounts, never overwrite each
 * other's note in one shared object.
 */
const VISITOR_SETTING_KEY_PREFIX = 'pmd.home.visitorSetting.';

export interface VisitorSettingNote {
    readonly setting: HomeVisibility;
    /** One per change: an answer clears `pending` only for the change it was sent for. */
    readonly id: string;
    /** The save slot whose home the change was made for. */
    readonly slot: number;
    /** The server has not confirmed it yet. */
    readonly pending: boolean;
    /**
     * The widest setting the server may still hold, as far as this browser
     * knows; null when it does not. The server's own once it has answered.
     */
    readonly atServer: HomeVisibility | null;
    /** The player was warned that this change has not arrived. */
    readonly warned: boolean;
}

/** From nobody to everybody. */
const WIDTH: Readonly<Record<HomeVisibility, number>> = { private: 0, friends: 1, public: 2 };

function isSetting(value: unknown): value is HomeVisibility {
    return typeof value === 'string' && Object.hasOwn(WIDTH, value);
}

/** Does `setting` let in fewer people than `other`? */
export function isNarrower(setting: HomeVisibility, other: HomeVisibility): boolean {
    return WIDTH[setting] < WIDTH[other];
}

function widest(a: HomeVisibility | null, b: HomeVisibility): HomeVisibility {
    return a !== null && isNarrower(b, a) ? a : b;
}

export function readVisitorSetting(account: number): VisitorSettingNote | null {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(`${VISITOR_SETTING_KEY_PREFIX}${account}`) ?? 'null');
        if (!isRecord(parsed)) return null;
        const { setting, id, slot, pending, atServer, warned } = parsed;
        if (!isSetting(setting) || typeof id !== 'string' || typeof slot !== 'number') return null;
        // Anything but a plain "confirmed" is sent again: a repeat is harmless.
        return { setting, id, slot, pending: pending !== false, atServer: isSetting(atServer) ? atServer : null, warned: warned === true };
    } catch {
        return null;
    }
}

function write(account: number, note: VisitorSettingNote): VisitorSettingNote | null {
    const key = `${VISITOR_SETTING_KEY_PREFIX}${account}`;
    const raw = JSON.stringify(note);
    try {
        localStorage.setItem(key, raw);
        return localStorage.getItem(key) === raw ? note : null;
    } catch {
        return null;
    }
}

/** A new change, not confirmed yet. Null when the browser would not keep it. */
export function noteVisitorSetting(account: number, setting: HomeVisibility): VisitorSettingNote | null {
    const before = readVisitorSetting(account);
    // A change that got no answer may have landed all the same.
    const atServer = before?.pending ? widest(before.atServer, before.setting) : (before?.atServer ?? before?.setting ?? null);
    // The same choice picked again is no new thing to be warned about.
    const warned = before?.pending === true && before.warned && before.setting === setting;
    return write(account, { setting, id: mintId(), slot: activeSaveSlot(), pending: true, atServer, warned });
}

/** Update the note of change `id`. Does nothing once a newer change replaced it. */
export function markVisitorSetting(
    account: number,
    id: string,
    patch: Partial<Pick<VisitorSettingNote, 'pending' | 'atServer' | 'warned'>>,
): void {
    const note = readVisitorSetting(account);
    if (note?.id === id) write(account, { ...note, ...patch });
}

/** The server may hold `setting` too, whatever the change still owed is. */
export function widenVisitorSetting(account: number, setting: HomeVisibility): void {
    const note = readVisitorSetting(account);
    if (note?.pending) write(account, { ...note, atServer: widest(note.atServer, setting) });
}

/** Does this change close the home to somebody the server may still let in? */
export function closesToSomebody(note: VisitorSettingNote): boolean {
    return note.atServer !== null && isNarrower(note.setting, note.atServer);
}

/** The account the save on this device is known to belong to; null for a guest's, or while a restore is unfinished. */
export function savedHomeOwner(): number | null {
    return readPendingRestore() ? null : readSaveOwner();
}
