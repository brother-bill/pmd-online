import { computed, signal } from '@angular/core';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import type { SaveSlotPointer } from '../../../core/services/save-slots/save-slot-pointer';
import type { SaveSlotSwitchBlock, SaveSlotsService } from './save-slots.service';

/**
 * A `SaveSlotsService` for specs that render Settings without caring about
 * save slots: slot 1 in use, slot 2 locked, nothing blocked, every write a
 * no-op that succeeds. The real service reads the save and the dungeon run,
 * which such a spec has no reason to stand up.
 */
export function saveSlotsStub(
    overrides: Partial<{ pointer: SaveSlotPointer; block: SaveSlotSwitchBlock | null }> = {},
): Partial<SaveSlotsService> {
    const pointer = signal<SaveSlotPointer>(
        overrides.pointer ?? { active: 1, unlocked: false, devUnlocked: false, started: [1] },
    );
    const secondUnlocked = computed(() => {
        const current = pointer();
        return current.unlocked || current.devUnlocked || current.started.includes(2);
    });
    return {
        active: pointer().active,
        pointer: pointer.asReadonly(),
        secondUnlocked,
        switchBlock: () => overrides.block ?? null,
        started: (slot: SaveSlotId) => slot === 1 || pointer().started.includes(slot),
        unlocked: (slot: SaveSlotId) => slot === 1 || secondUnlocked(),
        refresh: () => Promise.resolve(),
        setDevUnlocked: (on: boolean) => {
            pointer.set({ ...pointer(), devUnlocked: on });
            return true;
        },
        switchTo: () => Promise.resolve(false),
    };
}
