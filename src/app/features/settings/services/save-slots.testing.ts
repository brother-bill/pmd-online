import { signal } from '@angular/core';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import type { SaveSlotPointer } from '../../../core/services/save-slots/save-slot-pointer';
import type { SaveSlotResetBlock, SaveSlotSwitchBlock, SaveSlotsService } from './save-slots.service';
import type { SaveFileService } from './save-file.service';

/**
 * A `SaveSlotsService` for specs that render Settings without caring about
 * save slots: slot 1 in use, slot 2 never played, nothing blocked, every
 * write a no-op that succeeds. The real service reads the save, the account
 * and the dungeon run, which such a spec has no reason to stand up.
 */
export function saveSlotsStub(
    overrides: Partial<{
        pointer: SaveSlotPointer;
        block: SaveSlotSwitchBlock | null;
        resetBlock: SaveSlotResetBlock | null;
        accountBackup: boolean;
        /** Signed in: a reset reaches the account's copy (`resetsAccountCopy`). */
        account: boolean;
        /** Registered Pokémon a picked file would leave on another account (`registeredLeftBehind`). */
        registeredLeftBehind: number;
        /** Roster ids of a picked file the other slot already has (`heldByOtherSlot`). */
        heldByOtherSlot: readonly string[];
        /** Dungeon ids of the runs that sent an SOS (`sosRunDungeons`). */
        sosRunDungeons: string[];
    }> = {},
): Partial<SaveSlotsService> {
    const pointer = signal<SaveSlotPointer>(overrides.pointer ?? { active: 1, started: [1] });
    const block = overrides.block ?? null;
    return {
        active: pointer().active,
        pointer: pointer.asReadonly(),
        switchBlock: () => block,
        resetBlock: () => (overrides.resetBlock === undefined ? block : overrides.resetBlock),
        hasAccountBackup: () => overrides.accountBackup ?? false,
        resetsAccountCopy: () => overrides.account ?? false,
        heldByOtherSlot: () => Promise.resolve(new Set(overrides.heldByOtherSlot)),
        sosRunDungeons: () => Promise.resolve(overrides.sosRunDungeons ?? []),
        registeredLeftBehind: () => overrides.registeredLeftBehind ?? 0,
        started: (slot: SaveSlotId) => slot === 1 || pointer().started.includes(slot),
        refresh: () => undefined,
        switchTo: () => Promise.resolve(false),
        resetActive: () => Promise.resolve('refused'),
    };
}

/**
 * A `SaveFileService` for specs that render Settings without caring about
 * save files: nothing blocked, a download that names a file and writes none,
 * and every picked file refused as unreadable. The real one builds the save
 * through `SyncService`, which such a spec has no reason to stand up.
 */
export function saveFileStub(): Partial<SaveFileService> {
    return {
        downloadBlock: () => null,
        download: () => Promise.resolve({ name: 'pmd-online-2026-12-03.json', signed: false }),
        read: () => Promise.resolve({ ok: false, reason: 'unreadable' }),
        setAside: () => null,
        downloadSetAside: () => Promise.reject(new Error('No set-aside save in this slot')),
    };
}
