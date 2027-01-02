import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import {
    DEFAULT_SAVE_SLOT,
    SAVE_SLOT_IDS,
    SAVE_SCHEMA_VERSION,
    PmdRosterEntrySchema,
    PmdSaveBlobSchema,
    PmdSignedSaveFileSchema,
    SAVE_LIMITS,
    SaveResponseSchema,
    SuspendedRunRecordSchema,
    isSaveSizeRefusal,
    parseSaveSlot,
    serializedSaveBytes,
    pmdDaily,
    pmdSave,
    saveBlobHash,
    withoutParkedSlots,
} from '@singularity/pmd-contracts';
import type { PmdSaveBlob, RunLoadout, SaveRosterRows, SuspendedRunRecord, WorldTicketRequest } from '@singularity/pmd-contracts';
import { activeSaveSlot } from '../save-slots/save-slot-pointer';
import { DatabaseService, type PmdPendingGrant, type PmdProfile, type PmdRunState } from '../database/database.service';
import { repairedAny } from '../database/level-cap-repair';
import { ServerClock } from '../clock/server-clock.service';
import { rosterEntryForWire } from '../save/roster-entry-doc';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { UnlockLedgerService } from '../unlock-ledger/unlock-ledger.service';
import { TransferNoticeService, type TransferNotice } from '../transfer/transfer-notice.service';
import { SceneService } from '../scene/scene.service';
import { Scenes } from '../../../shared/enums/scenes';
import { decideSyncAction } from './sync-decision';
import { boardCompletionOutcome } from './board-completion';
import type { BoardCompletionOutcome } from './board-completion';
import { BOARD, SAVE_SYNC } from '../../../shared/config/balance.config';
import type { SyncAction } from './sync-decision';
import {
    acceptedRunKeys,
    clearLastSynced,
    noteUnconfirmed,
    readLastSynced,
    restampProgress,
    stampForUser,
    takeUnconfirmed,
    writeLastSynced,
} from './last-synced';
import type { LastSyncedStamp } from './last-synced';
import { noteRunsSeen, readRunsSeen } from './runs-seen';
import { noteEndedTold, toldEnded } from '../save/ended-here';
import { RunsThere, endedInThisSave, runNameIn, runsByName, runsOverNames, vouchesFor, withRunsVouchedFor } from '../save/runs-over';
import { clearLoadedFile, loadedFileUnsent, noteLoadedFile } from './loaded-file';
import { REGISTER_MISMATCH_NOTICE, isRegisterMismatch, refusedSpecies } from './register-refusal';
import {
    clearGuestOffered,
    clearSaveOwner,
    readGuestOffered,
    readGuestSave,
    readParkedSave,
    readPendingRestore,
    readSaveOwner,
    readSetAsideSave,
    registeredLeftBehind,
    removeGuestSave,
    removeParkedSave,
    writeGuestOffered,
    writeGuestSave,
    writeParkedSave,
    writeRestorePending,
    writeSaveOwner,
    writeSetAsideSave,
    type GuestSave,
    type ParkedSave,
    type PendingRestore,
    type SetAsideReason,
} from './save-owner';
import { freshOverMature, hasRealProgress, isFreshOverProgress, readFreshOverProgress } from './save-progress';
import { CLOUD_SAVE_UNREADABLE_NOTICE, CloudSaveUnreadableError, KEPT_SAVE_NEWER_NOTICE } from './cloud-save-unreadable';
import { saveMisfit, type SaveMisfitError } from '../save/save-fit';
import { AppUpdateService } from '../app-update/app-update.service';
import { blobPlaytime, progressHash, sameSaveContent, sameSaveIgnoringPlaytime, saveContentHash, withRosterOf } from './save-content';
import { samePlaytime } from '../../../shared/lib/records/playtime-records';
import { townRecordsForSave } from '../../../shared/lib/records/device-only-records';
import { ReconcileLease } from './reconcile-lease';
import { SavePushedEvents } from './save-pushed';
import { AWAY_NOTICES } from './away-notices';
import { ROSTER_ROWS_SYNC, type RosterMerge, type WireRoster } from './roster-rows/roster-rows-sync';
import { isAccountMismatch, isOtherAccount } from './save-account';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { parsedBy } from '../../../shared/lib/http/pmd-request';
import { isRecord } from '../../../shared/lib/util/is-record';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { CrashReportService } from '../crash-report/crash-report.service';
import { MapPreviewStateService } from '../dev-state/map-preview-state.service';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
import { RUN_IN_PLAY } from './run-in-play';
import { readVerifiedBase, stampForSlot, stampFromAnswer, writeVerifiedBase } from './verified-base';
import {
    correctionEntries,
    mergeSaveCorrection,
    readSaveCorrection,
    writeSaveCorrection,
    type SaveCorrection,
    type SaveCorrectionEntry,
} from './save-correction';
import {
    blobSuspendedRunKeys,
    blobSuspendedRuns,
    sosRunNote,
    sosRuns,
    cloudRunsToAdopt,
    parkedRunOf,
    suspendedRecordKey,
    suspendedRunFate,
    suspendedRunKey,
    suspendedRunNote,
    suspendedRunState,
    suspendedRunsForBlob,
    suspendedRunsToKeep,
    type SuspendedRunNote,
} from '../save/suspended-runs';
import { withSettledHands } from '../save/parked-hands';
import { runsWithoutWhatIsHome, withoutLanded } from '../save/homeward-upload';
import { withinFlagRoom } from '../save/flag-room';
import { withOwedCounted } from '../save/owed-upload';
import { storageWithRestocksBack } from '../save/pit-restock';
import { sosWalletAway, sosWalletHeldFlag, sosWalletIsAway } from '../save/sos-wallet';
import { RunStateEvents } from '../database/run-state-events';
import { UnlockEvents } from '../database/unlock-events';
import {
    markOf,
    readSuspendedRunLedger,
    sameMark,
    writeSuspendedRunLedger,
    type SuspendedRunLedger,
} from './suspended-run-ledger';
import {
    adoptedRevisionKey,
    isSuperseded,
    parkRevisionNotice,
    parseAdoptedRecord,
    readAdoptedRecord,
    readAdoptedRevision,
    responseIsPerSlot,
    responseRevision,
    takeRevisionNotice,
    writeAdoptedRevision,
    type AdoptedRevision,
    type ServerSave,
} from './save-revision';
import {
    ROSTER_OVER_CAP_NOTICE,
    SAVE_TOO_LARGE_TEAM_KEPT_NOTICE,
    SAVE_TOO_LARGE_NOTICE,
    SaveTooLargeError,
    isTooLargeStatus,
    rosterBoundRefused,
    saveSizeFields,
    type SaveTooLargeSource,
} from './save-too-large';

/** The banner lines for Pokémon a PUT left out because another account holds them. */
const REGISTERED_ELSEWHERE_NOTICES = {
    one: 'transfer.sync.registeredElsewhereOne',
    many: 'transfer.sync.registeredElsewhereMany',
} as const;

/**
 * Two saves that disagree, put to the player rather than silently merged.
 *
 * Both blobs are carried whole because the prompt has to be INFORMATIVE:
 * "restore or keep" answered blind is a question players get wrong in both
 * directions, and "keep local" on a stale device destroys the good save
 * deliberately. `save-conflict-dialog` reads team name, party size, money
 * and progress off these.
 */
/**
 * The line a device or tab says after it started a save slot over because
 * the slot was reset somewhere else: the player's own reset from Settings on
 * another device or tab, or the Guild's. (`transfer.sync.startedOver` is the
 * older line, for an api-time that cannot reset one slot and so only ever
 * reset for an admin.)
 */
export const SLOT_RESET_ELSEWHERE_NOTICE = 'transfer.sync.slotReset';

/**
 * How the player's reset of the slot in use ended on the server
 * (`SyncService.resetSlot`):
 *
 * - `reset`: api-time emptied the slot, and the local copy was handed to the
 *   caller's clear. The page is the caller's to reload.
 * - `unavailable`: api-time has no reset route (404 or 405, a backend from
 *   before api-time #750). Nothing changed anywhere.
 * - `superseded`: the slot was replaced since this page adopted it (another
 *   device or tab, an admin), so the reset was refused and the slot's
 *   current save adopted instead. Nothing was erased.
 * - `failed`: no answer (offline, a timeout, a 5xx), a refused session, or
 *   cookies that turned out to be another account's. Nothing changed.
 */
export type SlotResetOutcome = 'reset' | 'unavailable' | 'superseded' | 'failed';

/** A save file api-time signed (`SyncService.exportSignedSave`): the text to write, and the team it names. */
export interface SignedSaveExport {
    readonly text: string;
    readonly teamName: string;
}

export interface SaveConflict {
    /** The snapshot the server holds — the one a blind push would destroy. */
    readonly server: PmdSaveBlob;
    /** This device's snapshot, as it stood when the conflict was raised. */
    readonly local: PmdSaveBlob;
    /**
     * Whether this device put its own save aside when the question was
     * raised (`SyncService.setAsideLocalSave`), so that "Use the cloud save"
     * leaves a copy Settings → Save slots can download. False when the
     * browser refused it (storage full): the dialog then says that choosing
     * the cloud save loses this device's save, rather than promise a backup.
     */
    readonly deviceKept: boolean;
    /**
     * When the device save was last played (its profile's `updatedAt`), on
     * the server's clock where this device has measured its own against it
     * (`SyncService.onServerClock`): the cloud column is dated by the server
     * copy's `savedAt`, and a slow device clock must not make its own save
     * look older than it is. With progress unsent (`unsentOnDevice`), no
     * earlier than the snapshot this device last synced: it was played since.
     */
    readonly localPlayedAt: string;
    /**
     * The device save holds progress made since this device last agreed with
     * the server, which the cloud copy never received
     * (`SyncService.unsentSince`). The dialog says so: "Use the cloud save"
     * would replace it (Discord, owner 2026-12-09).
     */
    readonly unsentOnDevice?: true;
    /**
     * Raised by api-time's 409 `save.freshOverProgress` (api-time #773): this
     * device's save is a new game (`hasRealProgress`, the contract's rule)
     * and the cloud slot has progress, so the server will not store it, fork
     * or not. The only answer offered is the cloud save
     * (`SaveConflictDialogComponent` says why, and that starting over on
     * purpose is Settings → Save slots → Reset this save); `keepLocalSave`
     * refuses, because pushing it again is the same refusal.
     */
    readonly freshOverProgress?: boolean;
    /**
     * This device's parked runs (Rest and leave, a floor quicksave), each
     * with its floor and how many items its bag holds, and whether "Use the
     * cloud save" keeps it (`SuspendedRunNote.keptOnCloudChoice`). The cloud
     * copy never holds one, so the dialog says what becomes of each, plainly
     * (Discord report 2026-12-09). First the runs that sent an SOS, which the
     * cloud save always ends (`SuspendedRunNote.sos`); with
     * `freshOverProgress`, only those. Absent with none.
     */
    readonly suspendedRuns?: readonly SuspendedRunNote[];
    /**
     * The slot's revision the refusal answered with (`slotRevision`), adopted
     * with the cloud save so the next push is based on it.
     */
    readonly serverRevision?: number;
}

/**
 * A save that is not the account's own, found on this device by an account
 * that has no save of its own, here or in the cloud
 * (`SyncService.resolveNotMine`). Never pushed silently.
 *
 * - `guest`: the guest's save (played with nobody signed in). The player is
 *   asked, once per guest save, whether to move it into this account or to
 *   start a new save there, which leaves the guest's where it is.
 * - `privateSave`: another account's save that the browser would not keep a
 *   copy of (storage full). It is never shown to this account or carried
 *   over to it: the only answer is a new save, and the dialog says what that
 *   costs the other account.
 * - `interrupted`: a restore cut short (below).
 * - none of these: another account's save whose owner only its sync stamp
 *   names (a device from before owners were recorded). Today's question
 *   stays for those: carry it over, or start a new save.
 */
export interface ForeignSaveOffer {
    /** The save on offer, as it stood when the offer was raised. */
    readonly local: PmdSaveBlob;
    /**
     * Whether a copy was kept for whoever it belongs to (`save-owner.ts`): the
     * account it was played under, or the guest. False when the browser
     * refused it (storage full): then starting over loses whatever was not
     * pushed (or, for the guest's, the guest save itself).
     */
    readonly kept: boolean;
    /** The guest's save, offered to an account with none (`GUEST_OFFERED_KEY`). */
    readonly guest?: true;
    /** Another account's save, not kept and never offered: a new save is the only answer. */
    readonly privateSave?: true;
    /**
     * A restore into this device's save was cut short (`PendingRestore`)
     * and nothing is left to finish it from: what the device holds is part
     * of one save and part of another. It is never carried over to an
     * account, so the only answer offered is a new save
     * (`ForeignSaveDialogComponent`, and `adoptForeignSave` refuses it).
     */
    readonly interrupted?: boolean;
    /**
     * How many registered Pokémon in the save would stay on the account they
     * were sealed under if this account took it (`registeredLeftBehind`).
     * Set on the offers that can be carried over; the dialog says so before
     * the player answers. Absent or 0: none.
     */
    readonly registeredLeftBehind?: number;
}

/** The banner line when another account's save is put aside and this account's cloud save loaded. */
export const OTHER_ACCOUNT_NOTICE = 'transfer.sync.otherAccount';
/** The banner line when this account's own save, put aside here earlier, comes back. */
export const UNPARKED_NOTICE = 'transfer.sync.unparked';
/** The banner line when an account's cloud save is loaded at sign-in, the guest's save kept beside it. */
export const GUEST_KEPT_NOTICE = 'transfer.sync.guestKept';
/**
 * The banner line (after the reload) when an account with no save here or in
 * the cloud starts a new one, the save that was on the device kept for
 * whoever played it.
 */
export const NEW_FOR_ACCOUNT_NOTICE = 'transfer.sync.newForAccount';
/** After a sign-out: the account's save kept, the guest's save back on the device. */
export const SIGNED_OUT_GUEST_NOTICE = 'transfer.sync.signedOutGuest';
/** After a sign-out: the account's save kept, and a new guest game, there being no guest save. */
export const SIGNED_OUT_NEW_NOTICE = 'transfer.sync.signedOutNew';
/** After a sign-out the browser had no room to keep the account's save for: it stays on screen. */
export const SIGNED_OUT_NOT_MOVED_NOTICE = 'transfer.sync.signedOutNotMoved';
/** After the reload into the save another tab's sign-in or sign-out put on this device. */
export const CHANGED_ELSEWHERE_RELOAD_NOTICE = 'transfer.sync.changedElsewhereReload';
/**
 * The banner lines when the cloud save is restored over a new game that had
 * made no real progress (`save-progress.ts`): with that new game put aside
 * (Settings → Save slots can download it), or not (storage full, or the copy
 * already put aside there holds more).
 */
export const FRESH_SET_ASIDE_NOTICE = 'transfer.sync.freshSetAside';
export const FRESH_REPLACED_NOTICE = 'transfer.sync.freshReplaced';
/**
 * The banner line when api-time refuses the save with a 401: the session is
 * over and could not be renewed. It carries the Sign in button.
 */
export const CLOUD_SAVE_PAUSED_NOTICE = 'transfer.sync.paused';
/**
 * The banner line after a reload into a save restored while the game was
 * past the title (`reloadIfRestoredInPlay`), when the restore said nothing
 * of its own.
 */
export const RESTORED_RELOAD_NOTICE = 'transfer.sync.restoredReload';
/**
 * The banner line after a reload into a save the server stored clamped
 * (`adoptAdjusted`); the corrections themselves are listed by the
 * player-notices feature once the game is back.
 */
export const SAVE_CORRECTED_RELOAD_NOTICE = 'transfer.sync.correctedReload';

/**
 * The scenes before the game proper: nothing in them reads the save as it
 * plays, so a save restored while one runs needs no reload. Every other scene
 * (the quiz, the beach, the square, a floor) is playing a save.
 */
const FRONT_DOOR_SCENES: ReadonlySet<string> = new Set<string>([
    Scenes.Boot,
    Scenes.Preloader,
    Scenes.Intro,
    Scenes.Title,
    Scenes.MainMenu,
]);

/**
 * What the title's Play may route from (`SyncService.readyForPlay`):
 *
 * - `guest`: no account session, so the local save is the only one.
 * - `ready`: the account session's reconcile has had the server's answer,
 *   and the local save is the one that stands (restored, pushed or in sync).
 * - `asking`: it has, and a question about the save is on screen
 *   (`conflict` or `foreignSave`). Its answer decides the save.
 * - `unanswered`: the server gave no answer (offline, a 5xx, a refused
 *   session). The local save may not be the account's.
 */
export type PlaySaveState = 'guest' | 'ready' | 'asking' | 'unanswered';

/**
 * How one PUT ended: stored, not stored, refused as superseded and the server
 * copy adopted, or refused for size (`save-too-large.ts`), which the player
 * is told about rather than left to retry in silence. `unanswered` is a PUT
 * that went out and got no answer worth reading (offline, a timeout, a 5xx):
 * the one failure a later checkpoint retries (`keepCheckpoint`).
 */
type PutOutcome = 'pushed' | 'failed' | 'unanswered' | 'adopted' | 'too-large';

/**
 * Did building the save fail on what it says (`PmdSaveBlobSchema`) rather than
 * on a read? It would every time; a read that failed answers the next time.
 * Duck-typed like `isSaveSizeRefusal`.
 */
function breaksTheContract(error: unknown): boolean {
    return Array.isArray((error as { issues?: unknown } | null)?.issues);
}

/**
 * How one checkpoint ended (`SyncService.checkpoint`): the save reached the
 * server (or already matched it), something held it back on purpose (signed
 * out, a question on screen, a refusal, a preview), or the server gave no
 * answer, which is retried.
 */
type CheckpointResult = 'landed' | 'held' | 'unanswered';

export type SyncOutcome =
    | { action: 'push' | 'restore-silent' | 'in-sync'; done: true }
    | { action: 'offer-restore'; done: false; serverBlob: PmdSaveBlob }
    | { action: 'offer-adopt'; done: false }
    | { action: 'offline'; done: true };

/**
 * Snapshot sync (design doc 09 §2). The client is authoritative; logged-in
 * players PUT the whole blob at checkpoints and resolve restore/push/fork
 * on login. Everything degrades to a validated no-op when signed out.
 *
 * ## Reconciliation runs on a RESTORED session, not just an interactive one
 *
 * `resolveOnLogin()` used to have exactly one caller — the sign-in dialog —
 * which meant the conflict guard only ran when the player actively signed
 * in. But the session cookies outlive a visit and `PmdAuthService` restores the
 * session silently, so on every returning visit inside that week (the
 * normal case) no dialog opened, nothing reconciled, and the first of ~30
 * `markDirty()` call sites PUT this device's blob over whatever the server
 * held, inside one throttle window. This service now starts that
 * reconciliation itself the moment it is constructed with a session in
 * hand, and **blocks every push until it has resolved** — a guard that runs
 * alongside the pushes it is guarding only narrows the race.
 *
 * ## …and on EVERY account session, not just the one boot found
 *
 * A cookie session can turn up with nothing on the device saying so: no
 * last-user hint (storage cleared, a legacy logout that failed, a sign-out
 * api-time never heard, a Google return with no `?auth=`), or an offline
 * start whose retry gets through later. #1386 reconciled only what the
 * constructor saw, so those sessions pushed without a GET, and the server
 * (which refuses only an OLDER `savedAt`, while a push stamps now) took the
 * PUT over another device's save. So the rule is per account session
 * (`PmdAuthService.sessionStarted$`): each one owes a reconcile, and **no
 * push leaves before that reconcile has had an answer from the server**. A
 * pull that gets none (offline, a 5xx) reconciles nothing, and the next
 * checkpoint asks again instead of pushing.
 *
 * ## …and never over a save this device has not seen
 *
 * A push replaces only the snapshot this device last agreed with
 * (`decideSyncAction`): any other one is another device's, and is put to the
 * player, however new the local save looks (user 2321, 2026-12-21). An
 * answer goes stale, too: a page left open while the player used another
 * device would push over what that device stored. So a checkpoint later than
 * `SAVE_SYNC.agreementMs` after the server last answered owes a reconcile
 * again and pulls first (`checkpoint`).
 *
 * ## …and never into an account the save does not belong to
 *
 * The local save carries its owner (`save-owner.ts`), and the device keeps
 * one local save per account plus a separate guest save (owner 2026-12-13,
 * doc `account-management.md` §7, option B). A session for another account
 * never pushes it, and never sees it: it is kept under its owner's id (or as
 * the guest's), and the account signed in gets its own save from this
 * device, from the cloud, or as a new game (`resolveNotMine`). The guest's
 * save is offered once to an account with no save at all (`foreignSave`).
 * Signing out on purpose keeps the account's save and brings the guest's
 * back (`leaveAccountSave`); an expired session moves nothing. Another tab
 * switching accounts is a new session too
 * (`PmdAuthService.sessionChangedElsewhere$`), and a PUT whose session moved
 * while it was being built is dropped before it is sent.
 *
 * ## …and never across a switch this page has not heard of yet
 *
 * The cookies are shared, and this page hears of another tab's sign-in one
 * `storage` event later. In that gap a request leaves under the other
 * account's cookies while `user()` still names this one (ticket #4061). So
 * every PUT names the account it is for (`expectedAccountId`), which api-time
 * refuses 409 `save.accountMismatch` when its session is another's, and every
 * answer names the account it is about (`accountId`): a GET answered for
 * another account is no answer. Either way this page stops pushing, owes a
 * reconcile, and asks whose session it holds (`sessionNotOurs`).
 *
 * ## …and never again into a session api-time has refused
 *
 * A save request answered 401 means the session is over: `pmdRoute` already
 * tried to renew it once and the renewal was refused (production,
 * 2026-11-28: `current-user` 401, `refresh` 401, then `PUT /pmd/save` 401
 * with nothing said to the player). The cloud save then PAUSES
 * (`cloudSavePaused`). No checkpoint sends anything until the auth state
 * changes (a new account session, or another tab's change), so a dead
 * session costs one refused request and one refused renewal, not one of
 * each per checkpoint. The player is told once, through the notice banner,
 * with a Sign in button. The local save is never touched: it is the source
 * of truth, and the session the player signs in to reconciles it as every
 * new session does, so `decideSyncAction` and the restore-or-keep question
 * apply as usual and another device's save on the server is never pushed
 * over. The notice comes down when that session reaches the
 * server.
 */
/** The run a Rest and leave parked, as the scene names it to `pushSuspendedRun` (#6247). */
export interface RestedRun {
    /** The activity it is parked under (`savedRunIdFor`): a dungeon id, the Pit's or a story run's. */
    readonly dungeonId: string;
    /** Its acquisition run grant's key, when the entry got one. */
    readonly runKey?: string | null;
    /** The loadout its entry sent with that grant (`runItemRows`), when it sent one. */
    readonly carriedIn?: RunLoadout | null;
}

