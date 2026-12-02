import { Injectable, inject, signal } from '@angular/core';
import { DEFAULT_SAVE_SLOT } from '@singularity/pmd-contracts';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { forgetParty } from '../../../shared/lib/net/remembered-party';
import { forgetWorld } from '../../../shared/lib/net/remembered-world';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { clearLastSynced } from '../../../core/services/sync/last-synced';
import { clearSaveOwner, readSaveOwner } from '../../../core/services/sync/save-owner';
import { parkRevisionNotice } from '../../../core/services/sync/save-revision';
import {
    activeSaveSlot,
    freezeSaveSlot,
    readSaveSlotPointer,
    writeSaveSlotPointer,
    type SaveSlotPointer,
} from '../../../core/services/save-slots/save-slot-pointer';

/** Why a switch cannot happen right now; null when it can. */
export type SaveSlotSwitchBlock = 'storyDev' | 'mapPreview' | 'inRun' | 'switching' | 'resetting';

/**
 * Why Reset this save cannot happen right now; null when it can. Every
 * reason a switch is refused, and one more: a signed-in player
 * (`isSignedIn`, which stays true offline on the last-user hint). Their save
 * is backed up to their account, and erasing only this device's copy would
 * let the backup come straight back (a fresh install restores it silently)
 * or be pushed over the new save from another device. No route api-time has
 * today can stop either, so for them it is an admin reset (ticket 5289),
 * asked for in Discord, until a reset route exists.
 */
export type SaveSlotResetBlock = SaveSlotSwitchBlock | 'signedIn';

/** The line the notice banner says after the reset's reload (`SyncService` raises it). */
export const SAVE_RESET_NOTICE = 'saveSlots.reset.done';

/**
 * Save slots (owner 2026-11-03), the service half: the switch, and Reset
 * this save (owner 2026-12-02). Where a slot's save lives, and which notes
 * are scoped to it, is `save-slot-pointer.ts`. Both slots are open to every
 * player from the first boot (owner 2026-12-02: "anyone can use both save
 * slots without having to beat the story"); before that, slot 2 waited for
 * the first campaign.
 *
 * A switch is: back the slot being left up (bounded by
 * `BALANCE.saveSlotSwitchPushMs`, and only when signed in, which `SyncService`
 * decides), let every queued save write land, pin this page to the slot it is
 * leaving, write the pointer, drop the party and world rejoin notes (a reload
 * into another save must not walk back into the old one's party), and reload.
 * The page that comes back opens the other slot's database; a slot never
 * played opens empty, which is a brand new player.
 *
 * A reset is: let every queued write land, pin this page to its slot, forget
 * the notes that described this slot's save (its sync stamp, its owner, the
 * last run's log), throw the slot's database away (`DatabaseService.recreate`,
 * the recovery screen's removal, under the same lock every open takes), drop
 * the party and world rejoin notes, and reload into the empty save: a brand
 * new player, whose Play is the personality quiz. The other slot's database
 * is never opened. Nothing kept outside the save is touched: an account and
 * its cloud backup, the register, the market, friends, a home plot, the
 * settings.
 *
 * Both are refused while the story browser's dev slot or a map preview holds
 * the save (each parks the real one, and the parked copy belongs to this
 * slot), during a dungeon run, and while either is already under way.
 */
