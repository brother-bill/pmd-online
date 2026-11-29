import { Injectable, computed, signal } from '@angular/core';

/** Where the real save waits while the dev slot is in use. */
export const STORY_DEV_BACKUP_KEY = 'pmd.storyDev.realSave.v1';
/** The story point the dev slot was last put at (the banner's label, Next/Back). */
export const STORY_DEV_POINT_KEY = 'pmd.storyDev.point.v1';
/** The story quest the dev slot was last put at (Start now / Set progress here), when it was a quest. */
export const STORY_DEV_QUEST_KEY = 'pmd.storyDev.quest.v1';

/**
 * Who parked the real save: the story browser's dev slot, or a Team Log
 * scene ledger replay (`SceneLedgerStageService`), which stages its scene on
 * the same kind of throwaway save and puts the real one back when it ends.
 */
export type ParkedSaveKind = 'dev' | 'replay';

/** What the backup holds: the cloud-shaped blob, when it was taken and by whom. */
export interface StoryDevBackup {
    takenAt: string;
    blob: unknown;
    /** Absent on a backup from before replays parked saves: the dev slot's. */
    kind?: ParkedSaveKind;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function readKind(raw: string | null): ParkedSaveKind | null {
    if (raw === null) return null;
    try {
        return (JSON.parse(raw) as Partial<StoryDevBackup> | null)?.kind === 'replay' ? 'replay' : 'dev';
    } catch {
        return 'dev';
    }
}

function readBackupRaw(): string | null {
    try {
        return storage()?.getItem(STORY_DEV_BACKUP_KEY) ?? null;
    } catch {
        return null;
    }
}

/**
 * The story browser's throwaway save slot (Dev tools → Story → Story
 * browser), as state with no dependencies, so the services it has to
 * quieten (`SyncService`, `UnlockLedgerService`, `RegistryService`,
 * `StoryDirectorService`) can read it without a cycle through
 * `StoryDevService`, which needs them.
 *
 * ## The slot
 *
 * There is one save in RxDB. "The dev slot" is that save while the real one
 * is parked in localStorage (`STORY_DEV_BACKUP_KEY`): taking the backup is
 * entering the slot, and putting it back (`SaveService.importBlob`) is
 * leaving it. Because the backup lives in localStorage rather than in a
 * service field, the slot survives a reload: a page opened while a backup
 * is parked comes up IN the slot, with the cloud push held, and the banner
 * offering to restore. Nothing about the gate decides that, so a closed
 * gate can never strand a real save in the backup.
 *
 * While `active()`:
 * - the cloud checkpoint is not pushed (it runs once the slot is left), so
 *   the server never receives a dev save;
 * - the unlock ledger and the Guild Register hold their outboxes;
 * - nothing else changes: the story plays, which is the point.
 *
 * While `applying()` (a jump writing the save), the story director hands
 * out no beat, so a write on a live square cannot start a scene mid-jump.
 *
 * ## A replay parks the same way
 *
 * A Team Log scene ledger replay (`SceneLedgerStageService`) parks the real
 * save here too, as `kind: 'replay'`, so every hold above covers it without a
 * second list of them. `devSlot()` is the story browser's own slot (its
 * banner, its preview of unreleased acts) and `replaying()` the replay's. A
 * replay's backup found at boot is put back at once
 * (`SceneLedgerStageService.start`): a player never chose to stay on it.
 */
@Injectable({ providedIn: 'root' })
export class StoryDevStateService {
    private readonly _kind = signal<ParkedSaveKind | null>(readKind(readBackupRaw()));
    private readonly _active = computed(() => this._kind() !== null);
    private readonly _applying = signal(false);
    private readonly _point = signal<number | null>(this.readPoint());
    private readonly _quest = signal<string | null>(this.readQuest());
    private readonly afterSlot: (() => void)[] = [];
    private swaps = 0;

    /** The real save is parked in the backup (the dev slot or a replay): every hold applies. */
    readonly active = this._active;
    /** Who parked it, or null. */
    readonly kind = this._kind.asReadonly();
    /** The story browser's dev slot is up (not a replay). */
    readonly devSlot = computed(() => this._kind() === 'dev');
    /** A scene ledger replay is up: the real save is parked for it. */
    readonly replaying = computed(() => this._kind() === 'replay');
    /** A jump is writing the save right now. */
    readonly applying = this._applying.asReadonly();
    /** The story point index the slot was last put at, or null. */
    readonly point = this._point.asReadonly();
    /** The story quest id the slot was last put at, or null. A point and a quest never both hold. */
    readonly quest = this._quest.asReadonly();