@Injectable({ providedIn: 'root' })
export class SyncService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);
    /** api-time's `/pmd/save` and `/pmd/board/complete`, through their route definitions (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly unlocks = inject(UnlockLedgerService);
    private readonly notices = inject(TransferNoticeService);
    private readonly pushed = inject(SavePushedEvents);
    private readonly crashReports = inject(CrashReportService);
    private readonly updates = inject(AppUpdateService);
    private readonly reloadPage = inject(PAGE_RELOAD);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly storyDev = inject(StoryDevStateService);
    /** The server's clock: what a save is stamped with, and what corrects this device's (`onServerClock`). */
    private readonly clock = inject(ServerClock);
    /** Which scene is running, so a restore past the title reloads into it (`reloadIfRestoredInPlay`). */
    private readonly scenes = inject(SceneService);
    /** Is a dungeon run being played? The background checkpoint waits for its end (`RUN_IN_PLAY`). */
    private readonly runInPlay = inject(RUN_IN_PLAY);
    /** The roster as rows, pushed and pulled beside this service's PUTs and GETs (doc 96 §9 steps 6 to 8); nothing without a provider. */
    private readonly rosterRows = inject(ROSTER_ROWS_SYNC);
    /** For a roster the server answered with: how far into its rows it was read (`RosterAgreement.since`). */
    private readonly rosterReadTo = new WeakMap<WireRoster, number>();
    /** Did the last save answer say the server keeps the roster as rows (`SaveResponse.rosterRows`)? */
    private rowsKept = false;
    /** How many PUTs are being built or are out (`put`). */
    private putsOut = 0;
    /** A parked run rewritten or removed: the server's copy of it is over (`runStateTouched`). */
    private readonly runStateEvents = inject(RunStateEvents);
    /** A dungeon or region opened: the save is owed a push, run or no run. */
    private readonly unlockEvents = inject(UnlockEvents);

    /** Imports into the local save so far (`restoreFromServer`, `unpark`): did a pass replace it? */
    private imports = 0;
    /**
     * Whose save this page's scenes play: the owner when it was built, moved
     * by this page's own passes. Another tab that changed it under a page
     * past the title makes this page reload too (`followElsewhere`).
     */
    private heldOwner: number | null = null;
    /** The sign-out pass in flight (`leaveAccountSave`). */
    private leavePass: Promise<void> | null = null;
    /**
     * The guest offer on screen is of the guest's KEPT copy (the device holds
     * another account's save, or a new install): moving it in imports it.
     * False when the guest's save is the one on the device.
     */
    private guestOfferFromCopy = false;
    /**
     * Has this page imported a save under a running scene and asked for a
     * reload (`reloadIfRestoredInPlay`)? From then on nothing is pushed: the
     * scene may still write onto the restored save before the page goes.
     */
    private reloadingIntoRestore = false;

    private lastPushAt = 0;
    private pushTimer: ReturnType<typeof setTimeout> | null = null;
    /** When `pushTimer` fires (`Date.now()` time). */
    private pushTimerDue = 0;
    /** Was `pushTimer` armed by a change to progress (`markDirty({ soon: true })`)? */
    private pushTimerSoon = false;
    /**
     * `progressHash` of the save this page last agreed with the server on (a
     * PUT that landed, a restore, a reconcile that found it in sync): what an
     * early checkpoint compares against, so that a shop visit with nothing
     * bought spends no PUT. Null until this page has agreed with the server.
     */
    private syncedProgress: string | null = null;
    /** How this page's last PUT ended, for the checkpoint that waited on a reconcile's push. */
    private lastPut: PutOutcome | null = null;
    /** The background flush in flight (`flushOnHide`). */
    private hideFlush: Promise<unknown> | null = null;
    /** When `markDirty` was last called: a push built after it covers the timer it armed. */
    private lastDirtyAt = 0;
    /**
     * Save builds `put` has started, counted: each push's build number.
     * Rest and leave asks whether a push BUILT after the Rest has landed
     * (`landedBuild`), never whether one merely ANSWERED after it: a push in
     * flight at the Rest (the boot reconcile's, a checkpoint's) carries the
     * save from before it.
     */
    private buildsStarted = 0;
    /** The highest build number a stored push carried; 0 before any landed. */
    private landedBuild = 0;
    /** Rest and leave's next retry (`pushSuspendedRun`), while one is waiting. */
    private restRetry: ReturnType<typeof setTimeout> | null = null;
    /**
     * The slot's suspended run as this session's last GET said
     * (`SaveResponse.suspendedRun`, #6247), and the account it was asked as:
     * what `adoptServerRun` rebuilds when this device holds no run of its
     * activity. Null when the server holds none, or has not said.
     */
    private serverRun: { readonly userId: number; readonly record: SuspendedRunRecord; readonly vouched: boolean } | null = null;
    /** The DELETE of an ended server run in flight (`forgetEndedRun`). */
    private forgettingRun: Promise<void> | null = null;

    /**
     * The save slot this page plays (`save-slot-pointer.ts`), read once: a
     * switch reloads the page, so it never changes under this service.
     */
    private readonly slot = activeSaveSlot();

    /**
     * The revision THIS PAGE last adopted for its slot (`save-revision.ts`),
     * read once at construction and moved only by this page's own answers.
     * Not re-read from localStorage at each push, because another tab of this
     * device shares that storage: a tab that reset the slot records the new
     * revision there, and a page still holding the old save that read it back
     * would send it as its base, and api-time would take the old save back.
     * Held here, its push is refused `save.superseded` instead. A record for
     * another account (or none) falls back to storage, as before.
     */
    private revisionBase: AdoptedRevision | null = readAdoptedRecord(this.slot);

    /**
     * Has this page's slot been reset under it (`resetSlot` here, or another
     * tab's reset, `revisionChangedElsewhere`)? From then on no push leaves
     * this page and none in flight is acted on: what it holds is the save the
     * reset threw away, and the page is about to reload.
     */
    private slotResetHere = false;

    /**
     * Has api-time said, this session, that it keeps save slots (a GET or PUT
     * answering with this slot's `slot`)? Slot 1 never needs it. Any other
     * slot pushes only once it is true: an api-time from before slots strips
     * `slot` and would store this save OVER slot 1's.
     */
    private serverKeepsSlots = false;

    /**
     * The save this page's last PUT stored, as a world ticket names it
     * (`WorldTicketRequestSchema`: slot, revision, `saveBlobHash`), and the
     * account it was stored for. Null until a PUT lands, after one the server
     * did not store as sent (`adjusted`), and when this context cannot hash.
     * Read by `worldTicketSave`.
     */
    private storedSave: (WorldTicketRequest & { readonly userId: number }) | null = null;
    /**
     * Did the last PUT leave the roster out and get no stamp back to name the
     * stored save by (`namedByAnswer`)? A ticket's next push then sends it.
     */
    private storedUnnamed = false;

    /**
     * Has this session already told the player their save is too big for the
     * cloud? Said once, not at every checkpoint; a push that lands clears it,
     * so a save that grows past the ceiling again is announced again.
     */
    private tooLargeAnnounced = false;

    /**
     * The account told that its save is refused over a registered Pokémon
     * (`refusedByRegister`), until its save is backed up again; null when
     * nobody is owed that news.
     */
    private registerRefusalTold: number | null = null;

    /**
     * The `registeredToAnotherAccount` counts this session has told the
     * player, as `<account>:<count>`: every push repeats the count.
     */
    private readonly registeredElsewhereTold = new Set<string>();
    /**
     * Where a Pokémon the rows call `foreign` is held, as `<account>:<id>`:
     * by another save slot of the account (true) or not. Asked once a page.
     */
    private readonly foreignInOtherSlot = new Map<string, boolean>();
    /** The last `tellForeignRows`: one at a time, so a Pokémon is asked about once. */
    private foreignTelling: Promise<void> = Promise.resolve();

    /** Reconciliation in flight; every push waits on it. See `pushSnapshot`. */
    private reconciling: Promise<unknown> | null = null;

    /** The resolution pass itself, so a second caller joins it (`runResolve`). */
    private resolvePass: Promise<SyncOutcome> | null = null;

    /** This tab's claim on being THE reconciler for the device. */
    private readonly lease = new ReconcileLease();

    /**
     * The account session this page is in, counted: one more each time
     * `sessionStarted$` names an account this page was not holding.
     */
    private session = 0;
    /** The session a reconcile last got the server's answer for; null before any. */
    private reconciledSession: number | null = null;
    /** The session the last pull got an answer for (`serverAnswered`); null while one runs, and after one that got none. */
    private answeredSession: number | null = null;
    /**
     * When the server last said what it holds and this page agreed with it (a
     * reconcile answered, a PUT that landed), in `Date.now()` time, which
     * runs on while the device sleeps.
     */
    private agreedAt = 0;
    /**
     * A push was refused 409 `save.freshOverProgress` and there was no cloud
     * save to offer (`raiseFreshOverProgress`): the session owes a reconcile
     * again, even when the refusal came inside a reconcile pass, which would
     * otherwise record itself as answered.
     */
    private pullOwedAfterRefusal = false;
    /** The pass reconciling the current session (`reconcileSession`). */
    private sessionPass: Promise<void> | null = null;
    /** A session started, or a push asked, while `sessionPass` ran: look again after it. */
    private sessionPassAgain = false;
    /** What the last resolution decided, for the checkpoint that waited on it. */
    private lastOutcome: SyncOutcome | null = null;

    private readonly _conflict = signal<SaveConflict | null>(null);
    /**
     * The unanswered restore/keep-local offer, if there is one. The host
     * (`SaveConflictHostService`) watches this and puts the choice on screen
     * wherever the player happens to be — boot, hub or a 409 mid-session.
     */
    readonly conflict = this._conflict.asReadonly();

    private readonly _foreign = signal<ForeignSaveOffer | null>(null);
    /**
     * The unanswered "this save belongs to another account" offer, if there
     * is one (`ForeignSaveOffer`). Hosted beside `conflict` by
     * `SaveConflictHostService`, and it blocks every push the same way.
     */
    readonly foreignSave = this._foreign.asReadonly();

    private readonly _saveCorrection = signal<SaveCorrection | null>(readSaveCorrection());
    /**
     * Values the server clamped in a save this device pushed, and this
     * device then adopted (`adoptAdjusted`), until the player has been told
     * (`dismissSaveCorrection`). Read back from storage at construction, so
     * a correction that reloaded the page is still told after the reload.
     * The player-notices feature shows it.
     */
    readonly saveCorrection = this._saveCorrection.asReadonly();

    /** Has this page already told the player its cloud save cannot be read? */
    private unreadableAnnounced = false;
    /** The same for a save kept on this device that a newer build wrote (`keptSaveTooNew`). */
    private keptNewerAnnounced = false;

    private readonly _authPaused = signal(false);
    /**
     * Is the cloud save paused because api-time refused the session (a save
     * request answered 401 after the renewal failed)? Nothing is pushed or
     * pulled until the auth state changes (`sessionChanged`), which lifts it.
     */
    readonly cloudSavePaused = this._authPaused.asReadonly();

    private readonly _pendingLocal = signal(false);
    /**
     * Does this device hold changes the server has not stored yet? True from
     * `markDirty` (a checkpoint owed, however long a run in play, an offer
     * or a paused session holds it) until a push stores a save built after
     * the last of them. For the bug report's diagnostics (#6342); when the
     * last upload was is `readLastSynced()`'s `savedAt`.
     */
    readonly pendingLocalChanges = this._pendingLocal.asReadonly();

    /**
     * The session a save answer last said was not ours (`sessionNotOurs`):
     * it has already asked whose the cookies are, so a second such answer
     * before the session moves asks nothing more.
     */
    private recheckedSession: number | null = null;

    constructor() {
        // Every account session owes a reconcile before any push, and the
        // gate closes in the same tick the session is announced, so no
        // checkpoint can slip between the two. Another tab changing the
        // shared cookies' session is the same: announced before this page
        // knows whose they are now, which is the point.
        const sessions = this.auth.sessionStarted$.subscribe(() => this.sessionChanged());
        const elsewhere = this.auth.sessionChangedElsewhere$.subscribe(() => this.sessionChanged());
        // Signed out on purpose (here, in another tab, or a Switch account
        // that ended with nobody): the account's save is kept, and the
        // guest's comes back. Never on an expiry.
        const signedOut = this.auth.signedOut$.subscribe(() => void this.leaveAccountSave());
        // Another tab changed the account: once the save is settled, a page
        // past the title whose save was swapped under it reloads into it.
        const followed = this.auth.accountChangedElsewhere$.subscribe(() => void this.followElsewhere());
        // Another tab of this device resetting this slot (`resetSlot` there,
        // or its adopting a reset from the server): the save this page plays
        // was just deleted under it.
        const onStorage = (event: StorageEvent) => this.revisionChangedElsewhere(event);
        if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
        // The page going to the background is the last moment it is sure to
        // run: a phone that switches apps may never wake it again.
        const onVisibility = () => this.pageVisibilityChanged();
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
        const runStates = this.runStateEvents.listen(dungeonId => this.runStateTouched(dungeonId));
        const unlocks = this.unlockEvents.listen(() => this.markDirty({ soon: true }));
        const rosterRows = this.rosterRows.listen({
            superseded: () => this.rosterSuperseded(),
            pulling: () => this.rosterPulling(),
            corrected: entries => {
                const account = this.userId();
                if (account !== null) this.addCorrections(entries, account);
            },
            foreignChanged: () => this.foreignRowsChanged(),
        });
        inject(DestroyRef).onDestroy(() => {
            sessions.unsubscribe();
            elsewhere.unsubscribe();
            signedOut.unsubscribe();
            followed.unsubscribe();
            runStates();
            unlocks();
            rosterRows();
            if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
        });
        // A remembered session means reconciliation is OWED, and it is owed
        // before any push. Starting it here rather than from a caller is what
        // makes that ordering a property of the service: there is no window
        // in which something can inject SyncService, call markDirty() and
        // push past a guard that has not been kicked off yet.
        if (this.auth.isSignedIn()) void this.reconcileSession();
        // A sign-out on purpose that a closed tab never finished moving the
        // save for (or this slot never saw: it was not open then).
        void this.finishSignOutAtBoot();
        this.heldOwner = this.localOwner();
        // A reset adopted from the server reloads the page (`adoptServerSave`),
        // and the line saying so was parked to survive that reload.
        const parked = takeRevisionNotice();
        if (parked) this.notices.show(parked);
    }

    /**
     * A new account session (or another tab's): it owes a reconcile, and an
     * offer still open was about the previous one's saves, so it is
     * withdrawn rather than answered into the wrong account. The host closes
     * its dialog (`SaveConflictHostService`).
     */
    private sessionChanged(): void {
        this.session++;
        // What this page agreed with the server on was the last session's.
        this.syncedProgress = null;
        this.serverRun = null;
        this.rosterRows.pause();
        // The auth state changed, so a refusal of the session before it no
        // longer stands. The notice stays up until this session reaches the
        // server (`cloudSaveReached`): a change to signed-out resumes nothing.
        this._authPaused.set(false);
        if (this.offerOpen()) {
            this._conflict.set(null);
            this._foreign.set(null);
            this.lease.release();
        }
        void this.reconcileSession();
    }

    /** A sign-out on purpose this device never finished moving the save for: finished once the session has answered. */
    private async finishSignOutAtBoot(): Promise<void> {
        await this.auth.sessionReady;
        if (this.auth.signedOutOnPurpose()) await this.leaveAccountSave();
    }

    /** Is a question about the save on screen, unanswered? Every push waits for the answer. */
    private offerOpen(): boolean {
        return this._conflict() !== null || this._foreign() !== null;
    }

    /**
     * Hold the push gate for the duration of `work`, and release it only if
     * this pass is still the one holding it — a sign-in landing mid-boot must
     * not open a gate its predecessor is still behind. Nested holds are fine:
     * the inner one releases, the outer one then finds it is no longer the
     * holder and leaves the gate alone.
     */
    private hold<T>(work: Promise<T>): Promise<T> {
        const pass: Promise<T> = (this.reconciling = work.finally(() => {
            if (this.reconciling === pass) this.reconciling = null;
        }));
        return pass;
    }

    /**
     * Resolves once no reconciliation is in flight: true when this device's
     * save is the one that stands, false while a restore/keep offer is still
     * unanswered — the save may yet be replaced wholesale by the server's.
     *
     * For work that writes server-issued goods into the save and then tells
     * the server so (the Trade Post's withdrawal recovery): doing it before
     * the answer would put the goods into a save a restore then discards,
     * after the server had already been told they arrived.
     */
    async settled(): Promise<boolean> {
        // A failed pass still ends the wait; whether it left an offer is
        // what the answer is about. The session pass too, not just the hold:
        // between two of its reconciles (a session that moved under the
        // first) the inner hold has let go while the pass is still running.
        for (;;) {
            const pending = this.reconciling ?? this.sessionPass;
            if (!pending) break;
            await pending.catch(() => undefined);
        }
        return !this.offerOpen();
    }

    /** Has the current account session's reconcile had the server's answer? */
    private reconcileOwed(): boolean {
        return this.reconciledSession !== this.session;
    }

    /** Is the server's last answer too old to push on (`SAVE_SYNC.agreementMs`)? */
    private agreementStale(): boolean {
        const age = Date.now() - this.agreedAt;
        return age < 0 || age > SAVE_SYNC.agreementMs;
    }

    /**
     * Reconciles the current account session, holding the push gate until
     * it has. One pass at a time: a call while one runs joins it, and makes
     * it look again when it ends, since a newer session may have started
     * behind it. A pass ends without reconciling when the pull gets no
     * answer; the next checkpoint (`pushSnapshot`) starts another.
     */
    private reconcileSession(): Promise<void> {
        if (this.sessionPass) {
            this.sessionPassAgain = true;
            return this.sessionPass;
        }
        const pass: Promise<void> = (this.sessionPass = this.hold(this.reconcileUntilCurrent()).finally(() => {
            if (this.sessionPass !== pass) return;
            this.sessionPass = null;
            if (this.sessionPassAgain) {
                this.sessionPassAgain = false;
                void this.reconcileSession();
            }
        }));
        return pass;
    }

    private async reconcileUntilCurrent(): Promise<void> {
        await this.auth.sessionReady;
        while (this.auth.isSignedIn() && this.reconcileOwed()) {
            const session = this.session;
            await this.reconcileRestoredSession();
            // Still owed for the same session: the server gave no answer.
            if (this.reconcileOwed() && this.session === session) return;
        }
    }

    /**
     * Boot-time half of the fix: wait for the restored session to be
     * validated, then run the same resolution the sign-in dialog runs.
     *
     * The wait matters — `/auth/current-user` is what turns an expired
     * cookie session into a signed-out device, and reconciling against a
     * session the server has already rejected would push nothing and offer
     * nothing while still holding the push gate shut.
     *
     * Only one tab per device does this (`ReconcileLease`). A second tab
     * waits for the first to finish — including for the player to ANSWER a
     * prompt it raised — and then reconciles against a server that now holds
     * the accepted snapshot, which resolves to `in-sync` and asks nothing.
     * The push gate stays shut throughout, which is the point: a follower
     * that pushed while the decision was open would be making it.
     */
    private async reconcileRestoredSession(): Promise<void> {
        await this.auth.sessionReady;
        // A restore in flight (another tab switched accounts, a sign-in) has
        // not said whose the cookies are yet; a pull now would read one
        // account's save while `user()` still names another.
        await this.auth.whenSettled();
        if (!this.auth.isSignedIn()) return;
        if (!this.lease.acquire()) {
            await this.lease.waitForRelease();
            // Whether or not the retake succeeds (a third tab may have got
            // there first) this pass now runs: its job after the wait is to
            // RE-READ, and a re-read that finds nothing to ask costs one GET.
            this.lease.acquire();
        }
        try {
            await this.runResolve();
        } finally {
            // An unanswered offer keeps the lease — the question is still
            // open, and it is the question no second tab may duplicate.
            // `keepServerSave`/`keepLocalSave` release it with the answer.
            if (!this.offerOpen()) this.lease.release();
        }
    }

    /**
     * Assemble (and schema-validate) the full snapshot from RxDB.
     *
     * The profile goes in whole: schema v2 declares `story`, the cast anchors
     * and `bankMoney`, so the parse below no longer strips them (doc 21 §3.6).
     * `home`/`townRecords` are omitted entirely when their collections do not
     * exist in this build — an absent key restores as "leave it alone".
     *
     * `suspendedRuns` (job 9023) is the device's parked runs, each with the
     * bag it carries (`suspendedRunsForBlob`), so a run parked here comes
     * back with the save on another device, or after a restore. Sent `[]`
     * with none: an absent field is a client from before it, which says
     * nothing about runs (`blobSuspendedRuns`). Runs that cannot be read are
     * no save at all, like anything else here: the one stored in its place
     * would be the cloud's only copy, without them.
     */
    async buildSaveBlob(): Promise<PmdSaveBlob> {
        return (await this.assembleSave()).blob;
    }

    /**
     * `buildSaveBlob` for what never sends the roster as part of a save: a PUT
     * that leaves it out, and weighing this device's save against the
     * server's. While the server keeps the roster as rows its cap is the rows'
     * to hold (a Pokémon over it stays here, and the player is told which), so
     * a roster past it is still a save. Each entry is held to the contract
     * either way.
     */
    private async localSave(): Promise<PmdSaveBlob> {
        if (!this.rowsKept) return this.buildSaveBlob();
        return (await this.assembleSave(ROSTER_IN_ROWS_SCHEMA)).blob;
    }

    /**
     * A finished run's bag is all in its run or all home: a save read half way
     * through its return would carry some of it in both, without the receipts
     * that tell. One that cannot be finished holds up no save: what of it is
     * home is left out of the run it goes up with (`assembleSave`).
     */
    private async finishReturns(): Promise<void> {
        await this.save.finishBagReturns().catch((error: unknown) => this.crashReports.reportRejection('sync/finish-bag-return')(error));
    }

    /**
     * `buildSaveBlob`, and the grant ledger to keep beside a copy that stays
     * on this device. `schema` is the contract's, or `localSave`'s.
     */
    private async assembleSave(
        schema: Pick<typeof PmdSaveBlobSchema, 'parse'> = PmdSaveBlobSchema,
    ): Promise<{ blob: PmdSaveBlob; grants: readonly PmdPendingGrant[] }> {
        await this.finishReturns();
        // Read before AND after the profile, for the wallets on the move (`sosWalletAway`).
        const parkedBefore = await this.parkedRunsForBlob();
        const [wallet, roster, missions, progress, home, townRecords] =
            await Promise.all([
                this.save.getProfile(),
                this.save.getRoster(),
                this.save.getMissions(),
                this.db.getProgress(),
                this.save.getSyncExtra('home'),
                this.save.getSyncExtra('townRecords'),
            ]);
        // One moment's, or an item on its way from one to another would be in both or in neither.
        const { bag, storage, parked, uploaded, owed } = await this.save.atRest(async () => {
            const [inBag, inStorage, runs] = await Promise.all([
                // All of it: what the upload leaves out is gone at the next restore.
                this.save.getBag({ converted: true, moving: true, homeward: true }),
                this.save.getStorage({ converted: true, restocks: true, moving: true, homeward: true }),
                this.db.listRunStates(),
            ]);
            return {
                bag: inBag, storage: inStorage, parked: runs,
                uploaded: await runsWithoutWhatIsHome(suspendedRunsToKeep(runs), wallet.storyFlags, [...inBag, ...inStorage], id => this.save.owedGrant(id)),
                owed: await this.save.owedForCopy(wallet, runs),
            };
        });
        // What had no room is on this device's ledger alone: in the copy it waits in storage.
        const stored = withOwedCounted(withoutLanded(storageWithRestocksBack(storage, parked)), uploaded.storyFlags, owed.counted, owed.paid);
        // A run waiting on an SOS stays on this device, and a restore clears
        // it. So the cloud copy counts the wallet a run holds as still in the
        // purse, from the SOS until the resume: restoring it can never lose
        // that Poké, nor pay it twice (`SaveService.mergeRunStates`).
        const suspendedRuns = suspendedRunsForBlob(uploaded.runs);
        const settings = withRunsVouchedFor(wallet.settings, suspendedRuns);
        const profile = { ...wallet, ...(settings ? { settings } : {}), storyFlags: withinFlagRoom(stored.storyFlags, parked), money: wallet.money + this.sosWalletOf(wallet, parkedBefore, parked) };
        // The slot's lineage stamp (`verified-base.ts`), copied forward as it
        // is: local play never changes it.
        const verifiedBase = readVerifiedBase(this.slot);

        // `townRecords` is the contract's opaque field (`z.unknown()`, capped
        // at `SAVE_LIMITS.townRecordsBytes`), so the town-records doc rides
        // along unchecked and each record is read back through its own
        // tolerant reader. All of it but the device-only fields: the cached
        // attestation alone outgrew that cap at ~830 sealed Pokémon
        // (`townRecordsForSave`, doc 93 §3.1).
        const blob: PmdSaveBlob = {
            profile,
            roster: roster.map(rosterEntryForWire),
            bag: withoutLanded(bag),
            storage: stored.storage,
            progress,
            missions,
            ...(home === undefined ? {} : { home }),
            ...(townRecords === undefined ? {} : { townRecords: townRecordsForSave(townRecords) }),
            suspendedRuns,
            // The server's clock where this device has measured it, so a
            // device clock that is off does not stamp its save older or
            // newer than it is against every other device's.
            savedAt: this.clock.now().toISOString(),
            schemaVersion: SAVE_SCHEMA_VERSION,
            // Slot 1 says nothing, exactly as before slots: absent IS slot 1.
            ...(this.slot === DEFAULT_SAVE_SLOT ? {} : { slot: this.slot }),
            ...(verifiedBase ? { verifiedBase } : {}),
        };
        // Validate locally with the exact schema the server enforces
        return { blob: schema.parse(blob), grants: owed.ledger };
    }

    /**
     * Poké of `profile` its runs hold. A save whose runs could not be read
     * before the profile while a wallet may be in one is not built at all: it
     * would say that Poké does not exist, and the next restore would make it so.
     */
    private sosWalletOf(profile: PmdProfile, ...readings: (PmdRunState[] | null)[]): number {
        const read = readings.filter(rows => rows !== null);
        const prefix = sosWalletHeldFlag('');
        if (read.length < readings.length && Object.keys(profile.storyFlags).some(flag =>
            flag.startsWith(prefix) && sosWalletIsAway(profile.storyFlags, flag.slice(prefix.length)))) {
            throw new Error('A run holding the wallet could not be read');
        }
        return sosWalletAway(profile, ...read);
    }

    /** Every parked run on the device, for `buildSaveBlob`'s first look, or null when they cannot be read. */
    private async parkedRunsForBlob(): Promise<PmdRunState[] | null> {
        try {
            return await this.db.listRunStates();
        } catch {
            return null;
        }
    }

    /**
     * Once the save is open: a save its open mended (`DatabaseService.levelCapRepair`,
     * a Pokémon above level 100 brought down to it) is marked dirty, so the
     * save that could not upload goes up. Called once at boot by
     * `AppComponent`. The push still waits for the session's reconcile like
     * every other (`pushSnapshot`), and that reconcile already reads the
     * mended save: the repair finishes before `ready`.
     */
    uploadRepairsAtOpen(): void {
        void this.db.ready.then(() => {
            const repair = this.db.levelCapRepair();
            if (repair && repairedAny(repair)) this.markDirty();
        });
        void this.takeInDexNumbers();
    }

    /** `takeInDexNumbers`, once a page. */
    private dexNumbersTakenIn: Promise<void> | null = null;

    /**
     * The dex numbers the open mended (`DatabaseService.dexNoRepair`) are no
     * play: a save that held no unsent progress before them holds none after,
     * so what the stamp calls synced progress takes them in. Otherwise a
     * device nobody played on would tell the player it has progress the cloud
     * never received (`unsentSince`) when another device's save is newer.
     *
     * The stamp's content hash is left alone, so the next reconcile still
     * finds the save changed and sends the mended numbers. Before any
     * reconcile decides, and at boot for a page that never reconciles (the
     * next open has nothing left to mend, so could not tell).
     */
    private takeInDexNumbers(): Promise<void> {
        return (this.dexNumbersTakenIn ??= (async () => {
            await this.db.ready;
            const mended = new Set(this.db.dexNoRepair()?.rosterIds);
            const synced = readLastSynced()?.progressHash;
            if (mended.size === 0 || !synced) return;
            // One that cannot be built (over a size bound) is the push's to tell.
            const local = await this.buildSaveBlob().catch(() => null);
            if (!local) return;
            const before = {
                ...local,
                roster: local.roster.map(entry => (mended.has(entry.id) ? { ...entry, dexNo: 0 } : entry)),
            };
            const progress = progressHash(local);
            if (progress !== null && progressHash(before) === synced) restampProgress(progress);
        })().catch((error: unknown) => this.crashReports.reportRejection('sync/dex-no-repair')(error)));
    }

    /**
     * Hub-change checkpoint (doc 09 §2 "max 1/5min timer"): coalesces
     * bursts of writes into one PUT per window
     * (`SAVE_SYNC.checkpointWindowMs`). Use pushSnapshot() for the immediate
     * checkpoints (run end, a save slot switch).
     *
     * `soon` is for a change to what the player owns, at a shop counter or in
     * storage, and for a dungeon or region that opened (`UnlockEvents`: the
     * server judges an SOS claim by the save it holds) (Discord, owner 2026-12-09: progress that never reached the
     * server was lost to an older cloud copy). It goes up
     * `SAVE_SYNC.progressCheckpointMs` after the last such change, no sooner
     * than `progressCheckpointGapMs` after the last PUT, and never later than
     * the window would have sent it. When it fires and the save differs from
     * the one last stored only in play time (a shop browsed, nothing bought),
     * it sends nothing and waits for the window instead.
     */
    markDirty(options: { readonly soon?: boolean } = {}): void {
        const now = Date.now();
        this.lastDirtyAt = now;
        this._pendingLocal.set(true);
        // Paused on a refused session: the session that lifts it reconciles
        // the whole save, so there is nothing to hold a timer for.
        if (this._authPaused()) return;
        const windowDue = this.lastPushAt + SAVE_SYNC.checkpointWindowMs;
        if (options.soon) {
            const soonDue = Math.max(
                now + SAVE_SYNC.progressCheckpointMs,
                this.lastPushAt + SAVE_SYNC.progressCheckpointGapMs,
            );
            // Debounced (a later change moves it on), but never past the
            // window's own push, nor past a timer already due sooner.
            if (soonDue < windowDue && (!this.pushTimer || this.pushTimerSoon || soonDue < this.pushTimerDue)) {
                this.armCheckpoint(soonDue - now, true);
                return;
            }
        }
        if (this.pushTimer) return;
        this.armCheckpoint(Math.max(0, windowDue - now));
    }

    /**
     * The checkpoint timer. Never during floor play (owner, 2026-12-09):
     * fired while a run is in play (`RUN_IN_PLAY`), it waits another window
     * instead of pushing, and the run's own exit push (its end, a Rest)
     * usually covers it first (`coverCheckpoint`).
     */
    private armCheckpoint(wait: number, soon = false): void {
        if (this.pushTimer) clearTimeout(this.pushTimer);
        this.pushTimerDue = Date.now() + wait;
        this.pushTimerSoon = soon;
        this.pushTimer = setTimeout(() => {
            this.pushTimer = null;
            if (this.runInPlay.inPlay()) {
                this.armCheckpoint(SAVE_SYNC.checkpointWindowMs);
                return;
            }
            void (soon ? this.sendProgressCheckpoint() : this.pushSnapshot());
        }, wait);
    }

    /**
     * A `soon` checkpoint fired: push when the save's progress differs from
     * what the server was last known to hold, and otherwise leave the rest
     * (play time, a write with no progress in it) to the window.
     */
    private async sendProgressCheckpoint(): Promise<void> {
        if (await this.progressUnsent()) {
            await this.pushSnapshot();
            return;
        }
        if (!this.pushTimer && !this._authPaused()) {
            this.armCheckpoint(Math.max(0, this.lastPushAt + SAVE_SYNC.checkpointWindowMs - Date.now()));
        }
    }

    /**
     * Does the save hold progress the server was not last known to have
     * (`syncedProgress`)? True when this page has not agreed with the server
     * yet, or the save cannot be read: a push then says what is wrong.
     */
    private async progressUnsent(): Promise<boolean> {
        if (this.syncedProgress === null) return true;
        try {
            return progressHash(await this.localSave()) !== this.syncedProgress;
        } catch {
            return true;
        }
    }

    /**
     * A checkpoint the server gave no answer to stays owed: armed again for
     * the next window (unless one is already armed), until a push lands. A
     * push that lands later covers it (`coverCheckpoint`). So does one that
     * could not read the save it was to send, or to put aside. Never on a
     * refusal or a held push: those have their own way back.
     */
    private keepCheckpoint(): void {
        if (this.pushTimer || this._authPaused() || this.offerOpen()) return;
        this.armCheckpoint(SAVE_SYNC.checkpointWindowMs);
    }

    /**
     * The page went to the background (a phone switching apps, a tab
     * minimized or closed). A page in the background may never run again,
     * so progress the server does not have goes up now instead of at the
     * end of its window (Discord, owner 2026-12-09). Not during floor play
     * (`RUN_IN_PLAY`: the run's exit push sends it), not within
     * `SAVE_SYNC.hideFlushGapMs` of a PUT that landed, and not when the save
     * differs from the last one stored only in play time.
     *
     * A closed tab may not live long enough for the PUT (the save is built
     * from the database first): the background is what this is for.
     */
    private pageVisibilityChanged(): void {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
        if (this.hideFlush) return;
        const flush = (this.hideFlush = this.flushOnHide()
            .catch(this.crashReports.reportRejection('sync/flush-on-hide'))
            .finally(() => {
                if (this.hideFlush === flush) this.hideFlush = null;
            }));
    }

    private async flushOnHide(): Promise<void> {
        if (!this.auth.isSignedIn() || this._authPaused() || this.offerOpen()) return;
        if (this.runInPlay.inPlay()) return;
        if (Date.now() - this.lastPushAt < SAVE_SYNC.hideFlushGapMs) return;
        // Nothing waiting, and nothing known to compare with: nothing to send.
        if (!this.pushTimer && this.syncedProgress === null) return;
        if (!(await this.progressUnsent())) return;
        await this.pushSnapshot();
    }

    /**
     * A push stored a save built at `builtAt`: a checkpoint armed by writes
     * no later than that has nothing left to send, so it is dropped rather
     * than spend a second PUT on the same save. One armed by a write after
     * the build stays.
     */
    private coverCheckpoint(builtAt: number): void {
        if (!this.pushTimer || this.lastDirtyAt > builtAt) return;
        clearTimeout(this.pushTimer);
        this.pushTimer = null;
    }

    /**
     * Rest and leave's upload (owner, 2026-12-09): the one full save upload a
     * run adds, coalesced with the run's exit push (it IS that push). The run
     * is already parked on this device (`DungeonScene.quicksaveRun`), and a
     * restore of this account's save keeps it (`restoreFromServer`), so a
     * push that does not land loses nothing; it is tried again after each of
     * `SAVE_SYNC.restRetryMs`, never during floor play (a run started in
     * between pushes on its own exit), and stops as soon as any push lands.
     * After the last try the ordinary checkpoint is armed, and the next
     * boot's reconcile sends the save in any case.
     *
     * `rested` names the parked run (#6247): its state (floor, belly, loot,
     * bag and the rest of the row, `suspendedRunState`) rides that same PUT
     * as `suspendedRun`, so the server keeps it beside the save, and every
     * PUT carries it until one lands (`owedSuspendedRun`), the next page's
     * included. `carriedIn` is the loadout the run's entry sent with its run
     * grant, from which the loot is counted; `runKey` that grant's key.
     */
    async pushSuspendedRun(rested?: RestedRun): Promise<boolean> {
        if (this.restRetry) {
            clearTimeout(this.restRetry);
            this.restRetry = null;
        }
        if (rested) await this.oweSuspendedRun(rested);
        // Counted AFTER the state is owed: a push built from here carries it.
        return this.pushUntilLanded(this.buildsStarted, 0);
    }

    /**
     * `since` is `buildsStarted` at the Rest: a landed push whose build
     * number is above it read the save after the Rest, so it carried it.
     * One answered after the Rest but built before it did not (a 503 on the
     * Rest's own PUT, with the boot reconcile's push landing meanwhile, once
     * read as landed and armed no retry: bump gate run 48668847144).
     */
    private async pushUntilLanded(since: number, attempt: number): Promise<boolean> {
        // Its own retries, below, rather than the checkpoint's (`keepCheckpoint`).
        if ((await this.checkpoint()) === 'landed') return true;
        if (this.landedBuild > since) return true;
        const waits = SAVE_SYNC.restRetryMs;
        if (attempt >= waits.length) {
            this.markDirty();
            return false;
        }
        this.restRetry = setTimeout(() => {
            this.restRetry = null;
            // Another push carried the save since the Rest.
            if (this.landedBuild > since) return;
            // Back in a dungeon: that run's exit push carries it.
            if (this.runInPlay.inPlay()) {
                this.markDirty();
                return;
            }
            void this.pushUntilLanded(since, attempt + 1);
        }, waits[attempt]);
        return false;
    }

    // ─── Rest and leave's server copy (#6247) ───

    /**
     * Owe the server the run Rest and leave just parked: read its row back,
     * build the wire state (`suspendedRunState`) and keep it in the slot's
     * ledger until a PUT carrying it lands. A run that cannot be read, or
     * whose state the contract would refuse, owes nothing: the save still
     * goes up without it.
     */
    private async oweSuspendedRun(rested: RestedRun): Promise<void> {
        const userId = this.userId();
        if (userId === null) return;
        try {
            const row = (await this.db.listRunStates()).find(candidate => candidate.dungeonId === rested.dungeonId);
            const state = row ? suspendedRunState(row, rested) : null;
            if (!row || !state) return;
            const ledger = readSuspendedRunLedger(userId, this.slot);
            writeSuspendedRunLedger({ ...ledger, owed: { state, rowKey: suspendedRunKey(row) } }, this.slot);
        } catch (error) {
            this.crashReports.reportRejection('sync/suspended-run-state')(error);
        }
    }

    /**
     * The state a PUT for `userId` carries, while one is owed and still
     * describes the row on this device. Once that row was rewritten or
     * removed (resumed, ended, returned) it describes nothing, and is dropped
     * unsent. Read at every PUT, so a page reloaded before the upload landed
     * sends it with its first push.
     */
    private async owedSuspendedRun(userId: number): Promise<SuspendedRunLedger['owed'] | null> {
        const ledger = readSuspendedRunLedger(userId, this.slot);
        const owed = ledger.owed;
        if (!owed) return null;
        let rows;
        try {
            rows = await this.db.listRunStates();
        } catch {
            return owed;
        }
        if (rows.some(row => suspendedRunKey(row) === owed.rowKey)) return owed;
        writeSuspendedRunLedger({ ...readSuspendedRunLedger(userId, this.slot), owed: undefined }, this.slot);
        return null;
    }

    /**
     * A PUT landed. One that carried the owed state stored it: the server
     * holds that run now (replacing whatever run it held, an ended one
     * included), and nothing is owed. Then an ended run the server still
     * holds is forgotten (`forgetEndedRun`), after the exit push of the run
     * that ended it rather than during its floors.
     */
    private suspendedRunLanded(userId: number, carried: SuspendedRunLedger['owed'] | null): void {
        if (carried) {
            const ledger = readSuspendedRunLedger(userId, this.slot);
            const mark = markOf(carried.state);
            writeSuspendedRunLedger(
                {
                    userId,
                    ...(ledger.owed && ledger.owed.rowKey !== carried.rowKey ? { owed: ledger.owed } : {}),
                    held: mark,
                },
                this.slot,
            );
        }
        void this.forgetEndedRun(userId);
    }

    /**
     * The parked row of `dungeonId` was rewritten or removed on this device
     * (`RunStateEvents`): the run the server holds a copy of, if it is that
     * one, has resumed, ended or been handed back here. Its copy is ENDED:
     * never rebuilt on the next load, and forgotten on the server at the next
     * landed push or load. An owed state of that row is stale the same way.
     */
    private runStateTouched(dungeonId: string): void {
        const userId = this.userId();
        if (userId === null) return;
        const ledger = readSuspendedRunLedger(userId, this.slot);
        const owedHere = ledger.owed?.state.dungeonId === dungeonId;
        const heldHere = ledger.held?.dungeonId === dungeonId;
        if (!owedHere && !heldHere) return;
        writeSuspendedRunLedger(
            {
                userId,
                ...(ledger.owed && !owedHere ? { owed: ledger.owed } : {}),
                ...(ledger.held && !heldHere ? { held: ledger.held } : {}),
                ...(heldHere ? { ended: ledger.held } : ledger.ended ? { ended: ledger.ended } : {}),
            },
            this.slot,
        );
    }

    /**
     * What a GET said about the slot's suspended run. Absent (an api-time
     * from before #6247, or a field this build cannot read) says nothing.
     * Otherwise the ledger is brought up to date with it: a run the server no
     * longer holds is neither held nor ended any more; an owed state the
     * server already holds (a PUT whose answer was lost) is owed no more;
     * and a run this device ended that the server still holds is forgotten.
     */
    private noteServerRun(userId: number, body: unknown): void {
        if (!isRecord(body) || !('suspendedRun' in body)) return;
        const parsed = SuspendedRunRecordSchema.nullable().safeParse(body['suspendedRun']);
        if (!parsed.success) return;
        const record = parsed.data && parsed.data.slot === this.slot ? parsed.data : null;
        // The save beside it says whether the run has a name (`runs-over.ts`)
        const { blob } = body;
        const { settings } = isRecord(blob) && isRecord(blob['profile']) ? (blob['profile'] as Pick<PmdProfile, 'settings'>) : {};
        const vouched = !!record && vouchesFor(settings, { dungeonId: record.dungeonId, updatedAt: record.suspendedAt });
        this.serverRun = record ? { userId, record, vouched } : null;
        const mark = record ? markOf(record) : undefined;
        const ledger = readSuspendedRunLedger(userId, this.slot);
        const stored = !!mark && !!ledger.owed && sameMark(markOf(ledger.owed.state), mark);
        writeSuspendedRunLedger(
            {
                userId,
                ...(ledger.owed && !stored ? { owed: ledger.owed } : {}),
                ...(stored || sameMark(ledger.held, mark) ? { held: mark } : {}),
                ...(sameMark(ledger.ended, mark) ? { ended: ledger.ended } : {}),
            },
            this.slot,
        );
        if (sameMark(ledger.ended, mark)) void this.forgetEndedRun(userId);
    }

    /**
     * Rebuild the account's suspended run on this device (#6247, "take the
     * suspended run from the server copy if the device has none"): only into
     * `userId`'s own save (`keepsLocalOnRestore`), never a run this device
     * already held or ended, and never over a run of the same activity this
     * device has parked itself, which is newer or another run, and wins. A
     * row whose stamp is the record's is the record (this device's own Rest),
     * held from now on. Never throws: a run that could not be rebuilt is
     * still on the server, and the next load tries again.
     */
    private async adoptServerRun(userId: number | null): Promise<void> {
        const run = this.serverRun;
        if (!run || userId === null || run.userId !== userId || !this.keepsLocalOnRestore(userId)) return;
        const mark = markOf(run.record);
        const ledger = readSuspendedRunLedger(userId, this.slot);
        if (sameMark(ledger.held, mark) || sameMark(ledger.ended, mark)) return;
        try {
            const rows = await this.db.listRunStates();
            const own = rows.some(row => suspendedRunKey(row) === suspendedRecordKey(run.record));
            if (!own) {
                if (rows.some(row => row.dungeonId === run.record.dungeonId)) return;
                // Uploaded from here with its answer lost, and over since: its bag is home
                if (readRunsSeen(userId).has(suspendedRecordKey(run.record))) {
                    writeSuspendedRunLedger({ ...ledger, ended: mark }, this.slot);
                    void this.forgetEndedRun(userId);
                    return;
                }
                const parked = parkedRunOf(run.record);
                if (!parked) return;
                if (run.vouched) {
                    // Over in this save, by name (`runs-over.ts`)
                    const { settings } = await this.save.getProfile();
                    if (runsOverNames(settings).has(runNameIn(settings, parked) ?? '')) return;
                } else await this.save.noteRunsNameless([parked]);
                await this.db.saveRunState(parked);
            }
            writeSuspendedRunLedger({ ...readSuspendedRunLedger(userId, this.slot), held: mark }, this.slot);
        } catch (error) {
            this.crashReports.reportRejection('sync/adopt-suspended-run')(error);
        }
    }

    /**
     * `DELETE /pmd/save/suspended-run` for a run this device ended, while the
     * server may still hold it. Not while a state is owed: the PUT carrying
     * it replaces the server's run anyway, and a DELETE racing that PUT could
     * remove the new one. One at a time; an answer clears the mark (a 404 or
     * 405 too: an api-time without the route holds no run), no answer leaves
     * it for the next landed push or load.
     */
    private forgetEndedRun(userId: number): Promise<void> {
        if (this.forgettingRun) return this.forgettingRun;
        const ledger = readSuspendedRunLedger(userId, this.slot);
        const ended = ledger.ended;
        if (!ended || ledger.owed || !this.auth.isSignedIn() || this._authPaused()) return Promise.resolve();
        if (this.slot !== DEFAULT_SAVE_SLOT && !this.serverKeepsSlots) return Promise.resolve();
        const slot = this.slot === DEFAULT_SAVE_SLOT ? undefined : (String(this.slot) as '1' | '2');
        this.forgettingRun = (async () => {
            try {
                const res = await pmdRoute(
                    pmdSave.pmdClearSuspendedRun,
                    { query: { slot } },
                    { http: this.http, timeoutMs: SAVE_SYNC.pushTimeoutMs, session: this.auth },
                );
                if (!res.ok && res.status !== 404 && res.status !== 405) return;
                const now = readSuspendedRunLedger(userId, this.slot);
                if (sameMark(now.ended, ended)) writeSuspendedRunLedger({ ...now, ended: undefined }, this.slot);
                if (this.serverRun && sameMark(markOf(this.serverRun.record), ended)) this.serverRun = null;
            } catch {
                /* no answer: the mark stays, and the next landed push or load asks again */
            } finally {
                this.forgettingRun = null;
            }
        })();
        return this.forgettingRun;
    }

    /**
     * Immediate checkpoint push. No-op when signed out; never throws.
     *
     * It is also a no-op while reconciliation is unfinished — it WAITS for a
     * resolution in flight, and refuses outright while an offer is sitting
     * unanswered on screen. Pushing then is precisely the overwrite the offer
     * exists to prevent, and "the player has not chosen yet" is not a licence
     * to choose for them. Nothing is lost by refusing: the local DB is the
     * source of truth, the checkpoints repeat, and answering the prompt
     * pushes (fork) or restores immediately.
     */
    async pushSnapshot(): Promise<boolean> {
        return this.push();
    }

    /** `pushSnapshot`; `listRoster` as on `PutOptions`, for a push that does not go through a reconcile. */
    private async push(options: Pick<PutOptions, 'listRoster'> = {}): Promise<boolean> {
        const result = await this.checkpoint(options);
        // No answer from the server: the progress it carried is still only
        // on this device, so the checkpoint stays owed (Discord, owner
        // 2026-12-09). A run's exit push that hits a dead link used to be
        // forgotten until the next change or the next boot.
        if (result === 'unanswered') this.keepCheckpoint();
        return result === 'landed';
    }

    /** `pushSnapshot` without the retry, saying how it ended. */
    private async checkpoint(options: Pick<PutOptions, 'listRoster'> = {}): Promise<CheckpointResult> {
        if (this.offerOpen() || this._authPaused()) return 'held';
        // Never mid-preview (Dev tools → Maps → Map browser): the save
        // on disk may be a previewed map's, and it is put back on Return.
        // The checkpoint is held, not dropped: it runs as the preview ends.
        if (this.mapPreview.active()) {
            this.mapPreview.whenInactive(() => this.markDirty());
            return 'held';
        }
        // Never from the story browser's dev slot: the save on disk is a
        // throwaway, and the real one is parked until the slot is left.
        if (this.storyDev.active()) {
            this.storyDev.whenInactive(() => this.markDirty());
            return 'held';
        }
        if (this.reconciling) await this.reconciling;
        // Re-read: the resolution we just waited on may itself have ended in
        // an offer, which is the commonest way to arrive here blocked.
        if (this.offerOpen()) return 'held';
        // Another device may have stored a save since the server last
        // answered this page: the session owes a reconcile again.
        if (this.agreementStale()) this.reconciledSession = null;
        if (this.auth.isSignedIn() && this.reconcileOwed()) {
            // This session has not been reconciled (the last pull got no
            // answer, the session is new, or the answer is old): reconcile
            // it now, instead of pushing blind. That pass pushes itself when
            // pushing is its answer, so a second PUT here would only spend a
            // history slot.
            this.lastPut = null;
            await this.reconcileSession();
            if (this.offerOpen()) return 'held';
            // Still owed: the pull got no answer.
            if (this.reconcileOwed()) return this.auth.isSignedIn() && !this._authPaused() ? 'unanswered' : 'held';
            const outcome = this.lastOutcome?.action;
            if (outcome === 'push' || outcome === 'in-sync' || outcome === 'restore-silent') return 'landed';
            return this.lastPut === 'unanswered' ? 'unanswered' : 'held';
        }
        const outcome = await this.put(options);
        if (outcome === 'pushed') return 'landed';
        return outcome === 'unanswered' ? 'unanswered' : 'held';
    }

    /**
     * The PUT itself, with no reconciliation gate — the resolution paths use
     * this so they cannot wait on themselves.
     *
     * `fork` is the player's explicit "keep this device's save" (#458): the
     * server refuses a blob stamped older than the stored one with a 409 and
     * this flag is the one way through, so it is set by the restore prompt's
     * keep-local branch and, in `putOnce`, for a save the player loaded from a
     * file until it is stored (`loaded-file.ts`), and by nothing else. A 409
     * anywhere else raises the offer instead of being swallowed as a failed
     * push.
     */
    private async putSnapshot(options: PutOptions = {}): Promise<boolean> {
        return (await this.put(options)) === 'pushed';
    }

    /**
     * `putSnapshot`, saying how it ended. Every PUT carries the revision this
     * device last adopted (`basedOnRevision`, #2669) as a sibling of the
     * blob's keys; an api-time from before the handshake strips it unread.
     * A 409 `save.superseded` means an admin replaced the save since: the
     * push is NOT retried, the server copy is adopted (`adoptSuperseded`).
     *
     * `session` is the account session the PUT is for: a resolution pass
     * passes the one it started in, and anything else is the session current
     * when this was called. Building the blob awaits, and a session that
     * moved in the meantime (a sign-in, another tab's) is not the one the
     * write was decided for, so it is dropped just before it would be sent
     * (review of #1388, item 3).
     */
    private async put(options: PutOptions = {}): Promise<PutOutcome> {
        this.putsOut++;
        const outcome = await this.putOnce(options).finally(() => this.putsOut--);
        this.lastPut = outcome;
        this.rosterRows.afterPut(outcome === 'unanswered' ? 'unknown' : 'answered');
        return outcome;
    }

    private async putOnce(options: PutOptions): Promise<PutOutcome> {
        const session = options.session ?? this.session;
        let sent = false;
        // A session that threw its local save away (the recovery screen) holds
        // an empty database until the restore lands, and reloads straight
        // after it. Nothing it could send is a save anybody played.
        if (this.db.recreated()) return 'failed';
        // The slot was reset under this page: what it holds is the save the
        // reset threw away (`slotResetHere`).
        if (this.slotResetHere) return 'failed';
        // A save restored under a running scene, the page reloading into it.
        if (this.reloadingIntoRestore) return 'failed';
        // The story browser's dev slot (`StoryDevStateService`) is never a
        // save anybody played, so no path pushes it, reconciliation included.
        if (this.storyDev.active()) return 'failed';
        // Another save slot is backed up only by an api-time that keeps slots
        // (`serverKeepsSlots`); until one has said so, it stays on this device.
        if (this.slot !== DEFAULT_SAVE_SLOT && !this.serverKeepsSlots) return 'failed';
        if (!this.auth.isSignedIn() || this._authPaused()) return 'failed';
        try {
            // Every roster change goes up as a row first (doc 96 §5.1), and
            // the save then leaves the roster out (§14). The fork is the
            // player putting this device's save over whatever the server
            // holds, rows included, so it always carries it.
            const pushFor = this.userId();
            // So is a file the player loaded, until a push has stored it.
            const loadedFile = pushFor !== null && loadedFileUnsent(pushFor);
            const fork = options.fork === true || loadedFile;
            // First, since it can change the roster: a boost brought down after
            // its items reached storage must be in the rows this save goes with.
            await this.finishReturns();
            const rows = pushFor === null ? null : this.rosterRows.beforePut(pushFor, fork || options.whole === true);
            const inRows = rows ? await rows : false;
            const held = inRows && !options.listRoster;
            const builtAt = Date.now();
            const build = ++this.buildsStarted;
            let blob: PmdSaveBlob;
            try {
                blob = await (held ? this.localSave() : this.buildSaveBlob());
            } catch (error) {
                // The server's own schema, refusing only on size: sending it
                // would be the same refusal, so say so instead.
                if (isSaveSizeRefusal(error)) {
                    const fields = saveSizeFields(error);
                    const team = held && !fields.some(field => field.startsWith('roster')) ? TEAM_KEPT : undefined;
                    return this.refusedTooLarge('schema', null, fields, (await this.rosterOverNotice(error)) ?? team);
                }
                // A read that failed: nothing goes up from it, and the next
                // window builds the save again.
                if (!breaksTheContract(error)) this.keepCheckpoint();
                throw error;
            }
            // The account this push is for, named in it (ticket #4061):
            // api-time refuses it if its cookies are another account's by
            // the time it lands. An account this page cannot name is not one
            // it pushes for.
            const account = this.userId();
            if (account === null) return 'failed';
            // Rest and leave's run state, until a PUT carrying it lands (#6247).
            const owed = await this.owedSuspendedRun(account);
            // Listed beside the rows, the roster is the Pokémon the server
            // keeps a row for and no others: that is what it stores.
            const unbacked = inRows && !held ? this.rosterRows.unbacked() : null;
            const pushed = unbacked?.size ? { ...blob, roster: blob.roster.filter(entry => !unbacked.has(entry.id)) } : blob;
            const payload = {
                ...pushed,
                basedOnRevision: this.adoptedRevision() ?? 0,
                expectedAccountId: account,
                ...(owed ? { suspendedRun: owed.state } : {}),
                // The rows are up to date, so the server leaves them alone and
                // takes its roster from them. Without the marker, it makes
                // them from this one.
                ...(held ? { roster: [], rosterRows: 'held' as const } : inRows ? { rosterRows: 'push' as const } : {}),
            };
            const bytes = serializedSaveBytes(payload);
            const tooLarge = held ? TEAM_KEPT : undefined;
            if (bytes > SAVE_LIMITS.maxBodyBytes) return this.refusedTooLarge('body', bytes, [], tooLarge);
            // The last look before the request leaves: still the session this
            // write was decided in, and still a save this account owns.
            if (session !== this.session || !this.mayPushAs(this.userId())) return 'failed';
            // Named before it leaves: its answer may never come back. No
            // content hash, so the pull that finds it stored still sends
            // whatever that answer would have said differs.
            noteUnconfirmed({ ...this.stampOf(blob.savedAt, blob, account), contentHash: null });
            noteEndedTold(runsOverNames(blob.profile.settings));
            sent = true;
            const res = await pmdRoute(
                pmdSave.pmdPutSave,
                // The blob passed the contract's own schema in `buildSaveBlob`.
                { body: payload, query: { fork: fork ? 'true' : undefined } },
                { http: this.http, timeoutMs: SAVE_SYNC.pushTimeoutMs, session: this.auth },
            );
            // Answered after this slot was reset (here or in another tab):
            // nothing it says is about the save this page will reload into.
            if (this.slotResetHere) return 'failed';
            if (res.status !== null && isTooLargeStatus(res.status)) return this.refusedTooLarge('server', bytes, [], tooLarge);
            // The session is over and its renewal was refused: nothing was
            // stored, and nothing is sent again until the auth state changes.
            if (!res.ok && res.refusal === 'signed-out') {
                this.pauseForAuth(session);
                return 'failed';
            }
            // A registered Pokémon is not what the register says: the whole
            // save was refused, and the next push would be too. Said, unless
            // it is about a session that has since moved.
            if (!res.ok && isRegisterMismatch(res.status, res.body)) {
                if (session === this.session) this.refusedByRegister(account, refusedSpecies(res.body, blob));
                return 'failed';
            }
            if (!res.ok && res.status === 409) {
                const refusal = res.body;
                // Sent under another account's cookies: nothing was stored,
                // and nothing is retried or offered. Stop and reconcile.
                if (isAccountMismatch(refusal)) {
                    this.sessionNotOurs();
                    return 'failed';
                }
                if (isSuperseded(refusal)) return (await this.adoptSuperseded()) ? 'adopted' : 'failed';
                // Judged without the roster by a server that keeps no rows.
                if (held && !rosterRowsOf(refusal)) return await this.putWhole(options, session, account, refusal);
                // A new game over a slot with progress: never retried, the
                // cloud save offered and the new game put aside.
                if (isFreshOverProgress(refusal)) {
                    await this.raiseFreshOverProgress(refusal, blob, session, held);
                    return 'failed';
                }
                await this.raiseConflictFrom(refusal, blob, held);
                return 'failed';
            }
            // Any 2xx stored the save. One whose body could not be read
            // (`malformed`: an edge's page on a 200) stored it too, and
            // simply reports nothing back: no echo, no away reports.
            const stored = res.ok || isSuccessStatus(res.status);
            // Stored by a server that keeps no rows any more (rolled back, or
            // a deploy half out): its copy has no roster, until this next one.
            if (held && res.ok && isRecord(res.data) && !rosterRowsOf(res.data)) {
                return await this.putWhole(options, session, account, res.data);
            }
            if (stored) {
                this.lastPushAt = Date.now();
                this.agreedAt = this.lastPushAt;
                this.landedBuild = Math.max(this.landedBuild, build);
                this.suspendedRunLanded(account, owed);
                this.coverCheckpoint(builtAt);
                // Changes marked after this save was built are still owed.
                if (this.lastDirtyAt <= builtAt) this._pendingLocal.set(false);
                this.tooLargeAnnounced = false;
                this.registerRefusalOver();
                if (loadedFile) clearLoadedFile(account);
                this.cloudSaveReached();
                const body = res.ok ? res.data : null;
                this.noteSlotEcho(body);
                this.heardRows(account, body);
                // The stamp of the save the server now holds: this save's base from now on.
                this.keepAnswerStamp(body, account);
                // Pokémon the server left out of what it stored, because
                // brobot or Minecraft holds them now (brobot migration plan
                // §4). Dropped BEFORE the stamp, and the stamp describes the
                // blob without them — that is what the server now holds. The
                // rows say so themselves, a tombstone each, so only a PUT the
                // server read the roster of is asked.
                const kept = inRows ? blob : await this.dropAwayElsewhere(blob, body);
                // The server now holds THIS blob, so this device has nothing
                // to be asked about next boot. Recorded from the server's own
                // echo when it sends one, because the stamp has to match what
                // a later GET will report — and from the blob we sent
                // otherwise, which is what api-time stores verbatim.
                this.rememberSynced(echoedSavedAt(body) ?? blob.savedAt, kept);
                // The revision the stored save is at now — the base of the next PUT.
                this.adoptRevision(responseRevision(body), this.userId());
                // The unlock audit ledger rides the checkpoint (owner
                // 2026-09-21). Here rather than on its own timer because a
                // successful PUT is proof of the two things a flush needs — a
                // live session and a reachable server — and because a record of
                // what was unlocked is most useful next to the save it
                // describes. Deliberately not awaited: the checkpoint's answer
                // is about the SAVE, and a slow audit flush must not delay it
                // or, on failure, make a landed save report as a failed one.
                void this.unlocks.flush();
                // The register signs its attestation's mirror from the save
                // it holds, which this PUT just replaced (doc 62 §10.6 lane 3).
                this.pushed.emit();
                this.storedSave = held
                    ? namedByAnswer(blob, body, account, this.slot)
                    : await storedSaveOf(pushed, body, account, this.slot, responseRevision(body));
                this.storedUnnamed = held && this.storedSave === null;
                // The server's rows are the roster it stored now, which can be
                // without a Pokémon of this one: another save slot's, or
                // another account's. A clamped one is not what it stored:
                // adopting that (below) says so itself.
                if (!inRows && !(isRecord(body) && body['adjusted'] !== undefined)) {
                    this.rosterRows.agreed({ account, server: echoedRoster(body) ?? kept.roster, device: kept.roster, stored: true });
                }
                // Stored clamped: the server's copy is the save from now on.
                // The clamps' paths index the save as pushed, before any drop.
                await this.adoptAdjusted(pushed, body, account, held);
                // Last: a line one of the steps above raised is said once,
                // and this one comes back with the next push.
                this.tellRegisteredElsewhere(body, account, inRows);
            }
            if (stored) return 'pushed';
            // No answer, or the server's own trouble: worth sending again.
            // Any other refusal would only be refused again.
            return isUnanswered(res.status) ? 'unanswered' : 'failed';
        } catch {
            return sent ? 'unanswered' : 'failed';
        }
    }

    /**
     * A PUT that left the roster out reached a server that keeps no rows
     * (`answer` does not say `rosterRows`): send the save again with it, at
     * once, whatever became of the first (doc 96 §5.3).
     */
    private putWhole(options: PutOptions, session: number, account: number, answer: unknown): Promise<PutOutcome> {
        this.heardRows(account, answer);
        return this.putOnce({ ...options, session, whole: true });
    }

    /** What a save answer about `account`'s slot says of the roster's rows. */
    private heardRows(account: number, body: unknown): void {
        // A body that did not read says nothing either way.
        if (isRecord(body)) this.rowsKept = rosterRowsOf(body) !== undefined;
        this.rosterRows.serverSaid(account, body);
    }

    /**
     * The save a world ticket names (`POST /pmd/world/ticket`, whose body is
     * `WorldTicketRequestSchema`): api-time mints a ticket only when its
     * stored save of the slot is at that revision with that hash, so a world
     * session never starts from a save the server has not seen. So this
     * pushes first, through `pushSnapshot` and every gate it keeps, and names
     * what that push stored. A reconcile that found the save in sync answers
     * without a PUT, so a second push is the one that lands.
     *
     * Null when no push lands (signed out, an offer on screen, a preview, the
     * server unreachable or refusing), or the server stored something else
     * (`adjusted`): the ticket is then one failed attempt, and the next one
     * pushes again. A Daily Descent's open names its save the same way
     * (`SeededAttemptsService`, doc 87 §5.3.1).
     *
     * A push that leaves the roster out is named by its answer's own stamp
     * (`namedByAnswer`): the server lists the roster in its rows' order, which
     * this device does not know. From a server that signs no stamp, the
     * roster is sent once more, marked `push`, and stored in this order.
     */
    async worldTicketSave(): Promise<WorldTicketRequest | null> {
        let listRoster = false;
        for (let push = 0; push < 2 || (push === 2 && listRoster); push++) {
            const before = this.storedSave;
            this.storedUnnamed = false;
            if (!(await (listRoster ? this.push({ listRoster }) : this.pushSnapshot()))) return null;
            const stored = this.storedSave;
            if (stored !== null && stored !== before && stored.userId === this.userId()) {
                return { slot: stored.slot, revision: stored.revision, blobHash: stored.blobHash };
            }
            listRoster = this.storedUnnamed;
        }
        return null;
    }

    /**
     * The save as this device holds it, named the way a world ticket names a
     * save, with nothing pushed: the slot, the revision this page last
     * adopted (0 when none) and the hash of the save built now. For a ticket
     * no api-time checks (the e2e's test relay, `ticketsWithoutSession`).
     */
    async localWorldTicketSave(): Promise<WorldTicketRequest> {
        return {
            slot: this.slot,
            revision: this.adoptedRevision() ?? 0,
            blobHash: await saveBlobHash(await this.buildSaveBlob()),
        };
    }

    /**
     * api-time refused a save request with a 401 for `session`, after
     * `pmdRoute` had tried to renew it once: the session is over. Pause the
     * cloud save until the auth state changes (`sessionChanged`), drop the
     * checkpoint waiting on the throttle, and tell the player, with the Sign
     * in button. A refusal answered after the session moved is about the old
     * one, and pauses nothing. The local save is not touched.
     */
    private pauseForAuth(session: number): void {
        if (session !== this.session || this._authPaused()) return;
        this._authPaused.set(true);
        if (this.pushTimer) {
            clearTimeout(this.pushTimer);
            this.pushTimer = null;
        }
        this.notices.show(CLOUD_SAVE_PAUSED_NOTICE, undefined, 'sign-in');
    }

    /**
     * The cloud save got through again (a reconcile answered, a push landed):
     * the paused-save line, if it is still up, no longer says anything true.
     */
    private cloudSaveReached(): void {
        if (!this._authPaused()) this.notices.dismiss(CLOUD_SAVE_PAUSED_NOTICE);
    }

    /**
     * A push refused for size (`save-too-large.ts`): nothing was stored, and
     * the save stays whole on this device. The player hears it once a
     * session, through the notice banner, and it is reported once too, with
     * the size and, for this device's own parse, the fields over their
     * bounds, because the fix is ours (raise `SAVE_LIMITS`, or give the list
     * a keeper), not theirs.
     */
    private refusedTooLarge(
        source: SaveTooLargeSource,
        bytes: number | null,
        fields: readonly string[] = [],
        notice: TransferNotice = { key: SAVE_TOO_LARGE_NOTICE },
    ): 'too-large' {
        if (!this.tooLargeAnnounced) {
            this.tooLargeAnnounced = true;
            this.notices.show(notice.key, notice.params);
            this.crashReports.reportRejection('sync/save-too-large')(new SaveTooLargeError(source, bytes, fields));
        } else if (notice.key === ROSTER_OVER_CAP_NOTICE && this.notices.notice()?.key === ROSTER_OVER_CAP_NOTICE) {
            // Still up while Pokémon are being set free: its count stays true.
            this.notices.show(notice.key, notice.params);
        }
        return 'too-large';
    }

    /**
     * `account`'s push was refused over a registered Pokémon
     * (`register-refusal.ts`), whether it was a checkpoint or the fork behind
     * "Keep this device's save": nothing was stored, and the save stays whole
     * on this device. Said once until its save is backed up again
     * (`registerRefusalOver`), however many checkpoints are refused; while
     * the line is up it names the Pokémon refused now.
     */
    private refusedByRegister(account: number, species: string): void {
        const up = this.notices.notice();
        const ownLineUp = up?.key === REGISTER_MISMATCH_NOTICE;
        if (this.registerRefusalTold === account && (!ownLineUp || up.params?.['species'] === species)) return;
        this.registerRefusalTold = account;
        this.notices.show(REGISTER_MISMATCH_NOTICE, { species });
    }

    /** The save on this device is the server's again: the refusal's line, if still up, is no longer true. */
    private registerRefusalOver(): void {
        this.registerRefusalTold = null;
        this.notices.dismiss(REGISTER_MISMATCH_NOTICE);
    }

    /**
     * The line for a save refused because the roster is over its cap
     * (doc 93 §5.3): how far over, so the player knows how many to set free.
     * Undefined for any other size refusal, which keeps the general line.
     */
    private async rosterOverNotice(error: unknown): Promise<TransferNotice | undefined> {
        const cap = rosterBoundRefused(error);
        if (cap === null) return undefined;
        const over = (await this.save.getRoster()).length - cap;
        if (over <= 0) return undefined;
        return { key: ROSTER_OVER_CAP_NOTICE, params: { cap: cap.toLocaleString(), over: over.toLocaleString() } };
    }

    /**
     * Never let a Pokémon exist in two games (brobot migration plan §4). A
     * PUT answers with `awayInBrobot` / `awayInMinecraft` when the save it
     * was sent still listed a Pokémon whose register row brobot or Minecraft
     * now holds — moved from another device, or from this one before a
     * restore brought the old roster back. The server has already stored the
     * blob without them; this removes the local copies, or the next push
     * would carry them again, and says so ONCE for each game's batch.
     *
     * Returns the blob as the server stored it, for the sync stamp.
     */
    private async dropAwayElsewhere(sent: PmdSaveBlob, body: unknown): Promise<PmdSaveBlob> {
        const parsed = SaveResponseSchema.pick({ awayInBrobot: true, awayInMinecraft: true }).safeParse(
            body,
        );
        const inBrobot = parsed.success ? (parsed.data.awayInBrobot ?? []) : [];
        const inMinecraft = parsed.success ? (parsed.data.awayInMinecraft ?? []) : [];
        if (inBrobot.length === 0 && inMinecraft.length === 0) return sent;
        await this.dropAway(inBrobot, AWAY_NOTICES.brobot, 'sync/drop-brobot-transfers');
        await this.dropAway(inMinecraft, AWAY_NOTICES.minecraft, 'sync/drop-minecraft-transfers');
        const away = new Set([...inBrobot, ...inMinecraft]);
        return { ...sent, roster: sent.roster.filter(entry => !away.has(entry.id)) };
    }

    private async dropAway(
        ids: readonly string[],
        notices: { one: string; many: string },
        where: string,
    ): Promise<void> {
        if (ids.length === 0) return;
        try {
            const dropped = await this.save.dropAwayElsewhere(ids);
            if (dropped.length === 1) {
                this.notices.show(notices.one, { species: dropped[0].species });
            } else if (dropped.length > 1) {
                this.notices.show(notices.many, { count: dropped.length });
            }
        } catch (error) {
            this.crashReports.reportRejection(where)(error);
        }
    }

    /**
     * Tell the player that Pokémon on this roster are registered to another
     * account (owner, 2026-12-19): the PUT answers how many
     * (`registeredToAnotherAccount`), and the stored save is without them.
     * Only told, with the way to reach support, who can move them: the
     * roster here is never touched.
     *
     * Every push repeats the count, so each count is told once a session per
     * account. It never takes another line's place (those are said once): it
     * waits, untold, for a push that finds the banner free. A push that
     * reports none takes its own line down.
     *
     * A push beside the rows (`marked`) has none to report, whatever is on
     * this device: the server is sent no roster, or leaves it unread. The
     * rows' own answers say it then (`foreignRowsChanged`).
     */
    private tellRegisteredElsewhere(body: unknown, account: number, marked: boolean): void {
        if (account !== this.userId()) return;
        const parsed = SaveResponseSchema.pick({ registeredToAnotherAccount: true }).safeParse(body);
        const count = parsed.success ? parsed.data.registeredToAnotherAccount : undefined;
        if (count === undefined && marked) {
            this.foreignRowsChanged();
            return;
        }
        // An answer this build cannot read says nothing either way.
        if (parsed.success) this.showRegisteredElsewhere(count ?? 0, account);
    }

    /**
     * The same line from the roster's rows (`RosterRowsSync.foreign`), after
     * a marked push and whenever a row answer changes what it says. Not
     * awaited by either: the save is stored, and this may ask the server.
     */
    private foreignRowsChanged(): void {
        this.foreignTelling = this.foreignTelling
            .then(() => this.tellForeignRows())
            .catch(this.crashReports.reportRejection('sync/foreign-rows'));
    }

    /**
     * `foreign` is also a Pokémon the account's other save slot holds. A PUT's
     * count leaves those out, since no other account has them, and so does
     * this one. Says nothing, and takes nothing down, while it cannot tell.
     */
    private async tellForeignRows(): Promise<void> {
        const account = this.userId();
        // A preview's throwaway roster is not the one the rows are about.
        if (account === null || !this.auth.isSignedIn() || this.storyDev.active() || this.mapPreview.active()) return;
        const asked = await this.foreignHere();
        if (!asked || !(await this.findInOtherSlots(asked, account))) return;
        // Read again: that may have waited on the server.
        const here = await this.foreignHere();
        if (!here || account !== this.userId()) return;
        const inOtherSlot = here.map(id => this.foreignInOtherSlot.get(`${account}:${id}`));
        // One that came meanwhile has a telling of its own behind this one.
        if (inOtherSlot.includes(undefined)) return;
        this.showRegisteredElsewhere(inOtherSlot.filter(held => !held).length, account);
    }

    /** The roster's Pokémon the rows call `foreign`: one set free since is not on it any more. Null: not known. */
    private async foreignHere(): Promise<string[] | null> {
        const foreign = this.rosterRows.foreign();
        if (!foreign?.size) return foreign && [];
        return (await this.save.getRoster()).map(entry => entry.id).filter(id => foreign.has(id));
    }

    /** Fill `foreignInOtherSlot` for `ids`. False when a slot's roster could not be read anywhere. */
    private async findInOtherSlots(ids: readonly string[], account: number): Promise<boolean> {
        const asked = ids.filter(id => !this.foreignInOtherSlot.has(`${account}:${id}`));
        if (asked.length === 0) return true;
        const held = new Set<string>();
        for (const slot of SAVE_SLOT_IDS.filter(id => id !== this.slot)) {
            const stored = await this.askStoredRosterIds(slot);
            const owner = readSaveOwner(slot);
            const roster = stored ?? (owner === null || owner === account ? await this.db.rosterIdsInSlot(slot) : null);
            if (!roster) return false;
            if (roster !== 'none') for (const id of roster) held.add(id);
        }
        for (const id of asked) this.foreignInOtherSlot.set(`${account}:${id}`, held.has(id));
        return true;
    }

    /** `tellRegisteredElsewhere`'s line for `count` Pokémon; none takes it down. */
    private showRegisteredElsewhere(count: number, account: number): void {
        const { one, many } = REGISTERED_ELSEWHERE_NOTICES;
        if (count === 0) {
            this.notices.dismiss(one);
            this.notices.dismiss(many);
            return;
        }
        const up = this.notices.notice();
        const ownLineUp = up?.key === one || up?.key === many;
        if (up && !ownLineUp) return;
        const told = `${account}:${count}`;
        // Its own line, still up, keeps its count true.
        if (!ownLineUp && this.registeredElsewhereTold.has(told)) return;
        this.registeredElsewhereTold.add(told);
        this.notices.show(count === 1 ? one : many, { count }, 'contact-support');
    }

    /**
     * Turn the server's 409 into the same offer a login-time conflict raises.
     *
     * The refusal carries the stored save with it, so the player can be asked
     * without a second round trip. A body we cannot read (an old api-time
     * build, a proxy's HTML error page) falls back to a fresh GET — and if
     * THAT fails too the push simply stays failed, because an offer with no
     * server save in it has nothing to offer.
     *
     * The refusal of a PUT that left the roster out (`held`) leaves it out as
     * well, so that save is always read by the GET, rows and all: offered as
     * it came, "Use the cloud save" would bring back a save with no team.
     * With no such save to offer, the session owes a reconcile before the
     * next push.
     */
    private async raiseConflictFrom(body: unknown, local: PmdSaveBlob, held: boolean): Promise<void> {
        const parsed = PmdSaveBlobSchema.safeParse(held ? null : (body as { blob?: unknown } | null)?.blob);
        const misfit = parsed.success ? await this.tooNewHere(parsed.data) : null;
        if (misfit) {
            // Never a question: "keep this device's save" would replace a
            // save from a newer build. And the next push, stamped later,
            // would too, so the session owes a reconcile before one.
            this.cloudSaveUnreadable(misfit);
            this.reconciledSession = null;
            this.pullOwedAfterRefusal = true;
            return;
        }
        const server = parsed.success ? this.withAnswerStamp(oneSlot(parsed.data), body, this.userId()) : await this.pullSnapshot();
        if (server && parsed.success) this.noteRosterRead(server, body);
        if (server) {
            this.raiseConflict(server, local, await this.suspendedRunNotes(server));
        } else if (held) {
            // No answer, or a save from a newer build (`pullOnce` said so).
            // There is a save there this device has not seen, and the next
            // push, stamped later, would replace it.
            this.reconciledSession = null;
            this.pullOwedAfterRefusal = true;
        }
    }

    /**
     * api-time refused the push 409 `save.freshOverProgress`: `local` is a new
     * game, and the slot holds a save with real progress (by the contract's
     * `hasRealSaveProgress`, which `hasRealProgress` is). Nothing was stored,
     * and sending it again, fork or not, is the same refusal, so:
     *
     * - the new game is put aside on this device first, as the reconcile's
     *   `restoreOverFresh` puts it (`fresh-over-mature`, never replacing a
     *   copy put aside that has progress);
     * - the cloud save is offered, from the refusal's body (a second GET when
     *   that does not read, or left the roster out: `held`), with the dialog's fresh-over-progress wording and
     *   no "keep this device's save" (`SaveConflict.freshOverProgress`);
     * - no checkpoint pushes while it is asked (`offerOpen`).
     *
     * With no cloud save to offer (an unreadable body and no answer to the
     * GET, or a save from a newer build), this session owes a reconcile
     * again: the next checkpoint pulls instead of pushing, and that reconcile
     * restores over the new game (`freshOverMature`). Never a loop of refused PUTs.
     */
    private async raiseFreshOverProgress(body: unknown, local: PmdSaveBlob, session: number, held: boolean): Promise<void> {
        const refusal = held ? null : readFreshOverProgress(body);
        const pulled = held ? await this.pullServerSave() : null;
        const misfit = refusal?.blob ? await this.tooNewHere(refusal.blob) : null;
        const server = misfit
            ? this.cloudSaveUnreadable(misfit)
            : refusal?.blob
              ? this.withAnswerStamp(oneSlot(refusal.blob), body, this.userId())
              : held
                ? (pulled?.blob ?? null)
                : await this.pullSnapshot();
        const suspendedRuns = (await this.localSosRuns()).map(sosRunNote);
        if (session !== this.session) return;
        if (server && refusal?.blob) this.noteRosterRead(server, body);
        if (!server) {
            this.reconciledSession = null;
            this.pullOwedAfterRefusal = true;
            return;
        }
        const deviceKept = this.setAsideLocalSave(local, 'fresh-over-mature', true);
        this.rosterRows.pause();
        this._conflict.set({
            server,
            local,
            deviceKept,
            localPlayedAt: this.onServerClock(local.profile.updatedAt),
            freshOverProgress: true,
            ...(suspendedRuns.length > 0 ? { suspendedRuns } : {}),
            ...(refusal?.blob ? { serverRevision: responseRevision(refusal) } : pulled ? { serverRevision: pulled.revision } : {}),
        });
    }

    /**
     * Put the restore-or-keep question to the player. The device save is put
     * aside first, so "Use the cloud save" leaves a copy, and the dialog says
     * whether it could be (`SaveConflict.deviceKept`), and what becomes of
     * each parked run on the device (`suspendedRuns`, `suspendedRunNotes`).
     */
    private raiseConflict(server: PmdSaveBlob, local: PmdSaveBlob, suspendedRuns: readonly SuspendedRunNote[]): void {
        const deviceKept = this.setAsideLocalSave(local, 'chose-cloud');
        // A row of a save the player may be about to give up is a push too.
        this.rosterRows.pause();
        const unsent = this.unsentSince(local);
        const profilePlayedAt = this.onServerClock(local.profile.updatedAt);
        this._conflict.set({
            server,
            local,
            deviceKept,
            // Played since that sync, so no earlier than it, whatever the
            // profile's own stamp says: a storage move or a recruit never
            // moves it, and an older date there made the cloud copy look like
            // the newer save (Discord, owner 2026-12-09).
            localPlayedAt: unsent && Date.parse(unsent.savedAt) > Date.parse(profilePlayedAt) ? unsent.savedAt : profilePlayedAt,
            ...(unsent ? { unsentOnDevice: true } : {}),
            ...(suspendedRuns.length > 0 ? { suspendedRuns } : {}),
        });
    }

    /**
     * The stamp of the snapshot this device last agreed with the server on,
     * when `local` holds progress made since (its `progressHash` differs from
     * the stamp's): progress the server never received. Null when there is
     * none, and when there is no stamp with a progress hash to say so.
     */
    private unsentSince(local: PmdSaveBlob): LastSyncedStamp | null {
        const stamp = this.acceptedStamp();
        if (!stamp?.progressHash) return null;
        const hash = progressHash(local);
        return hash !== null && hash !== stamp.progressHash ? stamp : null;
    }

    /**
     * Just before the restore-or-keep question about `server`: the cloud
     * copy's parked runs are written into this device first
     * (`adoptCloudRuns`), and then this device's parked runs are named as the
     * prompt names them, each with what "Use the cloud save" does to it
     * (`suspendedRunFate`, the rules `restoreFromServer` applies). Empty when
     * the rows cannot be read: the prompt then says what it said before.
     */
    private async suspendedRunNotes(server: PmdSaveBlob): Promise<SuspendedRunNote[]> {
        try {
            const userId = this.userId();
            const sameAccount = this.keepsLocalOnRestore(userId);
            const serverRuns = blobSuspendedRuns(server);
            const accepted = acceptedRunKeys(stampForUser(readLastSynced(), userId));
            const there = new RunsThere(serverRuns, server.profile);
            if (sameAccount) await this.adoptCloudRuns(serverRuns, accepted, there);
            const byName = runsByName(there, (await this.save.getProfile()).settings, toldEnded());
            const context = { sameAccount, server: serverRuns, accepted, byName };
            const rows = await this.db.listRunStates();
            const parked = suspendedRunsToKeep(rows).map(row => {
                const fate = suspendedRunFate(row, context);
                return suspendedRunNote(row, fate === 'kept', fate === 'ended');
            });
            return [...sosRuns(rows).map(sosRunNote), ...parked];
        } catch {
            return [];
        }
    }

    /**
     * This device's runs that sent an SOS (`sosRuns`), read before a save is
     * replaced, which ends them. Empty when they cannot be read: a restore
     * never waits on what it would say.
     */
    private async localSosRuns(): Promise<PmdRunState[]> {
        try {
            return sosRuns(await this.db.listRunStates());
        } catch {
            return [];
        }
    }

    /**
     * Write the cloud copy's parked runs into this device before the player
     * is asked restore-or-keep (owner direction 2026-12-09), so that neither
     * answer can lose them: "Keep this device's save" pushes them with it,
     * "Use the cloud save" brings them anyway, and the expedition board
     * offers the rejoin while the question is up (`cloudRunsToAdopt` says
     * which). Only into this account's own save (the caller checks
     * `keepsLocalOnRestore`): a guest's or another account's save gets the
     * cloud runs only with the cloud save. Never throws: a run not written is
     * still in the cloud copy, and the restore brings it.
     */
    private async adoptCloudRuns(serverRuns: readonly PmdRunState[] | null, accepted: ReadonlySet<string>, there: RunsThere): Promise<void> {
        if (!serverRuns || serverRuns.length === 0) return;
        try {
            const userId = this.userId();
            const local = await this.db.listRunStates();
            const { settings } = await this.save.getProfile();
            const adopt = cloudRunsToAdopt(local, serverRuns, accepted, readRunsSeen(userId), run => endedInThisSave(run, there, settings, local));
            // One with no name there (`runs-over.ts`) has none here either
            await this.save.noteRunsNameless(adopt.filter(run => there.nameOf(run) === null));
            // This device's roster was never in those runs: what its Pokémon hold stays (`parked-hands.ts`)
            if (adopt.length > 0 && (await this.db.adoptRunStates(adopt.map(withSettledHands))) > 0) this.markDirty();
            // Each is this device's to end from here, before any answer and across a reload
            const held = new Set((await this.db.listRunStates()).map(suspendedRunKey));
            noteRunsSeen(userId, serverRuns.map(suspendedRunKey).filter(key => held.has(key)));
        } catch (error) {
            this.crashReports.reportRejection('sync/adopt-cloud-runs')(error);
        }
    }

    /**
     * Does a restore of `userId`'s cloud save keep what is this device's
     * own (known recipes, play time, parked runs)? Only when the local save
     * is already that account's, with no restore pending.
     */
    private keepsLocalOnRestore(userId: number | null): boolean {
        return userId !== null && !readPendingRestore() && this.localOwner() === userId;
    }

    /**
     * Put this device's save (`local`, or the save as it reads now) aside in
     * the slot in use (`SET_ASIDE_SAVE_KEY`), before another save replaces
     * it. True when the copy reads back.
     *
     * Never for a restore that is pending (the database is half one save and
     * half another, and nobody's), and never for a new install with nothing
     * in it. `keepBetter` keeps a copy already put aside that has real
     * progress from being replaced by one that has none: a new game put
     * aside is worth less than the save it would push out.
     *
     * Rejects when the save cannot be READ: a read that failed says nothing
     * about what is there, so the caller replaces nothing and tries again.
     * One that reads and is no valid save (`breaksTheContract`) would fail the
     * same way every time, and is not waited for.
     */
    private async setAsideCurrentSave(reason: SetAsideReason, keepBetter = false): Promise<boolean> {
        if (readPendingRestore()) return false;
        let local: PmdSaveBlob;
        try {
            if (await this.save.isFreshInstall()) return false;
            local = await this.buildSaveBlob();
        } catch (error) {
            if (breaksTheContract(error)) return false;
            throw error;
        }
        return this.setAsideLocalSave(local, reason, keepBetter);
    }

    private setAsideLocalSave(local: PmdSaveBlob, reason: SetAsideReason, keepBetter = false): boolean {
        if (readPendingRestore()) return false;
        if (keepBetter && !hasRealProgress(local)) {
            const existing = readSetAsideSave();
            const parsed = existing ? PmdSaveBlobSchema.safeParse(existing.blob) : null;
            if (parsed?.success && hasRealProgress(parsed.data)) return false;
        }
        return writeSetAsideSave({ setAsideAt: this.clock.now().toISOString(), reason, blob: local });
    }

    /**
     * A time this device stamped with its own clock (a profile's
     * `updatedAt`), moved onto the server's clock when this device has
     * measured how far off it is (`ServerClock.deviceOffsetMs`), so it can be
     * weighed against a `savedAt` another device stamped. Unchanged when the
     * server has never answered, or the stamp is not a time.
     */
    private onServerClock(deviceIso: string): string {
        const offset = this.clock.deviceOffsetMs();
        const at = Date.parse(deviceIso);
        if (offset === null || !Number.isFinite(offset) || offset === 0 || !Number.isFinite(at)) return deviceIso;
        return new Date(at + offset).toISOString();
    }

    /** Login-time pull; null when signed out, unreachable, or no server save. */
    async pullSnapshot(): Promise<PmdSaveBlob | null> {
        return (await this.pullServerSave())?.blob ?? null;
    }

    /**
     * The server's save and the revision it is at; `blob` null when there is
     * no save (or an admin reset it). Null when signed out or unreachable.
     */
    private async pullServerSave(): Promise<ServerSave | null> {
        for (let tries = 0; tries < ROSTER_PULL_TRIES; tries++) {
            const answer = await this.pullOnce();
            if (answer !== 'again') return answer;
        }
        return null;
    }

    /**
     * `pullServerSave`, once. From a server that keeps the roster as rows the
     * save comes without it, and the rows are read after it, all of them
     * before anything here is weighed or replaced (doc 96 §13): a save whose
     * roster did not all arrive is no answer. `'again'` when the slot was
     * replaced between the two, or the rows cannot be read and the save has to
     * be asked for whole.
     */
    private async pullOnce(): Promise<ServerSave | null | 'again'> {
        if (!this.auth.isSignedIn()) return null;
        const session = this.session;
        try {
            // Slot 1 asks as it always has, with no query; api-time answers
            // slot 1 by default.
            const slot = this.slot === DEFAULT_SAVE_SLOT ? undefined : (String(this.slot) as '1' | '2');
            // Asked as this account; an answer about another is not ours.
            const askedAs = this.userId();
            const asRows = askedAs !== null && this.rosterRows.reads();
            const res = await pmdRoute(
                pmdSave.pmdGetSave,
                { query: { slot, rows: asRows ? 'true' : undefined } },
                // An answer that is not a JSON object (a 2xx with no body, or
                // an edge's page) says nothing about the cloud save, so it is
                // no answer: never read as "no save", which would push.
                { http: this.http, schema: SAVE_ANSWER, timeoutMs: SAVE_SYNC.pullTimeoutMs, session: this.auth },
            );
            if (!res.ok) {
                // Refused as signed out: the same dead session a refused PUT
                // finds, and the same pause (`pauseForAuth`).
                if (res.refusal === 'signed-out') this.pauseForAuth(session);
                return null;
            }
            const body = res.data as { blob?: unknown };
            // Another account's save (ticket #4061): the cookies moved under
            // this request. No answer, never a save to weigh or adopt.
            if (isOtherAccount(body, askedAs)) {
                this.sessionNotOurs();
                return null;
            }
            this.noteSlotEcho(body);
            // An api-time that does not keep slots answered with slot 1's
            // save, which is not this slot's: as good as unreachable, so this
            // slot neither restores it nor (`put`) pushes over it.
            if (this.slot !== DEFAULT_SAVE_SLOT && !this.serverKeepsSlots) return null;
            if (askedAs !== null) this.heardRows(askedAs, body);
            if (askedAs !== null) this.noteServerRun(askedAs, body);
            if (askedAs !== null) this.keepAnswerStamp(body, askedAs);
            let blob: PmdSaveBlob | null = null;
            if (body?.blob) {
                const parsed = PmdSaveBlobSchema.safeParse(body.blob);
                if (!parsed.success) return this.cloudSaveUnreadable(new CloudSaveUnreadableError(parsed.error));
                blob = this.withAnswerStamp(oneSlot(parsed.data), body, askedAs);
                const rows = rosterRowsOf(body);
                if (rows && asRows && blob.roster.length === 0) {
                    const read = await this.rosterRows.readRoster(askedAs, rows);
                    if (read.kind === 'superseded' || read.kind === 'unreadable') return 'again';
                    if (read.kind === 'signed-out') this.pauseForAuth(session);
                    if (read.kind === 'not-ours') this.sessionNotOurs();
                    if (read.kind !== 'read') return null;
                    blob = { ...blob, roster: read.roster };
                    this.rosterReadTo.set(read.roster, read.since);
                } else {
                    this.noteRosterRead(blob, body);
                }
                // Before it is weighed, asked about or restored.
                const misfit = await this.tooNewHere(blob);
                if (misfit) return this.cloudSaveUnreadable(misfit);
            }
            return { blob, revision: responseRevision(body), perSlot: responseIsPerSlot(body) };
        } catch {
            return null;
        }
    }

    /** A stored save that came with its roster in it: made from the rows up to the answer's own `seq`. */
    private noteRosterRead(blob: PmdSaveBlob, body: unknown): void {
        const rows = rosterRowsOf(body);
        if (rows) this.rosterReadTo.set(blob.roster, rows.seq);
    }

    /**
     * The slot's rows say its save was replaced (`RosterRowsListener`): read it
     * and adopt it now, as a PUT refused `save.superseded` does. A PUT already
     * under way is refused for the same reason and adopts it itself. During
     * floor play it waits for the run's exit push.
     */
    private rosterSuperseded(): void {
        if (this.putsOut > 0) return;
        if (this.runInPlay.inPlay()) {
            this.markDirty();
            return;
        }
        this.reconciledSession = null;
        void this.reconcileSession();
    }

    /**
     * Rows another device pushed are about to be written into this roster
     * (`RosterRowsListener`). They came from the server, so they are nothing
     * to send: what this device counts as synced takes them in. Otherwise a
     * page nobody played on would find itself changed and PUT its older bag
     * and profile over the other device's. What was unsent before stays so.
     */
    private async rosterPulling(): Promise<(merge: RosterMerge) => void> {
        let local: PmdSaveBlob;
        try {
            local = await this.localSave();
        } catch {
            return () => undefined;
        }
        return merge => {
            const merged = { ...local, roster: merge(local.roster) };
            const progress = progressHash(local);
            if (progress !== null && this.syncedProgress === progress) this.syncedProgress = progressHash(merged);
            const stamp = this.acceptedStamp();
            if (!stamp) return;
            const content = saveContentHash(local);
            writeLastSynced({
                ...stamp,
                ...(content !== null && stamp.contentHash === content ? { contentHash: saveContentHash(merged) } : {}),
                ...(progress !== null && stamp.progressHash === progress ? { progressHash: progressHash(merged) } : {}),
            });
        };
    }

    /**
     * A blob this build cannot read or hold: no answer (nothing is pushed
     * over it), said to the player and reported, once a page, with the
     * update prompt when the server serves another build than this tab's.
     * No roster row goes up either, until a reconcile agrees again.
     */
    private cloudSaveUnreadable(error: CloudSaveUnreadableError | SaveMisfitError): null {
        this.rosterRows.pause();
        if (!this.unreadableAnnounced) {
            this.unreadableAnnounced = true;
            this.notices.show(CLOUD_SAVE_UNREADABLE_NOTICE);
            this.crashReports.reportRejection('sync/unreadable-cloud-save')(error);
            void this.updates.offerIfStale();
        }
        return null;
    }

    /**
     * Why this tab is too old for `blob`, or null. A field its collections do
     * not know says so by itself. A value they refuse says so only on a tab
     * the server has a newer build for: on the newest build the save is
     * broken, not newer, and a good save on this device may go over it as
     * before. It is never restored either way (`refuseMisfit`).
     */
    private async tooNewHere(blob: PmdSaveBlob): Promise<SaveMisfitError | null> {
        const misfit = saveMisfit(blob);
        if (!misfit || misfit.newer) return misfit;
        return (await this.updates.compareServedBuild()).verdict === 'other' ? misfit : null;
    }

    /**
     * Is `kept`, a save put by on this device, one a newer build wrote and
     * this one cannot hold? Asked before anything is moved for it: then the
     * save in play and the kept one both stay as they are, the player is told
     * (once a page), and the update prompt goes up. False for a copy that
     * is broken rather than newer, which its restore refuses and reports.
     */
    private async keptSaveTooNew(kept: unknown, where: 'sync/unpark' | 'sync/guest-save'): Promise<boolean> {
        const parsed = PmdSaveBlobSchema.safeParse(kept);
        const version = isRecord(kept) ? kept['schemaVersion'] : undefined;
        const later = typeof version === 'number' && version > SAVE_SCHEMA_VERSION;
        const misfit = parsed.success ? await this.tooNewHere(parsed.data) : later ? new CloudSaveUnreadableError(parsed.error, 'kept save') : null;
        if (!misfit) return false;
        if (!this.keptNewerAnnounced) {
            this.keptNewerAnnounced = true;
            this.notices.show(KEPT_SAVE_NEWER_NOTICE);
            this.crashReports.reportRejection(where)(misfit);
            void this.updates.offerIfStale();
        }
        return true;
    }

    /**
     * api-time answered for an account other than `user()` (ticket #4061):
     * the shared cookies moved and this page has not caught up. Ask whose
     * they are (`PmdAuthService.recheckSession`), which is a new session here
     * at once (`sessionChanged`: no push until it is reconciled, and the
     * reconcile runs again once the restore answers). Once per session, so an
     * answer that keeps disagreeing with a restore that keeps naming the same
     * account cannot spin; the next checkpoint asks again.
     */
    private sessionNotOurs(): void {
        if (this.recheckedSession === this.session) return;
        this.auth.recheckSession();
        this.recheckedSession = this.session;
    }

    /** Remember an answer that names this page's slot: that api-time keeps slots. */
    private noteSlotEcho(body: unknown): void {
        const echoed = parseSaveSlot((body as { slot?: unknown } | null)?.slot);
        if (echoed === this.slot) this.serverKeepsSlots = true;
    }

    // ─── the lineage stamp (`verified-base.ts`, parent #5690) ───

    /**
     * Keep the stamp a save answer carries (`verifiedBase`) as this slot's,
     * when it is about `account`'s slot and the local save is one `account`
     * may push (`mayPushAs`): another account's save, or one whose restore
     * never finished, is not the save that answer describes. An answer
     * without a stamp changes nothing.
     */
    private keepAnswerStamp(body: unknown, account: number): void {
        const stamp = stampFromAnswer(isRecord(body) ? body['verifiedBase'] : undefined, account, this.slot);
        if (stamp && this.mayPushAs(account)) writeVerifiedBase(stamp, this.slot);
    }

    /**
     * A save from a server answer, carrying the stamp the server sent beside
     * it as its `verifiedBase` (the server's stamp is the one an adopted save
     * takes). Without one in the answer, the save keeps the stamp stored in it
     * when that one is about this slot (and `account`'s, when known), and
     * carries none otherwise, so a stamp of another slot or account is never
     * adopted here.
     */
    private withAnswerStamp(blob: PmdSaveBlob, body: unknown, account: number | null): PmdSaveBlob {
        const answered = account === null ? null : stampFromAnswer(isRecord(body) ? body['verifiedBase'] : undefined, account, this.slot);
        const own = stampForSlot(blob.verifiedBase, this.slot);
        const stamp = answered ?? (own && (account === null || own.accountId === account) ? own : null);
        const { verifiedBase: _carried, ...rest } = blob;
        return stamp ? { ...rest, verifiedBase: stamp } : rest;
    }

    /**
     * After an import into this slot: the save's own stamp becomes the
     * slot's, or the slot is left unstamped when it carries none of this
     * slot's (a file from before #5690, or one of the other slot).
     */
    private adoptStampOf(blob: PmdSaveBlob): void {
        writeVerifiedBase(stampForSlot(blob.verifiedBase, this.slot), this.slot);
    }

    // ─── the revision handshake (#2669) ───

    /**
     * The revision this page last adopted for its slot and the signed-in
     * account (`revisionBase`); null if never recorded. A base recorded for
     * another account is not this one's, and this device's record for the
     * account is read instead.
     */
    private adoptedRevision(): number | null {
        const userId = this.userId();
        const base = this.revisionBase;
        if (base && (base.userId === null || userId === null || base.userId === userId)) return base.revision;
        return readAdoptedRevision(userId, this.slot);
    }

    /**
     * Record `revision` as adopted for this slot, on this page and on the
     * device. `reset` says the slot's save was thrown away to adopt it,
     * which another tab of the slot reads as its save gone.
     */
    private adoptRevision(revision: number, userId: number | null, reset = false): void {
        this.revisionBase = { revision, userId, reset };
        writeAdoptedRevision(revision, userId, { slot: this.slot, reset });
    }

    /**
     * Another tab recorded a revision for this slot (a `storage` event
     * fires only in the OTHER tabs). One that threw the slot's save away
     * (`reset`) at a revision this page has not adopted deleted the
     * database this page plays: stop pushing, and reload into the empty
     * save with the line said. Anything else changes nothing here; a stale
     * push is refused by api-time and adopted as usual.
     */
    private revisionChangedElsewhere(event: StorageEvent): void {
        if (event.key !== adoptedRevisionKey(this.slot) || this.slotResetHere) return;
        const record = parseAdoptedRecord(event.newValue);
        if (!record?.reset) return;
        const userId = this.userId();
        if (record.userId !== null && userId !== null && record.userId !== userId) return;
        const base = this.adoptedRevision();
        if (base !== null && record.revision <= base) return;
        this.slotResetHere = true;
        this.revisionBase = record;
        this.notices.show(SLOT_RESET_ELSEWHERE_NOTICE);
        parkRevisionNotice(SLOT_RESET_ELSEWHERE_NOTICE);
        this.reloadPage();
    }

    private userId(): number | null {
        return this.auth.user?.()?.id ?? null;
    }

    // ─── whose save is this? (`save-owner.ts`) ───

    /**
     * The account the local save belongs to, or null for a save no account
     * has claimed (a guest's). A device from before the owner was recorded
     * falls back on its sync stamp's account: a save last synced under A is
     * A's, even if A signed out and played on as a guest.
     */
    private localOwner(): number | null {
        return readSaveOwner() ?? readLastSynced()?.userId ?? null;
    }

    /**
     * May the local save go to the cloud as `userId`'s? Only as its owner's,
     * and never while the account is unknown. An unowned save (the guest's)
     * goes to no account: it is kept as the guest's, and moves into an
     * account only when the player says so (`adoptForeignSave`).
     */
    private mayPushAs(userId: number | null): boolean {
        // A restore that never finished: the save is nobody's yet.
        if (readPendingRestore()) return false;
        const owner = this.localOwner();
        return owner !== null && owner === userId;
    }

    /**
     * Mark a restore into the local database for `userId` (null: the guest's
     * save coming back) as begun (`PendingRestore`), before its import. A
     * marker already down keeps the owner it recorded: the database stopped
     * being theirs back then.
     */
    private beginRestore(userId: number | null): boolean {
        const pending = readPendingRestore();
        return writeRestorePending(userId, pending ? pending.from : this.localOwner());
    }

    /** The local save is now the signed-in account's, when that account is known. */
    private claimOwnership(): void {
        const userId = this.userId();
        if (userId !== null) writeSaveOwner(userId);
    }

    /**
     * Is the server's save at a revision this device has not adopted — has
     * somebody replaced it since? Absent means 0 (the contract's rule), with
     * one exception for a device that has never recorded a revision at all:
     * if the server still holds the very snapshot this device last synced
     * (the `last-synced` stamp names it), nobody can have replaced it since,
     * so its revision is this device's base rather than news. Without that, a
     * returning player's first boot on this build would trade whatever they
     * played since their last push for a copy they already had.
     */
    private replacedSince(server: ServerSave, stamp: LastSyncedStamp | null): boolean {
        const adopted = this.adoptedRevision();
        if (adopted !== null) return server.revision > adopted;
        if (stamp && server.blob && stamp.savedAt === server.blob.savedAt) return false;
        return server.revision > 0;
    }

    /**
     * A PUT was stored clamped (`SaveResponse.adjusted`): impossible values
     * in it (a level above 100, negative money) were pulled into range, and
     * the answer's `blob` is the save as stored. The contract says the
     * client MUST adopt it, or the next push carries the same values and is
     * clamped again, so it replaces the local save here, holding the push
     * gate while it lands, as a superseded save does (`adoptSuperseded`):
     * past the title the page reloads into it.
     *
     * The clamps are parked BEFORE the import (`save-correction.ts`), so
     * the player is told after a reload too. A clamped answer with no blob
     * this build can read is reported and adopted not at all: the next push
     * is clamped again and tries again.
     *
     * Nothing clamps play time or known recipes, so the restore's merges of
     * those (`restoreFromServer`, same account) cannot carry a clamped value
     * back.
     *
     * The answer to a PUT that left the roster out (`held`) has none either:
     * this device's stays as it is. A Pokémon's own values are clamped, told
     * and adopted by the row push (`RosterRowsHost.corrected`).
     */
    private async adoptAdjusted(sent: PmdSaveBlob, body: unknown, account: number, held: boolean): Promise<void> {
        const parsed = SaveResponseSchema.pick({ adjusted: true, blob: true }).safeParse(body);
        if (!parsed.success) {
            if (isRecord(body) && body['adjusted'] !== undefined) {
                this.crashReports.reportRejection('sync/adjusted-unreadable')(parsed.error);
            }
            return;
        }
        const { adjusted, blob } = parsed.data;
        if (!adjusted) return;
        if (!blob) {
            this.crashReports.reportRejection('sync/adjusted-without-blob')(new Error('adjusted answer without a blob'));
            return;
        }
        const misfit = saveMisfit(blob);
        if (misfit) {
            this.crashReports.reportRejection('sync/adjusted-unreadable')(misfit);
            return;
        }
        this.addCorrections(correctionEntries(adjusted.clamps, sent), account);
        await this.hold(
            (async () => {
                const importsBefore = this.imports;
                const noticeBefore = this.notices.notice();
                const stored = this.withAnswerStamp(blob, body, account);
                if (held) {
                    const inRows = await this.rosterInRows(body, account);
                    await this.restoreFromServer({ ...stored, roster: (await this.localBlobOr(sent)).roster }, account, [], inRows);
                } else {
                    this.noteRosterRead(stored, body);
                    await this.restoreFromServer(stored, account);
                }
                // The line the reload parks (at the title nothing reloads,
                // and the list itself is told at once).
                if (this.playingPastFrontDoor()) this.notices.show(SAVE_CORRECTED_RELOAD_NOTICE);
                this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
            })(),
        );
    }

    /** The roster in the server's rows, by an answer that names them; null when it could not be read. */
    private async rosterInRows(body: unknown, account: number): Promise<WireRoster | null> {
        const rows = rosterRowsOf(body);
        const read = rows ? await this.rosterRows.readRoster(account, rows) : null;
        if (read?.kind !== 'read') return null;
        this.rosterReadTo.set(read.roster, read.since);
        return read.roster;
    }

    /** Values corrected in `account`'s save, kept until the player has been told (`saveCorrection`). */
    private addCorrections(entries: readonly SaveCorrectionEntry[], account: number): void {
        const correction = mergeSaveCorrection(this._saveCorrection(), account, entries);
        writeSaveCorrection(correction);
        this._saveCorrection.set(correction);
    }

    /** The player has read the corrections (`saveCorrection`): forget them, here and in storage. */
    dismissSaveCorrection(): void {
        writeSaveCorrection(null);
        this._saveCorrection.set(null);
    }

    /**
     * A PUT came back `save.superseded`: read the server copy and adopt it,
     * holding the push gate while it lands. False when the copy cannot be
     * read (offline mid-refusal), or this device's save cannot be put aside
     * first — the next push is refused again and retries.
     */
    private async adoptSuperseded(): Promise<boolean> {
        return this.hold(
            (async () => {
                const server = await this.pullServerSave();
                if (!server) return false;
                const importsBefore = this.imports;
                const noticeBefore = this.notices.notice();
                const adopted = await this.adoptServerSave(server);
                this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
                return adopted;
            })(),
        );
    }

    /**
     * Replace this device's save with the server's, because it was replaced
     * behind this device's back (an admin's restore or fix, or the player's
     * reset of this slot elsewhere). Silent but not unannounced: the notice
     * banner says what happened.
     *
     * A null blob is a reset — "start over". The local save is thrown away
     * (`DatabaseService.recreate`) rather than pushed back, and the page
     * reloads so every service starts from the empty save; the line is parked
     * to be said after the reload. A device with nothing local to throw away
     * just records the revision.
     *
     * False, with nothing replaced and the revision not adopted, when this
     * device's save could not be read to be put aside: the next checkpoint
     * finds the server's copy again.
     */
    private async adoptServerSave(
        server: ServerSave,
        localIsFresh = false,
        userId: number | null = this.userId(),
    ): Promise<boolean> {
        if (server.blob) {
            // The save the Guild's copy replaces stays on this device.
            try {
                if (!localIsFresh) await this.setAsideCurrentSave('adopted', true);
            } catch (error) {
                this.crashReports.reportRejection('sync/set-aside')(error);
                this.keepCheckpoint();
                return false;
            }
            await this.restoreFromServer(server.blob, userId);
            this.adoptRevision(server.revision, userId);
            this.notices.show('transfer.sync.adopted');
            return true;
        }
        if (localIsFresh || !this.slotResetBy(server)) {
            this.adoptRevision(server.revision, userId);
            return true;
        }
        const notice = server.perSlot ? SLOT_RESET_ELSEWHERE_NOTICE : 'transfer.sync.startedOver';
        // Another tab of this device took this very reset already, and threw
        // the database both tabs share away. Deleting it again would pull the
        // empty one out from under that tab: reload into it instead.
        const device = readAdoptedRecord(this.slot);
        if (device?.reset && device.revision >= server.revision && (device.userId === null || device.userId === userId)) {
            this.slotResetHere = true;
            this.revisionBase = device;
            parkRevisionNotice(notice);
            this.reloadPage();
            return true;
        }
        if (await this.db.recreate()) {
            clearLoadedFile(userId);
            this.adoptRevision(server.revision, userId, true);
            parkRevisionNotice(notice);
        }
        this.reloadPage();
        return true;
    }

    /**
     * Is a null blob at a revision this device has not adopted this slot's
     * save reset? Always for slot 1. Another slot reads "no save" whenever it
     * has never been pushed, which is not a reset, so it is one only when the
     * answer speaks for its slot (`perSlot`: an api-time that resets one slot
     * at a time) and this device has synced the slot before (a base or a
     * stamp recorded for it). Never wipe a slot on silence.
     */
    private slotResetBy(server: ServerSave): boolean {
        if (this.slot === DEFAULT_SAVE_SLOT) return true;
        if (!server.perSlot) return false;
        return this.adoptedRevision() !== null || readLastSynced() !== null;
    }

    /**
     * The player's Settings → Reset this save, for a signed-in player: reset
     * the slot this page plays on api-time (`POST /pmd/save/reset`), then
     * hand the local copy to `clearLocal` (the caller's: it throws the slot's
     * database away and resolves true once the empty one is open) and record
     * the new revision. The page is the caller's to reload.
     *
     * The push gate is held throughout, and from the moment the request is
     * built no push leaves this page or is acted on (`slotResetHere`): a
     * checkpoint landing after the reset would be refused anyway, and its
     * adoption would race the clear. The revision is recorded only after
     * the clear: recorded first, a reload in between would find the old save
     * at the new revision and push it back. Not recorded at all (a clear that
     * failed), the next boot finds the slot replaced and empties it then.
     *
     * Another device or tab still holding the old save sends the old revision
     * with its next push and is refused `save.superseded`, then adopts the
     * empty slot (`adoptServerSave`). Another tab of THIS device hears it
     * sooner, from the record (`revisionChangedElsewhere`).
     */
    resetSlot(clearLocal: () => Promise<boolean>): Promise<SlotResetOutcome> {
        return this.hold(this.runSlotReset(clearLocal));
    }

    private async runSlotReset(clearLocal: () => Promise<boolean>): Promise<SlotResetOutcome> {
        const account = this.userId();
        if (!this.auth.isSignedIn() || account === null || this.slotResetHere) return 'failed';
        const session = this.session;
        this.slotResetHere = true;
        let reset = false;
        try {
            const res = await pmdRoute(
                pmdSave.pmdResetSaveSlot,
                { body: { slot: this.slot, expectedAccountId: account, basedOnRevision: this.adoptedRevision() ?? 0 } },
                { http: this.http, schema: SAVE_ANSWER, timeoutMs: SAVE_SYNC.resetTimeoutMs, session: this.auth },
            );
            if (!res.ok) {
                // An api-time from before the route (#750): nothing to reset with.
                if (res.status === 404 || res.status === 405) return 'unavailable';
                if (res.refusal === 'signed-out') {
                    this.pauseForAuth(session);
                    return 'failed';
                }
                if (res.status === 409 && isAccountMismatch(res.body)) {
                    this.sessionNotOurs();
                    return 'failed';
                }
                if (res.status === 409 && isSuperseded(res.body)) {
                    // The slot moved since this page adopted it: what the
                    // player saw is not what they would erase. Catch up
                    // first; they can ask again about the save as it is.
                    this.slotResetHere = false;
                    await this.adoptSuperseded();
                    return 'superseded';
                }
                return 'failed';
            }
            reset = true;
            clearLoadedFile(account);
            this.noteSlotEcho(res.data);
            let cleared = false;
            try {
                cleared = await clearLocal();
            } catch {
                cleared = false;
            }
            if (cleared) this.adoptRevision(responseRevision(res.data), account, true);
            return 'reset';
        } catch {
            return 'failed';
        } finally {
            // Refused or unanswered, nothing changed: pushes go on as before.
            if (!reset) this.slotResetHere = false;
        }
    }

    /**
     * The title's Play waits on this before it reads the save (Discord
     * #feedback, 2026-12-04: signing in on a second device started the
     * personality quiz, because Play read the empty local save while the
     * cloud save was still on its way). Resolves once the save on this device
     * is the one to route from: at once for a guest, and for an account
     * session (signed in, or a restore still asking whose the cookies are)
     * once its reconcile has had the server's answer, or has failed to get
     * one (`PlaySaveState`).
     *
     * It never pulls on its own: it joins the pass in flight, or starts the
     * one this session still owes (a boot pass that got no answer is retried
     * by the press, as a checkpoint would retry it). Unbounded: the caller
     * bounds its wait (`SAVE_SYNC.playWaitMs`), and the pass goes on after.
     */
    async readyForPlay(): Promise<PlaySaveState> {
        await this.auth.sessionReady;
        await this.auth.whenSettled();
        // A sign-out moving the account's save away: the guest's comes next.
        if (this.leavePass) await this.leavePass.catch(() => undefined);
        if (!this.auth.isSignedIn()) return 'guest';
        if (this.sessionPass) await this.sessionPass.catch(() => undefined);
        else if (this.reconcileOwed()) await this.reconcileSession().catch(() => undefined);
        await this.settled();
        if (!this.auth.isSignedIn()) return 'guest';
        if (this.offerOpen()) return 'asking';
        return this.reconcileOwed() ? 'unanswered' : 'ready';
    }

    /**
     * Did the server answer this session's last pull? An `unanswered` Play
     * is also what a save this device could not read leaves, with the cloud
     * save in hand: what Play says must not blame the server for that one.
     */
    serverAnswered(): boolean {
        return this.answeredSession === this.session;
    }

    /**
     * Would `readyForPlay` wait right now? A restore is asking whose session
     * the cookies hold, or an account session's reconcile is owed or running.
     * What the title reads to show "Loading your save…" at all, so a guest's
     * Play does not flash it.
     */
    playMayWait(): boolean {
        if (this.auth.resolving() || this.leavePass !== null) return true;
        if (!this.auth.isSignedIn()) return false;
        return this.reconcileOwed() || this.sessionPass !== null || this.reconciling !== null;
    }

    /**
     * A save was imported (`imports` moved since `importsBefore`) while the
     * game was past the title: the quiz, the beach, the square. That scene
     * read the save before the import and goes on playing what it read, and
     * its own writes (the quiz's starter and partner, say) would land on the
     * restored save. So the page reloads into the restored save, the same
     * reload a reset adopted from the server does (`adoptServerSave`), with
     * the line the restore said (or `RESTORED_RELOAD_NOTICE`) parked to be
     * said after it. Nothing is pushed in between (`reloadingIntoRestore`).
     *
     * At the title nothing has read the save yet: Play waits for the restore
     * (`readyForPlay`) and routes from it, so there is nothing to reload.
     */
    private reloadIfRestoredInPlay(importsBefore: number, noticeBefore: TransferNotice | null): void {
        if (this.imports === importsBefore || this.reloadingIntoRestore || !this.playingPastFrontDoor()) return;
        this.reloadingIntoRestore = true;
        if (this.pushTimer) {
            clearTimeout(this.pushTimer);
            this.pushTimer = null;
        }
        // The restore's own line, when it said one (the new game put aside,
        // another account's save parked): the reload would cut it short.
        const said = this.notices.notice();
        parkRevisionNotice(said && said !== noticeBefore && !said.params ? said.key : RESTORED_RELOAD_NOTICE);
        this.reloadPage();
    }

    /** Is a scene running that plays the save (`FRONT_DOOR_SCENES` are the ones that do not)? */
    private playingPastFrontDoor(): boolean {
        const key = this.scenes.getCurrentScene()?.scene.key;
        return key !== undefined && !FRONT_DOOR_SCENES.has(key);
    }

    /**
     * Post-login resolution (doc 09 §2), for the interactive sign-in. Returns
     * what happened so the dialog can narrate it; 'offer-restore' is returned
     * WITHOUT acting — the choice goes on `conflict()` and the player answers
     * it through `keepServerSave()` / `keepLocalSave()`.
     *
     * A restored session reconciles through the constructor instead, and both
     * routes share `runResolve` — so a second call while the boot pass is
     * still in flight joins it rather than racing it.
     */
    async resolveOnLogin(): Promise<SyncOutcome> {
        return this.runResolve();
    }

    /**
     * The resolution, gated and DEDUPED. The gate closes BEFORE the first
     * await, so a `markDirty()` timer firing in the same tick is already
     * blocked; the pass itself is shared, so a sign-in landing mid-boot joins
     * the boot pass instead of opening a second one.
     *
     * That sharing is what the docblock above has always claimed and what the
     * code did not do: two passes each pull, each raise an offer, and the
     * second one's `_conflict.set` overwrites the first — so the answer the
     * player gives resolves a conflict object nobody is holding, and the pass
     * that raised the surviving one never learns it was answered.
     */
    private runResolve(): Promise<SyncOutcome> {
        if (this.resolvePass) return this.resolvePass;
        const session = this.session;
        const importsBefore = this.imports;
        const noticeBefore = this.notices.notice();
        this.pullOwedAfterRefusal = false;
        const work = this.resolveNow(session).then(({ outcome, answered }) => {
            // Recorded before the gate opens, so a checkpoint waiting on it
            // finds the session reconciled. A session that started during
            // the pass is not the one it answered for, and a pass whose push
            // was refused as a new game with nothing to offer instead
            // answered nothing (`pullOwedAfterRefusal`).
            const refused = this.pullOwedAfterRefusal;
            this.pullOwedAfterRefusal = false;
            if (answered && session === this.session && !refused) {
                this.reconciledSession = session;
                this.agreedAt = Date.now();
                this.cloudSaveReached();
                // The first answered reconcile makes the save this account's
                // (a guest's is adopted here). Not while a question is open:
                // the answer decides whose it is, and a reload before then
                // must ask again rather than find it already claimed.
                if (!this.offerOpen()) this.claimOwnership();
            }
            this.lastOutcome = outcome;
            this.heldOwner = readSaveOwner();
            this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
            return outcome;
        });
        const pass: Promise<SyncOutcome> = (this.resolvePass = this.hold(work).finally(() => {
            if (this.resolvePass === pass) this.resolvePass = null;
        }));
        return pass;
    }

    /**
     * The resolution, and whether the server answered it: `answered` is
     * false when the pull got no answer (signed out, offline, a 5xx, an
     * api-time that does not keep this slot) or the database was thrown
     * away under it, and then nothing was pushed either.
     */
    private async resolveNow(session: number): Promise<{ outcome: SyncOutcome; answered: boolean }> {
        const unanswered = { outcome: { action: 'offline', done: true } as SyncOutcome, answered: false };
        this.answeredSession = null;
        const pulled = await this.pullServerSave();
        if (pulled) this.answeredSession = session;
        // No answer is not "no server save": deciding from it would push
        // this device's save blind, and a PUT stamped now beats whatever the
        // server holds. Nothing is lost by waiting; the checkpoints repeat.
        // An answer for a session that has since moved is no answer either:
        // it may be another account's save.
        if (!pulled || session !== this.session) return unanswered;
        const outcome = await this.resolveAgainst(pulled, session);
        if (!outcome) return unanswered;
        return { outcome, answered: !this.db.recreated() };
    }

    /** The local save's profile, and whether it is a fresh install. */
    private readLocalState() {
        return Promise.all([this.save.getProfile(), this.save.isFreshInstall()]);
    }

    /**
     * Decide, and act, against the server's answer. Null when nothing could
     * be decided for this session: the save has an owner and the account
     * signed in is not known yet, the session moved during the reads, or the
     * local save cannot be assembled to be weighed, asked about or put aside.
     */
    private async resolveAgainst(pulled: ServerSave, session: number): Promise<SyncOutcome | null> {
        const serverBlob = pulled.blob;
        let [profile, localIsFresh] = await this.readLocalState();
        // Those reads wait on `DatabaseService.ready`. If the database failed
        // to open, the boot pass sat here until the recovery screen recreated
        // it — and what it would now read as "a fresh install" is the empty
        // database that screen's own restore is about to fill. Deciding
        // anything from it (a push, from a pull that failed at boot) could
        // overwrite the cloud save being restored.
        if (this.db.recreated()) return { action: 'offline', done: true };
        await this.takeInDexNumbers();
        await this.save.nameRunsFromNow();
        if (session !== this.session) return null;

        // A restore into this database began and never finished (the tab
        // closed, the import threw): it is nobody's yet, whatever it reads as,
        // a fresh install included. Finish it before anything else.
        const pending = readPendingRestore();
        // The account `pulled` is for: the session has not moved since the
        // GET (checked just above). Everything restored below is restored as
        // THIS account's, never as whoever is signed in by the time an
        // import ends (review of #1399).
        const userId = this.userId();
        // Whose save is this? A fresh install is nobody's. Another account's,
        // or the guest's, is never weighed against this account's cloud save
        // by the clocks below: that comparison is how it used to be pushed as
        // this one's.
        const owner = pending || localIsFresh ? null : this.localOwner();
        if (pending || owner !== userId) {
            if (userId === null) return null;
            const resolved = pending
                ? await this.resumeRestore(pulled, pending, userId, session)
                : await this.resolveNotMine(pulled, owner, localIsFresh, userId, session);
            if (resolved !== 'unparked' && resolved !== 'new-install') return resolved;
            // This account's own save is back on the device (or the device
            // holds a new install nobody played, now this account's): decide
            // against it exactly as if it had never left.
            [profile, localIsFresh] = await this.readLocalState();
            if (session !== this.session) return null;
        }
        // A run this account suspended where this device holds none (#6247):
        // rebuilt BEFORE anything below can raise the prompt, so the prompt
        // names it and either answer keeps it, and the expedition board
        // offers to rejoin it. Only into this account's own save; a restore
        // of the account's save brings it in after (`restoreFromServer`).
        await this.adoptServerRun(userId);
        if (session !== this.session) return null;
        // The server may hold a push of this device's whose answer was lost.
        if (serverBlob && userId !== null && !localIsFresh) takeUnconfirmed(serverBlob.savedAt, userId);
        const stamp = this.acceptedStamp();

        // Replaced behind this device's back (an admin restore, a fix, a
        // reset): the server's copy wins outright, before any clock or
        // content comparison — pushing ours would be the overwrite the
        // handshake exists to stop, and the server would refuse it anyway.
        if (this.replacedSince(pulled, stamp)) {
            if (!(await this.adoptServerSave(pulled, localIsFresh, userId))) return null;
            return { action: 'restore-silent', done: true };
        }
        // Every branch below ends agreeing with THIS revision — in sync,
        // pushed over it, restored from it, or put to the player with it
        // on screen — so it is the base of the next PUT.
        this.adoptRevision(pulled.revision, userId);

        // The local save, for every branch that weighs it against the cloud's.
        // A Pokémon above level 100 used to be a save that could not be
        // assembled; the open mends it before this runs (`level-cap-repair.ts`).
        const builtAt = Date.now();
        let unbuilt: unknown = null;
        const local =
            serverBlob && !localIsFresh
                ? await this.localSave().catch((error: unknown) => {
                      unbuilt = error;
                      return null;
                  })
                : null;
        if (session !== this.session) return null;
        // A new game never replaces a save with real progress, whichever
        // the clocks call newer and whoever owns it (the Discord report
        // of 2026-12-04: site data cleared, a guest game, a sign-in, and
        // that game PUT over 33 Pokémon). The cloud save comes back, and
        // the new game is put aside on this device.
        if (serverBlob && local && freshOverMature(local, serverBlob)) return this.restoreOverFresh(serverBlob, local, userId);

        const action: SyncAction = decideSyncAction({
            serverSavedAt: serverBlob?.savedAt ?? null,
            // Stamped by this device's clock, and weighed against a `savedAt`
            // another device stamped: on the server's clock where known.
            localUpdatedAt: profile.updatedAt ? this.onServerClock(profile.updatedAt) : profile.updatedAt,
            localIsFresh,
            lastSyncedSavedAt: stamp?.savedAt ?? null,
            bothHaveProgress: !!serverBlob && !!local && hasRealProgress(serverBlob) && hasRealProgress(local),
        });

        if (action === 'in-sync' && serverBlob && local) {
            // The server holds the snapshot this device accepted. Nothing to
            // ask — but there may still be something to SEND, so the local
            // save is weighed against what it looked like when we accepted.
            if (this.unchangedSinceSync(local, stamp, serverBlob)) {
                this.syncedProgress = progressHash(local);
                // A checkpoint armed before this build has nothing to send.
                this.coverCheckpoint(builtAt);
                if (this.lastDirtyAt <= builtAt) this._pendingLocal.set(false);
                this.agreedWithoutPush(userId, serverBlob, local);
                return { action: 'in-sync', done: true };
            }
            // Played since: push, and do not spend a history slot otherwise
            // (api-time rotates its history on every `savedAt` change).
            return this.pushDuringResolve(session);
        }
        // Decided without the local save when that could not be read, so
        // without knowing whether both have progress: not a push. The next
        // reconcile reads it again, and asks if it has to.
        if (action === 'push' && unbuilt === null) {
            return this.pushDuringResolve(session);
        }
        if (action === 'restore-silent' && serverBlob) {
            await this.restoreFromServer(serverBlob, userId);
            return { action: 'restore-silent', done: true };
        }
        if (serverBlob && local) {
            // Belt and braces behind the stamp: a device with no stamp yet
            // (first boot after this fix shipped, cleared storage, a second
            // browser profile) can still be holding a byte-identical save,
            // and an either/or between two identical saves is a question with
            // no answer. Not the fix — `putSave`'s register reconciliation
            // can legitimately alter what the server stores — but it costs
            // one comparison and it removes a prompt nobody could answer.
            if (sameSaveContent(local, serverBlob)) {
                this.rememberSynced(serverBlob.savedAt, local, userId);
                this.agreedWithoutPush(userId, serverBlob, local);
                return { action: 'in-sync', done: true };
            }
            // Apart only in play time, which is merged and never chosen
            // between (#5150): there is nothing to ask either. Nor when the
            // cloud copy only leaves out move links and IQ switches this
            // device has (`withRosterOf`), and those go up.
            const unsent = !sameSaveIgnoringPlaytime(local, serverBlob);
            if (!unsent || sameSaveIgnoringPlaytime(local, withRosterOf(serverBlob, local))) {
                return this.mergePlaytimeDuringResolve(serverBlob, userId, session, unsent);
            }
            const suspendedRuns = await this.suspendedRunNotes(serverBlob);
            if (session !== this.session) return null;
            this.raiseConflict(serverBlob, local, suspendedRuns);
            return { action: 'offer-restore', done: false, serverBlob };
        }
        // The local save cannot be assembled (over a size bound), so it is
        // neither asked about nor replaced by the server's copy: the player
        // hears why, and no push leaves until a reconcile can weigh it.
        if (isSaveSizeRefusal(unbuilt)) {
            this.refusedTooLarge('schema', null, saveSizeFields(unbuilt), await this.rosterOverNotice(unbuilt));
        }
        return null;
    }

    /**
     * `local` and the server's `server` are one save, for `userId`, with
     * nothing pushed: the roster's rows may be pushed from here, and neither
     * a loaded file nor a refused save is waiting to go up any more. `server`
     * is null when the roster in its rows is not known (`restoreFromServer`):
     * the next PUT then carries the roster and settles it.
     */
    private agreedWithoutPush(userId: number | null, server: Pick<PmdSaveBlob, 'roster'> | null, local: PmdSaveBlob): void {
        this.registerRefusalOver();
        clearLoadedFile(userId);
        if (userId === null || server === null) return;
        const since = this.rosterReadTo.get(server.roster);
        this.rosterRows.agreed({ account: userId, server: server.roster, device: local.roster, ...(since === undefined ? {} : { since }) });
    }

    /**
     * The cloud save has real progress and the local save has none
     * (`freshOverMature`): restore the cloud save, putting the new game aside
     * first, and say so. Not a question: there is nothing on this device a
     * player could mean to keep over their game, and the copy put aside is
     * one download away (Settings → Save slots) if they did.
     */
    private async restoreOverFresh(server: PmdSaveBlob, local: PmdSaveBlob, userId: number | null): Promise<SyncOutcome> {
        const kept = this.setAsideLocalSave(local, 'fresh-over-mature', true);
        await this.restoreFromServer(server, userId);
        this.notices.show(kept ? FRESH_SET_ASIDE_NOTICE : FRESH_REPLACED_NOTICE);
        return { action: 'restore-silent', done: true };
    }

    /**
     * The local save and `server` are one save apart from play time
     * (`sameSaveIgnoringPlaytime`). The local save is this account's or
     * nobody's yet (another account's, or a pending restore, was settled by
     * the owner checks above), and both copies' play really happened, so
     * the server's entries are merged into the local record
     * (`mergePlaytime`) and the result is handled as the in-sync branch
     * handles a save played since: nothing to send when the local record now
     * holds no more than the server's, a push of the union otherwise.
     * `unsent`: the local save also has what the server's leaves out
     * (`withRosterOf`), so it is pushed either way.
     */
    private async mergePlaytimeDuringResolve(
        server: PmdSaveBlob,
        userId: number | null,
        session: number,
        unsent: boolean,
    ): Promise<SyncOutcome | null> {
        const serverPlaytime = blobPlaytime(server);
        await this.save.mergeTownPlaytime(serverPlaytime);
        if (session !== this.session) return null;
        const merged = await this.localSave();
        if (!unsent && samePlaytime(blobPlaytime(merged), serverPlaytime)) {
            this.rememberSynced(server.savedAt, merged, userId);
            this.agreedWithoutPush(userId, server, merged);
            return { action: 'in-sync', done: true };
        }
        return this.pushDuringResolve(session);
    }

    /**
     * The push half of a resolution, and the 409 it can come back with.
     *
     * A 409 here means the pull is already out of date: another device
     * pushed between our GET and this PUT, or a stale tab or a slow clock got
     * past decideSyncAction on its own. (An unreachable GET never gets here:
     * it reconciles nothing and pushes nothing.) The server caught what we
     * did not, so ask rather than report a flat failure.
     */
    private async pushDuringResolve(session: number): Promise<SyncOutcome> {
        const outcome = await this.put({ session });
        const raised = this._conflict();
        if (raised) return { action: 'offer-restore', done: false, serverBlob: raised.server };
        if (outcome === 'adopted') return { action: 'restore-silent', done: true };
        return outcome === 'pushed' ? { action: 'push', done: true } : { action: 'offline', done: true };
    }

    /**
     * The save on this device is not `userId`'s (the account signed in now):
     * another account's (`owner`), the guest's (no owner, played), or a new
     * install nobody played (`fresh`). One local save per account plus a
     * separate guest save (owner 2026-12-13, doc `account-management.md` §7):
     *
     * 1. The save on the device is kept for whoever it belongs to: under its
     *    owner's id (`parkLocalSave`), or as the guest's (`keepGuestSave`).
     *    A new install is nobody's, and nothing is kept of it.
     * 2. This account's own save kept here comes back (`'unparked'`), and the
     *    caller decides against the cloud with it, as for a returning device.
     * 3. Otherwise its cloud save is restored.
     * 4. Otherwise (no save anywhere, or a cloud save with no progress) the
     *    guest's save is offered, once per guest save (`foreignSave` with
     *    `guest`); with that answered, or no guest save, a new save starts
     *    for this account (`startAccountSave`). A new install is that new
     *    save already (`'new-install'`), and is decided as one.
     *
     * Another account's save is never shown to this account or pushed for
     * it, with one exception kept from before: a save whose owner only its
     * sync stamp names (a device from before owners were recorded) is put to
     * the player as before, carry it over or start new.
     *
     * When the browser will not keep the save (storage full), nothing is
     * replaced without asking: a cloud save is put to the player as the
     * ordinary restore-or-keep choice, and the offer says no copy was kept.
     */
    private async resolveNotMine(
        pulled: ServerSave,
        owner: number | null,
        fresh: boolean,
        userId: number,
        session: number,
    ): Promise<SyncOutcome | 'unparked' | 'new-install' | null> {
        const mine = readParkedSave(userId);
        const guestHere = owner === null && !fresh;
        // The kept save this would bring back or offer is from a newer build:
        // nothing moves until the page is on it.
        if (mine && (await this.keptSaveTooNew(mine.blob, 'sync/unpark'))) return null;
        const guestCopy = mine || guestHere || readGuestOffered() || (pulled.blob && hasRealProgress(pulled.blob)) ? null : readGuestSave();
        if (guestCopy && (await this.keptSaveTooNew(guestCopy.blob, 'sync/guest-save'))) return null;
        const kept = owner !== null ? await this.parkLocalSave(owner) : guestHere ? await this.keepGuestSave() : true;
        // The keep awaited the save's reads. A session that moved meanwhile
        // is another account's, and this one's save must not be put into
        // the device under it: decide nothing (the save on the device, kept
        // or not, is still there and still whoever's it was).
        if (session !== this.session) return null;
        if (mine && kept && (await this.unpark(mine))) return 'unparked';
        if (fresh && owner === null) {
            // Nothing anybody played. With no save in the cloud either (or
            // one with no progress), the guest's save kept from an earlier
            // sign-in may be on offer; otherwise this empty install is the
            // account's new save, decided as any.
            if (!pulled.blob || !hasRealProgress(pulled.blob)) {
                const offered = this.offerGuestSave(null, true);
                if (offered) return offered;
            }
            writeSaveOwner(userId);
            return 'new-install';
        }
        // From here this account starts from the server's revision, whatever
        // happens next. (The owner's was kept with its save.)
        this.adoptRevision(pulled.revision, userId);
        const local = await this.buildSaveBlob();
        if (session !== this.session) return null;
        // A cloud save with no progress (a game started and left) is no save
        // to keep the guest's from: the guest's is offered over it.
        const guestFirst = !!pulled.blob && !hasRealProgress(pulled.blob) && this.guestOnOffer(guestHere ? local : null, kept) !== null;
        if (pulled.blob && !guestFirst) {
            // The pending marker goes down right after the keep and before
            // the import (`PendingRestore`). A browser that refuses it is as
            // full as one that refused the keep: ask, never replace.
            if (!kept || !this.beginRestore(userId)) {
                const suspendedRuns = await this.suspendedRunNotes(pulled.blob);
                if (session !== this.session) return null;
                this.raiseConflict(pulled.blob, local, suspendedRuns);
                return { action: 'offer-restore', done: false, serverBlob: pulled.blob };
            }
            await this.restoreFromServer(pulled.blob, userId);
            this.notices.show(owner === null ? GUEST_KEPT_NOTICE : OTHER_ACCOUNT_NOTICE);
            return { action: 'restore-silent', done: true };
        }
        // No save for this account, here or in the cloud (or none with progress).
        const offered = this.offerGuestSave(guestHere ? local : null, kept);
        if (offered) return offered;
        if (owner !== null && readSaveOwner() === null) {
            // A save from before owners were recorded: asked, as before.
            this._foreign.set({ local, kept, registeredLeftBehind: registeredLeftBehind(local, userId) });
            return { action: 'offer-adopt', done: false };
        }
        if (!kept) {
            // Another account's save the browser would not keep: a new save
            // here costs that account whatever it had not pushed, so it is
            // asked (and only a new save is offered), never done silently.
            this._foreign.set({ local, kept, privateSave: true });
            return { action: 'offer-adopt', done: false };
        }
        await this.startAccountSave(userId);
        return { action: 'in-sync', done: true };
    }

    /**
     * Offer the guest's save to the account signed in, which has no save
     * anywhere: `local` when the guest's save is the one on the device (and
     * `kept` says whether its copy was kept), or its kept copy otherwise.
     * Once per guest save (`GUEST_OFFERED_KEY`), except that a guest save
     * the browser could not keep is always asked about: starting new over it
     * would lose it. Null when there is nothing to offer.
     */
    private offerGuestSave(local: PmdSaveBlob | null, kept: boolean): SyncOutcome | null {
        const guest = this.guestOnOffer(local, kept);
        if (!guest) return null;
        this.guestOfferFromCopy = local === null;
        const userId = this.userId();
        const leftBehind = userId === null ? 0 : registeredLeftBehind(guest, userId);
        this._foreign.set({ local: guest, kept, guest: true, registeredLeftBehind: leftBehind });
        return { action: 'offer-adopt', done: false };
    }

    /** The guest's save `offerGuestSave` would offer, or null when there is none to offer. */
    private guestOnOffer(local: PmdSaveBlob | null, kept: boolean): PmdSaveBlob | null {
        const guest = local ?? this.keptGuestBlob();
        if (!guest || (readGuestOffered() && kept)) return null;
        return guest;
    }

    /** The guest's kept save in this slot, when it still reads as a save. */
    private keptGuestBlob(): PmdSaveBlob | null {
        const copy = readGuestSave();
        if (!copy) return null;
        const parsed = PmdSaveBlobSchema.safeParse(copy.blob);
        return parsed.success ? parsed.data : null;
    }

    /**
     * Keep the save on the device, which nobody owns, as the guest's
     * (`GUEST_SAVE_KEY`). False when it could not be kept: the browser
     * refused it, a restore is pending (the database is nobody's), or a
     * different guest game with progress is kept already, which is never
     * overwritten (one guest save is never lost to another silently). The
     * same game kept earlier (an offer withdrawn, a session that moved) is
     * replaced by the save as it is now.
     */
    private async keepGuestSave(): Promise<boolean> {
        if (readPendingRestore()) return false;
        let copy: Awaited<ReturnType<SyncService['assembleSave']>>;
        try {
            copy = await this.assembleSave();
        } catch {
            return false;
        }
        const { blob, grants } = copy;
        const before = this.keptGuestBlob();
        if (before && hasRealProgress(before) && !sameGame(before, blob)) return false;
        return writeGuestSave({ keptAt: new Date().toISOString(), blob, grants });
    }

    /**
     * A new save for `userId`, which has none here or in the cloud: the
     * local database is thrown away (whatever it held was kept first) and
     * the page reloads into an empty save that is this account's, with the
     * line said after the reload.
     */
    private async startAccountSave(userId: number): Promise<boolean> {
        const recreated = await this.db.recreate();
        if (recreated) {
            writeSaveOwner(userId);
            clearLastSynced();
            clearLoadedFile(userId);
        }
        this.reloadInto(NEW_FOR_ACCOUNT_NOTICE);
        return recreated;
    }

    /** Reload the page into the save now on the device, with `notice` said after it. */
    private reloadInto(notice: string): void {
        this.reloadingIntoRestore = true;
        if (this.pushTimer) {
            clearTimeout(this.pushTimer);
            this.pushTimer = null;
        }
        parkRevisionNotice(notice);
        this.reloadPage();
    }

    /**
     * A restore into the local database began and never finished
     * (`PendingRestore`), and `userId` is signed in now. The database is
     * nobody's: what it held before was parked (or given up by the player,
     * who was told), and what was being written is still where it came from.
     * So nothing is parked from it, ever, and the restore is done again for
     * the account signed in, from wherever that account's save is:
     *
     * - its parked copy here (it was coming back, or this is the account
     *   that was parked before the restore began): `'unparked'`, decided
     *   against by the caller as usual;
     * - its cloud save;
     * - neither: the player is told, and the only answer is a new save
     *   (`ForeignSaveOffer.interrupted`): the half-written database is never
     *   carried over to an account. `kept` says whether the save from before
     *   is still parked.
     *
     * Null, with the restore still pending, when the parked copy is from a
     * newer build (`keptSaveTooNew`) or the session moved.
     */
    private async resumeRestore(
        pulled: ServerSave,
        pending: PendingRestore,
        userId: number,
        session: number,
    ): Promise<SyncOutcome | 'unparked' | null> {
        const mine = readParkedSave(userId);
        if (mine && (await this.keptSaveTooNew(mine.blob, 'sync/unpark'))) return null;
        if (mine && (await this.unpark(mine))) return 'unparked';
        this.adoptRevision(pulled.revision, userId);
        const previous = pending.from !== null && pending.from !== userId ? readParkedSave(pending.from) : null;
        if (pulled.blob) {
            await this.restoreFromServer(pulled.blob, userId);
            if (previous) this.notices.show(OTHER_ACCOUNT_NOTICE);
            return { action: 'restore-silent', done: true };
        }
        const local = await this.buildSaveBlob();
        if (session !== this.session) return null;
        this._foreign.set({ local, kept: previous !== null, interrupted: true });
        return { action: 'offer-adopt', done: false };
    }

    /**
     * Put the local save aside under `owner`. False when it could not be kept.
     *
     * Never over a copy already parked for `owner` unless the local database
     * is known to be `owner`'s (the owner key says so, and no restore is
     * pending): one read off a sync stamp, or a database a restore was
     * interrupted in, may be another account's data, and the parked copy may
     * be the only real save `owner` has left on this device.
     */
    private async parkLocalSave(owner: number): Promise<boolean> {
        if (readParkedSave(owner) && (readSaveOwner() !== owner || readPendingRestore())) return false;
        let copy: Awaited<ReturnType<SyncService['assembleSave']>>;
        try {
            copy = await this.assembleSave();
        } catch {
            return false;
        }
        return writeParkedSave({
            userId: owner,
            parkedAt: new Date().toISOString(),
            ...copy,
            stamp: stampForUser(readLastSynced(), owner),
            revision: readAdoptedRevision(owner),
        });
    }

    /**
     * Bring `parked` back as the local save, with the sync stamp and revision
     * it had, so the reconcile that follows recognises it. False (and the
     * parked copy kept) when it no longer reads as a save, or the browser
     * will not take the pending marker.
     *
     * The order is the point (review of #1392): the marker before the
     * import, the owner after it (which clears the marker in the same
     * write), and the parked copy removed last. A reload anywhere in between
     * finds the restore pending with the parked copy still there to redo it
     * from (`resumeRestore`).
     */
    private async unpark(parked: ParkedSave): Promise<boolean> {
        const parsed = PmdSaveBlobSchema.safeParse(parked.blob);
        if (!parsed.success) {
            this.crashReports.reportRejection('sync/unpark')(new CloudSaveUnreadableError(parsed.error, 'parked save'));
            return false;
        }
        if (await this.keptSaveTooNew(parked.blob, 'sync/unpark')) return false;
        const misfit = saveMisfit(parsed.data);
        if (misfit) {
            this.crashReports.reportRejection('sync/unpark')(misfit);
            return false;
        }
        const sos = await this.localSosRuns();
        if (!this.beginRestore(parked.userId)) return false;
        this.imports++;
        await this.save.importBlob(parsed.data, { grants: parked.grants ?? [] });
        this.notices.tellLostSosRuns(sos.map(run => run.dungeonId));
        // The lineage stamp it was parked with, when it is this slot's.
        this.adoptStampOf(parsed.data);
        if (parked.stamp) writeLastSynced(parked.stamp);
        if (parked.revision !== null) this.adoptRevision(parked.revision, parked.userId);
        writeSaveOwner(parked.userId);
        removeParkedSave(parked.userId);
        this.notices.show(UNPARKED_NOTICE);
        return true;
    }

    /**
     * The offer's "carry it over" branch: the save becomes this account's,
     * and is pushed as its first cloud save.
     *
     * - The guest's save ("Move it into this account") MOVES: it becomes the
     *   account's and its guest copy goes, so signing out later starts a new
     *   guest game rather than bring back a second copy of it. When the device
     *   holds another save (the guest's was kept from an earlier sign-in), the
     *   guest's is brought in first, and a page past the title reloads into it.
     * - A save from before owners were recorded is carried over as before (a
     *   copy stays kept for the account it came from, when one could be).
     *
     * A half-written save (`interrupted`) and another account's private save
     * (`privateSave`) are never carried over: the offer stays open, and the
     * only answer is `startNewSave`.
     */
    async adoptForeignSave(): Promise<boolean> {
        const offer = this._foreign();
        if (!offer || offer.interrupted || offer.privateSave) return false;
        this._foreign.set(null);
        try {
            const userId = this.userId();
            if (userId === null) return false;
            if (offer.guest) {
                if (this.guestOfferFromCopy) {
                    const copy = readGuestSave();
                    const importsBefore = this.imports;
                    const noticeBefore = this.notices.notice();
                    if (!copy || !(await this.bringBackGuest(copy, userId))) return false;
                    this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
                } else {
                    this.claimOwnership();
                }
                removeGuestSave();
                // The guest save it was about is the account's now.
                clearGuestOffered();
                this.heldOwner = readSaveOwner();
                if (this.reloadingIntoRestore) return true;
            } else {
                this.claimOwnership();
            }
            return await this.putSnapshot();
        } finally {
            this.lease.release();
        }
    }

    /**
     * The offer's "start a new save" branch: the local database is thrown
     * away (whatever it held was kept first, when it could be) and the page
     * reloads into a new save that is this account's. For the guest's save,
     * that answer is recorded (`GUEST_OFFERED_KEY`): the guest's save stays
     * kept, and is not offered again.
     */
    async startNewSave(): Promise<boolean> {
        const offer = this._foreign();
        if (!offer) return false;
        this._foreign.set(null);
        try {
            const userId = this.userId();
            if (userId === null) return false;
            if (offer.guest) writeGuestOffered();
            return await this.startAccountSave(userId);
        } finally {
            this.lease.release();
        }
    }

    /**
     * A sign-out on purpose (`PmdAuthService.signedOut$`, here or in another
     * tab, or found at boot): the account's save is kept on this device under
     * its id, and the guest's comes back, or a new guest game starts when
     * there is none (doc `account-management.md` §7, option B). A page past
     * the title reloads into it, with the line said after.
     *
     * Only on purpose: an expired session or an unreachable server leaves the
     * account's save on screen with its cloud save paused. One pass at a
     * time, under the push gate and the reconcile lease, so two tabs hearing
     * the same sign-out move the save once: the second finds the guest's
     * already there, and reloads into it (`followElsewhere`).
     */
    private leaveAccountSave(): Promise<void> {
        if (this.leavePass) return this.leavePass;
        const pass: Promise<void> = (this.leavePass = this.hold(this.runLeaveAccountSave()).finally(() => {
            if (this.leavePass === pass) this.leavePass = null;
        }));
        return pass;
    }

    private async runLeaveAccountSave(): Promise<void> {
        await this.auth.sessionReady;
        await this.auth.whenSettled();
        if (!this.auth.signedOutOnPurpose()) return;
        // The save on disk is a dev slot's or a previewed map's: the real one
        // is parked until it ends, and moves then.
        if (this.storyDev.active()) {
            this.storyDev.whenInactive(() => void this.leaveAccountSave());
            return;
        }
        if (this.mapPreview.active()) {
            this.mapPreview.whenInactive(() => void this.leaveAccountSave());
            return;
        }
        // A question about the account's saves no longer has anyone to answer it.
        if (this.offerOpen()) {
            this._conflict.set(null);
            this._foreign.set(null);
            this.lease.release();
        }
        if (!this.lease.acquire()) {
            await this.lease.waitForRelease();
            this.lease.acquire();
        }
        try {
            // Signed in again while this waited: that session decides the save.
            if (!this.auth.signedOutOnPurpose()) return;
            await this.moveToGuestSave();
        } finally {
            this.lease.release();
        }
    }

    /** `leaveAccountSave`'s work, under the lease. */
    private async moveToGuestSave(): Promise<void> {
        const pending = readPendingRestore();
        const owner = pending ? null : this.localOwner();
        // The guest's save already (another tab moved it, or nobody signed in here).
        if (!pending && owner === null) return;
        const guest = readGuestSave();
        // From a newer build: the account's save stays until the page is on
        // it, and the next boot finishes the move (`finishSignOutAtBoot`).
        if (guest && (await this.keptSaveTooNew(guest.blob, 'sync/guest-save'))) return;
        // A restore cut short holds nobody's save, and nothing of it is kept:
        // what it was restoring from is still where it came from.
        if (!pending && owner !== null && !(await this.parkLocalSave(owner))) {
            this.notices.show(SIGNED_OUT_NOT_MOVED_NOTICE);
            return;
        }
        const importsBefore = this.imports;
        const noticeBefore = this.notices.notice();
        if (guest && (await this.bringBackGuest(guest, null))) {
            removeGuestSave();
            this.heldOwner = null;
            this.notices.show(SIGNED_OUT_GUEST_NOTICE);
            this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
            return;
        }
        await this.startGuestGame();
    }

    /**
     * Import the guest's kept save into the local database as `userId`'s
     * (null: as the guest's again, nobody's). Marked pending before the
     * import and settled after it, as `unpark` does, so a tab that dies in
     * between leaves a restore the next pass finishes, with the copy still
     * kept. The copy is the caller's to remove. False (nothing changed) when
     * it no longer reads as a save, or the browser will not take the marker.
     */
    private async bringBackGuest(guest: GuestSave, userId: number | null): Promise<boolean> {
        const parsed = PmdSaveBlobSchema.safeParse(guest.blob);
        if (!parsed.success) {
            this.crashReports.reportRejection('sync/guest-save')(new CloudSaveUnreadableError(parsed.error, 'guest save'));
            return false;
        }
        if (await this.keptSaveTooNew(guest.blob, 'sync/guest-save')) return false;
        const misfit = saveMisfit(parsed.data);
        if (misfit) {
            this.crashReports.reportRejection('sync/guest-save')(misfit);
            return false;
        }
        if (!this.beginRestore(userId)) return false;
        this.imports++;
        await this.save.importBlob(parsed.data, { grants: guest.grants ?? [] });
        this.adoptStampOf(parsed.data);
        // No cloud copy was ever this save's: the stamp left is another save's.
        clearLastSynced();
        if (userId === null) clearSaveOwner();
        else writeSaveOwner(userId);
        return true;
    }

    /**
     * A new guest game, there being no guest save to bring back: the local
     * database is thrown away (the account's save was kept first) and the
     * page reloads into an empty save nobody owns.
     */
    private async startGuestGame(): Promise<boolean> {
        const recreated = await this.db.recreate();
        if (recreated) {
            clearSaveOwner();
            clearLastSynced();
            clearGuestOffered();
            this.heldOwner = null;
        }
        this.reloadInto(SIGNED_OUT_NEW_NOTICE);
        return recreated;
    }

    /**
     * Another tab signed in to another account or signed out
     * (`PmdAuthService.accountChangedElsewhere$`), and this page has caught
     * up. When the save under it changed hands meanwhile (this page's pass
     * moved it, or another tab's did and this page's found nothing left to
     * do), a page past the title reloads into it, as the tab where it
     * happened does: its scenes are still playing what they read before, and
     * their writes would land on the other save. A page that already
     * reloads, or is at the title, does nothing.
     */
    private async followElsewhere(): Promise<void> {
        const held = this.heldOwner;
        await this.settled();
        if (this.reloadingIntoRestore || this.slotResetHere || !this.playingPastFrontDoor()) return;
        if (readPendingRestore() === null && this.localOwner() === held) return;
        this.reloadInto(CHANGED_ELSEWHERE_RELOAD_NOTICE);
    }

    /**
     * The prompt's "use the cloud save" branch. When this device's save cannot
     * be read to be put aside, nothing is replaced and the question stays up.
     */
    async keepServerSave(): Promise<void> {
        const pending = this._conflict();
        if (!pending) return;
        const importsBefore = this.imports;
        const noticeBefore = this.notices.notice();
        try {
            // The device save is put aside again as it is NOW (the player may
            // have played on while the question was up). If the browser
            // refuses, the copy put aside when the question was raised stays.
            // A new game (`freshOverProgress`) is put aside as the reconcile
            // puts one, never over a copy put aside that has progress.
            await (pending.freshOverProgress
                ? this.setAsideCurrentSave('fresh-over-mature', true)
                : this.setAsideCurrentSave('chose-cloud'));
        } catch (error) {
            // Still a question, so the lease stays with it.
            this.crashReports.reportRejection('sync/set-aside')(error);
            return;
        }
        try {
            const told = (pending.suspendedRuns ?? []).filter(note => note.sos).map(note => note.dungeonId);
            await this.restoreFromServer(pending.server, this.userId(), told);
            // The account's own cloud save is what this device holds now.
            this.claimOwnership();
            // At the revision the refusal that raised the question named.
            if (pending.serverRevision !== undefined) this.adoptRevision(pending.serverRevision, this.userId());
            // Cleared only after the import lands: a push racing in between
            // would be pushing a half-replaced save.
            this._conflict.set(null);
            // Asked in the middle of the game: its scenes still play the
            // save this replaced.
            this.reloadIfRestoredInPlay(importsBefore, noticeBefore);
        } finally {
            // Answered — another tab may now reconcile against the save this
            // one just accepted.
            this.lease.release();
        }
    }

    /**
     * The prompt's "keep this device's save" branch — a deliberate fork.
     *
     * It re-reads the local save rather than pushing the blob captured when
     * the offer was raised: the player may have kept playing while the
     * prompt was up, and "keep this device's save" means the one they have,
     * not a snapshot of it from a minute ago.
     */
    async keepLocalSave(): Promise<boolean> {
        const pending = this._conflict();
        if (!pending) return false;
        // api-time refuses a new game over a save with progress whatever the
        // fork says (409 `save.freshOverProgress`), so there is nothing to
        // push: the question stays up. Starting over on purpose is Settings
        // → Save slots → Reset this save (`resetSlot`), which it allows.
        if (pending.freshOverProgress) return false;
        this._conflict.set(null);
        try {
            // The player chose this save for the account signed in: it is
            // that account's from here, whoever it belonged to before.
            this.claimOwnership();
            // …and the run the account suspended comes with it (#6247): its
            // bag left the cloud copy this fork replaces.
            await this.adoptServerRun(this.userId());
            // The cloud copy being forked away from is this account's, and
            // its play time was really played (#5150): the fork carries its
            // entries rather than drop them. Best-effort — a failed merge
            // must not cost the player the save they chose.
            const serverPlaytime = blobPlaytime(pending.server);
            if (Object.keys(serverPlaytime.devices).length > 0) {
                await this.save
                    .mergeTownPlaytime(serverPlaytime)
                    .catch(this.crashReports.reportRejection('sync/keep-local-playtime'));
            }
            // The fork's own `savedAt` is what the server will hold from here,
            // and `putSnapshot` records it — so the next boot recognises this
            // device's save instead of offering the same fork again.
            return await this.putSnapshot({ fork: true });
        } finally {
            this.lease.release();
        }
    }

    /**
     * The save-database recovery screen's restore: throw the local database
     * away, open a fresh one and import `blob` into it — fetched by the
     * caller FIRST (`pullSnapshot`), so nothing is deleted on the strength of
     * a cloud save that is not there. Holds the push gate throughout.
     *
     * Resolves true once the snapshot is in; the caller reloads the page, so
     * every service starts again from the restored save rather than from
     * whatever it read out of the empty database in between.
     *
     * Marked pending BEFORE the database goes, not only before the import: a
     * browser that cannot open one of the save's files (`save-unreadable.ts`)
     * deletes the others and fails on that one. What is left, a roster with
     * no profile, say, reads as a played save once the file opens again, and
     * the next reconcile pushed it over the cloud save being restored.
     * Pending, it is nobody's, and that reconcile restores instead.
     */
    async restoreIntoRecreatedDatabase(blob: PmdSaveBlob): Promise<boolean> {
        return this.hold(
            (async () => {
                this.refuseMisfit(blob);
                const userId = this.userId();
                if (userId !== null) this.beginRestore(userId);
                if (!(await this.db.recreate())) return false;
                await this.restoreFromServer(blob);
                return true;
            })(),
        );
    }

    /**
     * Replace the local save with `userId`'s cloud save, and make it that
     * account's. `userId` is the account the blob was PULLED for, passed
     * by the reconcile that pulled it: who is signed in when the import
     * ends may be someone else (another tab's sign-in), and stamping them
     * would push this save as theirs (review of #1399). The default is for
     * a caller with no pull of its own in flight (an answered prompt, the
     * recovery screen), whose blob is the signed-in account's.
     *
     * The restore is marked pending before the import and the owner written
     * after it (`PendingRestore`), here rather than when the reconcile ends:
     * a pass that dies or moves sessions in between must not leave the old
     * owner's name on the new owner's data. The marker is best-effort here;
     * a caller replacing ANOTHER account's save checks it first
     * (`resolveForeign`).
     *
     * Known recipes are the one thing a restore merges rather than replaces
     * (doc 53 §5), and only when the local save is already `userId`'s with no
     * restore pending: a recipe learned on this device and not yet pushed
     * survives another device's newer snapshot. Another account's save, or
     * a guest's, is replaced whole. When the merge kept a recipe the cloud
     * did not have, a checkpoint push is queued so the cloud gets the union.
     *
     * Play time (#5150) is merged under the same condition (`mergePlaytime`,
     * per device the larger count), so an older snapshot never lowers what
     * this device counted; a merge that raised the restored record queues a
     * push the same way. So do move links and switched-off IQ skills the
     * snapshot left out and this device had (`withRosterLocal`).
     *
     * A run that sent an SOS ends here, bag and all. Most restores ask
     * nothing, so the banner says which ended (`lostSosRuns`), except those
     * the prompt already named (`told`, dungeon ids).
     *
     * `inRows` is the roster the server holds, when that is not `blob`'s own
     * (`adoptAdjusted`); null when it is not known, and the next PUT then
     * carries the roster and settles it.
     */
    async restoreFromServer(
        blob: PmdSaveBlob,
        userId: number | null = this.userId(),
        told: readonly string[] = [],
        inRows: WireRoster | null = blob.roster,
    ): Promise<void> {
        const misfit = saveMisfit(blob);
        if (misfit) {
            this.cloudSaveUnreadable(misfit);
            throw misfit;
        }
        const sameAccount = this.keepsLocalOnRestore(userId);
        // A restore of this account's save over itself that was cut short left its ledger here
        const ownGrants = sameAccount || (userId !== null && readPendingRestore()?.from === userId);
        const sos = await this.localSosRuns();
        if (userId !== null) this.beginRestore(userId);
        this.imports++;
        const kept = await this.save.importBlob(blob, {
            keepKnownRecipes: sameAccount,
            keepPlaytime: sameAccount,
            // A restore of this account's own save merges this device's parked
            // runs with the cloud copy's (`mergeSuspendedRuns`): a run the
            // server was never told about stays, with its bag, and the cloud
            // copy's word wins for one it was (`suspended-runs.ts`; Discord
            // report 2026-12-09). Any other restore brings the cloud copy's.
            keepSuspendedRuns: sameAccount,
            acceptedRuns: sameAccount ? acceptedRunKeys(stampForUser(readLastSynced(), userId)) : new Set(),
            // What the cloud copy leaves out of the roster: the quiz nature, and
            // the move links and IQ switches of an entry saved without them.
            ...(sameAccount ? { rosterLocal: 'device' as const } : {}),
            // What this device still owes the player, but for what the cloud copy counts itself.
            ...(ownGrants ? { grants: 'device' as const } : {}),
        });
        this.notices.tellLostSosRuns(sos.map(run => run.dungeonId).filter(id => !told.includes(id)));
        // The server's stamp, which `withAnswerStamp` put in the blob.
        this.adoptStampOf(blob);
        if (userId !== null) writeSaveOwner(userId);
        // Stamp AFTER the import, and stamp the save as it now reads locally
        // rather than the blob as it arrived: `importBlob` normalises a few
        // fields on the way in (a missing `heldItem` becomes null, `progress`
        // gains its id), so hashing the incoming blob would make the very
        // next boot see a local save that "differs" and spend a PUT saying
        // nothing. `savedAt` is still the server's — it is the server's
        // snapshot we are recognising.
        // The runs it names as the server's are the cloud copy's, not the
        // merged save's: a device run kept beside them is still unsent.
        this.rememberSynced(blob.savedAt, await this.localBlobOr(blob), userId, blob);
        // The stamp just written describes the merged save, so nothing else
        // would see it differs from the cloud's until the next change.
        if (kept.recipesKept > 0 || kept.playtimeRaised || kept.runsKept > 0 || kept.rosterFilled) this.markDirty();
        // The account's suspended run comes with its save (#6247), when this
        // device has none of its own of that activity.
        await this.adoptServerRun(userId);
        this.agreedWithoutPush(userId, inRows && { roster: inRows }, blob);
    }

    /**
     * Throws when this build cannot hold `blob` (`saveMisfit`), before the
     * restore is marked pending: a refused save changed nothing, and a marker
     * left behind would call the good local save half-written and nobody's.
     * One from a newer build never gets this far (`tooNewHere`).
     */
    private refuseMisfit(blob: PmdSaveBlob): void {
        const misfit = saveMisfit(blob);
        if (misfit) throw misfit;
    }

    /**
     * Replace the local save with one the player loaded from a file
     * (Settings → Save slots → Load save file, ticket 5418). The caller
     * reloads the page after it.
     *
     * Signed in, it is marked pending before the import and made the
     * account's after, as a cloud restore is (`restoreFromServer`): a load cut
     * short is nobody's, never pushed, and the next reconcile restores the
     * account's own save rather than send half a file. A guest's is simply
     * imported. Nothing is merged: the file IS the save from now on.
     *
     * The sync stamp is left as it is, so the reconcile after the reload sees
     * a local save played since the cloud's and pushes it; if the cloud moved
     * on meanwhile (another device), the player is asked, as for any fork.
     * That push carries `fork=true`, since loading the file was the player's
     * choice of this save; `noteLoadedFile` remembers it across the reload.
     */
    async importSaveFile(blob: PmdSaveBlob): Promise<void> {
        this.refuseMisfit(blob);
        const userId = this.userId();
        if (userId !== null) this.beginRestore(userId);
        await this.save.importBlob(blob);
        // The file's own stamp, signed file or not; the game never checks it.
        this.adoptStampOf(blob);
        if (userId === null) return;
        // Before the owner write, which is what lets a push out.
        noteLoadedFile(userId);
        writeSaveOwner(userId);
    }

    /**
     * The roster ids the account's save in `slot` holds on the server, for a
     * slot this page is not playing (Settings → Load save file). Only asks:
     * nothing here is weighed, adopted or remembered. Null for a guest, for
     * no answer, for one about another account or slot, and for a slot the
     * server has no save of.
     */
    async storedRosterIds(slot: WorldTicketRequest['slot']): Promise<ReadonlySet<string> | null> {
        const stored = await this.askStoredRosterIds(slot);
        return stored === 'none' ? null : stored;
    }

    /** `storedRosterIds`, telling a slot the server has no save of (`none`) from no answer (null). */
    private async askStoredRosterIds(slot: WorldTicketRequest['slot']): Promise<ReadonlySet<string> | 'none' | null> {
        const account = this.userId();
        if (!this.auth.isSignedIn() || this._authPaused() || account === null) return null;
        const res = await pmdRoute(
            pmdSave.pmdGetSave,
            { query: { slot: String(slot) as '1' | '2' } },
            { http: this.http, schema: SAVE_ANSWER, timeoutMs: SAVE_SYNC.otherSlotTimeoutMs, session: this.auth },
        );
        if (!res.ok || isOtherAccount(res.data, account) || account !== this.userId()) return null;
        // An api-time from before slots says no slot, and its save is slot 1's.
        const answered = SaveResponseSchema.pick({ slot: true, blob: true }).safeParse(res.data);
        if (!answered.success || (answered.data.slot ?? DEFAULT_SAVE_SLOT) !== slot) return null;
        if (!answered.data.blob) return 'none';
        return new Set(answered.data.blob.roster.map(entry => entry.id));
    }

    /**
     * Settings → Download save, signed (parent #5690): the slot in use as the
     * `pmd-online-save` file api-time signs (`POST /pmd/save/export`), as the
     * text to write, or null when there is none to be had, and the caller
     * writes the unsigned file from this device's own copy, as it always has.
     *
     * Only when the server's copy IS this device's save: signed in, a save
     * this account may push (`mayPushAs`), and nothing played since the last
     * sync. Anything played since is pushed first (`pushSnapshot`, bounded by
     * `SAVE_SYNC.exportTimeoutMs` so the pressed button never waits on a slow
     * push), and the file is used only when the save it signed has the
     * `savedAt` this device last synced: one another device pushed meanwhile
     * is not this device's save. Null for every refusal (404 no save, 409
     * another account, 503 no signing key, a throttle), for no answer, and
     * for an answer that does not read as a signed file.
     *
     * The file is written as the server sent it, never re-serialized through
     * the schema, which would drop any key this build does not know and so
     * break the signature over the save. Its `export` stamp becomes this
     * slot's (`keepAnswerStamp`), as any save answer's does.
     */
    async exportSignedSave(): Promise<SignedSaveExport | null> {
        if (!this.auth.isSignedIn() || this._authPaused()) return null;
        if (this.db.recreated() || this.slotResetHere || this.storyDev.active() || this.mapPreview.active()) return null;
        const account = this.userId();
        if (account === null || !this.mayPushAs(account)) return null;
        const session = this.session;
        try {
            if (!this.syncedAs(await this.localSave(), account)) {
                await withinMs(this.pushSnapshot(), SAVE_SYNC.exportTimeoutMs);
                if (!this.syncedAs(await this.localSave(), account)) return null;
            }
            const synced = stampForUser(readLastSynced(), account);
            // Another slot is on the server only once an api-time that keeps slots said so.
            if (!synced || (this.slot !== DEFAULT_SAVE_SLOT && !this.serverKeepsSlots)) return null;
            const res = await pmdRoute(
                pmdSave.pmdExportSave,
                { body: { slot: this.slot, expectedAccountId: account } },
                { http: this.http, schema: SAVE_ANSWER, timeoutMs: SAVE_SYNC.exportTimeoutMs, session: this.auth },
            );
            if (!res.ok) {
                if (res.refusal === 'signed-out') this.pauseForAuth(session);
                else if (res.status === 409 && isAccountMismatch(res.body)) this.sessionNotOurs();
                return null;
            }
            if (session !== this.session || this.userId() !== account) return null;
            const file = PmdSignedSaveFileSchema.safeParse(res.data);
            if (!file.success) return null;
            const { signed, save } = file.data;
            if (signed.accountId !== account || signed.slot !== this.slot || save.savedAt !== synced.savedAt) return null;
            this.keepAnswerStamp({ verifiedBase: save.verifiedBase }, account);
            return { text: JSON.stringify(res.data), teamName: file.data.teamName };
        } catch {
            return null;
        }
    }

    /** Is `local` the save this device last synced as `account` (its content hash)? */
    private syncedAs(local: PmdSaveBlob, account: number): boolean {
        const stamp = stampForUser(readLastSynced(), account);
        const hash = saveContentHash(local);
        return !!stamp?.contentHash && hash !== null && stamp.contentHash === hash;
    }

    /** The local save as a blob, or `fallback` if it cannot be assembled. */
    private async localBlobOr(fallback: PmdSaveBlob): Promise<PmdSaveBlob> {
        try {
            return await this.localSave();
        } catch {
            return fallback;
        }
    }

    // ─── "have we already agreed with this cloud save?" (doc 09 §2) ───

    /** The local stamp, when it speaks for the account now signed in. */
    private acceptedStamp(): LastSyncedStamp | null {
        return stampForUser(readLastSynced(), this.auth.user?.()?.id ?? null);
    }

    /**
     * `userId`: the account whose snapshot it is; by default the one signed in.
     * `stored`: the save the server holds, whose parked runs the stamp names
     * as the ones it was told about (`LastSyncedStamp.suspendedRuns`); by
     * default `content`, which is that save everywhere but a merging restore.
     */
    private rememberSynced(
        savedAt: string,
        content: PmdSaveBlob,
        userId: number | null = this.userId(),
        stored: PmdSaveBlob = content,
    ): void {
        const stamp = this.stampOf(savedAt, content, userId, stored);
        this.syncedProgress = stamp.progressHash ?? null;
        writeLastSynced(stamp);
    }

    /** The stamp `rememberSynced` records, unrecorded. */
    private stampOf(
        savedAt: string,
        content: PmdSaveBlob,
        userId: number | null,
        stored: PmdSaveBlob = content,
    ): LastSyncedStamp {
        const runs = blobSuspendedRunKeys(stored);
        return {
            savedAt,
            contentHash: saveContentHash(content),
            progressHash: progressHash(content),
            ...(runs.length > 0 ? { suspendedRuns: runs } : {}),
            userId,
        };
    }

    /**
     * Has this device played since the snapshot it last synced?
     *
     * The stamp's content hash is the primary answer — it describes the LOCAL
     * save at that moment, so it compares like with like. Falling back to the
     * server blob covers a stamp written before there was a hash to write
     * (or by a build that could not compute one): identical content is still
     * nothing to send.
     */
    private unchangedSinceSync(
        local: PmdSaveBlob,
        stamp: LastSyncedStamp | null,
        server: PmdSaveBlob,
    ): boolean {
        const hash = saveContentHash(local);
        if (stamp?.contentHash && hash && stamp.contentHash === hash) return true;
        return sameSaveContent(local, server);
    }

    /**
     * Daily-board completion (doc 05 §2): the server's idempotent record,
     * and the vault Post credit it mints on a first completion (doc 24
     * §2.3). The board AWAITS this before paying, and acts on the answer
     * (`BoardCompletionOutcome`): api-time refuses a board outside today's
     * and yesterday's game day with 400, and a job it refuses must not pay
     * locally either. Only that 400 is `window-closed`; any other is
     * `unsent`. Never rejects; signed out or offline is `unsent`, and an
     * offline claim stays local-only.
     */
    async completeBoardMission(boardDate: string, missionId: string): Promise<BoardCompletionOutcome> {
        if (!this.auth.isSignedIn() || !boardDate) return { kind: 'unsent' };
        const res = await pmdRoute(
            pmdDaily.pmdCompleteBoardMission,
            { body: { boardDate, missionId } },
            { http: this.http, timeoutMs: BOARD.completeTimeoutMs, session: this.auth },
        );
        // No answer at all (offline, timed out): an offline claim.
        if (res.status === null) return { kind: 'unsent' };
        // The body is read for a refusal too: only the 400 whose message is the
        // out-of-window refusal abandons the job (`board-completion.ts`). A 2xx
        // whose body could not be read is still a recorded completion, with
        // no credit presented.
        return boardCompletionOutcome(res.status, res.ok ? res.data : res.body);
    }
}

