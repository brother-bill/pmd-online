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

export function readVisitorSetting(account: number): VisitorSettingNote | null {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(`${VISITOR_SETTING_KEY_PREFIX}${account}`) ?? 'null');
        if (!isRecord(parsed)) return null;
        const { setting, id, slot, pending } = parsed;
        if (!isSetting(setting) || typeof id !== 'string' || typeof slot !== 'number') return null;
        // Anything but a plain "confirmed" is sent again: a repeat is harmless.
        return { setting, id, slot, pending: pending !== false };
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
    return write(account, { setting, id: mintId(), slot: activeSaveSlot(), pending: true });
}

/** Mark change `id` confirmed, or owed again. Does nothing once a newer change replaced it. */
export function markVisitorSetting(account: number, id: string, pending: boolean): void {
    const note = readVisitorSetting(account);
    if (note?.id === id && note.pending !== pending) write(account, { ...note, pending });
}

/** The account the save on this device is known to belong to; null for a guest's, or while a restore is unfinished. */
export function savedHomeOwner(): number | null {
    return readPendingRestore() ? null : readSaveOwner();
}
