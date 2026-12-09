import { signal, type Provider } from '@angular/core';
import {
    assignQuickSlot,
    clearQuickSlot,
    emptyQuickSlots,
    type QuickSlotAssignment,
} from '../../lib/quick-slots/quick-slots';
import { QuickSlotsService } from './quick-slots.service';

/** What `quickSlotsStub` hands a spec: the provider, and the slots to read or set. */
export interface QuickSlotsStub {
    readonly provider: Provider;
    /** The slots as they are now (what the strip and the ground menu read). */
    slots(): QuickSlotAssignment;
    /** Set the slots outright, as a `load()` of another save would. */
    set(slots: readonly (string | null)[]): void;
    /** How many times `load()` was called. */
    loads(): number;
}

/**
 * A `QuickSlotsService` for specs of the HUD and the ground menu (#6105):
 * the model's own rules (`assignQuickSlot`, `clearQuickSlot`) over a signal,
 * with no save behind it. The real store's save round trip has its own
 * spec (`quick-slots.service.spec.ts`).
 *
 * `initial` is a partial list: the slots it leaves out are empty.
 */
export function quickSlotsStub(initial: readonly (string | null)[] = []): QuickSlotsStub {
    const state = signal<QuickSlotAssignment>(emptyQuickSlots().map((empty, slot) => initial[slot] ?? empty));
    let loads = 0;
    const service: Pick<QuickSlotsService, 'slots' | 'load' | 'assign' | 'clear'> = {
        slots: state.asReadonly(),
        load: () => {
            loads++;
            return Promise.resolve();
        },
        assign: (slot, itemKey) => {
            state.set(assignQuickSlot(state(), slot, itemKey));
            return Promise.resolve();
        },
        clear: slot => {
            state.set(clearQuickSlot(state(), slot));
            return Promise.resolve();
        },
    };
    return {
        provider: { provide: QuickSlotsService, useValue: service },
        slots: () => state(),
        set: slots => state.set(emptyQuickSlots().map((empty, slot) => slots[slot] ?? empty)),
        loads: () => loads,
    };
}