/** How a PUT is sent: a fork (`keepLocalSave`; a loaded file's is `putOnce`'s own to add), and for which account session. */
interface PutOptions {
    readonly fork?: boolean;
    readonly session?: number;
    /** With the roster, for the server to make its rows from (`putWhole`). */
    readonly whole?: boolean;
    /** With the roster beside rows that are up to date, so the stored save lists it as this device does (`worldTicketSave`). */
    readonly listRoster?: boolean;
}

/** A refused PUT that left the roster out: the Pokémon are backed up all the same. */
const TEAM_KEPT: TransferNotice = { key: SAVE_TOO_LARGE_TEAM_KEPT_NOTICE };

/** `PmdSaveBlobSchema` with no cap on how many Pokémon (`SyncService.localSave`). */
const ROSTER_IN_ROWS_SCHEMA = PmdSaveBlobSchema.extend({ roster: PmdRosterEntrySchema.array() });

/**
 * One slot's save: a server blob never carries the parked slots back to a
 * client (api-time serves one slot's view), and this makes sure of it, so a
 * restore or a content comparison only ever sees the save it is about.
 */
/** `work`, or nothing once `ms` have passed (it goes on behind). Never rejects. */
async function withinMs(work: Promise<unknown>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([work.catch(() => undefined), new Promise<void>(resolve => (timer = setTimeout(resolve, ms)))]);
    } finally {
        clearTimeout(timer);
    }
}

