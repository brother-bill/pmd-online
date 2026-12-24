import { computed, inject, Injectable, signal } from '@angular/core';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ArmySettled } from '../lib/colosseum-army-receipt';
import {
    COLOSSEUM_RENOWN_KEY,
    EMPTY_RENOWN,
    chooseRenown,
    nextRenownLook,
    openRenownLooks,
    readRenown,
    renownGain,
    renownLookOpen,
    renownLookOpened,
    renownMilestones,
    writeRenown,
    type RenownChoice,
    type RenownFlagColor,
    type RenownLook,
    type RenownRecord,
} from '../lib/colosseum-renown';

/** What the latest settled bout earned, and the look it opened, if it opened one. */
export interface RenownGain {
    points: number;
    opened: RenownLook | null;
}

/** A settle's part of the save: the settings to write with it, and what to publish once they are in. */
export interface RenownSettle {
    settings: Record<string, string>;
    /** Null: the record in the save cannot be read. */
    record: RenownRecord | null;
    gain: RenownGain | null;
}

/**
 * The player's Renown (doc 64 §17), over the pure `colosseum-renown.ts`: the
 * points, the looks they opened, and the two arena choices.
 *
 * `ColosseumRunService` earns it: it puts `settle()`'s settings in the save
 * that settles the bout, then hands the result to `settled()`. The two worn
 * looks are wardrobe pieces, which live in another document, so a crash can
 * fall between the two writes: every entry grants again what the points owe.
 *
 * While `BALANCE.colosseum.renownOpen` is off nothing is read, earned,
 * granted or written, and every signal says 0 and closed.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumRenownService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly wardrobe = inject(WardrobeOwnershipService);
    private readonly crashReports = inject(CrashReportService);

    /** The record as last read or written; null when the save's cannot be read. */
    private readonly record = signal<RenownRecord | null>(EMPTY_RENOWN);
    private readonly _gain = signal<RenownGain | null>(null);

    /** The save holds a record that cannot be read: it is left alone, and nothing is added to it. */
    readonly unreadable = computed(() => this.record() === null);
    readonly points = computed(() => this.record()?.points ?? 0);
    readonly openLooks = computed<readonly RenownLook[]>(() => openRenownLooks(this.points()));
    /** The next look to open, or null with all of them open. */
    readonly nextLook = computed<RenownLook | null>(() => nextRenownLook(this.points()));
    /** The rim flags' color: as painted while the look is closed. */
    readonly flags = computed<RenownFlagColor>(() => {
        const record = this.record();
        return record && renownLookOpen(record.points, 'flags') ? record.flags : 'painted';
    });
    /** The starter's fans are seated: never while the look is closed. */
    readonly fans = computed(() => {
        const record = this.record();
        return !!record && renownLookOpen(record.points, 'fans') && record.fans;
    });
    /** What the latest bout settled this visit earned: null for a loss, a draw, or none settled. */
    readonly gain = this._gain.asReadonly();

    /** Entering the arena: read the record, and grant the worn pieces its points owe. */
    async enter(): Promise<void> {
        this._gain.set(null);
        if (!BALANCE.colosseum.renownOpen) return;
        try {
            this.record.set(await this.save.mutateProfile(profile => ({ patch: {}, result: readRenown(profile.settings) })));
        } catch (error) {
            this.crashReports.reportRejection('colosseum-renown/read')(error);
            return;
        }
        this.grantOwed();
    }

    /** What settling `last` does to `profile`'s Renown; null while the switch is off. Pure: the caller writes it. */
    settle(profile: PmdProfile, last: ArmySettled): RenownSettle | null {
        if (!BALANCE.colosseum.renownOpen) return null;
        const record = readRenown(profile.settings);
        const points = renownGain(last);
        if (!record || points === 0) return { settings: {}, record, gain: null };
        const next = { ...record, points: record.points + points };
        return {
            settings: { [COLOSSEUM_RENOWN_KEY]: writeRenown(next) },
            record: next,
            gain: { points, opened: renownLookOpened(record.points, next.points) },
        };
    }

    /** The settle is in the save. */
    settled({ record, gain }: RenownSettle): void {
        this.record.set(record);
        this._gain.set(gain);
        if (gain?.opened) this.grantOwed();
    }

    /** Save an arena choice. False when its look is closed, the record cannot be read, or the save failed. */
    async choose(choice: RenownChoice): Promise<boolean> {
        if (!BALANCE.colosseum.renownOpen) return false;
        try {
            const { record, chosen } = await this.save.mutateProfile(profile => {
                const current = readRenown(profile.settings);
                const next = current && chooseRenown(current, choice);
                if (!next) return { patch: {}, result: { record: current, chosen: false } };
                return {
                    patch: { settings: { ...profile.settings, [COLOSSEUM_RENOWN_KEY]: writeRenown(next) } },
                    result: { record: next, chosen: true },
                };
            });
            this.record.set(record);
            if (chosen) this.sync.markDirty();
            return chosen;
        } catch (error) {
            this.crashReports.reportRejection('colosseum-renown/choose')(error);
            return false;
        }
    }

    /** Own every worn piece the points owe. One already owned writes nothing; one that fails is tried on the next entry. */
    private grantOwed(): void {
        for (const milestone of renownMilestones(this.points())) {
            this.wardrobe.grantMilestone(milestone).catch(this.crashReports.reportRejection('colosseum-renown/grant'));
        }
    }
}
