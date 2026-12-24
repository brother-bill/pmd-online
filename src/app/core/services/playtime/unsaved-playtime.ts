import type { SaveSlotId } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';
import { mintId } from '../../../shared/lib/util/mint-id';
import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * Play time counted and not yet in the save when a page went away (#7815's
 * finding): a write started on `pagehide` never reaches the database when
 * the player does not come back, because the browser ends the page first.
 * localStorage is synchronous, so a note put there does.
 *
 * **A note is a promise about one number, not an amount to add**: "this
 * device's entry in the save stood at `base`, and these seconds bring it to
 * `base + seconds`" (`raisePlaytime`). Settling it twice, from two tabs, or
 * after a write that landed after all changes nothing the second time.
 *
 * One key per note, so two tabs closing together never overwrite each
 * other's: `pmd.playtime.unsaved`, slot-scoped, then the account the save
 * belongs to (`save-owner.ts`; `guest` for nobody's) and an id.
 */
export const UNSAVED_PLAYTIME_KEY = 'pmd.playtime.unsaved';

export interface UnsavedPlaytime {
    /** The localStorage key it is under. */
    readonly key: string;
    /** This device's entry in the save before these seconds. */
    readonly base: number;
    /** Whole seconds counted on top of it. */
    readonly seconds: number;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function slotPrefix(slot: SaveSlotId): string {
    return `${slotScopedKey(UNSAVED_PLAYTIME_KEY, slot)}:`;
}

function ownerPrefix(slot: SaveSlotId, owner: number | null): string {
    return `${slotPrefix(slot)}${owner ?? 'guest'}:`;
}

function keysUnder(store: Storage, prefix: string): string[] {
    return Array.from({ length: store.length }, (_, i) => store.key(i))
        .filter((key): key is string => key?.startsWith(prefix) ?? false);
}

function parseNote(key: string, raw: string | null): UnsavedPlaytime | null {
    try {
        const parsed: unknown = JSON.parse(raw ?? 'null');
        if (!isRecord(parsed)) return null;
        const { base, seconds } = parsed;
        if (!Number.isSafeInteger(base) || !Number.isSafeInteger(seconds)) return null;
        if ((base as number) < 0 || (seconds as number) <= 0) return null;
        return { key, base: base as number, seconds: seconds as number };
    } catch {
        return null;
    }
}

/** Keep `seconds` for the save of `owner` in `slot`. True only when the note reads back. */
export function writeUnsavedPlaytime(slot: SaveSlotId, owner: number | null, base: number, seconds: number): boolean {
    const store = storage();
    if (!store) return false;
    const key = `${ownerPrefix(slot, owner)}${mintId()}`;
    const raw = JSON.stringify({ base, seconds });
    try {
        store.setItem(key, raw);
        return store.getItem(key) === raw;
    } catch {
        return false;
    }
}

/** The notes for the save of `owner` in `slot`, lowest base first: the order they were counted in. */
export function readUnsavedPlaytime(slot: SaveSlotId, owner: number | null): UnsavedPlaytime[] {
    try {
        const store = storage();
        if (!store) return [];
        return keysUnder(store, ownerPrefix(slot, owner))
            .map(key => parseNote(key, store.getItem(key)))
            .filter(note => note !== null)
            .sort((a, b) => a.base - b.base);
    } catch {
        return [];
    }
}

/** These notes are in the save. */
export function removeUnsavedPlaytime(notes: readonly UnsavedPlaytime[]): void {
    try {
        for (const { key } of notes) storage()?.removeItem(key);
    } catch {
        /* a note left behind is settled again, which adds nothing */
    }
}

/** The save in `slot` was replaced: no note there describes it any more, whoever's it was. */
export function forgetUnsavedPlaytime(slot: SaveSlotId): void {
    try {
        const store = storage();
        if (!store) return;
        for (const key of keysUnder(store, slotPrefix(slot))) store.removeItem(key);
    } catch {
        /* a note left behind does not fit the new save's entry (`raisePlaytime`) */
    }
}