function oneSlot(blob: PmdSaveBlob): PmdSaveBlob {
    return withoutParkedSlots(blob) as PmdSaveBlob;
}

/** How often one pull starts over (`SyncService.pullOnce`). */
const ROSTER_PULL_TRIES = 3;

/** What a save answer says about the server's roster rows, if it keeps any. */
function rosterRowsOf(body: unknown): SaveRosterRows | undefined {
    const parsed = SaveResponseSchema.pick({ rosterRows: true }).safeParse(body);
    return parsed.success ? parsed.data.rosterRows : undefined;
}

/** A `GET /pmd/save` answer worth reading: a JSON object. Its fields are checked where they are read. */
const SAVE_ANSWER = parsedBy(body => (isRecord(body) ? body : null));

/**
 * A PUT that is worth sending again later: no answer at all (offline, a
 * timeout), a timeout or rate limit said by the server, or its own 5xx.
 */
function isUnanswered(status: number | null): boolean {
    return status === null || status === 408 || status === 429 || status >= 500;
}

/** A 2xx: the server did what was asked, whatever its body says. */
function isSuccessStatus(status: number | null): boolean {
    return status !== null && status >= 200 && status < 300;
}

/**
 * The `savedAt` api-time reports back for an accepted PUT, when it reports
 * one. Null for every other answer — an older build, a proxy's HTML, a body
 * already consumed — and the caller then trusts the stamp it sent, which is
 * the value the server stores.
 */
