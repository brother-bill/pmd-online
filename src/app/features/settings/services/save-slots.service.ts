import { Injectable, inject, signal } from '@angular/core';
import { DEFAULT_SAVE_SLOT, SAVE_SLOT_IDS } from '@singularity/pmd-contracts';
import type { PmdSaveBlob, SaveSlotId } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { forgetParty } from '../../../shared/lib/net/remembered-party';
import { forgetWorld } from '../../../shared/lib/net/remembered-world';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { clearLastSynced } from '../../../core/services/sync/last-synced';
import {
    clearGuestOffered,
    clearSaveOwner,
    readSaveOwner,
    registeredLeftBehind,
    writeSaveOwner,
} from '../../../core/services/sync/save-owner';
import { parkRevisionNotice } from '../../../core/services/sync/save-revision';
import { sosRuns } from '../../../core/services/save/suspended-runs';
import {
    activeSaveSlot,
    freezeSaveSlot,
    readSaveSlotPointer,
    writeSaveSlotPointer,
    type SaveSlotPointer,
} from '../../../core/services/save-slots/save-slot-pointer';

/** Why a switch cannot happen right now; null when it can. */
export type SaveSlotSwitchBlock = 'storyDev' | 'mapPreview' | 'inRun' | 'switching' | 'resetting' | 'loading';

/**
 * Why Reset this save cannot happen right now; null when it can. Every
 * reason a switch is refused, and one more: `signedIn`, a signed-in player
 * whose api-time has answered this page that it has no reset route (404 or
 * 405: a backend from before api-time #750). Their save is backed up to
 * their account, and erasing only this device's copy would let the backup
 * come straight back (a fresh install restores it silently) or be pushed
 * over the new save from another device, so for them it is an admin reset
 * (ticket 5289), asked for in Discord. Asked again after a reload, so the
 * button works the moment the route is deployed.
 */
export type SaveSlotResetBlock = SaveSlotSwitchBlock | 'signedIn';

/**
 * How Reset this save ended (`SaveSlotsService.resetActive`). Only `reset`
 * changed anything, and the page is reloading:
 *
 * - `refused`: a `SaveSlotResetBlock` holds (or came to hold while queued
 *   writes landed).
 * - `unavailable`: signed in, and api-time has no reset route yet; from now
 *   on `resetBlock` is `signedIn`.
 * - `superseded`: signed in, and the slot was replaced on the server since
 *   this page took it (another device or tab, an admin). The current save
 *   was brought in instead, and the player can look at it and ask again.
 * - `failed`: signed in, and the server did not answer or refused (offline,
 *   a timeout, an ended session); or, as a guest, the slot could not be
 *   recorded. Nothing was erased.
 */
export type SaveResetOutcome = 'reset' | 'refused' | 'unavailable' | 'superseded' | 'failed';

/** The line the notice banner says after the reset's reload (`SyncService` raises it). */
export const SAVE_RESET_NOTICE = 'saveSlots.reset.done';

/**
 * How Load save file ended (`SaveSlotsService.loadFile`).
 *
 * - `loaded`: the file is the slot's save now, and the page is reloading.
 * - `refused`: a `SaveSlotSwitchBlock` holds (or came to hold while queued
 *   writes landed). Nothing changed.
 * - `failed`: the import threw part way. The page is reloading anyway, onto
 *   whatever the database holds, and the notice after it says so.
 */
export type SaveFileLoadOutcome = 'loaded' | 'refused' | 'failed';

/** The line the notice banner says after a loaded file's reload. */
export const SAVE_FILE_LOADED_NOTICE = 'saveSlots.file.loaded';

