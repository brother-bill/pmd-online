import { signal } from '@angular/core';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import type { SaveSlotPointer } from '../../../core/services/save-slots/save-slot-pointer';
import type { SaveSlotResetBlock, SaveSlotSwitchBlock, SaveSlotsService } from './save-slots.service';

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
        started: (slot: SaveSlotId) => slot === 1 || pointer().started.includes(slot),
        refresh: () => undefined,
        switchTo: () => Promise.resolve(false),
        resetActive: () => Promise.resolve('refused'),
    };
}