    /** The parked real save, or null (none, unreadable, or not JSON). */
    readBackup(): StoryDevBackup | null {
        const raw = readBackupRaw();
        if (raw === null) return null;
        try {
            const parsed = JSON.parse(raw) as Partial<StoryDevBackup>;
            if (typeof parsed !== 'object' || parsed === null || !('blob' in parsed)) return null;
            return { takenAt: String(parsed.takenAt ?? ''), blob: parsed.blob, kind: parsed.kind === 'replay' ? 'replay' : 'dev' };
        } catch {
            return null;
        }
    }

    /**
     * Park the real save. True only when it was written AND reads back
     * byte-identical: a quota error or a private window must refuse the slot,
     * never enter it without a way back.
     */
    writeBackup(blob: unknown, now = new Date(), kind: ParkedSaveKind = 'dev'): boolean {
        const store = storage();
        if (!store) return false;
        const raw = JSON.stringify({ takenAt: now.toISOString(), blob, kind } satisfies StoryDevBackup);
        try {
            store.setItem(STORY_DEV_BACKUP_KEY, raw);
            if (store.getItem(STORY_DEV_BACKUP_KEY) !== raw) {
                store.removeItem(STORY_DEV_BACKUP_KEY);
                return false;
            }
        } catch {
            try {
                store.removeItem(STORY_DEV_BACKUP_KEY);
            } catch {
                /* nothing was parked */
            }
            return false;
        }
        this._kind.set(kind);
        this.swaps++;
        return true;
    }

    /**
     * How many times the save in use has been swapped (a backup taken or
     * dropped) since boot. A chain of writes that began on one save checks it
     * before each write (`StoryDirectorService.played`), so the tail of a
     * scene played on a replay's throwaway save never lands on the real save
     * put back under it.
     */
    saveSwaps(): number {
        return this.swaps;
    }

    /** Drop the backup (after it was restored) and run whatever waited for the slot to close. */
    clearBackup(): void {
        try {
            storage()?.removeItem(STORY_DEV_BACKUP_KEY);
            storage()?.removeItem(STORY_DEV_POINT_KEY);
            storage()?.removeItem(STORY_DEV_QUEST_KEY);
        } catch {
            /* best effort: an unremovable key keeps the slot (and the held push) up */
        }
        this._kind.set(readKind(readBackupRaw()));
        this.swaps++;
        this._point.set(null);
        this._quest.set(null);
        if (this._active()) return;
        for (const run of this.afterSlot.splice(0)) {
            try {
                run();
            } catch {
                /* a deferred checkpoint is best-effort */
            }
        }
    }

    /** Run `work` once the slot is left (now, when it is not in use). */
    whenInactive(work: () => void): void {
        if (!this._active()) {
            work();
            return;
        }
        this.afterSlot.push(work);
    }

    setApplying(on: boolean): void {
        this._applying.set(on);
    }

    /** Put the slot at a point of the line (a quest no longer holds). */
    setPoint(index: number | null): void {
        this._point.set(index);
        this._quest.set(null);
        try {
            if (index === null) storage()?.removeItem(STORY_DEV_POINT_KEY);
            else storage()?.setItem(STORY_DEV_POINT_KEY, String(index));
            storage()?.removeItem(STORY_DEV_QUEST_KEY);
        } catch {
            /* the label is a convenience */
        }
    }

    /** Put the slot at a story quest (no point of the line holds). */
    setQuest(questId: string): void {
        this._quest.set(questId);
        this._point.set(null);
        try {
            storage()?.setItem(STORY_DEV_QUEST_KEY, questId);
            storage()?.removeItem(STORY_DEV_POINT_KEY);
        } catch {
            /* the label is a convenience */
        }
    }

    private readQuest(): string | null {
        try {
            const raw = storage()?.getItem(STORY_DEV_QUEST_KEY);
            return raw ? raw : null;
        } catch {
            return null;
        }
    }

    private readPoint(): number | null {
        try {
            const raw = storage()?.getItem(STORY_DEV_POINT_KEY);
            const value = raw == null ? NaN : Number(raw);
            return Number.isInteger(value) && value >= 0 ? value : null;
        } catch {
            return null;
        }
    }
}
