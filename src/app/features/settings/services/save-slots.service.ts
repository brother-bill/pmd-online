import { Injectable, computed, inject, signal } from '@angular/core';
import { DEFAULT_SAVE_SLOT } from '@singularity/pmd-contracts';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { ACT1_CAMPAIGN } from '../../story/lib/campaigns';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { forgetParty } from '../../../shared/lib/net/remembered-party';
import { forgetWorld } from '../../../shared/lib/net/remembered-world';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import {
    activeSaveSlot,
    freezeSaveSlot,
    readSaveSlotPointer,
    writeSaveSlotPointer,
    type SaveSlotPointer,
} from '../../../core/services/save-slots/save-slot-pointer';

/** The second slot: the one that has to be unlocked. */
export const SECOND_SAVE_SLOT: SaveSlotId = 2;

/** Why a switch cannot happen right now; null when it can. */
export type SaveSlotSwitchBlock = 'storyDev' | 'mapPreview' | 'inRun' | 'switching';

/**
 * Is the second slot open?
 *
 * Pure, so the rule is one line a spec can read: the first campaign finished
 * (on this device, in any slot, remembered once seen), the developer override,
 * or a slot this device has already played (starting over must never lock a
 * save the player has).
 */
export function secondSlotUnlocked(
    pointer: SaveSlotPointer,
    firstCampaignComplete: boolean,
): boolean {
    return (
        firstCampaignComplete ||
        pointer.unlocked ||
        pointer.devUnlocked ||
        pointer.started.includes(SECOND_SAVE_SLOT)
    );
}

/**
 * Save slots (owner 2026-11-03), the service half: the unlock, and the
 * switch. Where a slot's save lives, and which notes are scoped to it, is
 * `save-slot-pointer.ts`.
 *
 * A switch is: back the slot being left up (bounded by
 * `BALANCE.saveSlotSwitchPushMs`, and only when signed in, which `SyncService`
 * decides), let every queued save write land, pin this page to the slot it is
 * leaving, write the pointer, drop the party and world rejoin notes (a reload
 * into another save must not walk back into the old one's party), and reload.
 * The page that comes back opens the other slot's database; a slot never
 * played opens empty, which is a brand new player.
 *
 * Refused while the story browser's dev slot or a map preview holds the save
 * (each parks the real one, and the parked copy belongs to this slot), and
 * during a dungeon run.
 */
@Injectable({ providedIn: 'root' })
export class SaveSlotsService {
    private readonly db = inject(DatabaseService);
    private readonly sync = inject(SyncService);
    private readonly storyState = inject(StoryStateService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly dungeonRun = inject(DungeonRunService);
    private readonly reloadPage = inject(PAGE_RELOAD);

    private readonly _pointer = signal<SaveSlotPointer>(readSaveSlotPointer());
    private readonly _campaignComplete = signal(false);
    private readonly _switching = signal(false);

    /** The slot this page plays (fixed until the reload a switch ends in). */
    readonly active: SaveSlotId = activeSaveSlot();
    readonly pointer = this._pointer.asReadonly();
    readonly switching = this._switching.asReadonly();

    readonly secondUnlocked = computed(() =>
        secondSlotUnlocked(this._pointer(), this._campaignComplete()),
    );

    /** Has this device ever played `slot`? (Slot 1 always has.) */
    started(slot: SaveSlotId): boolean {
        return slot === DEFAULT_SAVE_SLOT || this._pointer().started.includes(slot);
    }

    /** Can `slot` be played? Slot 1 always can. */
    unlocked(slot: SaveSlotId): boolean {
        return slot === DEFAULT_SAVE_SLOT || this.secondUnlocked();
    }

    /** Why a switch would be refused right now, or null. */
    switchBlock(): SaveSlotSwitchBlock | null {
        if (this._switching()) return 'switching';
        if (this.storyDev.active()) return 'storyDev';
        if (this.mapPreview.active()) return 'mapPreview';
        if (this.dungeonRun.isActive()) return 'inRun';
        return null;
    }

    /**
     * Read the unlock off the save, and remember it once true. Not while the
     * story browser's throwaway save is on disk: a story point it jumped to is
     * not a campaign anybody finished.
     */
    async refresh(): Promise<void> {
        this._pointer.set(readSaveSlotPointer());
        if (this.storyDev.active()) return;
        const complete = await this.firstCampaignComplete();
        this._campaignComplete.set(complete);
        if (complete && !this._pointer().unlocked) this.store({ ...this._pointer(), unlocked: true });
    }

    /** Dev tools → Time and previews: open (or close again) slot 2 without finishing the campaign. */
    setDevUnlocked(on: boolean): boolean {
        return this.store({ ...this._pointer(), devUnlocked: on });
    }

    /**
     * Switch to `slot` and reload into it. Resolves false, and changes
     * nothing, when the switch is refused or the pointer cannot be written;
     * otherwise the page reloads.
     */
    async switchTo(slot: SaveSlotId): Promise<boolean> {
        if (slot === this.active || !this.unlocked(slot) || this.switchBlock() !== null) return false;
        this._switching.set(true);
        try {
            await this.backUp();
            await this.db.saveSettled();
            const current = this._pointer();
            const next: SaveSlotPointer = {
                ...current,
                active: slot,
                unlocked: current.unlocked || slot !== DEFAULT_SAVE_SLOT,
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

    private async firstCampaignComplete(): Promise<boolean> {
        try {
            const beat = ACT1_CAMPAIGN.completionBeat;
            if (beat && (await this.storyState.hasBeat(beat))) return true;
            const record = await this.storyState.campaignsRecord();
            return record.byId[ACT1_CAMPAIGN.id]?.completedAt !== undefined;
        } catch {
            return false;
        }
    }

    private store(pointer: SaveSlotPointer): boolean {
        if (!writeSaveSlotPointer(pointer)) return false;
        this._pointer.set(pointer);
        return true;
    }
}
