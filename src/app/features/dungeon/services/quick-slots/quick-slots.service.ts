import { Injectable, inject, signal, type Signal } from '@angular/core';
import { Subject, type Observable } from 'rxjs';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../core/services/save/save.service';
import {
    QUICK_SLOTS_SETTING,
    QUICK_SLOT_COUNT,
    assignQuickSlot,
    clearQuickSlot,
    emptyQuickSlots,
    parseQuickSlots,
    serializeQuickSlots,
    type QuickSlotAssignment,
} from '../../../../shared/lib/quick-slots/quick-slots';

/** The crash report's `where` for a quick-slot write that failed. */
export const QUICK_SLOTS_WHERE = 'quick-slots';

/**
 * Which item the player put in each quick slot (#6105), per save and synced:
 * one string in the profile's settings bag (`QUICK_SLOTS_SETTING`), as the
 * wardrobe (`AppearanceService`) and the Town look keep theirs. The rules
 * (one slot per item, an item with none left keeps its slot) are the
 * model's, `shared/lib/quick-slots/quick-slots.ts`; this only holds and saves them.
 *
 * Nothing is armed in the constructor: `load()` reads the save, and is cheap
 * and safe on every dungeon entry, which is also how a cloud restore since
 * the last entry is picked up.
 */
@Injectable({ providedIn: 'root' })
export class QuickSlotsService {
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    private readonly state = signal<QuickSlotAssignment>(emptyQuickSlots());
    readonly slots: Signal<QuickSlotAssignment> = this.state.asReadonly();

    /**
     * Bumped by every local change. A read (`load`, or a write's own answer)
     * applies only when nothing changed the slots after it began, so a slow
     * read never puts back what the player just moved.
     */
    private version = 0;

    private readonly pressed = new Subject<number>();

    /**
     * Quick slots pressed from somewhere other than the bar (#6105): the
     * item wheel (`DungeonItemWheelComponent`), which lives outside the HUD
     * overlay. Each value is a 0-based slot. The overlay answers it the way
     * the bar's own press does (its `DungeonQuickItemsComponent.press`), so
     * the ground menu opens it with `activateQuickSlot` or
     * `chooseForQuickSlot`, and an item with none left is said, not opened.
     * Delivered synchronously, inside `press`.
     */
    readonly presses: Observable<number> = this.pressed.asObservable();

    /** Press quick slot `slot` (0-based), as the bar would; see `presses`. */
    press(slot: number): void {
        if (!Number.isInteger(slot) || slot < 0 || slot >= QUICK_SLOT_COUNT) return;
        this.pressed.next(slot);
    }

    /** Read the slots from the save into `slots`. */
    async load(): Promise<void> {
        const started = this.version;
        const profile = await this.save.getProfile();
        if (this.version !== started) return;
        this.state.set(parseQuickSlots(profile.settings?.[QUICK_SLOTS_SETTING]));
    }

    /**
     * Put `itemKey` in `slot` (moving it from any slot it held). The signal
     * changes at once; the returned promise is the save write, which never
     * rejects: a failure goes to the crash report, and the next `load()`
     * shows what the save really holds.
     */
    assign(slot: number, itemKey: string): Promise<void> {
        return this.change(slots => assignQuickSlot(slots, slot, itemKey));
    }

    /** Empty `slot`. Same contract as `assign`. */
    clear(slot: number): Promise<void> {
        return this.change(slots => clearQuickSlot(slots, slot));
    }

    private change(apply: (slots: QuickSlotAssignment) => (string | null)[]): Promise<void> {
        const version = ++this.version;
        this.state.set(apply(this.state()));
        return this.save
            .mutateProfile(current => {
                // Applied to the SAVED slots, not the signal: a change made
                // before the first `load()` must not wipe the other seven.
                const next = apply(parseQuickSlots(current.settings?.[QUICK_SLOTS_SETTING]));
                return {
                    patch: { settings: { ...current.settings, [QUICK_SLOTS_SETTING]: serializeQuickSlots(next) } },
                    result: next,
                };
            })
            .then(saved => {
                if (this.version === version) this.state.set(saved);
            })
            .catch(this.crashReports.reportRejection(QUICK_SLOTS_WHERE));
    }
}
