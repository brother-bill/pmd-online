import { Injectable, inject, signal, type Signal } from '@angular/core';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../core/services/save/save.service';
import {
    QUICK_SLOTS_SETTING,
    assignQuickSlot,
    clearQuickSlot,
    emptyQuickSlots,
    parseQuickSlots,
    serializeQuickSlots,
    type QuickSlotAssignment,
} from '../../lib/quick-slots/quick-slots';

/**
 * Which item the player put in each quick slot (#6105), kept in the save
 * profile's synced settings bag (`QUICK_SLOTS_SETTING`), so it is per save
 * and travels with the cloud save. The model is `lib/quick-slots`.
 *
 * Nothing is armed at construction: `load()` reads the save, and the dungeon
 * calls it on every entry, which is also how a cloud restore since the last
 * entry is picked up.
 */
@Injectable({ providedIn: 'root' })
export class QuickSlotsService {
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    private readonly state = signal<readonly QuickSlotAssignment[]>(emptyQuickSlots());
    /** One entry per slot: the item id in it, or null for an empty slot. */
    readonly slots: Signal<readonly QuickSlotAssignment[]> = this.state.asReadonly();

    /**
     * Bumped by every edit. A read or a write that finishes after a newer edit
     * was made leaves the signal alone, so a slow `load()` or an earlier
     * write's answer never paints over what the player just did.
     */
    private edits = 0;

    /** Read the slots from the save into `slots`. Safe to call on every dungeon entry. */
    async load(): Promise<readonly QuickSlotAssignment[]> {
        const at = this.edits;
        const profile = await this.save.getProfile();
        const slots = parseQuickSlots(profile.settings?.[QUICK_SLOTS_SETTING]);
        if (at === this.edits) this.state.set(slots);
        return this.state();
    }

    /**
     * Put `itemKey` in `slot` (moving it out of any other slot). `slots`
     * changes at once; the save follows. The promise never rejects (a failed
     * write is reported), so a caller need not await it.
     */
    assign(slot: number, itemKey: string): Promise<void> {
        return this.edit(slots => assignQuickSlot(slots, slot, itemKey));
    }

    /** Empty `slot`. Like `assign`, at once, and the save follows. */
    clear(slot: number): Promise<void> {
        return this.edit(slots => clearQuickSlot(slots, slot));
    }

    private edit(change: (slots: readonly QuickSlotAssignment[]) => QuickSlotAssignment[]): Promise<void> {
        const at = ++this.edits;
        this.state.set(change(this.state()));
        return this.write(change, at).catch(this.crashReports.reportRejection('quick-slots'));
    }

    /**
     * The same change applied to what the save holds, inside the profile's
     * write queue, so a slot this session never loaded (or another writer's
     * settings key) is never overwritten with a stale copy. When this was
     * the latest edit, the signal takes what was written.
     */
    private async write(
        change: (slots: readonly QuickSlotAssignment[]) => QuickSlotAssignment[],
        at: number,
    ): Promise<void> {
        const written = await this.save.mutateProfile(current => {
            const next = change(parseQuickSlots(current.settings?.[QUICK_SLOTS_SETTING]));
            return {
                patch: { settings: { ...current.settings, [QUICK_SLOTS_SETTING]: serializeQuickSlots(next) } },
                result: next,
            };
        });
        if (at === this.edits) this.state.set(written);
    }
}
