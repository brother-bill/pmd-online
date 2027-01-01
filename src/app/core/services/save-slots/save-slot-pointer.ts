import { DEFAULT_SAVE_SLOT, SAVE_SLOT_IDS, parseSaveSlot } from '@singularity/pmd-contracts';
import type { SaveSlotId } from '@singularity/pmd-contracts';

/**
 * Which save slot this device plays, and what it knows about the others
 * (owner 2026-11-03: "a second save state after completing the first
 * campaign. Completely separate saves"). Both slots are open to every player
 * from the first boot since 2026-12-02 (owner: "anyone can use both save
 * slots without having to beat the story"); a pointer stored before then may
 * still carry its old `unlocked` / `devUnlocked` fields, which are ignored.
 *
 * ## One database per slot
 *
 * A slot is a whole RxDB database: slot 1 is `pmd_online_db`, the database
 * every save before slots lives in, untouched; slot 2 is
 * `pmd_online_db_slot2`. Nothing in a save is shared, so nothing has to be
 * split, copied or migrated, and leaving a slot leaves its database exactly
 * as it was. The slot is chosen ONCE, at boot (`DatabaseService` names its
 * database from it), and switching writes the pointer and reloads the page,
 * so no service ever holds state read from the other slot.
 *
 * ## localStorage that describes a save
 *
 * A few notes the game keeps beside the save in localStorage describe the
 * save they were written next to, and are scoped per slot through
 * `slotScopedKey`: the sync stamp (`pmd.sync.lastSynced`), the parked runs it
 * has had (`pmd.sync.runsSeen`) and the ones that ended on it
 * (`pmd.sync.endedHere`), the save's owner,
 * the save revision it was last adopted at (`pmd.sync.revision`: since the
 * player can reset one slot, ticket 5290), the gift accept ledger
 * (`pmd.gifts.accepting`), the guild night rewards being collected
 * (`pmd.guild.night-collect`), the last run's log (`pmd.dungeon.lastRunLog`) and
 * the world map's "You are here" (`pmd.worldMap.here`), the dungeon last
 * entered (`pmd.worldMap.lastDungeon`) and the play time a closed page had not
 * saved (`pmd.playtime.unsaved`).
 * Slot 1 keeps the bare key, so an existing device reads exactly what it
 * wrote before. Account and device notes stay global on purpose: the
 * reconcile lease, the plot loans, the A-OK outbox, the trade secret, the
 * device key, every setting. The party and world rejoin notes
 * are dropped at a switch instead (`SaveSlotsService`).
 *
 * This module is deliberately dependency-free (no Angular, no services):
 * `DatabaseService` and the storage helpers read it before anything else
 * exists.
 */
export const SAVE_SLOT_POINTER_KEY = 'pmd.saveSlots.v1';

/** The database each slot lives in. Slot 1's name is the one every existing save has. */
export function saveDatabaseName(slot: SaveSlotId): string {
    return slot === DEFAULT_SAVE_SLOT ? 'pmd_online_db' : `pmd_online_db_slot${slot}`;
}

export interface SaveSlotPointer {
    /** The slot this device boots into. */
    readonly active: SaveSlotId;
    /** Slots this device has ever booted into, for "Empty" versus "Saved". */
    readonly started: readonly SaveSlotId[];
}

const DEFAULT_POINTER: SaveSlotPointer = {
    active: DEFAULT_SAVE_SLOT,
    started: [DEFAULT_SAVE_SLOT],
};

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** The stored pointer, defaulted field by field; anything unreadable is slot 1. */
export function readSaveSlotPointer(store: Pick<Storage, 'getItem'> | null = storage()): SaveSlotPointer {
    let raw: string | null = null;
    try {
        raw = store?.getItem(SAVE_SLOT_POINTER_KEY) ?? null;
    } catch {
        return DEFAULT_POINTER;
    }
    if (!raw) return DEFAULT_POINTER;
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown> | null;
        if (typeof parsed !== 'object' || parsed === null) return DEFAULT_POINTER;
        const started = Array.isArray(parsed['started'])
            ? SAVE_SLOT_IDS.filter(id => (parsed['started'] as unknown[]).includes(id))
            : [];
        const active = parseSaveSlot(parsed['active']) ?? DEFAULT_SAVE_SLOT;
        return {
            active,
            started: [...new Set<SaveSlotId>([DEFAULT_SAVE_SLOT, ...started, active])].sort((a, b) => a - b),
        };
    } catch {
        return DEFAULT_POINTER;
    }
}

/**
 * Store the pointer; true only when it reads back as written. A switch that
 * could not be recorded must not reload, or the page would come back up in
 * the slot it was leaving and the player would not know why.
 */
export function writeSaveSlotPointer(
    pointer: SaveSlotPointer,
    store: Pick<Storage, 'getItem' | 'setItem'> | null = storage(),
): boolean {
    if (!store) return false;
    const raw = JSON.stringify(pointer);
    try {
        store.setItem(SAVE_SLOT_POINTER_KEY, raw);
        return store.getItem(SAVE_SLOT_POINTER_KEY) === raw;
    } catch {
        return false;
    }
}

/**
 * The slot this page plays, held fixed once a switch has begun: from then on
 * the pointer names the slot the reload will open, while everything still
 * running here belongs to the slot being left. Null until `freezeSaveSlot`.
 */
let frozen: SaveSlotId | null = null;

/**
 * The slot this page plays. Read from the pointer each time (so a spec's
 * fresh localStorage is a fresh answer) until a switch freezes it.
 */
export function activeSaveSlot(): SaveSlotId {
    return frozen ?? readSaveSlotPointer().active;
}

/** Pin `activeSaveSlot` for the rest of this page: the switch is about to reload it. */
export function freezeSaveSlot(slot: SaveSlotId): void {
    frozen = slot;
}

/** Specs only: undo `freezeSaveSlot` (module state outlives a spec in this builder). */
export function unfreezeSaveSlotForTests(): void {
    frozen = null;
}

/**
 * A localStorage key for the active slot's copy of a save-describing note.
 * Slot 1's is the bare key, as it always was.
 */
export function slotScopedKey(key: string, slot: SaveSlotId = activeSaveSlot()): string {
    return slot === DEFAULT_SAVE_SLOT ? key : `${key}@slot${slot}`;
}