function echoedSavedAt(body: unknown): string | null {
    const savedAt = (body as { savedAt?: unknown } | null)?.savedAt;
    return typeof savedAt === 'string' ? savedAt : null;
}

/** The save as stored, which a PUT's answer carries only when that is not the save it was sent. */
function echoedBlob(body: unknown): Record<string, unknown> | null {
    const blob = isRecord(body) ? body['blob'] : null;
    return isRecord(blob) ? blob : null;
}

/** `echoedBlob`'s roster, or null when there is none this build can read. */
function echoedRoster(body: unknown): PmdSaveBlob['roster'] | null {
    const parsed = PmdSaveBlobSchema.shape.roster.safeParse(echoedBlob(body)?.['roster']);
    return parsed.success ? parsed.data : null;
}

/**
 * What a PUT that landed stored, as a world ticket names it: the hash of the
 * answer's `blob` when the server stored something else than it was sent (it
 * left out a Pokémon another save slot, another account or another game
 * holds), and of the blob sent otherwise, which api-time stores verbatim (the
 * revision handshake's `basedOnRevision` and `expectedAccountId` ride beside
 * it, never in it). Null
 * for a push the server stored clamped (`adjusted`): its copy is not this
 * device's save until the client adopts it, and a ticket must not vouch for a
 * save the player does not hold. Null as well where the page cannot hash (no
 * `crypto.subtle` outside a secure context).
 */