@Injectable({ providedIn: 'root' })
export class SaveSlotsService {
    private readonly db = inject(DatabaseService);
    private readonly sync = inject(SyncService);
    private readonly auth = inject(PmdAuthService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly dungeonRun = inject(DungeonRunService);
    private readonly reloadPage = inject(PAGE_RELOAD);

    private readonly _pointer = signal<SaveSlotPointer>(readSaveSlotPointer());
    private readonly _switching = signal(false);
    private readonly _resetting = signal(false);

    /** The slot this page plays (fixed until the reload a switch ends in). */
    readonly active: SaveSlotId = activeSaveSlot();
    readonly pointer = this._pointer.asReadonly();
    readonly switching = this._switching.asReadonly();
    readonly resetting = this._resetting.asReadonly();

    /** Has this device ever played `slot`? (Slot 1 always has.) */
    started(slot: SaveSlotId): boolean {
        return slot === DEFAULT_SAVE_SLOT || this._pointer().started.includes(slot);
    }

    /** Why a switch would be refused right now, or null. */
    switchBlock(): SaveSlotSwitchBlock | null {
        return this._resetting() ? 'resetting' : this.heldBlock();
    }

    /** Why Reset this save would be refused right now, or null. */
    resetBlock(): SaveSlotResetBlock | null {
        return this.switchBlock() ?? (this.auth.isSignedIn() ? 'signedIn' : null);
    }

    /**
     * Was the save in use backed up to an account before (signed in once,
     * signed out since)? The reset does not reach that backup, and the
     * confirm says so.
     */
    hasAccountBackup(): boolean {
        return readSaveOwner() !== null;
    }

    /** Re-read the pointer (another tab may have switched since this page opened). */
    refresh(): void {
        this._pointer.set(readSaveSlotPointer());
    }

    /**
     * Switch to `slot` and reload into it. Resolves false, and changes
     * nothing, when the switch is refused or the pointer cannot be written;
     * otherwise the page reloads.
     */
    async switchTo(slot: SaveSlotId): Promise<boolean> {
        if (slot === this.active || this.switchBlock() !== null) return false;
        this._switching.set(true);
        try {
            await this.backUp();
            await this.db.saveSettled();
            const current = this._pointer();
            const next: SaveSlotPointer = {
                active: slot,
                started: [...new Set<SaveSlotId>([...current.started, slot])].sort((a, b) => a - b),
            };
            // Pinned BEFORE the pointer moves: anything still running on this
            // page writes the slot it belongs to, not the one the reload opens.
            freezeSaveSlot(this.active);
            if (!writeSaveSlotPointer(next)) return false;
            this._pointer.set(next);
            forgetParty();
            forgetWorld();
            this.reloadPage();
            return true;
        } finally {
            this._switching.set(false);
        }
    }

    /**
     * Erase the slot in use on this device and reload into an empty save.
     * Resolves false, and changes nothing, when it is refused
     * (`resetBlock`); otherwise the page reloads. Asking first is the
     * caller's (`ResetSaveDialogComponent`), and this asks nothing.
     */
    async resetActive(): Promise<boolean> {
        if (this.resetBlock() !== null) return false;
        this._resetting.set(true);
        try {
            await this.db.saveSettled();
            // Asked again after the wait: a sign-in (here or in another tab)
            // or a run that began meanwhile is a reason that holds now.
            if (this.heldBlock() !== null || this.auth.isSignedIn()) return false;
            // Whatever is still running on this page belongs to this slot.
            freezeSaveSlot(this.active);
            clearLastSynced();
            clearSaveOwner();
            this.dungeonRun.clearLastRunLog();
            const reopened = await this.db.recreate();
            forgetParty();
            forgetWorld();
            // Said after the reload by the notice banner. Not when the empty
            // save failed to open: the reload retries the open, and the
            // recovery screen speaks if that fails too.
            if (reopened) parkRevisionNotice(SAVE_RESET_NOTICE);
            this.reloadPage();
            return true;
        } finally {
            this._resetting.set(false);
        }
    }

    /** What holds the save in place, whatever is asked of it: everything but a reset under way. */
    private heldBlock(): Exclude<SaveSlotSwitchBlock, 'resetting'> | null {
        if (this._switching()) return 'switching';
        if (this.storyDev.active()) return 'storyDev';
        if (this.mapPreview.active()) return 'mapPreview';
        if (this.dungeonRun.isActive()) return 'inRun';
        return null;
    }

    /** The checkpoint push, bounded: a switch never waits on a silent server. */
    private async backUp(): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const bound = new Promise<void>(resolve => {
            timer = setTimeout(resolve, BALANCE.saveSlotSwitchPushMs);
        });
        try {
            await Promise.race([this.sync.pushSnapshot().catch(() => false), bound]);
        } finally {
            clearTimeout(timer);
        }
    }
}