/** The line it says after a load that threw part way. */
export const SAVE_FILE_FAILED_NOTICE = 'saveSlots.file.loadFailed';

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
 * is never opened. Nothing kept outside the save is touched: the register,
 * the market, friends, a home plot, the settings.
 *
 * A signed-in player's reset (owner 2026-12-02: "signed in users should be
 * able to reset") empties the slot's copy on their account FIRST
 * (`SyncService.resetSlot`, api-time's `POST /pmd/save/reset`), and only an
 * answer that it did lets anything on the device go: offline, refused or
 * unanswered, nothing is erased anywhere. The other slot, here and on the
 * account, is not touched. Every other device and tab still holding the old
 * save is refused when it pushes it, and starts the slot over too. A guest's
 * reset never reaches an account backup from before, and the confirm says
 * so.
 *
 * Load save file (ticket 5418) replaces the slot in use with a save the
 * player downloaded earlier (`../lib/save-file.ts`), less the Pokémon the
 * other slot already has (`heldByOtherSlot`): back the slot up when
 * signed in (as a switch does, so the account's history holds the save being
 * replaced), let queued writes land, import the file
 * (`SyncService.importSaveFile`), forget the notes that described the old
 * save (the last run's log, the party and world rejoin notes), and reload.
 *
 * All three are refused while the story browser's dev slot or a map preview
 * holds the save (each parks the real one, and the parked copy belongs to
 * this slot), during a dungeon run, and while any of them is under way.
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
    private readonly crashReports = inject(CrashReportService);

    private readonly _pointer = signal<SaveSlotPointer>(readSaveSlotPointer());
    private readonly _switching = signal(false);
    private readonly _resetting = signal(false);
    private readonly _loading = signal(false);
    /** This page's api-time answered a reset with 404 or 405: it has no reset route. */
    private readonly _resetRouteMissing = signal(false);

    /** The slot this page plays (fixed until the reload a switch ends in). */
    readonly active: SaveSlotId = activeSaveSlot();
    readonly pointer = this._pointer.asReadonly();
    readonly switching = this._switching.asReadonly();
    readonly resetting = this._resetting.asReadonly();
    readonly loading = this._loading.asReadonly();

    /** Has this device ever played `slot`? (Slot 1 always has.) */
    started(slot: SaveSlotId): boolean {
        return slot === DEFAULT_SAVE_SLOT || this._pointer().started.includes(slot);
    }

    /** Why a switch would be refused right now, or null. */
    switchBlock(): SaveSlotSwitchBlock | null {
        if (this._resetting()) return 'resetting';
        return this._loading() ? 'loading' : this.heldBlock();
    }

    /** Why Reset this save would be refused right now, or null. */
    resetBlock(): SaveSlotResetBlock | null {
        return this.switchBlock() ?? (this.auth.isSignedIn() && this._resetRouteMissing() ? 'signedIn' : null);
    }

    /**
     * Does a reset now reach an account (signed in), so the copy there goes
     * too? The confirm and the row say which reset this is.
     */
    resetsAccountCopy(): boolean {
        return this.auth.isSignedIn();
    }

    /**
     * How many registered Pokémon in a picked file would stay behind if it
     * were loaded now: signed in, and the save's own stamp names another
     * account (`registeredLeftBehind`). Their seals stay on that account,
     * so the confirm says so first. A guest loading a file moves nothing
     * onto an account yet (the guest offer asks when it would), and a file
     * with no stamp may be the player's own from before stamps: 0 for both.
     */
    registeredLeftBehind(blob: PmdSaveBlob): number {
        const account = this.auth.isSignedIn() ? (this.auth.user()?.id ?? null) : null;
        return account === null ? 0 : registeredLeftBehind(blob, account, true);
    }

    /**
     * The Pokémon in a picked file that the other save slot already has. A
     * Pokémon is in one slot at a time (the server stores a registered one in
     * the slot that had it first, and leaves it out of the other's save), so
     * the file loads without them (owner, 2026-12-28), and the confirm says so
     * first.
     *
     * Signed in, the account's copy of that slot answers. A guest's, and one
     * the server gives no answer about, is read on this device, unless the
     * save there is another account's.
     */
    async heldByOtherSlot(blob: PmdSaveBlob): Promise<ReadonlySet<string>> {
        const account = this.auth.isSignedIn() ? (this.auth.user()?.id ?? null) : null;
        const held = new Set<string>();
        for (const slot of SAVE_SLOT_IDS.filter(id => id !== this.active)) {
            const owner = readSaveOwner(slot);
            const here = account === null || owner === null || owner === account;
            const ids = (await this.sync.storedRosterIds(slot)) ?? (here ? await this.db.rosterIdsInSlot(slot) : null);
            for (const { id } of blob.roster) if (ids?.has(id)) held.add(id);
        }
        return held;
    }

    /**
     * The dungeon ids of the save in use's runs that sent an SOS (`sosRuns`).
     * A file never holds one and loading one ends them, so the confirm names
     * them. Empty when they cannot be read.
     */
    async sosRunDungeons(): Promise<string[]> {
        try {
            return sosRuns(await this.db.listRunStates()).map(run => run.dungeonId);
        } catch {
            return [];
        }
    }

    /**
     * Is the save in use an account's, played while signed out? Since saves
     * follow the account (doc `account-management.md` §7), a sign-out keeps
     * the account's save aside and the guest plays the guest's save, which no
     * account owns: false then. True only for a save that stayed on screen
     * (one from before that change, or one the browser had no room to keep
     * aside): a guest's reset does not reach that account's backup, and the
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
     * Erase the slot in use and reload into an empty save: on this device,
     * and for a signed-in player on their account first. Resolves how it
     * ended (`SaveResetOutcome`); only `reset` changed anything, and then
     * the page reloads. Asking first is the caller's
     * (`ResetSaveDialogComponent`), and this asks nothing.
     */
    async resetActive(): Promise<SaveResetOutcome> {
        if (this.resetBlock() !== null) return 'refused';
        this._resetting.set(true);
        try {
            await this.db.saveSettled();
            // Asked again after the wait: a run that began meanwhile is a
            // reason that holds now, and whether the player is signed in
            // NOW decides which reset this is.
            if (this.heldBlock() !== null) return 'refused';
            if (this.auth.isSignedIn()) return await this.resetWithAccount();
            const reopened = await this.clearLocalSlot();
            // Signed out, this is the guest's save: the next one is a new
            // guest game, which an account with no save is offered afresh.
            // Every account's save kept on this device stays where it is.
            if (reopened) clearGuestOffered();
            this.reloadAfterReset(reopened);
            return 'reset';
        } finally {
            this._resetting.set(false);
        }
    }

    /**
     * Replace the slot in use with `blob`, a save read from a file the player
     * picked and confirmed (`parseSaveFile` has validated it), and reload into
     * it. Resolves how it ended (`SaveFileLoadOutcome`); asking first is the
     * caller's.
     */
    async loadFile(blob: PmdSaveBlob): Promise<SaveFileLoadOutcome> {
        if (this.switchBlock() !== null) return 'refused';
        this._loading.set(true);
        try {
            await this.backUp();
            await this.db.saveSettled();
            // Asked again after the waits: a run that began meanwhile holds.
            if (this.heldBlock() !== null) return 'refused';
            let outcome: SaveFileLoadOutcome = 'loaded';
            try {
                await this.sync.importSaveFile(blob);
            } catch (error) {
                this.crashReports.reportRejection('save-slots/load-file')(error);
                outcome = 'failed';
            }
            this.dungeonRun.clearLastRunLog();
            forgetParty();
            forgetWorld();
            parkRevisionNotice(outcome === 'loaded' ? SAVE_FILE_LOADED_NOTICE : SAVE_FILE_FAILED_NOTICE);
            this.reloadPage();
            return outcome;
        } finally {
            this._loading.set(false);
        }
    }

    /** The account's copy of the slot first; the device's only once that is gone. */
    private async resetWithAccount(): Promise<SaveResetOutcome> {
        let reopened = false;
        const account = this.auth.user()?.id ?? null;
        const outcome = await this.sync.resetSlot(async () => {
            reopened = await this.clearLocalSlot();
            // The empty save is this account's new game, never a guest's:
            // the guest's save is kept apart (doc `account-management.md` §7).
            if (reopened && account !== null) writeSaveOwner(account);
            return reopened;
        });
        if (outcome === 'unavailable') this._resetRouteMissing.set(true);
        if (outcome !== 'reset') return outcome;
        this.reloadAfterReset(reopened);
        return 'reset';
    }

    /**
     * Throw this slot's save away on the device: pin this page to its slot,
     * forget the notes that described the save, and open an empty database.
     * True once the empty one is open.
     */
    private async clearLocalSlot(): Promise<boolean> {
        // Whatever is still running on this page belongs to this slot.
        freezeSaveSlot(this.active);
        clearLastSynced();
        clearSaveOwner();
        this.dungeonRun.clearLastRunLog();
        return this.db.recreate();
    }

    private reloadAfterReset(reopened: boolean): void {
        forgetParty();
        forgetWorld();
        // Said after the reload by the notice banner. Not when the empty
        // save failed to open: the reload retries the open, and the
        // recovery screen speaks if that fails too.
        if (reopened) parkRevisionNotice(SAVE_RESET_NOTICE);
        this.reloadPage();
    }

    /** What holds the save in place, whatever is asked of it: everything but a reset or a load under way. */
    private heldBlock(): Exclude<SaveSlotSwitchBlock, 'resetting' | 'loading'> | null {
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