async function storedSaveOf(
    sent: PmdSaveBlob,
    body: unknown,
    userId: number,
    slot: WorldTicketRequest['slot'],
    revision: number,
): Promise<(WorldTicketRequest & { readonly userId: number }) | null> {
    if (isRecord(body) && body['adjusted'] !== undefined) return null;
    try {
        return { userId, slot, revision, blobHash: await saveBlobHash(echoedBlob(body) ?? sent) };
    } catch {
        return null;
    }
}

/**
 * What a PUT that left the roster out stored, as a world ticket names it: the
 * hash the server signed the save under (`SaveResponse.verifiedBase`, whose
 * `blobHash` is `saveBlobHash` of the slot as stored, its roster from the
 * rows). Not hashed here: the rows' order is the server's, and the hash minds
 * it. Null for an answer with no stamp of this very push, and for one stored
 * clamped, as `storedSaveOf`.
 */
function namedByAnswer(
    sent: PmdSaveBlob,
    body: unknown,
    userId: number,
    slot: WorldTicketRequest['slot'],
): (WorldTicketRequest & { readonly userId: number }) | null {
    if (!isRecord(body) || body['adjusted'] !== undefined) return null;
    const stamp = stampFromAnswer(body['verifiedBase'], userId, slot);
    const revision = responseRevision(body);
    if (stamp?.savedAt !== sent.savedAt || stamp.revision !== revision) return null;
    return { userId, slot, revision, blobHash: stamp.blobHash };
}

/**
 * Are `a` and `b` the same game, at two moments? A game is named by when
 * its personality quiz was taken (`profile.quizCompletedAt`), which nothing
 * after it changes. Two saves without one are never the same game.
 */
function sameGame(a: PmdSaveBlob, b: PmdSaveBlob): boolean {
    const first = a.profile.quizCompletedAt;
    return typeof first === 'string' && first !== '' && first === b.profile.quizCompletedAt;
}
