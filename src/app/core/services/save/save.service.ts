import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { accessorySettingsKey } from '../../../shared/config/accessories.config';
import { TOWN_LOOK_SETTING, townLookIdOf, type TownLook } from './town-look';
import { favoriteDungeonsOf, withFavoriteDungeon } from './favorite-dungeons';
import { favoriteItemsOf, keepsFavorites, withFavoriteItem, withKeepFavorites } from './favorite-items';
import { QUICK_SLOTS_SETTING, parseQuickSlots } from '../../../shared/lib/quick-slots/quick-slots';
import { planBagRefill, type BagRefill } from '../../../shared/lib/quick-slots/bag-refill';
import { FREED_RECORDS_PRUNED_FLAG, dropOrphanRecords, orphanRecordKeys, withoutFreedRecords } from './freed-pokemon-records';
import { Injectable, inject, isDevMode } from '@angular/core';
import type { AcquisitionSlotGrant, ArrivedAs, Mission, PmdMissionClaim, PmdSaveBlob, Withdrawal } from '@singularity/pmd-contracts';
import { gameDayKey, hashString, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { MangoQuerySelector, MangoQuerySortPart } from 'rxdb';
import { defer, filter, from, map, switchMap, type Observable } from 'rxjs';
import { tutorialSkipCompletedFlag, tutorialSkipInstanceFlag, tutorialSkipGrantId, tutorialSkipGrantOwner, type TutorialSkipSettlement, DatabaseService } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import type {
    CollapseTaken,
    PmdFurnitureTransferDirection,
    PmdHome,
    PmdMissionDoc,
    PmdMissionStatus,
    PmdPendingGrant,
    PmdProfile,
    PmdRunState,
    PmdRosterEntry,
    PmdTownRecords,
    RosterOrigin,
} from '../database/database.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { landedAt, readGrantSpace, splitGrant, type GrantSpace, type GrantSplit } from '../grant/grant-space';
import { boostReturnReceipt, boostReturnsMarked, copiesReceived, grantReceipt, hasReceipt, leftBagMoves, leftBagReceipt, refillMoves, refillReceipt, withCopiesReceived, withoutReceipt } from './delivery-receipts';
import { landedOf, type LandedRow } from './homeward-upload';
import { OWED_COUNTED_MAX, givenFlag, hadReward, wentWithSave, withoutReward, type OwedCopies, type PaidRow } from './owed-upload';
import {
    pitRestockHolds,
    pitRestockIncoming,
    pitRestockReceipt,
    runHoldsRestock,
    settleHolds,
    storageOverfilled,
    type PitRestockHold,
    type PitRestockRef,
    type RestockItem,
    type RestockMoves,
} from './pit-restock';
import { giftMoneyFlag } from '../grant/gift-rules';
import { guildNightRewardFlag } from '../grant/guild-night-rules';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import type { PrizeSource, UnlockRunRef } from '@singularity/pmd-contracts';
import { FurnitureTransferJournal } from '../../../shared/lib/save-repair/furniture-transfer.journal';
import { isPlaced, movedInstance, ownedCopies } from '../../../shared/lib/save-repair/transfer-recovery';
import {
    decideDeedRepair,
    decideYardRepair,
    readDeedReceipt,
    readWaresReceipt,
    readYardReceipt,
    waresLanded,
    type WaresPurchaseReceipt,
} from '../../../shared/lib/save-repair/deed-recovery';
import { EXTERIOR_ID, nextYardPlot, savedSize } from '../../../shared/lib/home-layout/placement';
import { YARD_PLOTS } from '../../../shared/config/home/yard-plots.config';
import type { YardPlotId } from '../../../shared/config/home/yard-plots.config';
import { sanitizeBaseTerrain } from '../../../shared/config/terrain-registry';
import { BLOB_CARRIES_BANK_MONEY } from '../../../shared/lib/save-repair/blob-capabilities';
import { onboardingOwed, type OnboardingOwed } from '../../../shared/lib/save-repair/onboarding-owed';
import {
    HERO_NATURE_SETTLED_FLAG,
    heroNature,
    legacyHeroNature,
    natureOf,
    quizNatureFor,
} from '../../../shared/lib/save-repair/hero-nature';
import { BALANCE, BOARD } from '../../../shared/config/balance.config';
import {
    applyRosterQuery,
    buildRosterSelector,
    clampPage,
    matchesRosterFilters,
    pageCountFor,
    rosterMangoSort,
} from '../../../shared/lib/roster/roster-query';
import type { RosterFilters, RosterPage, RosterQuery } from '../../../shared/lib/roster/roster-query';
import { spareDuplicates } from '../../../shared/lib/roster/roster-duplicates';
import {
    SPARE_THANKS_SETTING,
    duplicateThanks,
    formatSpareThanks,
    parseSpareThanks,
    spareThanksToday,
    type DuplicateThanks,
    type OwedSpareThanks,
} from '../../../shared/lib/roster/duplicate-thanks';
import { resolveSpeciesFilter, typeMembersFor } from '../../../shared/lib/roster/species-filter';
import { nextRecruitedAt } from '../../../shared/lib/roster/recruit-order';
import type { YardAward, YardRecords, YardResult } from '../../../shared/lib/minigames/yard-tickets';
import {
    emptyYardRecords,
    recordYardResult,
    yardRecordsForDay,
} from '../../../shared/lib/minigames/yard-tickets';
import {
    ALTCOLOR_LOOK_MAX,
    getPMDSpecies,
    iqGainFor,
    speciesIqGain,
    clampIq,
    rollGender,
    speciesGenders,
    normalizeIqSkillsOff,
    addMoveRankPoints,
    moveRankPointsOf,
    endedFusions,
    fusedWithWhom,
    fusionLinks,
    fusionOf,
    plainMoves,
    withTrueFusions,
    withoutFusion,
    type FusionNote,
} from '../../../shared/lib/pokemon-data';
import { getItemDef, isEggItem, isFormeItem, type PermanentStat } from '../../../shared/config/item-registry';
import { boostRoom } from '../../../shared/lib/permanent-boosts/boost-limits';
import { boostReturns, withReturnsTaken, type BoostReturn } from '../../../shared/lib/permanent-boosts/boost-return';
import { isConvertedFurniture } from '../../../shared/config/furniture-old.config';
import { bagOverflow, rowsFit, setOutExtras, type ItemStack } from '../../../shared/lib/items/item-stacking';
import {
    balanceStorage,
    homeStorageCap,
    exclusiveShelfCap,
    materialShelfCap,
    perPool,
    planPoolDeposit,
    storagePoolFor,
    storageRoomFor,
    storageUsage,
    type PoolDepositPlan,
    type StorageCaps,
    type StoragePool,
    type StorageUsage,
} from '../../../shared/lib/items/storage-pools';
import { rankForRp, shopTheftRpPenalty } from '../../../shared/lib/rank/rank-engine';
import { mintId } from '../../../shared/lib/util/mint-id';
import {
    OLD_GOLD_GIFT,
    oldGoldGiftState,
    rankRepeatGrantId,
    rankUpsFor,
    unrecordedHeldTierFlags,
    type RankUp,
} from '../../../shared/lib/rank/rank-rewards';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { MAX_PARTY_SLOT, nextPartySlot, partySlotRepairs } from './party-slots';
import { craftingRecordOf, learnRecipes } from '../../../shared/lib/records/crafting-records';
import { townRecordsForSave } from '../../../shared/lib/records/device-only-records';
import { eggRecordOf, withEggPlace } from '../../../shared/lib/records/egg-records';
import { mergePlaytime, playtimeRecordOf, samePlaytime, type PmdPlaytimeRecord } from '../../../shared/lib/records/playtime-records';
import { isPrizeGrant, isPrizeNotHad } from '../../../shared/lib/records/prize-grants';
import {
    applyCampLedger,
    campAskedFlag,
    campOwnedFlag,
    housingContext,
    housingFor,
    planCampLedger,
    type HousingContext,
} from '../../../shared/lib/camp-housing/camp-housing';
import type { FriendAreaSlug } from '../../../shared/lib/camp-housing/camps.config';
import {
    canTransitionMission,
    isMissionClaimReceiptOf,
    missionClaimRankReceipt,
    missionClaimReceipt,
    normaliseMissionDocs,
    staleMissionClaimReceipts,
    unfinishableEscortJobs,
} from '../../../shared/lib/mission-ledger/mission-status';
import {
    expiredBoardJobs,
    staleClaimedBoardJobs,
} from '../../../shared/lib/mission-ledger/board-claim-window';
import {
    claimedHistoryOverflow,
    staleClaimedRescueJobs,
} from '../../../shared/lib/mission-ledger/claimed-history';
import { countActiveRescues, holdsJobPlace, isPlayerRescueMissionId } from '../../../shared/lib/mission-ledger/rescue-mission-ids';
import { raidClaimFlag } from '../../../shared/config/raid-config';
import { hourFormFixedFlag } from '../../../shared/config/hour-form-rule';
import { hasSpotPattern, isSpotSeed, rollSpotSeed, spotSeedOf } from '../../../shared/lib/sprites/spot-seed';
import { filledIn, rosterEntryDoc, withRosterLocal, type RosterLocalRow } from './roster-entry-doc';
import { withRunMemberIds } from './member-ids';
import { handIsLost, isDrawn, teamThatFell, toolsLost, withDraw, type CollapseLosses, type FusionLost, type HandLost } from './collapse-hands';
import { RosterIdentityService } from './roster-identity.service';
import { RescueOfferEscrowService } from './rescue-offer-escrow.service';
import { DEFAULT_TEAM_NAME } from '../../../shared/lib/team/team-name';
import { checkNickname, pokemonName, type NicknameCheck } from '../../../shared/lib/team/pokemon-nickname';
import {
    bossWasTaken,
    shiniesTakenOn,
    shinyRosterId,
    shinyWasTaken,
    withBossTaken,
    withShinyTaken,
    type BossMet,
    type RunMet,
    type ShinyMet,
} from '../../../shared/lib/boss-taken/boss-taken';
import type { ShinyCoat } from '../../../shared/lib/recruit-ask/recruit-ask';
import { coatSaltOn } from '../../../shared/lib/registry/late-number';
import { rowsToJoin, waitingRowsOf, withJoined } from '../../../shared/lib/registry/waiting-receipts';
import { retryFailedRead } from '../database/failed-save-read';
import { storedDocOnConflict } from '../database/stored-doc-on-conflict';
import { localRows } from '../database/local-rows';
import type { PmdLocalKind } from '../database/database.schema';
import { lootRoundOf, rememberedLootRound, runLootFlag, runLootFlagPrefix } from './run-loot-round';
import {
    bagOwedId,
    bagWayHome,
    blobSuspendedRuns,
    mergeSuspendedRuns,
    parkedRunItemsFlag,
    parkedRunMoneyFlag,
    returnOf,
    suspendedRunKey,
    withBagHome,
    withBagHomeward,
    withoutBagReturn,
    type BagWayHome,
    type RunByName,
} from './suspended-runs';
import { isNameless, RunsThere, RUNS_OVER_SETTING, runNameIn, runsByName, withRunOver, withRunsNameless } from './runs-over';
import { namesRunsHere, noteEndedHere, owedByRun, readEndedHere, toldEnded } from './ended-here';
import { hasLiveHands, liveHands, ownHandItems, settledSave, withHand, withSettledHands } from './parked-hands';
import { parkedRunBlocksJob } from './parked-job';
import { isSpentSosReceipt, sosWalletBackFlag, sosWalletHeldFlag, sosWalletIsAway } from './sos-wallet';
import { withUniqueItemRows } from './blob-item-rows';
import { saveMisfit } from './save-fit';
import { AppUpdateService } from '../app-update/app-update.service';
import { LoggerService } from '../logger/logger.service';

const PROFILE_ID = 'main';
const TOWN_RECORDS_ID = 'main';

/** Where `SaveService.deliverToBag` put its copies. */
export interface BagDelivery {
    toBag: number;
    /** Past what the bag takes: in storage, `locked` included. */
    toStorage: number;
    /** Of `toStorage`, the copies in the withdraw-only bin: storage was full. */
    locked: number;
}

/** One item `moveBagExtrasToStorage` or `moveSetOutExtrasToStorage` took out of the bag. */
export interface MovedExtra {
    itemId: string;
    /** Copies now in storage, `locked` included. */
    qty: number;
    /** Of `qty`, the copies in the withdraw-only bin: storage was full. */
    locked: number;
}

/** How `SaveService.importBlob` treats what the local save holds now. */
/**
 * What accepting a mission came to (`acceptMission`). `full` is the job cap,
 * `rescues-full` the player-rescue cap inside it.
 */
export type MissionAcceptance = 'accepted' | 'full' | 'rescues-full' | 'duplicate' | 'expedition';

export interface ImportBlobOptions {
    /**
     * Keep the local save's known recipes (doc 53 §5): union them into the
     * restored `crafting.known` rather than replace them. Only for a snapshot
     * of the SAME account's save (`SyncService.restoreFromServer` decides):
     * another account's, a parked save coming back or a dev tool's own
     * snapshot is restored whole.
     */
    readonly keepKnownRecipes?: boolean;
    /**
     * Keep the local save's play time (#5150): merge its per-device
     * `playtime` record into the restored one (`mergePlaytime`, a per-device
     * max), so an older snapshot never lowers a device's count and two
     * devices' play adds up. The same condition as `keepKnownRecipes`: only
     * the same account's snapshot, never another account's or a pending
     * restore's.
     */
    readonly keepPlaytime?: boolean;
    /**
     * Keep this device's parked runs (`suspended-runs.ts`): a Rest-and-leave
     * run, a floor quicksave, each with the bag it carries, merged with the
     * runs the blob carries (`mergeSuspendedRuns`). Without it the blob's
     * runs replace the device's whole, and a blob from before the field
     * (which carries none) threw the run and its bag away (Discord report
     * 2026-12-09). The same condition again: only the same account's
     * snapshot. Runs frozen awaiting rescue and the tutorial's recovery row
     * are replaced as before.
     */
    readonly keepSuspendedRuns?: boolean;
    /**
     * With `keepSuspendedRuns`: the runs the server has been told about
     * (`LastSyncedStamp.suspendedRuns`), whose fate is the blob's word. Empty
     * by default: every keepable device run stays.
     */
    readonly acceptedRuns?: ReadonlySet<string>;
    /**
     * Give the restored roster what the blob does not say (`RosterLocalRow`:
     * the quiz nature, and the move links and switched-off IQ skills of an
     * entry saved without them): from the roster being replaced (`'device'`,
     * only for the same account's snapshot), or from the rows kept beside a
     * parked save.
     */
    readonly rosterLocal?: 'device' | readonly RosterLocalRow[];
    /**
     * What becomes of the items this device still owes the player (the grant
     * ledger). `'device'`, only for the same account's snapshot: they stay
     * owed, but for the ones the blob counts itself (`owed-upload.ts`), and
     * what landed here and the blob never had is forgotten (`wentWithSave`),
     * so it can be earned again. Any
     * other import brings another save, whose ledger replaces this one's: the
     * rows kept beside that save, or none.
     */
    readonly grants?: 'device' | readonly PmdPendingGrant[];
}

/** What a copy of the save says of the items still owed (`SaveService.owedForCopy`). */
export interface OwedForCopy {
    /** What the copy counts in storage's locked bin (`withOwedCounted`). */
    readonly counted: readonly OwedCopies[];
    /** What the ledger has settled (`paidFlag`). */
    readonly paid: readonly PaidRow[];
    /** The ledger as it is for that copy, to keep beside one that stays on this device. */
    readonly ledger: readonly PmdPendingGrant[];
}

/** What `SaveService.importBlob` kept of the local save it replaced. */
export interface ImportBlobResult {
    /** Known recipes the import kept that the blob did not carry (0 without `keepKnownRecipes`). */
    readonly recipesKept: number;
    /** True when the local play time raised the restored record (never without `keepPlaytime`). */
    readonly playtimeRaised: boolean;
    /** Device runs the import kept that the blob did not carry (0 without `keepSuspendedRuns`). */
    readonly runsKept: number;
    /**
     * Present when the roster is not the blob's to the last entry: `rosterLocal`
     * gave a Pokémon move links or switched-off IQ skills the blob left out, or
     * a fusion in it was no longer true (`withTrueFusions`).
     */
    readonly rosterFilled?: true;
}

/** `patch` with its moves, if any, under the names `current`'s species has them by in the save (`plainMoves`). */
function withPlainMoves<Patch extends { moves?: string[] }>(current: Pick<PmdRosterEntry, 'species' | 'moves'>, patch: Patch): Patch {
    return patch.moves ? { ...patch, moves: plainMoves(current.species, patch.moves, current.moves) } : patch;
}

function sameNote(a: FusionNote | undefined, b: FusionNote | undefined): boolean {
    return a?.id === b?.id && a?.species === b?.species;
}

/** Older docs predate a queue: read every list as present-and-empty. */
function withTownRecordsDefaults(doc: PmdTownRecords): PmdTownRecords {
    return {
        ...doc,
        pendingRegistrations: doc.pendingRegistrations ?? [],
        pendingAcquisitions: doc.pendingAcquisitions ?? [],
        pendingReleases: doc.pendingReleases ?? [],
        pendingRunReports: doc.pendingRunReports ?? [],
        pendingPrizes: doc.pendingPrizes ?? [],
        collectedIds: doc.collectedIds ?? [],
    };
}

/**
 * Thrown by an add that would take the roster past `BALANCE.rosterCap`
 * (doc 93 §5.3) and has no refusal of its own to return (`completeQuiz`).
 * Nothing was written. The caller says the remedy line,
 * `story.register.cap.full_hint`.
 */
export class RosterFullError extends Error {
    constructor() {
        super(`roster-full:${BALANCE.rosterCap}`);
        this.name = 'RosterFullError';
    }
}

/**
 * What a Trade Post withdrawal did to the save (doc 24 §5). Never an
 * exception: an unplaceable good leaves the Vault untouched and is reported
 * so Pelipper can say why.
 */
export type VaultWithdrawalOutcome =
    | {
          applied: false;
          /**
           * 'duplicate' — this ack id already landed here (retry / replay);
           * 'poke-gated' — the sync blob can't carry bankMoney yet (doc 21 M-A);
           * 'unsupported-item' — this build's registry has no such item;
           * 'roster-full' — a Pokémon, and the roster is at `BALANCE.rosterCap`
           *   (doc 93 §5.3): it stays at the Post until a Set free makes room.
           */
          reason: 'duplicate' | 'poke-gated' | 'unsupported-item' | 'roster-full';
      }
    | { applied: true; kind: 'item'; itemId: string; toBag: number; toStorage: number }
    | { applied: true; kind: 'pokemon'; rosterId: string }
    | { applied: true; kind: 'poke'; amount: number; bankMoney: number };
/**
 * A saved bag row (doc 30 §1.4): how many you own, and how many of those are
 * stuck. Deliberately NOT a stack — see `pmdBagSchema`'s note and
 * `shared/lib/items/item-stacking.ts`: the layout is derived, so the save
 * cannot hold an impossible one.
 */
export interface BagRow {
    itemId: string;
    qty: number;
    stickyQty: number;
}

/** What a writer must supply — `stickyQty` defaults to "nothing stuck". */
export interface BagRowInput {
    itemId: string;
    qty: number;
    stickyQty?: number;
}

/** Where a run's bag went as it came home, item by item. One item can be in all three. */
export interface ReturnedLoot {
    toBag: { itemId: string; qty: number }[];
    toStorage: { itemId: string; qty: number }[];
    owed: { itemId: string; qty: number }[];
}

/** What a finished run took from the save (`SaveService.payFinishedRun`), for the results screen. */
interface RunCost {
    /** The purse's share a collapse takes. */
    moneyLost: number;
    /** The rank points a theft cost. */
    rpLost: number;
    /** What a collapse took from the team's hands (`collapse-hands.ts`). Absent = nothing. */
    taken?: CollapseLosses;
}

/** The settings of a profile write, when there is something to write. */
function settingsPatch(settings: PmdProfile['settings'], next: PmdProfile['settings']): Pick<PmdProfile, 'settings'> {
    return next === undefined || next === settings ? {} : { settings: next };
}

/** The parked row a bag comes home from. Its seed and coat salt name the run (`runs-over.ts`), and a played run's loot is owed by its seed (`settleRunBag`). */
type ParkedBag = Pick<PmdRunState, 'dungeonId' | 'updatedAt' | 'inventory'> & Partial<Pick<PmdRunState, 'runSeed' | 'coatSalt' | 'pitParty'>>;

/**
 * One removal in a multi-item spend (`SaveService.spendItems`): `qty` copies
 * of `itemId` from the bag's loose copies, storage's free copies, or its
 * locked ones. The craft resolver's `SpendStep` is this shape.
 */
export interface ItemSpendStep {
    itemId: string;
    from: 'bag' | 'storage' | 'storageLocked';
    qty: number;
}

/**
 * Why a Set-free was refused — the UI turns this into the keyed line.
 * `leader` only ever comes from `releaseFromRoster` (the player's release):
 * the transfers' `removeFromRoster` may take the leader and refill the slot.
 * `fused` too: either one of a fusion (doc 113 §3). The transfers refuse it
 * before they ask the server.
 */
export type ReleaseRefusal = 'hero' | 'partner' | 'leader' | 'fused' | 'missing';

export interface ReleaseOutcome {
    /** Entries actually removed from the roster. */
    freed: PmdRosterEntry[];
    /** Entries left alone, with the reason the player is owed. */
    refused: { id: string; reason: ReleaseRefusal }[];
}

/** A player's Set free: what `removeFromRoster` says, and where the items went. */
export interface PlayerReleaseOutcome extends ReleaseOutcome {
    /** The held items the freed Pokémon carried, now in storage, one per holder. */
    stored: string[];
    /** The Gummis owed for the spares among them, in the grant ledger; null for none. */
    thanks: OwedSpareThanks | null;
}

/** One serialised town-records edit: what to merge, and what to hand back. */
export interface TownRecordsMutation<T> {
    patch: Partial<Omit<PmdTownRecords, 'id'>>;
    result: T;
}

/** One serialised profile edit: what to merge, and what to hand back. */
export interface ProfileMutation<T> {
    patch: Partial<Omit<PmdProfile, 'id'>>;
    result: T;
}

/**
 * Blob fields whose local collection may not exist yet: the player home
 * (doc 22) and the town-wide records (doc 19 §8). Save schema v2 reserves
 * them so the tickets that add those collections need no contract bump and no
 * api-time redeploy — the server stores the blob opaquely either way.
 */
const OPAQUE_EXTRA_COLLECTIONS = {
    home: 'pmdHome',
    townRecords: 'pmdTownRecords',
} as const;

type OpaqueExtraKey = keyof typeof OPAQUE_EXTRA_COLLECTIONS;

/**
 * The `pmdLocal` kinds `resetSave` wipes (doc 74 §4.4): the in-flight
 * ledgers, which describe the save being thrown away. Listed by kind, never
 * "every kind but", so a kind added later is wiped only once somebody says so.
 */
export const RESET_WIPES_LOCAL_KINDS: readonly PmdLocalKind[] = ['grant', 'unlock', 'transfer', 'trade'];

/**
 * The `pmdLocal` kinds `resetSave` keeps: this install's id (starting a new
 * save is the same install, #3524) and the quiz answers, as the two
 * collections were kept before the switch.
 */
export const RESET_KEEPS_LOCAL_KINDS: readonly PmdLocalKind[] = ['install', 'quiz'];

/**
 * Single choke point for all save writes (doc 09 §1) so the M5 server-sync
 * hooks land in one place. Client-authoritative RxDB underneath.
 */
@Injectable({ providedIn: 'root' })
export class SaveService {
    private readonly db = inject(DatabaseService);
    private readonly auth = inject(PmdAuthService);
    /** The SOS thank-you offer in escrow, finished before a frozen run settles. */
    private readonly rescueOffers = inject(RescueOfferEscrowService);
    /**
     * The owed-grant ledger. Only the LEDGER half is reachable from here —
     * placement and the make-room dialog live in ItemGrantService, which
     * injects this service, so importing it back would close a DI cycle.
     */
    private readonly grants = inject(PendingGrantStore);
    /**
     * The in-flight furniture transfer ledger — the same split for the same
     * reason: the repair that reads these rows needs this service back.
     */
    private readonly transfers = inject(FurnitureTransferJournal);
    /**
     * The unlock audit ledger's outbox (owner 2026-09-21), and the same split
     * a third time: the STORE injects only `DatabaseService`, so this service
     * can record a rank-up from inside `awardRp` without closing a cycle
     * through the flush, which needs this service back.
     */
    private readonly unlockLedger = inject(UnlockLedgerStore);
    /** Tells already-mounted sprite adapters to re-read a changed roster row. */
    private readonly rosterIdentity = inject(RosterIdentityService);
    /** Where a parked run the import could not write is noted (`writeCarriedRuns`). */
    private readonly logger = inject(LoggerService);
    private readonly updates = inject(AppUpdateService);

    // ─── profile (doc 09 §1) — THE owner of pmdProfile ───
    //
    // One document, and by now the busiest one in the save: money, the bank
    // balance, rank points, story flags, the story record, the cast anchors
    // and the settings map are all fields on it, written from seven files.
    // `updateProfile` used to be a whole-document read-modify-write with an
    // `await` between the read and the upsert and no revision check, so two
    // overlapping writers derived their documents from the same revision and
    // RxDB refused the second — `RxError (CONFLICT)` on `pmdProfile/main`,
    // 51 of them across the four Playwright shards. Where it did NOT throw it
    // silently dropped the first write instead, which is the worse half.
    //
    // So this is `mutateTownRecords` again, field for field: every write goes
    // through `mutateProfile`, which serialises on a promise chain and hands
    // the mutator the CURRENT document — the read and the write derived from
    // it cannot be split by another writer.

    /** Pending profile writes, tail-to-head. The serialisation point. */
    private profileWrites: Promise<unknown> = Promise.resolve();

    /**
     * Read the profile, creating it on first use.
     *
     * Reads of an EXISTING document are not queued: a read that waited on a
     * write in flight would still be stale by the time the caller acted on
     * it, so anything that intends to write must use `mutateProfile` and read
     * inside the critical section instead.
     *
     * Creating it is a write, though, and it queues. On a fresh save every
     * caller misses — the hub menu, the sync service and the party session
     * all read the profile on the same boot, several of them inside one
     * `Promise.all` — and an unqueued find-or-insert means two of them insert
     * `main` and the second takes a 409. That is the same CONFLICT as a
     * racing upsert, thrown one line earlier, and it is what the Playwright
     * suite hit on the very first page load of every spec.
     */
    async getProfile(): Promise<PmdProfile> {
        const collections = await this.db.collections();
        const existing = await collections.pmdProfile.findOne(PROFILE_ID).exec();
        if (existing) return existing.toJSON() as PmdProfile;
        return this.queueProfileWrite(() => this.readOrCreateProfile());
    }

    /**
     * The profile as it stands, or null on a device with none yet: a read
     * that never creates it, for a surface that only shows what is there
     * (Settings → Account's card, which the main menu opens before any save
     * exists). Anything that will write uses `getProfile` / `mutateProfile`.
     */
    async findProfile(): Promise<PmdProfile | null> {
        const collections = await this.db.collections();
        const existing = await collections.pmdProfile.findOne(PROFILE_ID).exec();
        return existing ? (existing.toJSON() as PmdProfile) : null;
    }

    /**
     * The profile as it stands now and after every write to it, from ANY
     * path: a `mutateProfile` here, a cloud restore (`importBlob`, silent or
     * chosen at the conflict prompt), `resetSave`, another tab. Anything that
     * keeps a COPY of a profile field for the session (chat's own name and
     * rank, party presence) follows this rather than reading once at boot:
     * a save imported after boot otherwise left chat saying "Rescue Team"
     * for a renamed team (owner, 2026-10-20).
     *
     * Each value waits for the save operation in flight to finish
     * (`DatabaseService.saveSettled`), because a restore inserts the profile
     * BEFORE it replaces the roster: a listener that reads the leader on
     * hearing the new profile would otherwise dress it as the old save's.
     *
     * Never emits while the doc is absent (a restore's wipe-then-insert), and
     * deliberately does not create it the way `getProfile` does — inserting
     * into that gap would collide with the restore's own insert. A
     * `DatabaseService.recreate()` reloads the page, so the live query never
     * has to outlive the database it was opened on.
     */
    profileChanges(): Observable<PmdProfile> {
        return from(this.db.collections()).pipe(
            switchMap(collections => defer(() => collections.pmdProfile.findOne(PROFILE_ID).$).pipe(retryFailedRead())),
            filter(doc => doc !== null),
            map(doc => doc.toJSON() as PmdProfile),
            switchMap(profile => from(this.db.saveSettled()).pipe(map(() => profile))),
        );
    }

    /**
     * The find-or-insert itself, WITHOUT queueing — callers must already hold
     * the lock. Re-reads first, because by the time the queue reaches it the
     * writer ahead may have created (or imported) the document.
     *
     * The queue serializes this tab's writers only. A miss followed by a
     * CONFLICT on the insert means `main` is live in storage all the same:
     * another tab's first-use insert landed between the find and the insert,
     * or this collection's cache still holds the revision a wipe deleted
     * while storage has a newer live one. That conflict names the stored
     * document (`documentInDb`), and the profile that is already there is the
     * answer, never an error (PMD-ONLINE-4A: every Play's skip grant failed on
     * it, and a cache that stays stale fails it the same way each time). The
     * write after it still lands: `upsert` resolves its own conflict against
     * the same stored revision.
     */
    private async readOrCreateProfile(): Promise<PmdProfile> {
        const collections = await this.db.collections();
        const existing = await collections.pmdProfile.findOne(PROFILE_ID).exec();
        if (existing) return existing.toJSON() as PmdProfile;
        const fresh: PmdProfile = {
            id: PROFILE_ID,
            teamName: DEFAULT_TEAM_NAME,
            quizCompletedAt: null,
            quizNature: null,
            money: 0,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: new Date().toISOString(),
        };
        try {
            await collections.pmdProfile.insert(fresh);
        } catch (error) {
            const stored = storedDocOnConflict<PmdProfile>(error, PROFILE_ID);
            if (!stored) throw error;
            return stored;
        }
        return fresh;
    }

    /**
     * Serialised read-modify-write over the profile.
     *
     * `mutate` is called with the document as it is at the front of the queue
     * and returns the fields to merge plus whatever the caller needs back
     * (the new balance, a refusal, the id that won a backfill race). It runs
     * to completion before the next mutation reads, so two features can never
     * derive patches from the same snapshot.
     *
     * `mutate` must stay synchronous and pure — awaiting inside it would
     * reopen the window this exists to close.
     *
     * `housekeeping` is for a write the game makes by itself to an older
     * save (a once-per-save stamp or backfill): `updatedAt` says when the
     * save was last PLAYED, which is what the restore-or-keep question shows
     * the player, and entering the square on a device left for days must not
     * make its old save read as today's.
     */
    async mutateProfile<T>(
        mutate: (current: PmdProfile) => ProfileMutation<T>,
        options: { readonly housekeeping?: boolean } = {},
    ): Promise<T> {
        return (await this.commitProfile(mutate, options.housekeeping)).result;
    }

    /**
     * Merge a patch into the profile.
     *
     * Safe against a sibling writer even though the patch was computed
     * outside the lock: the merge happens against a fresh read inside it, so
     * only the keys this caller named can move. A caller deriving a patch
     * from its OWN earlier read (a balance, a flag map it spread) still wants
     * `mutateProfile` — the merge protects the other fields, not the stale
     * value the caller computed.
     */
    async updateProfile(patch: Partial<Omit<PmdProfile, 'id'>>): Promise<PmdProfile> {
        return (await this.commitProfile(() => ({ patch, result: null }))).profile;
    }

    private commitProfile<T>(
        mutate: (current: PmdProfile) => ProfileMutation<T>,
        housekeeping = false,
    ): Promise<{ profile: PmdProfile; result: T }> {
        return this.queueProfileWrite(async () => {
            const collections = await this.db.collections();
            // `readOrCreateProfile`, not `getProfile` — we are already inside
            // the lock, and `getProfile` would queue behind itself.
            const current = await this.readOrCreateProfile();
            const { patch, result } = mutate(current);
            // A mutator that declines (insufficient funds, an anchor already
            // stamped) writes nothing at all — not even a fresh `updatedAt`.
            if (Object.keys(patch).length === 0) return { profile: current, result };
            const profile: PmdProfile = {
                ...current,
                ...patch,
                id: PROFILE_ID,
                updatedAt: housekeeping ? current.updatedAt : new Date().toISOString(),
            };
            await collections.pmdProfile.upsert(profile);
            return { profile, result };
        });
    }

    /**
     * Put a pmdProfile write at the tail of the queue. Whole-document
     * replacements (a snapshot restore) queue here too — they are not patches,
     * but they must not land between another writer's read and its upsert.
     */
    private queueProfileWrite<T>(run: () => Promise<T>): Promise<T> {
        // `then(run, run)` and a swallowed tail: one failed write (a full
        // disk, a mutator that threw) must not wedge every later profile
        // write behind a permanently rejected promise. The caller still sees
        // its own rejection — only the chain is healed.
        const queued = this.profileWrites.then(run, run);
        this.profileWrites = queued.then(
            () => undefined,
            () => undefined,
        );
        return queued;
    }

    /** One-shot story/cutscene gates (doc 13) — persisted on the profile. */
    async getStoryFlag(flag: string): Promise<boolean> {
        const profile = await this.getProfile();
        return profile.storyFlags[flag] === true;
    }

    async setStoryFlag(flag: string, value = true): Promise<void> {
        // The flag map is spread, so the read has to happen inside the lock:
        // a sibling flag set from another beat would otherwise be erased by
        // whichever of the two upserted last.
        await this.mutateProfile(current => ({
            patch: { storyFlags: { ...current.storyFlags, [flag]: value } },
            result: null,
        }));
    }

    // ─── home (doc 22 §4: the west-road plot) ───

    /**
     * The singleton home doc. Existing room records are upgraded once under
     * the home write lock; a missing doc returns the
     * bare default (no tier — the player has no home until Persian grants
     * the campsite and updateHome stamps tier 0).
     */
    getHome(): Promise<PmdHome> {
        // Visitors and room loaders must not read a provisional placement.
        return this.queueHomeWrite(async () => {
            const home = await this.readHome();
            const rooms = growHomeRooms(home.tier ?? 0, home.rooms);
            if (JSON.stringify(rooms) === JSON.stringify(home.rooms ?? [])) return home;
            return this.writeHome({ rooms });
        });
    }

    /** Read-only preparation for a captured grant. Normal getHome retains its
     * migration/backfill behavior; a retired preparation must write nothing. */
    getHomeIfOwned(isActive: () => boolean): Promise<PmdHome | null> {
        const generation = this.db.saveGeneration;
        const account = this.auth.accountVersion;
        const owned = () => this.db.saveGeneration === generation &&
            this.auth.accountVersion === account && isActive();
        return this.queueHomeWrite(async () => {
            if (!owned()) return null;
            const home = await this.readHome();
            return owned() ? home : null;
        });
    }

    private async readHome(): Promise<PmdHome> {
        const collections = await this.db.collections();
        const existing = await collections.pmdHome.findOne('main').exec();
        if (existing) return existing.toJSON() as PmdHome;
        return { id: 'main' };
    }

    private homeWrites: Promise<unknown> = Promise.resolve();

    private queueHomeWrite<T>(run: () => Promise<T>): Promise<T> {
        const queued = this.homeWrites.then(run, run);
        this.homeWrites = queued.then(() => undefined, () => undefined);
        return queued;
    }

    updateHome(patch: Partial<Omit<PmdHome, 'id'>>): Promise<PmdHome> {
        return this.queueHomeWrite(() => this.writeHome(patch));
    }

    /** Caller keeps the save replacement barrier; this also owns the home
     * queue and rechecks the captured visit/account immediately at commit. */
    updateHomeIfOwned(
        patch: Partial<Omit<PmdHome, 'id'>>,
        isActive: () => boolean,
        canWrite: (current: PmdHome) => boolean = () => true,
    ): Promise<PmdHome | null> {
        return this.changeHomeIfOwned(current => (canWrite(current) ? patch : null), isActive);
    }

    /** The same, for a patch made from the home as it is stored at that moment; null writes nothing. */
    changeHomeIfOwned(
        change: (current: PmdHome) => Partial<Omit<PmdHome, 'id'>> | null,
        isActive: () => boolean = () => true,
    ): Promise<PmdHome | null> {
        const generation = this.db.saveGeneration;
        const account = this.auth.accountVersion;
        const owned = () => this.db.saveGeneration === generation &&
            this.auth.accountVersion === account && isActive();
        return this.queueHomeWrite(async () => {
            if (!owned()) return null;
            const collections = await this.db.collections();
            if (!owned()) return null;
            const current = await this.readHome();
            if (!owned()) return null;
            const patch = change(current);
            if (!patch) return current;
            const updated: PmdHome = { ...current, ...patch, id: 'main', updatedAt: new Date().toISOString() };
            if (!owned()) return null;
            await collections.pmdHome.upsert(updated);
            return updated;
        });
    }

    private async writeHome(patch: Partial<Omit<PmdHome, 'id'>>): Promise<PmdHome> {
        const collections = await this.db.collections();
        const current = await this.readHome();
        const updated: PmdHome = {
            ...current,
            ...patch,
            id: 'main',
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdHome.upsert(updated);
        return updated;
    }

    /**
     * A deed and its layout share the home lock, including duplicate purchases.
     *
     * The purchase is two writes in two documents (the bank debit on the
     * profile, the tier + grown rooms on the home), and RxDB has no
     * cross-document transaction. A REFUSED layout write is compensated
     * below; a process killed between the two is not, and that window used
     * to cost the player the loan outright.
     *
     * So the debit stamps a receipt — `deedPurchase` — in the same patch, in
     * the same document, as the money it takes. One document write is
     * atomic, so an interrupted purchase leaves proof the money moved, and
     * `recoverDeedPurchase()` reads that against the home on the next visit
     * to town and refunds or clears it. This is still not two-document ACID;
     * it is a window that is always readable afterwards.
     */
    buyHomeDeed(tier: number, price: number): Promise<'bought' | 'stale' | 'short'> {
        return this.queueHomeWrite(async () => {
            // Before minting a receipt, settle whatever an earlier purchase
            // left behind: a second receipt for the same tier would overwrite
            // the first and bury the loan it was the only record of. Inside
            // the lock, so no purchase can slip between the two.
            await this.settleDeedPurchase();
            const home = await this.readHome();
            if (tier !== (home.tier ?? -1) + 1) return 'stale';
            // The affordability check, the debit and the receipt are ONE
            // mutation. Deliberately not `spendBankMoney` + a second write:
            // that pair re-opens the window this receipt exists to close.
            const paid = await this.mutateProfile(current => {
                const banked = current.bankMoney ?? 0;
                const clean = Math.floor(price);
                if (clean < 0 || banked < clean) return { patch: {}, result: false };
                return {
                    patch: {
                        bankMoney: banked - clean,
                        deedPurchase: {
                            tier,
                            price: clean,
                            startedAt: new Date().toISOString(),
                        },
                    },
                    result: true,
                };
            });
            if (!paid) return 'short';
            try {
                await this.writeHome({ tier, rooms: growHomeRooms(tier, home.rooms) });
            } catch (error) {
                // Add back our debit rather than restoring a stale balance:
                // deposits/withdrawals may have completed in the meantime.
                // The refund is guarded by the receipt, so it cannot run
                // twice if recovery reaches the same purchase first.
                await this.refundDeedPurchase(tier);
                throw error;
            }
            // Paid for and delivered. Clearing the receipt must never fail
            // the purchase: a receipt left standing over a home that already
            // grew is read as `completed` and simply cleared next time.
            try {
                await this.clearDeedPurchase(tier);
            } catch {
                // Deliberately silent — see above.
            }
            return 'bought';
        });
    }

    /**
     * Finish, or refund, a deed purchase that nobody finished (doc 22 §1.1).
     *
     * Runs on hub entry, before the bank counter can quote a balance, and
     * again at the head of every purchase. Returns what it did, or null if
     * there was nothing in flight — which is the normal case.
     *
     * Never throws: a town visit that cannot repair must still happen, and
     * an unresolved receipt is picked up by the next pass rather than lost.
     */
    recoverDeedPurchase(): Promise<'completed' | 'refunded' | null> {
        return this.queueHomeWrite(() => this.settleDeedPurchase()).catch(() => null);
    }

    /**
     * The repair itself, for a receipt of any kind (a house deed, a yard
     * upgrade, #4606, or a room's furniture: one field holds one purchase). Callers must
     * already hold the home lock.
     */
    private async settleDeedPurchase(): Promise<'completed' | 'refunded' | null> {
        const stored = (await this.getProfile()).deedPurchase;
        const yardReceipt = readYardReceipt(stored);
        if (yardReceipt) {
            const home = await this.readHome();
            const yardRoom = (home.rooms ?? []).find(room => room['id'] === EXTERIOR_ID);
            const repair = decideYardRepair(yardReceipt, { yard: savedSize(yardRoom) });
            const plot = yardReceipt.plot;
            return (await this.closeYardPurchase(plot, repair.action === 'refund'))
                ? repair.outcome
                : null;
        }
        const waresReceipt = readWaresReceipt(stored);
        if (waresReceipt) {
            const landed = waresLanded((await this.readHome()).placed, waresReceipt.mark);
            if (!(await this.closeWaresPurchase(waresReceipt.mark, !landed))) return null;
            return landed ? 'completed' : 'refunded';
        }
        const receipt = readDeedReceipt(stored);
        if (!receipt) return null;
        const home = await this.readHome();
        const repair = decideDeedRepair(receipt, { ownedTier: home.tier ?? -1 });
        if (repair.action === 'clear') {
            return (await this.clearDeedPurchase(receipt.tier)) ? 'completed' : null;
        }
        return (await this.refundDeedPurchase(receipt.tier)) ? 'refunded' : null;
    }

    /**
     * Put an unfinished deed's loan back in the vault, and tear up the
     * receipt in the same write.
     *
     * The refund amount comes from the RECEIPT, not from the caller: it is
     * what was actually taken, which is the only number that restores the
     * balance exactly. Matching on the tier makes it a compare-and-swap — a
     * purchase that has already been refunded (or that landed and was
     * cleared) has no receipt to match, so a second attempt pays nothing.
     */
    private refundDeedPurchase(tier: number): Promise<boolean> {
        return this.closeReceipt(stored => {
            const receipt = readDeedReceipt(stored);
            return receipt?.tier === tier ? receipt : undefined;
        }, true);
    }

    /** Tear up the receipt for a deed that did land, money and all. */
    private clearDeedPurchase(tier: number): Promise<boolean> {
        return this.closeReceipt(stored => {
            const receipt = readDeedReceipt(stored);
            return receipt?.tier === tier ? receipt : undefined;
        }, false);
    }

    /** The yard upgrade's refund or clear: the same compare-and-swap, on the row. */
    private closeYardPurchase(plot: YardPlotId, refund: boolean): Promise<boolean> {
        return this.closeReceipt(stored => {
            const receipt = readYardReceipt(stored);
            return receipt?.plot === plot ? receipt : undefined;
        }, refund);
    }

    /** The same for furniture bought as a list, which is paid from what the player carries. */
    private closeWaresPurchase(mark: string, refund: boolean): Promise<boolean> {
        return this.closeReceipt(stored => {
            const receipt = readWaresReceipt(stored);
            return receipt?.mark === mark ? receipt : undefined;
        }, refund, 'money');
    }

    /**
     * Tear up the receipt `match` finds, crediting its price back when
     * `refund` is set, in ONE profile write. No match, no write.
     */
    private closeReceipt(
        match: (stored: unknown) => { price: number } | undefined,
        refund: boolean,
        purse: 'bankMoney' | 'money' = 'bankMoney',
    ): Promise<boolean> {
        return this.mutateProfile(current => {
            const receipt = match(current.deedPurchase);
            if (!receipt) return { patch: {}, result: false };
            // `{}`, not a delete: a merge patch can overwrite a field but
            // never remove one. Both readers take it as "nothing in flight".
            return {
                patch: {
                    ...(refund ? { [purse]: (current[purse] ?? 0) + receipt.price } : {}),
                    deedPurchase: {},
                },
                result: true,
            };
        });
    }

    /**
     * A yard upgrade from Persian's counter (#4606): the yard grows to a
     * `YARD_PLOTS` row, paid from the bank.
     *
     * The same two documents as `buyHomeDeed` and the same answer to them:
     * the debit and a receipt (`deedPurchase: { kind: 'yard', plot, price,
     * startedAt }`) are one profile mutation, the yard grows in a second
     * write, a refused write is refunded at once, and a process killed
     * between the two leaves the receipt for `recoverDeedPurchase()`, which
     * clears it when the saved yard holds the row's size and refunds it
     * otherwise.
     *
     * `'stale'` when this row is not the next one on sale for this home
     * (another tab bought it, the save has no cabin yet, the row is not
     * offered, or it is past the camp's limit, `campYardLimit`): nothing is
     * charged.
     */
    buyYardPlot(plotId: YardPlotId, price: number): Promise<'bought' | 'stale' | 'short'> {
        return this.queueHomeWrite(async () => {
            // A receipt of either kind left over is settled first: this
            // purchase's receipt would overwrite it in the one field.
            await this.settleDeedPurchase();
            const home = await this.readHome();
            const tier = home.tier ?? -1;
            const plot = YARD_PLOTS.find(entry => entry.id === plotId);
            // Tier 0 is the campsite: no editable yard to grow.
            if (!plot || tier < 1) return 'stale';
            const yardRoom = (home.rooms ?? []).find(room => room['id'] === EXTERIOR_ID);
            // The camp is read here too: a row past this camp's limit is not on sale (#6142).
            if (nextYardPlot(tier, savedSize(yardRoom), sanitizeBaseTerrain(home.terrain))?.id !== plot.id) return 'stale';
            const paid = await this.mutateProfile(current => {
                const banked = current.bankMoney ?? 0;
                const clean = Math.floor(price);
                if (!Number.isFinite(clean) || clean < 0 || banked < clean) {
                    return { patch: {}, result: false };
                }
                return {
                    patch: {
                        bankMoney: banked - clean,
                        deedPurchase: {
                            kind: 'yard',
                            plot: plot.id,
                            price: clean,
                            startedAt: new Date().toISOString(),
                        },
                    },
                    result: true,
                };
            });
            if (!paid) return 'short';
            try {
                await this.writeHome({
                    rooms: growHomeRooms(tier, home.rooms, { w: plot.w, h: plot.h }),
                });
            } catch (error) {
                await this.closeYardPurchase(plot.id, true);
                throw error;
            }
            try {
                await this.closeYardPurchase(plot.id, false);
            } catch {
                // A receipt left over a yard that grew reads as `completed`
                // next time, exactly as a deed's does.
            }
            return 'bought';
        });
    }

    /**
     * A list of furniture for the packs' home, paid from what the player
     * carries: all of it and the money, or neither.
     *
     * Two documents again, and `buyHomeDeed`'s answer: the debit and its
     * receipt are one profile write, `take` then puts the furniture and
     * `mark` in the home in a second, a home write that fails is refunded at
     * once, and what a killed process leaves between the two is settled by
     * `recoverDeedPurchase()` or by the next purchase, whichever comes first.
     *
     * `take` is handed the home as it is stored at that moment, under the
     * home lock, and answers what to write; null refuses, and nothing is
     * paid. It writes `mark` as `bought` in a record of `placed`
     * (`waresLanded`). Null when the save was replaced meanwhile.
     */
    buyHomeWares(
        price: number,
        take: (home: PmdHome, mark: string) => Partial<Omit<PmdHome, 'id'>> | null,
    ): Promise<'bought' | 'refused' | 'short' | null> {
        if (!Number.isInteger(price) || price < 0) return Promise.resolve('refused');
        const owner = this.captureReturnOwnership(() => true);
        // The home lock first and the save's inside it, as `placeHomeItem` takes them: the other way round the two could wait on each other.
        return this.queueHomeWrite(() => this.db.withSaveMutation(owner.generation, owner.active, async owned => {
            await this.settleDeedPurchase();
            const mark = mintId();
            const patch = take(await this.readHome(), mark);
            if (!patch) return 'refused' as const;
            const paid = await this.mutateProfile(current => {
                if (!owned()) return { patch: {}, result: null };
                if (current.money < price) return { patch: {}, result: false };
                const receipt: WaresPurchaseReceipt = { kind: 'wares', mark, price, startedAt: new Date().toISOString() };
                return { patch: { money: current.money - price, deedPurchase: { ...receipt } }, result: true };
            });
            if (paid === null) return null;
            if (!paid) return 'short' as const;
            try {
                await this.writeHome(patch);
            } catch (error) {
                // The home says whether it landed all the same.
                if ((await this.settleDeedPurchase()) === 'completed') return 'bought' as const;
                throw error;
            }
            try {
                await this.closeWaresPurchase(mark, false);
            } catch {
                // Left over a home that has the mark, it reads as `completed` next time.
            }
            return 'bought' as const;
        }));
    }

    /**
     * One furniture transfer INTO the home. RxDB has no cross-collection
     * transaction: write the destination FIRST, then debit the source,
     * compensating the home on a refused/failed debit. A failed room write
     * never touches inventory. Home writers share this lock so compensation
     * cannot erase a later edit. The editor publishes the new room/hand only
     * once this resolves true.
     *
     * Compensation covers a REFUSAL and only a refusal. A process exit
     * between the two writes, or a compensating write that itself fails,
     * still lands between them — so the transfer is also RECORDED in
     * `pmdFurnitureTransfers` before the first write and settled after the
     * last, and `FurnitureTransferRecovery` finishes or reverses whatever is
     * left open the next time the home is loaded. That is the durable half;
     * this is still not cross-document ACID.
     */
    placeHomeItem(itemId: string, patch: Partial<Omit<PmdHome, 'id'>>): Promise<boolean> {
        return this.queueHomeWrite(async () => {
            const collections = await this.db.collections();
            const previous = await collections.pmdHome.findOne('main').exec();
            const before = previous?.toJSON() as PmdHome | undefined;
            const journalId = await this.openTransfer('to-home', itemId, before, patch);
            await this.writeHome(patch);
            let consumed = false;
            let answered = false;
            try {
                consumed = await this.consumeFromStorage(itemId, 1)
                    || await this.removeFromBag(itemId, 1);
                answered = true;
                return consumed;
            } finally {
                if (!consumed) {
                    if (before) await collections.pmdHome.upsert(before);
                    else await (await collections.pmdHome.findOne('main').exec())?.remove();
                }
                // Settled only when the debit ANSWERED — and after the
                // compensating write, never before. A debit that threw may
                // have landed anyway, and a rollback that throws takes this
                // line with it: both leave the row open for the next load to
                // read, which is the whole hole the row plugs. Settling on a
                // guess here would re-open it.
                if (journalId && answered) {
                    await this.transfers.settle(journalId, consumed ? 'completed' : 'rolled-back');
                }
            }
        });
    }

    /**
     * One furniture transfer OUT of the home, and the mirror image of the
     * one above: credit the destination FIRST (the storeroom, cap-aware, so
     * a full store parks the piece rather than destroying it), then clear
     * the placement. A piece that is never credited is never un-placed, so
     * the failure mode is again an extra copy rather than a lost one — and
     * the ledger row closes that too.
     *
     * `patch` is the layout WITHOUT the piece; the caller has already worked
     * out which placement it is dropping, and `movedInstance` reads it back
     * out of the diff rather than trusting a second argument to agree.
     */
    takeHomeItem(itemId: string, patch: Partial<Omit<PmdHome, 'id'>>): Promise<boolean> {
        return this.queueHomeWrite(async () => {
            const before = await this.readHome();
            const journalId = await this.openTransfer('to-inventory', itemId, before, patch);
            // `storeGranted` then `addToBag` — deliberately NOT `bankToStorage`,
            // which is the dungeon-LOOT path. Its over-cap surplus lands in the
            // withdraw-only `lockedQty` bin, and the debit that places a piece
            // again (`consumeFromStorage` / `removeFromBag`) can reach neither
            // half of a locked row. With a full storeroom every picked-up piece
            // therefore became a copy the palette listed and the editor refused,
            // and `lockedQty` persists, so a refresh reloaded the same dead end
            // (owner report 2026-09-20).
            //
            // This is the merge point of two fixes that were written in
            // parallel and solve different halves: the journal above makes the
            // credit and the layout write one recoverable transfer, and this
            // line decides WHICH BIN the credit lands in. Taking the journal
            // without this line reintroduces the trap; taking this line without
            // the journal leaves the two writes unjoined.
            if (
                !(await this.storeGranted(itemId, 1)) &&
                !(await this.addToBag(itemId, 1, { enforceCap: true }))
            ) {
                // Nowhere to put it. Abandon the transfer WITHOUT writing the
                // layout, so the piece stays on the floor where the player can
                // still see and use it. Returning false is what lets the editor
                // refuse before it takes the piece off the floor — the credit
                // is reserved first, and only a reserved credit earns the
                // removal. Losing the layout write here is the whole point.
                // 'rolled-back', not 'abandoned': the contract's own words are
                // "neither half had landed; nothing to repair", which is exactly
                // this — the credit was refused before anything was written.
                // 'abandoned' means a REPAIR could not be applied, which is a
                // different and worse story to leave in the ledger.
                if (journalId) await this.transfers.settle(journalId, 'rolled-back');
                return false;
            }
            // A throw from here leaves the row OPEN on purpose: the credit
            // landed and the layout did not, so the save holds the piece
            // twice until the next load reads the row and un-places it.
            await this.writeHome(patch);
            if (journalId) await this.transfers.settle(journalId, 'completed');
            return true;
        });
    }

    /**
     * Drop ONE placement from the stored layout by instance id, under the
     * home lock. For transfer repair only: a piece that reached the player's
     * things but never left the room is stale furniture, and this is what
     * removes it without needing the editor's in-memory rooms (the repair
     * runs before the editor has loaded anything).
     *
     * False = the instance was not there, which the repair reads as "already
     * gone" rather than as a failure.
     */
    removeHomePlacement(instanceId: string): Promise<boolean> {
        return this.queueHomeWrite(async () => {
            const home = await this.readHome();
            if (!isPlaced(home.rooms, instanceId)) return false;
            const rooms = (home.rooms ?? []).map(room => {
                const placed = room['placed'];
                if (!Array.isArray(placed)) return room;
                return {
                    ...room,
                    placed: placed.filter(item =>
                        (item as Record<string, unknown> | null)?.['instanceId'] !== instanceId),
                };
            });
            await this.writeHome({ rooms });
            return true;
        });
    }

    /**
     * Record a transfer about to start, or return null if this layout write
     * moves no single piece (a swatch, a tier bump, a restore) and so is not
     * a transfer at all.
     *
     * `expectOwned` is captured HERE, inside the home lock and before either
     * write, because it is the whole basis of the repair: it is what the
     * player's copies of this piece must read once the inventory half has
     * landed, and a count taken after the fact could not tell landed from
     * never-attempted.
     */
    private async openTransfer(
        direction: PmdFurnitureTransferDirection,
        itemId: string,
        before: PmdHome | undefined,
        patch: Partial<Omit<PmdHome, 'id'>>,
    ): Promise<string | null> {
        const moved = movedInstance(before?.rooms, patch.rooms);
        const instanceId = direction === 'to-home' ? moved.added : moved.removed;
        if (!instanceId) return null;
        const owned = await this.ownedFurnitureCopies(itemId);
        return this.transfers.open({
            itemId,
            direction,
            instanceId,
            expectOwned: direction === 'to-home' ? owned - 1 : owned + 1,
        });
    }

    /** Copies of one item the player holds, bag + storeroom, locked included. */
    async ownedFurnitureCopies(itemId: string): Promise<number> {
        const [bag, storage] = await Promise.all([this.getBag({ converted: true }), this.getStorage({ converted: true })]);
        return ownedCopies(itemId, [...bag, ...storage]);
    }

    /**
     * The quiz's verdict on its own: stamps quizCompletedAt once and, while
     * there is no hero yet, records the nature with no starter. The first run
     * writes it BEFORE the player chooses which of the nature's two Pokémon
     * they are, so a reload on that choice is a save that owes its starter
     * (`onboarding-owed.ts`) and Play brings it back to the choice.
     * `completeQuiz` writes it too.
     *
     * Once a hero exists `profile.quizNature` is the HERO's nature and a
     * retake leaves it alone: the retake's nature goes on the starter it
     * brings (`hero-nature.ts`, player report 2026-12-02).
     */
    async recordQuizVerdict(nature: string): Promise<void> {
        await this.mutateProfile(current => ({
            patch: {
                quizCompletedAt: current.quizCompletedAt ?? new Date().toISOString(),
                ...(current.heroRosterId ? {} : { quizNature: nature }),
            },
            result: null,
        }));
    }

    /**
     * Quiz completion (doc 09 §4): stamps quizCompletedAt once (retakes never
     * reset it) and adds the starter the player chose to the roster — the first-ever
     * starter becomes the team leader.
     *
     * The starter carries the sitting's nature as its own (`quizNature`), but
     * only when it is one of the two that nature suits: a free pick outside
     * the pair (#2171) has none (`quizNatureFor`).
     *
     * The FIRST quiz also stamps the story cast's hero (doc 13 §13): the
     * roster id survives evolution, so the record does too. With it goes the
     * hero's nature, `profile.quizNature`. Retakes add starters but never
     * re-anchor the story, and never touch the hero's nature.
     *
     * A retake's starter takes the lead (player report 2026-12-27: the town
     * kept drawing the old starter after a new result). The old leader takes
     * the slot it came from, as in any leader swap (`setLeader`), and a Town
     * look is ended, because it would go on drawing another Pokémon whoever
     * leads. Both can be changed back at Chansey.
     *
     * `gender` is the one the starter choice's confirm step had pressed.
     * Omitted, or one the species cannot have, it is rolled from the
     * species' ratio as every other recruit's is.
     *
     * A retake at `BALANCE.rosterCap` throws `RosterFullError` before it
     * writes anything (doc 93 §5.3): the starter would take the roster past
     * the cap, and a save past it is refused by the cloud whole. The tent
     * asks first, so this is the backstop for every other caller.
     */
    async completeQuiz(nature: string, starterSpecies: string, gender?: 'M' | 'F'): Promise<PmdRosterEntry> {
        if (!(await this.canAddToRoster())) throw new RosterFullError();
        // A save from before the per-Pokémon record is settled BEFORE this
        // sitting adds its starter: afterwards the new quiz starter would read
        // as evidence of an earlier retake and cost the hero its nature.
        await this.settleHeroNature();
        await this.recordQuizVerdict(nature);
        const own = quizNatureFor(nature, starterSpecies);
        const chosen = gender && speciesGenders(starterSpecies).includes(gender) ? gender : undefined;
        const entry = await this.addToRoster(starterSpecies, BALANCE.starterLevel, {
            origin: 'quiz',
            ...(chosen ? { gender: chosen } : {}),
            ...(own ? { quizNature: own } : {}),
        });
        // Re-checked inside the lock rather than against the snapshot above:
        // the roster insert sits between the two, and the anchor is exactly
        // the kind of never-re-stamped field a lost update would overwrite.
        await this.mutateProfile(current =>
            current.heroRosterId
                ? { patch: {}, result: null }
                : {
                      patch: {
                          heroRosterId: entry.id,
                          quizNature: own,
                          storyFlags: { ...current.storyFlags, [HERO_NATURE_SETTLED_FLAG]: true },
                      },
                      result: null,
                  },
        );
        if (entry.partySlot === 0) return entry;
        await this.setLeader(entry.id);
        await this.setTownLook(null);
        return (await this.getRoster()).find(member => member.id === entry.id) ?? entry;
    }

    /**
     * The hero's nature, or null when it is not known (`hero-nature.ts`).
     * Settles a save from before the per-Pokémon record on the way.
     */
    async heroNature(): Promise<string | null> {
        await this.settleHeroNature();
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        return heroNature(profile, roster);
    }

    /** One Pokémon's quiz nature, or null (`natureOf` in `hero-nature.ts`). */
    async natureOf(entry: PmdRosterEntry): Promise<string | null> {
        await this.settleHeroNature();
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        return natureOf(entry, profile, roster);
    }

    /**
     * Once per save written before 2026-12-03: `profile.quizNature` held the
     * LATEST sitting's nature, so the hero keeps it only when nothing says a
     * retake overwrote it (`legacyHeroNature`), and is otherwise left with
     * none. Marked with `HERO_NATURE_SETTLED_FLAG`, a story flag, so a cloud
     * restore of a settled save is not settled again. A save with no hero
     * yet is left alone: its nature is the pending verdict.
     */
    private async settleHeroNature(): Promise<void> {
        const profile = await this.getProfile();
        if (!profile.heroRosterId || profile.storyFlags[HERO_NATURE_SETTLED_FLAG] === true) return;
        const roster = await this.getRoster();
        await this.mutateProfile(current => {
            if (current.storyFlags[HERO_NATURE_SETTLED_FLAG] === true) return { patch: {}, result: null };
            const nature = legacyHeroNature(current, roster);
            if (nature === undefined) return { patch: {}, result: null };
            return {
                patch: {
                    quizNature: nature,
                    storyFlags: { ...current.storyFlags, [HERO_NATURE_SETTLED_FLAG]: true },
                },
                result: null,
            };
        }, { housekeeping: true });
    }

    /**
     * The one-time post-quiz partner pick (doc 13 §13): joins the roster AND
     * is recorded as the story Partner. Never re-stamped.
     */
    async recruitPartner(species: string): Promise<PmdRosterEntry> {
        const entry = await this.addToRoster(species, BALANCE.starterLevel, { origin: 'partner' });
        await this.mutateProfile(current =>
            current.partnerRosterId
                ? { patch: {}, result: null }
                : { patch: { partnerRosterId: entry.id }, result: null },
        );
        return entry;
    }

    async isQuizCompleted(): Promise<boolean> {
        const profile = await this.getProfile();
        return !!profile.quizCompletedAt;
    }

    /** The starter or the Partner a finished quiz still owes (`onboarding-owed.ts`). */
    async onboardingOwed(): Promise<OnboardingOwed | null> {
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        // `StoryStateService.hasBeat`, read raw: core does not import the story
        // feature. The story record's migration only ever ADDS `act1.tutorial`,
        // to a pre-v3 record that has `act1.awakening`, which counts here anyway.
        const beats = profile.story?.beats;
        return onboardingOwed({
            quizCompletedAt: profile.quizCompletedAt,
            partnerRosterId: profile.partnerRosterId,
            rosterIds: roster.map(entry => entry.id),
            storyBegun: beats?.['spine.act1.awakening'] === true,
            tutorialRecorded: beats?.['spine.act1.tutorial'] === true,
        });
    }

    // ─── roster ───

    async getRoster(): Promise<PmdRosterEntry[]> {
        return this.rosterIdentity.use(async () => {
            const collections = await this.db.collections();
            const docs = await collections.pmdRoster.find().exec();
            return docs.map(d => d.toJSON() as PmdRosterEntry);
        });
    }

    /** One member, by its roster id or one it had before the Guild Register named it. */
    async getRosterEntry(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.getRoster()).find(entry => entry.id === this.rosterIdentity.currentId(id));
    }

    /**
     * The leader and up to `MAX_PARTY_SLOT` more, ordered by slot. A member
     * in a slot past the cap (a save from the leader + 3 days) is demoted to
     * storage here (idempotent, fires once per such save).
     */
    async getParty(): Promise<PmdRosterEntry[]> {
        const roster = await this.getRoster();
        for (const member of roster.filter(r => r.partySlot > MAX_PARTY_SLOT)) {
            await this.updateRosterEntry(member.id, { partySlot: -1 });
            member.partySlot = -1;
        }
        return roster.filter(r => r.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
    }

    async getLeader(): Promise<PmdRosterEntry | undefined> {
        const roster = await this.getRoster();
        return roster.find(r => r.partySlot === 0);
    }

    /**
     * The leader, and the Pokémon the town draws the player as (the Town
     * look, `./town-look.ts`). Every town walker and the presence a party
     * sees in town read `look`; dungeons, the seal, the level and the stats
     * read `leader`. `look` falls back to the leader whenever the setting
     * names nobody on the roster, or the partner inside a fusion (doc 113 §3),
     * which is the look again once the two are separated.
     */
    async getTownLook(): Promise<TownLook> {
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        const leader = roster.find(entry => entry.partySlot === 0);
        const id = townLookIdOf(profile);
        if (!id || id === leader?.id || fusionLinks(roster).insideOf.has(id)) return { leader, look: leader };
        return { leader, look: roster.find(entry => entry.id === id) ?? leader };
    }

    /**
     * Pick the Town look at Chansey, or clear it (null: the town draws the
     * leader again, whoever leads). The leader itself may be picked, which
     * keeps its look in town after another Pokémon takes the lead. False,
     * writing nothing, when the id is not on the roster or is the partner
     * inside a fusion (doc 113 §3). The caller re-announces presence and marks
     * the save dirty, as the leader swap does.
     */
    async setTownLook(rosterId: string | null): Promise<boolean> {
        const target = rosterId;
        if (target !== null) {
            const roster = await this.getRoster();
            if (!roster.some(entry => entry.id === target) || fusionLinks(roster).insideOf.has(target)) return false;
        }
        await this.mutateProfile(current => {
            const settings = { ...(current.settings ?? {}) };
            if (target === null) {
                if (!(TOWN_LOOK_SETTING in settings)) return { patch: {}, result: null };
                delete settings[TOWN_LOOK_SETTING];
            } else {
                if (settings[TOWN_LOOK_SETTING] === target) return { patch: {}, result: null };
                settings[TOWN_LOOK_SETTING] = target;
            }
            return { patch: { settings }, result: null };
        });
        return true;
    }

    /** The dungeons starred on Set Out Exploring (`./favorite-dungeons.ts`). */
    async getFavoriteDungeons(): Promise<ReadonlySet<string>> {
        return favoriteDungeonsOf(await this.findProfile());
    }

    /**
     * Star a dungeon, or take its star off. Writes nothing when it already
     * is as asked. The caller marks the save dirty for sync.
     */
    async setFavoriteDungeon(dungeonId: string, favorite: boolean): Promise<void> {
        await this.mutateProfile(current => {
            const settings = withFavoriteDungeon(current, dungeonId, favorite);
            return { patch: settings ? { settings } : {}, result: null };
        });
    }

    /** The items starred in storage (`./favorite-items.ts`). */
    async getFavoriteItems(): Promise<ReadonlySet<string>> {
        return favoriteItemsOf(await this.findProfile());
    }

    /**
     * Star an item, or take its star off. False when the list has no room
     * for another star; nothing is written then, nor when it already is as
     * asked. The caller marks the save dirty for sync.
     */
    async setFavoriteItem(itemId: string, favorite: boolean): Promise<boolean> {
        return this.mutateProfile(current => {
            const settings = withFavoriteItem(current, itemId, favorite);
            if (settings === 'full') return { patch: {}, result: false };
            return { patch: settings ? { settings } : {}, result: true };
        });
    }

    /** Do the starred items stay in the bag when the whole bag is stored? (`./favorite-items.ts`) */
    async getKeepFavorites(): Promise<boolean> {
        return keepsFavorites(await this.findProfile());
    }

    /** Turn that switch. The caller marks the save dirty for sync. */
    async setKeepFavorites(keep: boolean): Promise<void> {
        await this.mutateProfile(current => {
            const settings = withKeepFavorites(current, keep);
            return { patch: settings ? { settings } : {}, result: null };
        });
    }

    /** How many Pokémon this player owns — the cap meter's numerator. */
    async getRosterCount(): Promise<number> {
        const collections = await this.db.collections();
        return collections.pmdRoster.count().exec();
    }

    /**
     * Roster cap (doc 28 §4): `BALANCE.rosterCap`, mirroring the contracts'
     * REGISTER_CONFIG.rosterCap. Every acquisition point asks BEFORE it takes
     * the Pokémon, so the refusal can name the remedy (Set free) instead of
     * dropping a recruit on the floor.
     */
    async getRosterUsage(): Promise<{ used: number; cap: number; free: number }> {
        const used = await this.getRosterCount();
        const cap = BALANCE.rosterCap;
        return { used, cap, free: Math.max(0, cap - used) };
    }

    /** Is there room for one more? False = the caller must refuse and say so. */
    async canAddToRoster(): Promise<boolean> {
        return (await this.getRosterCount()) < BALANCE.rosterCap;
    }

    private async isHoused(
        recruit: { id: string; species: string; origin: RosterOrigin },
        roster: readonly PmdRosterEntry[],
    ): Promise<boolean> {
        return housingFor(recruit, await this.campHousing(roster)).housed;
    }

    /** Whether a roster entry already stands under this id (a replay takes no room). */
    private async rosterHolds(id: string): Promise<boolean> {
        return (await this.getRoster()).some(entry => entry.id === id);
    }

    async addToRoster(
        species: string,
        level: number,
        opts: {
            moves?: string[];
            isBossRecruit?: boolean;
            shiny?: boolean;
            toStorage?: boolean;
            /**
             * Use this id instead of a generated one — the Trade Post
             * withdrawal path passes the SERVER uuid (doc 24 §5), so the same
             * registered mon can never exist twice under two local ids.
             * Re-adding an existing id is a no-op that returns the entry.
             */
            id?: string;
            /** How it joined (doc 28 §3); omitted reads as 'unfiled'. */
            origin?: RosterOrigin;
            /** The Vault uuid this member was withdrawn under. */
            vaultId?: string;
            /**
             * The register uuid a slot grant reserved (doc 28 §3.1.4). Only
             * `RegistryService.acceptGrant` passes it, together with `id`
             * equal to it and the granted coat and gender.
             */
            acquisitionKey?: string;
            /**
             * The exact form it arrived as from another game (a Minecraft
             * Bring copies the register row's); omitted or null = shown as
             * itself.
             */
            arrivedAs?: ArrivedAs | null;
            /**
             * Omitted = rolled for the species. `null` = genderless by
             * decree, never rolled: a server-granted identity says so for a
             * genderless species, and a local roll must not overrule it.
             */
            gender?: 'M' | 'F' | null;
            iq?: number;
            /** Total XP to start from; omitted is 0 (the floor of level 1). */
            xp?: number;
            /** What it arrives holding; omitted is nothing. A player gift's spec may name one. */
            heldItem?: string | null;
            /** Vitamin boosts it arrives with (a player gift's spec); omitted is none. */
            statBoosts?: PmdRosterEntry['statBoosts'];
            /**
             * The register's own seal date, for a Pokémon the SERVER minted
             * before it reached this save — a brobot arrival (brobot migration
             * plan §4), whose `id` is already the register uuid. Present means
             * `registered: true`; nothing else may set the seal here (doc 28).
             */
            registeredAt?: string;
            /**
             * Which prize rule this acquisition is claiming, if it is a prize
             * at all — and the ONLY thing that puts a recruit in the unlock
             * audit ledger. Set by the three places a prize is actually won:
             * the Pit's arena victory (`pit-trial`), the raid legendary
             * (`weekly-raid`) and `RegistryService.claimPrize`, which carries
             * whichever of the two the held prize was won under (and nothing
             * for a held recruit that was no prize).
             *
             * Deliberately NOT derived from `origin`. `boss` is also the
             * ordinary story boss recruit (`maybeRecruitBoss`), which has no run
             * and is no prize; reading `boss` as `pit-trial` sent every one of
             * those to the server as a Pit trial with no floor, and each came
             * back `prize-floor-impossible` (Sentry 7749663525, 2026-09-24).
             */
            prizeSource?: PrizeSource;
            /**
             * The run this one was WON in — dungeon, floor and the party's
             * shared run seed. Every `prizeSource` carries it, because the
             * unlock audit ledger's one hard rule about a recruit is that a
             * shiny boss prize has to come off a floor that can hold a boss
             * arena (owner 2026-09-21).
             */
            run?: UnlockRunRef;
            /**
             * The quiz sitting's nature, for a quiz starter that is one of the
             * two it suits (`completeQuiz`, `quizNatureFor`). Nothing else
             * passes it.
             */
            quizNature?: string;
            /**
             * A Spinda's spot seed (doc 94 §7), kept as given: a recruit seen
             * with a pattern, a trade that carries one. Omitted, or not a
             * seed (`isSpotSeed`), a Spinda rolls its own here, once, which
             * covers every way a Pokémon joins (a gift, an egg, the vault, a
             * raid, Minecraft, brobot). Ignored for any other species.
             */
            spotSeed?: number;
        } = {},
    ): Promise<PmdRosterEntry> {
        const collections = await this.db.collections();
        const roster = await this.getRoster();
        if (opts.id) {
            const existing = roster.find(r => r.id === opts.id);
            if (existing) return existing;
        }
        let slot = opts.toStorage ? -1 : nextPartySlot(roster.map(r => r.partySlot));
        // Doc 64: a recruit can always be KEPT, but one whose habitat is not
        // owned rests in storage until it has a camp. The leader slot is
        // never refused (a save is never left without a leader), and the
        // story anchors arrive housed. A caller that names no origin is a
        // legacy or test path and keeps its old placement.
        if (slot > 0 && opts.origin && !(await this.isHoused({ id: opts.id ?? '', species, origin: opts.origin }, roster))) slot = -1;
        const gender = opts.gender === undefined ? rollGender(species) : opts.gender;
        const spotSeed = hasSpotPattern(species) ? (isSpotSeed(opts.spotSeed) ? opts.spotSeed : rollSpotSeed()) : null;
        const entry: PmdRosterEntry = {
            id:
                opts.id ??
                `${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
            species,
            // The species' own number, never its sprite's: that is '0000' for
            // a species the CDN has no sprite of (`dex-no-repair.ts`).
            dexNo: getPMDSpecies(species)?.num ?? 0,
            // Never above the cap, whoever computed the level: a recruit,
            // a trial prize or a grant over it (a level-105 Pit shiny,
            // Discord 2026-12-12) made a row the save contract refuses, and
            // `level-cap-repair.ts` only mends it on the next open.
            level: Math.min(MAX_LEVEL, level),
            xp: opts.xp ?? 0,
            moves: opts.moves ?? [],
            heldItem: opts.heldItem ?? null,
            partySlot: slot,
            isBossRecruit: opts.isBossRecruit ?? false,
            ...(opts.shiny ? { shiny: true } : {}),
            ...(gender ? { gender } : {}),
            ...(opts.iq ? { iq: opts.iq } : {}),
            ...(opts.statBoosts && Object.keys(opts.statBoosts).length > 0 ? { statBoosts: { ...opts.statBoosts } } : {}),
            ...(opts.origin ? { origin: opts.origin } : {}),
            ...(opts.vaultId ? { vaultId: opts.vaultId } : {}),
            ...(opts.acquisitionKey ? { acquisitionKey: opts.acquisitionKey } : {}),
            ...(opts.arrivedAs ? { arrivedAs: { id: opts.arrivedAs.id, name: opts.arrivedAs.name } } : {}),
            ...(opts.quizNature ? { quizNature: opts.quizNature } : {}),
            ...(spotSeed !== null ? { spotSeed } : {}),
            ...(opts.registeredAt ? { registered: true, registeredAt: opts.registeredAt } : {}),
            // Strictly after the newest recruit, so newest-first is the order
            // they joined in even within one millisecond (`recruit-order.ts`).
            recruitedAt: nextRecruitedAt(roster),
        };
        try {
            await collections.pmdRoster.insert(entry);
        } catch (error) {
            // Another tab wrote this very id since the read above: that is
            // the entry, and there is never a second one.
            const written = opts.id ? await collections.pmdRoster.findOne(opts.id).exec() : null;
            if (!written) throw error;
            return written.toJSON() as PmdRosterEntry;
        }
        // Prizes only. An ordinary recruit — wild, or a story boss moved to
        // join — is not an unlock: it happens everywhere, which is the point
        // of it, and a ledger row per recruitment would bury the handful that
        // mean something under thousands that do not. The two
        // that DO mean something are the ones with a floor rule behind them:
        // the weekly raid legendary and the Pit's shiny boss trial (owner
        // 2026-09-21), and the caller that won one says so (`prizeSource`).
        if (opts.prizeSource) {
            await this.unlockLedger.record(
                'recruit',
                entry.id,
                await this.unlockLedger.snapshot(await this.getProfile(), {
                    prizeSource: opts.prizeSource,
                    ...(opts.run ? { run: opts.run } : {}),
                }),
            );
        }
        // One that comes with a boost above the limit (a gift, a Pokémon home
        // from Minecraft) gives the extra back here.
        if (boostReturns(entry.species, entry.statBoosts).length > 0) {
            await this.returnExtraBoosts();
            return (await this.getRoster()).find(member => member.id === entry.id) ?? entry;
        }
        return entry;
    }

    /**
     * Set free (doc 28 §4). Removes entries from the roster and reports what
     * it refused, so the UI can say WHY rather than silently doing nothing.
     *
     * The story cast anchors are unfreeable, full stop: the hero and the
     * partner are the two roster ids the whole story record points at (doc 13
     * §13), and releasing one would leave every beat that names them pointing
     * at nothing. A party member CAN be freed — it just leaves its slot.
     *
     * Registered releases still have to reach the register; that's the
     * caller's job (RegistryService.release), because only it can queue the
     * call when the network is gone.
     */
    async removeFromRoster(ids: readonly string[]): Promise<ReleaseOutcome> {
        const collections = await this.db.collections();
        const profile = await this.getProfile();
        const outcome: ReleaseOutcome = { freed: [], refused: [] };
        await this.settleAsksOf(ids);
        await this.settleKeptOf(ids);
        for (const id of ids) {
            if (id === profile.heroRosterId) {
                outcome.refused.push({ id, reason: 'hero' });
                continue;
            }
            if (id === profile.partnerRosterId) {
                outcome.refused.push({ id, reason: 'partner' });
                continue;
            }
            const doc = await collections.pmdRoster.findOne(id).exec();
            if (!doc) {
                outcome.refused.push({ id, reason: 'missing' });
                continue;
            }
            const entry = doc.toJSON() as PmdRosterEntry;
            await doc.remove();
            outcome.freed.push(entry);
        }
        // What the profile held for each of them goes too: the accessories
        // it wore and its camp plea (`freed-pokemon-records.ts`). Kept, they
        // grew both records with every Pokémon ever had, toward the
        // contract's key limit.
        const freedIds = outcome.freed.map(entry => entry.id);
        if (freedIds.length > 0) {
            await this.mutateProfile(current => ({ patch: withoutFreedRecords(current, freedIds) ?? {}, result: null }));
        }
        return outcome;
    }

    /**
     * Before `ids` leave the roster: one that joined out of a parked run's
     * question while the page closed before saying so is marked now, because
     * the roster is about to stop saying it (`joinShiny`).
     */
    private async settleAsksOf(ids: readonly string[]): Promise<void> {
        // (`?.`: some specs' doubles of the database have no parked runs.)
        for (const { recruitAsks, dungeonId, runSeed, ...salts } of (await this.db.listRunStates?.()) ?? []) {
            for (const { floor, draw, species } of recruitAsks ?? []) {
                const met: ShinyMet = { dungeonId, runSeed, coatSalt: coatSaltOn(salts, floor) ?? 0, floor, draw };
                const id = shinyRosterId(met, species);
                if (ids.includes(id) && (await this.rosterHolds(id))) await this.noteShinyTaken(met);
            }
        }
    }

    /**
     * And one whose yes is still kept to be written (`KeptRecruitsStore`)
     * joined, or it could not leave: it is written, so it never comes back.
     */
    private async settleKeptOf(ids: readonly string[]): Promise<void> {
        if (!BALANCE.recruitReceipts) return;
        const held = new Set((await this.getRoster()).map(entry => entry.id));
        await this.mutateTownRecords(({ pendingReceipts }) => {
            const rows = waitingRowsOf(pendingReceipts);
            const joined = rowsToJoin(rows).map(row => row.id).filter(id => ids.includes(id) && held.has(id));
            return { patch: joined.length > 0 ? { pendingReceipts: withJoined(rows, joined) } : {}, result: undefined };
        });
    }

    /**
     * Drop the per-Pokémon profile keys a save already holds for Pokémon no
     * longer on its roster (`freed-pokemon-records.ts`): the ones
     * `removeFromRoster` left behind before it cleaned up after itself. Once
     * per save, stamped with `FREED_RECORDS_PRUNED_FLAG`; called on hub
     * entry. A save with no roster yet (before the quiz) is left unstamped.
     *
     * The profile is read before the roster on purpose (`orphanRecordKeys`).
     * Returns how many keys it dropped.
     */
    async pruneFreedPokemonRecords(): Promise<number> {
        const profile = await this.getProfile();
        if (profile.storyFlags[FREED_RECORDS_PRUNED_FLAG]) return 0;
        const roster = await this.getRoster();
        if (roster.length === 0) return 0;
        const keys = orphanRecordKeys(profile, new Set(roster.map(entry => entry.id)));
        return this.mutateProfile(current => {
            if (current.storyFlags[FREED_RECORDS_PRUNED_FLAG]) return { patch: {}, result: 0 };
            const dropped = dropOrphanRecords(current, keys);
            const count =
                keys.settings.filter(key => key in (current.settings ?? {})).length +
                keys.storyFlags.filter(key => key in current.storyFlags).length;
            const storyFlags = { ...(dropped?.storyFlags ?? current.storyFlags), [FREED_RECORDS_PRUNED_FLAG]: true };
            return { patch: { ...(dropped?.settings ? { settings: dropped.settings } : {}), storyFlags }, result: count };
        }, { housekeeping: true });
    }

    /**
     * The player's Set free, from Chansey's desk (owner 2026-12-06): the
     * roster delete of `removeFromRoster`, with two things a player is owed
     * that a transfer is not.
     *
     * - **A held item goes to storage**, never with the Pokémon. It is
     *   banked (`bankToStorage`): what fits under the item's limit stores
     *   normally and the rest waits in the locked bin, so a full storage
     *   cannot eat it. A STUCK item comes off too: the Pokémon it was stuck
     *   to is gone, and the item was the player's before it stuck.
     * - **The leader is refused** (`leader`): a save always has one, and the
     *   desk asks the player to pick the next leader rather than picking it
     *   for them. (A transfer takes the leader and refills the slot itself,
     *   `dropAwayElsewhere`.)
     * - **A fused pair is refused** (`fused`, doc 113 §3), both of them, even
     *   asked for together: the player separates them first.
     *
     * One storage mutation for the lot, so a save swapped mid-release does
     * not get half of it.
     *
     * `thanksAt` (`ServerClock.now()`) also owes the player the Gummis for the
     * spare duplicates among them (`duplicateThanks`, doc 28 §6), worked out
     * from what was really freed. Only the team desk passes it: a pond catch
     * let go on its card pays nothing. The caller delivers `thanks` through
     * `ItemGrantService`.
     */
    async releaseFromRoster(
        ids: readonly string[],
        opts: { readonly thanksAt?: Date } = {},
    ): Promise<PlayerReleaseOutcome> {
        return (
            (await this.storageMutation(() => this.releaseFromRosterOwned(ids, opts.thanksAt))) ?? {
                freed: [],
                refused: ids.map(id => ({ id, reason: 'missing' as const })),
                stored: [],
                thanks: null,
            }
        );
    }

    private async releaseFromRosterOwned(ids: readonly string[], thanksAt?: Date): Promise<PlayerReleaseOutcome> {
        const collections = await this.db.collections();
        const { heroRosterId, partnerRosterId } = await this.getProfile();
        const fusions = fusionLinks(await this.getRoster());
        const refusedHere: ReleaseOutcome['refused'] = [];
        const rest: string[] = [];
        for (const id of ids) {
            // An anchor says why it is an anchor (removeFromRoster's
            // refusal), even when it is leading too.
            const anchor = id === heroRosterId || id === partnerRosterId;
            const doc = anchor ? null : await collections.pmdRoster.findOne(id).exec();
            if (doc?.partySlot === 0) refusedHere.push({ id, reason: 'leader' });
            else if (!anchor && fusedWithWhom(fusions, id)) refusedHere.push({ id, reason: 'fused' });
            else rest.push(id);
        }
        const outcome = await this.removeFromRoster(rest);
        const stored: string[] = [];
        for (const entry of outcome.freed) {
            const item = entry.heldItem;
            if (!item || !getItemDef(item)) continue;
            await this.bankToStorageOwned(item, 1);
            stored.push(item);
        }
        const thanks = thanksAt ? await this.oweSpareThanksOwned(outcome.freed, thanksAt) : null;
        return { freed: outcome.freed, refused: [...refusedHere, ...outcome.refused], stored, thanks };
    }

    /**
     * What `releaseFromRoster` would give for these ids now, for the
     * confirmation to say first. Whoever a release refuses is counted as
     * staying, as the release itself will find.
     */
    async previewSpareThanks(ids: readonly string[], now: Date): Promise<DuplicateThanks | null> {
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        const asked = new Set(ids);
        const fusions = fusionLinks(roster);
        const goes = (entry: PmdRosterEntry) =>
            asked.has(entry.id) &&
            !fusedWithWhom(fusions, entry.id) &&
            entry.id !== profile.heroRosterId &&
            entry.id !== profile.partnerRosterId &&
            entry.partySlot !== 0;
        const today = spareThanksToday(parseSpareThanks(profile.settings?.[SPARE_THANKS_SETTING]), now);
        return duplicateThanks(roster.filter(goes), roster.filter(entry => !goes(entry)), today.given);
    }

    /**
     * Count the Gummis for these freed Pokémon against the day and owe them,
     * once. ONE profile commit holds the day's count and what is owed; the
     * grant row comes after it, and what is owed is then struck off
     * (`settleSpareThanksOwned`). A tab that closes in between finishes on
     * the next `ItemGrantService.drain`, under the same grant id.
     *
     * The Pokémon are gone by now, so nothing here may fail the release: an
     * error is logged and the release stands without (or before) its thanks.
     * The caller holds the save queue.
     */
    private async oweSpareThanksOwned(freed: readonly PmdRosterEntry[], now: Date): Promise<OwedSpareThanks | null> {
        if (freed.length === 0) return null;
        try {
            // An earlier release's, first: this one writes over its record.
            await this.settleSpareThanksOwned();
            const left = await this.getRoster();
            const grantId = `spare-thanks:${mintId()}`;
            const owed = await this.mutateProfile<OwedSpareThanks | null>(current => {
                const record = parseSpareThanks(current.settings?.[SPARE_THANKS_SETTING]);
                const today = spareThanksToday(record, now);
                const thanks = duplicateThanks(freed, left, today.given);
                const gives = thanks && thanks.count > 0 ? { grantId, itemId: thanks.itemId, qty: thanks.count } : null;
                // A stamp ahead of today is brought back even when nothing is
                // given, or its count would be charged again tomorrow.
                if (!gives && record.day <= today.day) return { patch: {}, result: null };
                const next = formatSpareThanks({ ...today, given: today.given + (gives?.qty ?? 0), owed: gives });
                return { patch: { settings: { ...current.settings, [SPARE_THANKS_SETTING]: next } }, result: gives };
            });
            if (owed) await this.settleSpareThanksOwned();
            return owed;
        } catch (error) {
            this.logger.warn('save/spare-thanks', error);
            return null;
        }
    }

    /** Put Gummis a closed tab left counted but not owed into the grant ledger. */
    async settleSpareThanks(): Promise<void> {
        await this.storageMutation(() => this.settleSpareThanksOwned());
    }

    private async settleSpareThanksOwned(): Promise<void> {
        const owed = parseSpareThanks((await this.findProfile())?.settings?.[SPARE_THANKS_SETTING]).owed;
        if (!owed) return;
        await this.grants.enqueueOwned({ id: owed.grantId, itemId: owed.itemId, qty: owed.qty, source: 'spares' }, () => true);
        await this.mutateProfile(current => {
            const record = parseSpareThanks(current.settings?.[SPARE_THANKS_SETTING]);
            if (record.owed?.grantId !== owed.grantId) return { patch: {}, result: null };
            const settled = formatSpareThanks({ ...record, owed: null });
            return { patch: { settings: { ...current.settings, [SPARE_THANKS_SETTING]: settled } }, result: null };
        }, { housekeeping: true });
    }

    /**
     * Drop the roster entries whose register row another game now holds
     * (brobot migration plan §4): the Pokémon was sent back to the Twitch
     * bot, or on to Minecraft — possibly from another device — and a Pokémon
     * may exist in one game at a time. `SyncService` calls this with a PUT's
     * `awayInBrobot` and `awayInMinecraft`; the server has already left them
     * out of the blob it stored, and a local copy that survived would ride
     * the next push straight back in.
     *
     * Not a release: nothing is queued for the register, whose row is still
     * `active` and comes back on the next Bring. Party members go too — they
     * are not here to fight — and a vacated leader slot is filled from the
     * hero (or, failing that, whoever is left in the party), so a save is
     * never left without a leader. The cast anchors are refused exactly as
     * `removeFromRoster` refuses them: a hero cannot have come from brobot
     * or gone to Minecraft, so an id naming one is a server bug, not an
     * instruction.
     *
     * Returns the entries actually removed, so the caller says so once.
     */
    async dropAwayElsewhere(ids: readonly string[]): Promise<PmdRosterEntry[]> {
        if (ids.length === 0) return [];
        const outcome = await this.removeFromRoster(ids);
        if (outcome.freed.some(entry => entry.partySlot === 0)) {
            const roster = await this.getRoster();
            const { heroRosterId } = await this.getProfile();
            const next =
                roster.find(r => r.id === heroRosterId) ??
                roster.filter(r => r.partySlot > 0).sort((a, b) => a.partySlot - b.partySlot)[0];
            if (next) await this.updateRosterEntry(next.id, { partySlot: 0 });
        }
        return outcome.freed;
    }

    /**
     * Put the party back in order after server rows replaced local ones (doc
     * 96 §4.1): each row brings its own `partySlot`, so one can leave the team
     * without a leader, or put two Pokémon in one slot. `adopted` are the ids
     * whose rows just arrived; they keep their slots (`partySlotRepairs`).
     */
    async settlePartySlots(adopted: readonly string[]): Promise<void> {
        const [roster, profile] = await Promise.all([this.getRoster(), this.findProfile()]);
        for (const { id, partySlot } of partySlotRepairs(roster, profile?.heroRosterId ?? null, adopted)) {
            await this.updateRosterEntry(id, { partySlot });
        }
    }

    /**
     * Adopt the register's uuid for a roster entry (doc 28 §1). RxDB primary
     * keys are immutable, so this is a remove + insert of the same document
     * under the new id — and the cast anchors move with it, or the hero would
     * become a stranger the moment the mint landed.
     *
     * Returns the entry under its new id, or null when it had already gone
     * (freed while the mint was in flight — the release call settles it), or
     * when another roster entry already holds the register's id: two entries
     * never share one id, and the one already holding it keeps it.
     *
     * `expect`, when given, is asked about the entry as it is read here and
     * a false answer seals nothing (null again): a wild recruit's grant seals
     * only the Pokémon it was accepted as (doc 28 §3.1.9), and asking at the
     * read rather than before the call leaves no gap for it to change in.
     *
     * A run may be in play with this member in it, so the change is told
     * (`RosterIdentityService.renames`), the saved runs are renamed with it,
     * and a write still on its way under the old id finds the entry
     * (`RosterIdentityService.currentId`, asked inside its `use`).
     */
    async adoptRegisteredId(
        localId: string,
        serverId: string,
        registeredAt: string,
        expect?: (current: PmdRosterEntry) => boolean,
    ): Promise<PmdRosterEntry | null> {
        const adopted = await this.rosterIdentity.rekey(() => this.rekeyToRegistered(localId, serverId, registeredAt, expect));
        // After the re-key, never in it: the save queue may hold a roster write that waits for it.
        if (adopted && serverId !== localId) await this.renameInSavedRuns(localId, serverId);
        return adopted;
    }

    /**
     * The saved runs name the member by its new id too, or a resume would look
     * for the old one; so does a tutorial skip still to be settled, which the
     * next page recovers with no memory of the rename.
     */
    private async renameInSavedRuns(from: string, to: string): Promise<void> {
        const idOf = (id: string) => (id === from ? to : id);
        try {
            await this.storageMutation(async () => {
                const { pmdRunState } = await this.db.collections();
                for (const doc of await pmdRunState.find().exec()) {
                    const row = doc.toJSON() as PmdRunState;
                    if (withRunMemberIds(row, idOf) !== row) await doc.incrementalModify(current => withRunMemberIds(current, idOf));
                }
            });
        } catch (error) {
            // The entry has its register id, and the receipt is still to be settled for it.
            this.logger.warn('save/rename-in-saved-runs', error);
        }
    }

    private async rekeyToRegistered(
        localId: string,
        serverId: string,
        registeredAt: string,
        expect?: (current: PmdRosterEntry) => boolean,
    ): Promise<PmdRosterEntry | null> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(localId).exec();
        if (!doc) return null;
        const current = doc.toJSON() as PmdRosterEntry;
        if (expect && !expect(current)) return null;
        // The register's id is already ANOTHER entry's (a retake answered
        // with the hero's row). Re-keying this one onto it would remove it
        // and then fail the insert, losing the Pokémon; this one is not that
        // row's, so it stays as it is, unsealed.
        if (serverId !== localId && (await collections.pmdRoster.findOne(serverId).exec())) return null;
        // A Spinda saved before v17 draws the spots its id derives
        // (`spotSeedOf`); pinned here before the id changes, so a seal never
        // changes its pattern.
        const pinnedSpots =
            serverId !== localId && hasSpotPattern(current.species) && !isSpotSeed(current.spotSeed)
                ? spotSeedOf(current)
                : null;
        const next: PmdRosterEntry = {
            ...current,
            ...(pinnedSpots !== null ? { spotSeed: pinnedSpots } : {}),
            id: serverId,
            registered: true,
            registeredAt,
        };
        if (serverId !== localId) {
            // Before the remove, so the roster rows' push knows this delete for
            // a re-key and not a release (doc 96 §4.4).
            this.rosterIdentity.publishAdoption(localId);
            await doc.remove();
            await collections.pmdRoster.insert(next);
            await this.renamePartner(localId, serverId);
            // Both anchors are read and rewritten in one mutation: an empty
            // patch writes nothing, so the old length guard is gone.
            await this.mutateProfile(current => {
                const patch: Partial<Omit<PmdProfile, 'id'>> = {};
                const oldKey = accessorySettingsKey(localId);
                if (current.settings?.[oldKey] !== undefined) {
                    const settings = { ...current.settings, [accessorySettingsKey(serverId)]: current.settings[oldKey] };
                    delete settings[oldKey];
                    patch.settings = settings;
                }
                // The Town look names a roster id too, and follows its row.
                if (townLookIdOf(current) === localId) {
                    patch.settings = { ...(patch.settings ?? current.settings), [TOWN_LOOK_SETTING]: serverId };
                }
                // A Lycanroc's spent change of form names the row too (`hourFormFixedFlag`).
                const oldFlag = hourFormFixedFlag(localId);
                if (current.storyFlags[oldFlag] !== undefined) {
                    const storyFlags = { ...current.storyFlags, [hourFormFixedFlag(serverId)]: current.storyFlags[oldFlag] };
                    delete storyFlags[oldFlag];
                    patch.storyFlags = storyFlags;
                }
                if (current.heroRosterId === localId) patch.heroRosterId = serverId;
                if (current.partnerRosterId === localId) patch.partnerRosterId = serverId;
                return { patch, result: null };
            });
            this.rosterIdentity.publishRename({ from: localId, to: serverId });
        } else {
            await doc.incrementalPatch({ registered: true, registeredAt });
        }
        return next;
    }

    /** A fused Pokémon names its partner by roster id (`fusedWith`), and the partner's became another. */
    private async renamePartner(from: string, to: string): Promise<void> {
        const { pmdRoster } = await this.db.collections();
        for (const doc of await pmdRoster.find().exec()) {
            if (doc.fusedWith?.id !== from) continue;
            await doc.incrementalModify(current =>
                current.fusedWith?.id === from ? { ...current, fusedWith: { ...current.fusedWith, id: to } } : current);
        }
    }

    /**
     * A recruit already on the roster takes the identity the register granted
     * it (doc 28 §3.1.9 step 6): the reserved id, the granted coat and
     * gender, and everything else as it stands. RxDB primary keys are
     * immutable, so it is a second document: the granted one is written
     * first and the local one removed after, so a page that closes in
     * between has lost nothing, and calling this again finishes it
     * (`RegistryService.settleReplacedRecruits`). Null when neither is on the
     * roster any more.
     */
    async takeGrantedIdentity(localId: string, grant: AcquisitionSlotGrant): Promise<PmdRosterEntry | null> {
        const { pmdRoster } = await this.db.collections();
        const [local, granted] = await Promise.all([
            pmdRoster.findOne(localId).exec(),
            pmdRoster.findOne(grant.acquisitionKey).exec(),
        ]);
        let entry = granted ? (granted.toJSON() as PmdRosterEntry) : null;
        if (!entry && local) {
            const { shiny: _coat, gender: _gender, ...rest } = local.toJSON() as PmdRosterEntry;
            entry = {
                ...rest,
                id: grant.acquisitionKey,
                acquisitionKey: grant.acquisitionKey,
                ...(grant.shiny ? { shiny: true } : {}),
                // Evolved since into a species with no gender (Shedinja): it has none.
                ...(grant.gender && speciesGenders(rest.species).length > 0 ? { gender: grant.gender } : {}),
            };
            await pmdRoster.insert(entry);
        }
        if (local) {
            // Before the old document goes, so the note never names nobody
            await this.renamePartner(localId, grant.acquisitionKey);
            // A re-key and not a release, as in `adoptRegisteredId`
            this.rosterIdentity.publishAdoption(localId);
            await local.remove();
        }
        return entry;
    }

    /**
     * One page of the roster (doc 28 §7) — an RxDB
     * `.find().sort().skip().limit()`, so a thousand-entry roster never
     * materializes in a component.
     *
     * Species text and type narrow to an allow-list of species names FIRST
     * (the dex answers those, not the database), so skip/limit still cut a
     * full page and the page count is the truth.
     *
     * The `duplicates` filter is the exception: how many copies there are is
     * a question about the whole roster, which no mango selector can ask, so
     * it reads every entry and answers through `applyRosterQuery`.
     */
    async queryRoster(query: RosterQuery): Promise<RosterPage> {
        if (query.filters.duplicates) {
            return applyRosterQuery(await this.getRoster(), query, typeMembersFor(query.filters));
        }
        const collections = await this.db.collections();
        const speciesIn = resolveSpeciesFilter(query.filters);
        const pageSize = Math.max(1, query.pageSize);
        if (speciesIn !== null && speciesIn.length === 0) {
            return { rows: [], total: 0, page: 0, pageCount: 1, nextCursor: null };
        }
        // The mango query is built from plain data (roster-query.ts owns the
        // filter semantics); cast once, here, at the RxDB boundary.
        const selector = buildRosterSelector(
            query.filters,
            speciesIn,
        ) as MangoQuerySelector<PmdRosterEntry>;
        const total = await collections.pmdRoster.count({ selector }).exec();
        const page = clampPage(query.page, total, pageSize);
        const docs = await collections.pmdRoster
            .find({
                selector,
                sort: rosterMangoSort(query.sort) as MangoQuerySortPart<PmdRosterEntry>[],
                skip: page * pageSize,
                limit: pageSize,
            })
            .exec();
        return {
            rows: docs.map(d => d.toJSON() as PmdRosterEntry),
            total,
            page,
            pageCount: pageCountFor(total, pageSize),
            nextCursor: null,
        };
    }

    /**
     * The spare copies a mass select may mark (`roster-duplicates.ts`), across
     * every page of a view with these filters. Copies and keepers are decided
     * over the whole roster first and the filters only narrow the answer, so
     * the keeper is the same Pokémon whatever the view shows.
     */
    async spareDuplicates(filters: RosterFilters): Promise<PmdRosterEntry[]> {
        const [profile, roster] = await Promise.all([this.findProfile(), this.getRoster()]);
        const typeMembers = typeMembersFor(filters);
        return spareDuplicates(roster, profile ?? {}).filter(entry =>
            matchesRosterFilters(entry, filters, typeMembers),
        );
    }

    // ─── town records (doc 19 / doc 28 §5) — THE owner of pmdTownRecords ───
    //
    // One document, six facilities, one writer. DatabaseService used to carry
    // a second copy of this pair; two whole-document read-modify-writes over
    // one singleton row meant a dojo win that read the doc, awaited, and
    // upserted could restore a `pendingRegistrations` the registry had just
    // emptied — replaying a stale mint queue, which importBlob below calls out
    // as the thing that "would seal Pokémon this save never had". The mirror
    // case loses the player's belt.
    //
    // Single-sourcing alone would not have fixed that: a lost update is still
    // a lost update from one copy. So every write goes through
    // `mutateTownRecords`, which serialises on a promise chain and hands the
    // mutator the CURRENT document — the read and the write it is derived
    // from cannot be split by another writer.

    /** Pending town-records writes, tail-to-head. The serialisation point. */
    private townRecordsWrites: Promise<unknown> = Promise.resolve();

    /**
     * Read the town-records doc, creating it on first use. Reads of an
     * EXISTING document are NOT queued: a read that observed a write in
     * flight would still be stale by the time the caller acted on it, so
     * anything that intends to write must use `mutateTownRecords` and read
     * inside the critical section instead.
     *
     * Creating it is a write, though, and it queues — `getProfile`'s fix,
     * for the same reason (audit 2026-09-11 S3). The read-only callers
     * (`hasCollected`, `getYardRecords`, the fishing log) all miss together
     * on a fresh save, and an unqueued find-or-insert means two of them
     * insert `main` and the second takes a CONFLICT.
     */
    async getTownRecords(): Promise<PmdTownRecords> {
        const collections = await this.db.collections();
        const existing = await collections.pmdTownRecords.findOne(TOWN_RECORDS_ID).exec();
        if (existing) return withTownRecordsDefaults(existing.toJSON() as PmdTownRecords);
        return this.queueTownRecordsWrite(() => this.readOrCreateTownRecords());
    }

    /**
     * The find-or-insert itself, WITHOUT queueing — callers must already hold
     * the lock. Re-reads first, because by the time the queue reaches it the
     * writer ahead may have created (or imported) the document.
     *
     * A miss followed by a CONFLICT on the insert (another tab's first-use
     * insert, or a stale collection cache) returns the stored document, as
     * `readOrCreateProfile` does (`storedDocOnConflict`, PMD-ONLINE-4J).
     */
    private async readOrCreateTownRecords(): Promise<PmdTownRecords> {
        const collections = await this.db.collections();
        const existing = await collections.pmdTownRecords.findOne(TOWN_RECORDS_ID).exec();
        if (existing) return withTownRecordsDefaults(existing.toJSON() as PmdTownRecords);
        const fresh: PmdTownRecords = {
            id: TOWN_RECORDS_ID,
            pendingRegistrations: [],
            pendingAcquisitions: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            collectedIds: [],
            attestation: null,
            updatedAt: new Date().toISOString(),
        };
        try {
            await collections.pmdTownRecords.insert(fresh);
        } catch (error) {
            const stored = storedDocOnConflict<PmdTownRecords>(error, TOWN_RECORDS_ID);
            if (!stored) throw error;
            return withTownRecordsDefaults(stored);
        }
        return fresh;
    }

    /**
     * Serialised read-modify-write over the town-records doc.
     *
     * `mutate` is called with the document as it is at the front of the
     * queue and returns the fields to merge plus whatever the caller needs
     * back (tickets paid, a refusal, the queue it just drained). It runs to
     * completion before the next mutation reads, so two town features can
     * never derive patches from the same snapshot.
     *
     * `mutate` must stay synchronous and pure — awaiting inside it would
     * reopen the window this exists to close.
     */
    async mutateTownRecords<T>(
        mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
    ): Promise<T> {
        return (await this.commitTownRecords(mutate)).result;
    }

    /**
     * Merge a patch into the town-records doc (facility keys are optional).
     *
     * Safe against a sibling facility even though the patch was computed
     * outside the lock: the merge happens against a fresh read inside it, so
     * only the keys this caller named can move. A caller deriving a patch
     * from its OWN earlier read still wants `mutateTownRecords`.
     */
    async updateTownRecords(patch: Partial<Omit<PmdTownRecords, 'id'>>): Promise<PmdTownRecords> {
        return (await this.commitTownRecords(() => ({ patch, result: null }))).records;
    }

    /**
     * `boss` joined this save, or its Pit trial paid (`boss-taken.ts`): said
     * apart from the parked run, so giving the run up does not forget it.
     * `taken` false takes it back, for a hand-over that then failed.
     */
    async noteBossTaken(boss: BossMet, taken: boolean): Promise<void> {
        await this.mutateTownRecords(current => ({
            patch: { bossesTaken: withBossTaken(current.bossesTaken, boss, taken) },
            result: undefined,
        }));
    }

    /** Was this save already given `boss`, on this very run? */
    async wasBossTaken(boss: BossMet): Promise<boolean> {
        return bossWasTaken((await this.getTownRecords()).bossesTaken, boss);
    }

    /**
     * A wild shiny said yes to the player's yes: write it, once. It joins
     * under an id of its own on this run (`shinyRosterId`), so asking twice,
     * in two tabs or after a page that closed half way, finds the one
     * already there. Null when it joined before and has left the roster
     * since. `noteShinyTaken` follows, once it is written.
     */
    async joinShiny(
        met: ShinyMet,
        recruit: { species: string; level: number; moves: string[]; spotSeed?: number; gender?: 'M' | 'F' | null },
        toStorage = false,
    ): Promise<PmdRosterEntry | null> {
        const id = shinyRosterId(met, recruit.species);
        if (await this.wasShinyTaken(met)) return (await this.getRoster()).find(entry => entry.id === id) ?? null;
        return this.addToRoster(recruit.species, recruit.level, {
            id,
            moves: recruit.moves,
            shiny: true,
            ...(recruit.spotSeed !== undefined ? { spotSeed: recruit.spotSeed } : {}),
            ...(recruit.gender !== undefined ? { gender: recruit.gender } : {}),
            ...(toStorage ? { toStorage } : {}),
            origin: 'wild',
        });
    }

    /** Did this shiny already join this save, whether or not the run's own row got to say so? */
    async hasShinyJoined(met: ShinyMet, species: string): Promise<boolean> {
        return (await this.wasShinyTaken(met)) || (await this.rosterHolds(shinyRosterId(met, species)));
    }

    /** That shiny joined: said on the save, which outlives the parked run and the Pokémon's stay on the roster. */
    async noteShinyTaken(met: ShinyMet): Promise<void> {
        await this.mutateTownRecords(current => ({
            patch: shinyWasTaken(current.bossesTaken, met) ? {} : { bossesTaken: withShinyTaken(current.bossesTaken, met) },
            result: undefined,
        }));
    }

    async wasShinyTaken(met: ShinyMet): Promise<boolean> {
        return shinyWasTaken((await this.getTownRecords()).bossesTaken, met);
    }

    /** The shinies of `run` that already joined this save. */
    async shiniesTaken(run: RunMet): Promise<ShinyCoat[]> {
        return shiniesTakenOn((await this.getTownRecords()).bossesTaken, run);
    }

    private commitTownRecords<T>(
        mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
    ): Promise<{ records: PmdTownRecords; result: T }> {
        return this.queueTownRecordsWrite(async () => {
            const collections = await this.db.collections();
            // `readOrCreateTownRecords`, not `getTownRecords` — we are already
            // inside the lock, and a create through `getTownRecords` would
            // queue behind itself.
            const current = await this.readOrCreateTownRecords();
            const { patch, result } = mutate(current);
            // A mutator that declines (an already-claimed ack, an updater
            // handed back what it was given) writes nothing at all — not even
            // a fresh `updatedAt`.
            if (Object.keys(patch).length === 0) return { records: current, result };
            const records: PmdTownRecords = {
                ...current,
                ...patch,
                id: TOWN_RECORDS_ID,
                updatedAt: new Date().toISOString(),
            };
            await collections.pmdTownRecords.upsert(records);
            return { records, result };
        });
    }

    /** Put a pmdTownRecords write (or the first-use create) at the tail of the queue. */
    private queueTownRecordsWrite<T>(run: () => Promise<T>): Promise<T> {
        // `then(run, run)` and a swallowed tail: one failed write (a full
        // disk, a mutator that threw) must not wedge every later town write
        // behind a permanently rejected promise. The caller still sees its
        // own rejection — only the chain is healed.
        const queued = this.townRecordsWrites.then(run, run);
        this.townRecordsWrites = queued.then(
            () => undefined,
            () => undefined,
        );
        return queued;
    }

    /**
     * Write what a run, a dialog or a repair changed about a member. `moves`
     * may come off a body in a fused form (doc 113 §2): they are saved under
     * their plain names (`plainMoves`), whoever writes them, so the save and
     * the server never hear of Black Kyurem's Fusion Bolt.
     */
    async updateRosterEntry(
        id: string,
        patch: Partial<
            Pick<
                PmdRosterEntry,
                | 'level'
                | 'xp'
                | 'moves'
                | 'pp'
                // Move links (doc 30 §1.6) travel with `moves`: the relearner
                // writes both together, and so does the end of a run.
                | 'moveLinks'
                | 'heldItem'
                | 'heldItemSticky'
                | 'partySlot'
                | 'iq'
                | 'statBoosts'
                // A parked save put back (`SceneLedgerStageService`): the
                // cloud blob does not carry it, so the park keeps it beside.
                | 'quizNature'
            >
        >,
        isActive?: () => boolean,
    ): Promise<void> {
        if (isActive) {
            const owner = this.captureReturnOwnership(isActive);
            await this.db.withSaveMutation(owner.generation, owner.active, async owned => {
                await this.rosterIdentity.use(async () => {
                    const { pmdRoster } = await this.db.collections();
                    if (!owned()) return;
                    const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
                    if (!doc || !owned()) return;
                    // RxDB may queue this behind another row mutation. Check at
                    // execution too, not just when the document was looked up.
                    await doc.incrementalModify(current => owned() ? { ...current, ...withPlainMoves(current, patch) } : current);
                });
            });
            return;
        }
        await this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            if (doc) await doc.incrementalPatch(withPlainMoves(doc, patch));
        });
    }

    /**
     * Put the held slots of a parked run's members back as the run was
     * parked, once, and leave them to the roster from then on
     * (`parked-hands.ts`). After a Save & leave they already are; after a
     * reload they can be a give or a take ahead of the parked bag. Called on
     * the way into town, before anything there reads or changes a held item,
     * and before a run is built again from its own row. Never with that run
     * in play. The slots go first and the row's mark after, so a page that
     * dies in between does the same again.
     */
    async settleParkedHands(): Promise<void> {
        await this.storageMutation(async () => {
            const rows = (await this.db.listRunStates()).filter(hasLiveHands);
            if (rows.length === 0) return;
            const { storyFlags } = await this.getProfile();
            const { pmdRoster, pmdRunState } = await this.db.collections();
            for (const row of rows) {
                const hands = liveHands(row, storyFlags);
                if (hands.length === 0) continue;
                for (const { rosterId, heldItem } of hands) {
                    await this.rosterIdentity.use(async () => {
                        // Gone from the roster, its slot went with it
                        const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(rosterId)).exec();
                        if (doc && (doc.heldItem ?? null) !== heldItem) {
                            await doc.incrementalModify(entry => withHand(entry, heldItem));
                        }
                    });
                }
                const parked = await pmdRunState.findOne(row.id).exec();
                // Not a new save of the run: its `updatedAt` names it (`suspendedRunKey`)
                await parked?.incrementalModify(current => (current.updatedAt === row.updatedAt ? withSettledHands(current) : current));
            }
        });
    }

    /**
     * Empty a roster member's held slot if it still holds `itemId`, and leave
     * any other item where it is. Checked inside the write, so a give still
     * on its way to the row is seen.
     */
    async emptyHeldSlot(id: string, itemId: string): Promise<void> {
        await this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            await doc?.incrementalModify(current =>
                current.heldItem === itemId ? { ...current, heldItem: null, heldItemSticky: false } : current);
        });
    }

    /**
     * Name one of the team's Pokémon, or clear its name (`null`, or an empty
     * field). Refuses, and writes nothing, exactly when `checkNickname` does;
     * a member that is not on the roster is `{ ok: false, reason: 'missing' }`.
     * The caller marks the save dirty for sync, as every roster write does.
     */
    async setNickname(
        id: string,
        raw: string | null,
    ): Promise<NicknameCheck | { ok: false; reason: 'missing' }> {
        const check = checkNickname(raw ?? '');
        if (!check.ok) return check;
        // A recruit just met can be registered while its name is being typed.
        return this.rosterIdentity.use(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            if (!doc) return { ok: false, reason: 'missing' };
            // A modify, not a patch: clearing has to DELETE the key, and a patch
            // of `undefined` is not a deletion the schema validator accepts.
            await doc.incrementalModify(current => {
                const { nickname: _former, ...rest } = current;
                return check.nickname === null ? rest : { ...rest, nickname: check.nickname };
            });
            return check;
        });
    }

    /**
     * Star one of the team's Pokémon at Chansey, or take the star off (schema
     * v13). Starring writes `favorite: true`; unstarring DELETES the key, so
     * the box's favorites-first sort only ever sees `true` or nothing. False
     * when the member is not on the roster. The caller marks the save dirty
     * for sync, as every roster write does.
     */
    async setFavorite(id: string, favorite: boolean): Promise<boolean> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return false;
        // A modify, not a patch, for the reason `setNickname` gives.
        await doc.incrementalModify(current => {
            const { favorite: _former, ...rest } = current;
            return favorite ? { ...rest, favorite: true as const } : rest;
        });
        return true;
    }

    /**
     * Keep one of the team's Pokémon in a forme (schema v14): the dex forme
     * suffix ('Pirouette'), or null for its base forme, which DELETES the key
     * so a base-forme Pokémon carries nothing, as one saved before v14 does.
     * An empty string is the base too. Which formes are legal for a species
     * is the caller's check (`townFormeChoices`); this only stores. False
     * when the member is not on the roster. The caller marks the save dirty
     * for sync, as every roster write does.
     *
     * The forme is how it LOOKS outside a dungeon too (`spriteVariantFor`
     * reads it), so the change is announced on `RosterIdentityService`, as
     * an evolution is: the town walker repaints while the Register is still
     * open (owner playtest 2026-12-10).
     */
    async setForme(id: string, forme: string | null): Promise<boolean> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return false;
        const before = doc.toJSON() as PmdRosterEntry;
        // A modify, not a patch, for the reason `setNickname` gives.
        const written = await doc.incrementalModify(current => {
            const { forme: _former, ...rest } = current;
            return forme ? { ...rest, forme } : rest;
        });
        const after = written.toJSON() as PmdRosterEntry;
        if (before.forme !== after.forme) this.rosterIdentity.publish({ before, after });
        return true;
    }

    /**
     * Fuse one of the team's Pokémon with a partner, or separate them (null),
     * which DELETES the key (schema v18, doc 113 §4). One write to the one
     * entry: the partner's is never touched, so a page that closes at any
     * moment leaves two complete Pokémon. Who may fuse with whom, and when, is
     * the caller's check (`FusionService`). False when the member is not on
     * the roster, and for a note that would not be true (`endedFusions`): it
     * is checked here, where no re-key can come between the look and the
     * write. Taking a note off is never refused. The caller marks the save
     * dirty for sync, as every roster write does.
     *
     * The form is how it looks in town too, so the change is announced on
     * `RosterIdentityService`, as `setForme`'s is.
     */
    async setFusedWith(id: string, partner: FusionNote | null): Promise<boolean> {
        return this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            if (!doc) return false;
            const note = partner && { id: this.rosterIdentity.currentId(partner.id), species: partner.species };
            if (note && !(await this.fusionWouldHold(doc.id, note))) return false;
            const before = doc.toJSON() as PmdRosterEntry;
            // A modify, not a patch, for the reason `setNickname` gives.
            const written = await doc.incrementalModify(current => {
                const plain = withoutFusion(current);
                return note ? { ...plain, fusedWith: note } : plain;
            });
            const after = written.toJSON() as PmdRosterEntry;
            if (!sameNote(before.fusedWith, after.fusedWith)) this.rosterIdentity.publish({ before, after });
            return true;
        });
    }

    /** Would `note` on `id` be true now, and end no other fusion? Only inside `rosterIdentity.use`. */
    private async fusionWouldHold(id: string, note: FusionNote): Promise<boolean> {
        const { pmdRoster } = await this.db.collections();
        const roster = (await pmdRoster.find().exec()).map(doc => doc.toJSON() as PmdRosterEntry);
        const ended = new Set(endedFusions(roster));
        const next = roster.map(entry => (entry.id === id ? { ...entry, fusedWith: note } : entry));
        return !endedFusions(next).some(other => other === id || !ended.has(other));
    }

    /**
     * Take off every fusion note that is no longer true (`endedFusions`, doc
     * 113 §4): the partner left, is in the party, or is another's. Only ever
     * removes a note. How many it removed.
     *
     * For a WHOLE roster: on the way into town and once a sync is in
     * (`RosterRowsSync.whole`), never between two pages of one. A restore
     * checks its own roster before it writes it (`importBlob`).
     */
    async endFalseFusions(): Promise<number> {
        return this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const docs = await pmdRoster.find().exec();
            const ended = new Set(endedFusions(docs.map(doc => doc.toJSON() as PmdRosterEntry)));
            let removed = 0;
            for (const doc of docs) {
                if (!ended.has(doc.id)) continue;
                const before = doc.toJSON() as PmdRosterEntry;
                const written = await doc.incrementalModify(current =>
                    sameNote(current.fusedWith, before.fusedWith) ? withoutFusion(current) : current);
                this.rosterIdentity.publish({ before, after: written.toJSON() as PmdRosterEntry });
                removed++;
            }
            return removed;
        });
    }

    /**
     * Give one of the team's Pokémon a look (schema v16): alt n of its
     * species' alternate colors (altcolor-look.ts), or null for its usual
     * colors, which DELETES the key so it carries nothing, as one saved
     * before v16 does. Anything but a whole number from 1 to
     * `ALTCOLOR_LOOK_MAX` is the usual colors too. Which looks a Pokémon may
     * pick is the caller's check (`lookChoices`); this only stores. False
     * when the member is not on the roster.
     *
     * The look is how it is drawn everywhere, so a change is announced on
     * `RosterIdentityService`, as a forme switch is: the town walker repaints
     * while the Register is still open.
     */
    async setLook(id: string, look: number | null): Promise<boolean> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return false;
        const kept = typeof look === 'number' && Number.isInteger(look) && look >= 1 && look <= ALTCOLOR_LOOK_MAX;
        const before = doc.toJSON() as PmdRosterEntry;
        // A modify, not a patch, for the reason `setNickname` gives.
        const written = await doc.incrementalModify(current => {
            const { look: _former, ...rest } = current;
            return kept ? { ...rest, look } : rest;
        });
        const after = written.toJSON() as PmdRosterEntry;
        if (before.look !== after.look) this.rosterIdentity.publish({ before, after });
        return true;
    }

    /**
     * Give one of the team's Pokémon a gender: the Mirror Ribbon's write (doc
     * 111 §4), and nothing else about it changes. Who may change, and a
     * registered one's yes from the server first, are the caller's
     * (`GenderItemService`); a gender its species cannot have is refused here
     * all the same. False when the member is not on the roster.
     *
     * A female may be drawn in art of her own, so a change is announced on
     * `RosterIdentityService`, as a look is. The caller marks the save dirty.
     */
    async setGender(id: string, gender: 'M' | 'F'): Promise<boolean> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return false;
        const before = doc.toJSON() as PmdRosterEntry;
        if (!speciesGenders(before.species).includes(gender)) return false;
        const after = (await doc.incrementalModify(current => ({ ...current, gender }))).toJSON() as PmdRosterEntry;
        if (before.gender !== after.gender) this.rosterIdentity.publish({ before, after });
        return true;
    }

    /**
     * Switch one of a Pokémon's IQ skills on or off (schema v15, owner
     * 2026-12-10). Off adds the name to `iqSkillsOff`; on takes it out. When
     * the last one comes back on the EMPTY list stays, because another device
     * has to be told: an entry with no list says nothing about its skills
     * (`RosterLocalRow`), and the skill would stay off there. A Pokémon whose
     * skills were never touched has no list. The list is kept through
     * `normalizeIqSkillsOff`, so a name the IQ table does not have is never
     * stored. Whether the skill is learned is not checked: a skill switched
     * off stays off if the Pokémon loses and regains it. False when the
     * member is not on the roster or the name is no IQ skill. The caller
     * marks the save dirty for sync, as every roster write does.
     */
    async setIqSkillOn(id: string, skill: string, on: boolean): Promise<boolean> {
        if (normalizeIqSkillsOff([skill]).length === 0) return false;
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return false;
        // A modify, not a patch, for the reason `setNickname` gives.
        await doc.incrementalModify(current => {
            const { iqSkillsOff: former, ...rest } = current;
            const kept = normalizeIqSkillsOff(former).filter(name => name !== skill);
            const off = on ? kept : normalizeIqSkillsOff([...kept, skill]);
            return former || off.length > 0 ? { ...rest, iqSkillsOff: off } : rest;
        });
        return true;
    }

    /**
     * Feed a Gummi from the bag to a roster member, raising its IQ (doc 16).
     * The gain is type-derived for type Gummis (works for all 1000+ mons) or a
     * flat amount (Wonder Gummi / Nectar). Consumes one Gummi; returns the IQ
     * gained, or 0 if the member/gummi was invalid or the bag lacked it.
     * Owner-authoritative roster mutation — no netcode concern.
     */
    async feedGummi(memberId: string, itemId: string): Promise<number> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === memberId);
        if (!member) return 0;
        // A Gummi only: the Gravelyrock's IQ comes with a dungeon's belly.
        if (getItemDef(itemId)?.effect.kind !== 'iq-gain') return 0;
        const gain = this.gummiGainFor(member, itemId);
        if (gain <= 0) return 0;
        if (!(await this.removeFromBag(itemId, 1))) return 0;
        await this.updateRosterEntry(memberId, { iq: clampIq((member.iq ?? 0) + gain) });
        return gain;
    }

    /**
     * Persist a Gummi's IQ gain WITHOUT touching the home bag — the
     * in-dungeon eat path (doc 16): the Gummi came from the run inventory,
     * which the item handler already consumed. Returns the IQ gained.
     */
    async applyGummiIq(memberId: string, itemId: string): Promise<number> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === this.rosterIdentity.currentId(memberId));
        if (!member) return 0;
        const gain = this.gummiGainFor(member, itemId);
        if (gain <= 0) return 0;
        await this.updateRosterEntry(memberId, { iq: clampIq((member.iq ?? 0) + gain) });
        return gain;
    }

    /**
     * Persist a vitamin's permanent stat boost (doc 06 §4) to the member's
     * roster entry — applied on top of computed stats at every dungeon entry.
     * A stat already at its limit (`boost-limits.ts`) takes no more.
     */
    async applyStatBoost(
        memberId: string,
        stat: 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp',
        amount: number,
    ): Promise<void> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === this.rosterIdentity.currentId(memberId));
        if (!member || amount === 0) return;
        if (boostRoom(member.species, stat, member.statBoosts?.[stat]) <= 0) return;
        const boosts = { ...(member.statBoosts ?? {}) };
        boosts[stat] = (boosts[stat] ?? 0) + amount;
        await this.updateRosterEntry(memberId, { statBoosts: boosts });
    }

    /** Type-derived (or flat) IQ a Gummi grants this member; 0 if invalid. */
    gummiGainFor(member: PmdRosterEntry, itemId: string): number {
        const def = getItemDef(itemId);
        // The Gravelyrock (a lookalike, doc 06 §3.12): IQ for its species
        // alone, eaten in a dungeon. Town has no use for it (`townUseKind`).
        if (def?.effect.kind === 'lookalike' && def.effect.variant === 'species-iq') {
            return speciesIqGain(def.effect, member.species);
        }
        if (def?.effect.kind !== 'iq-gain') return 0;
        const species = getPMDSpecies(member.species);
        if (def.effect.flat === undefined && !species) return 0;
        return iqGainFor(def.effect, species?.types ?? []);
    }

    /**
     * Gummis currently in the bag with the IQ each would grant THIS member
     * (type-derived), best first — drives the team menu's Feed picker.
     */
    async feedableGummis(
        memberId: string,
    ): Promise<{ itemId: string; name: string; gain: number }[]> {
        const [bag, roster] = await Promise.all([this.getBag(), this.getRoster()]);
        const member = roster.find(r => r.id === memberId);
        if (!member) return [];
        const types = getPMDSpecies(member.species)?.types ?? [];
        return bag
            .map(({ itemId }) => getItemDef(itemId))
            .filter((d): d is NonNullable<typeof d> => d?.effect.kind === 'iq-gain')
            .map(d => ({
                itemId: d.id,
                name: d.name,
                gain: d.effect.kind === 'iq-gain' ? iqGainFor(d.effect, types) : 0,
            }))
            .sort((a, b) => b.gain - a.gain);
    }

    /**
     * Evolve a roster member (doc 12): species/dexNo change, everything
     * else — id, slot, level, xp, moves, held item — is preserved. Stats
     * recompute from the new species at spawn time by construction.
     *
     * A species with no gender has none on the roster either: a Nincada's
     * does not outlive it in a Shedinja. For a registered one, api-time takes
     * the save that drops it (`registerGender` there, api-time#1043).
     *
     * A species with a lower limit on permanent boosts gives the extra ones
     * back as items (`boost-return.ts`), and the boost comes down in the write
     * that changes the species.
     */
    async applyEvolution(
        id: string,
        toSpecies: string,
        _toDexNo: number,
    ): Promise<PmdRosterEntry | undefined> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return undefined;
        const before = doc.toJSON() as PmdRosterEntry;
        // Species is the canonical identity. Do not persist a caller-supplied
        // dex number beside it: one mismatched pair makes the town load one
        // body while combat derives another species' stats. Evolution options
        // already come from this same dex, and this lookup keeps test/debug
        // callers on that invariant too.
        const target = getPMDSpecies(toSpecies);
        if (!target) throw new Error(`Unknown evolution target: ${toSpecies}`);
        // Recorded, not checked (owner 2026-09-21). The server holds no dex,
        // so it cannot say whether Squirtle may become Wartortle at this level
        // — and this ticket is explicit that nothing here starts validating
        // play. What the row buys is the general rule: an evolution standing
        // on a history the ledger never recorded is still visible as one, and
        // a fully-evolved roster appearing on an account with no recorded
        // progress is a thing an operator can now go and look at.
        await this.unlockLedger.record(
            'evolution',
            `${id}:${target.name}`,
            await this.unlockLedger.snapshot(await this.getProfile()),
        );
        const genderless = speciesGenders(target.name).length === 0;
        const returns = boostReturns(target.name, before.statBoosts, before.species);
        // No longer the save it was asked for: nothing is stored, so the boost stays up.
        const stored = returns.length > 0 && (await this.storageMutation(() => this.storeBoostReturns(before.id, returns)));
        const statBoosts = stored ? { statBoosts: withReturnsTaken(before.statBoosts, returns) } : {};
        const evolved = (row: PmdRosterEntry): PmdRosterEntry => {
            // The form it arrived as belongs to the species it was: a
            // Flabébé-Blue's "Blue" says nothing about the Floette it became,
            // and the travel core clears it on any species change too.
            const { arrivedAs: _formerForm, gender, ...rest } = row;
            return {
                ...rest,
                ...(gender && !genderless ? { gender } : {}),
                species: target.name,
                dexNo: target.num,
                ...statBoosts,
            };
        };
        const after = evolved(before);
        if (before.arrivedAs || (genderless && before.gender)) {
            await doc.incrementalModify(evolved);
        } else {
            await doc.incrementalPatch({ species: after.species, dexNo: after.dexNo, ...statBoosts });
        }
        this.rosterIdentity.publish({ before, after });
        return after;
    }

    /** True when this boss species was already recruited (uniqueness, doc 03 §2). */
    async hasBossRecruit(species: string): Promise<boolean> {
        const roster = await this.getRoster();
        return roster.some(r => r.isBossRecruit && r.species === species);
    }

    // ─── weekly raids (raid-config) ───

    /**
     * Whether this profile already took home the given raid week's legendary.
     *
     * Rides the existing profile `storyFlags` map rather than a new save
     * field on purpose: PmdProfileSchema lives in @singularity/pmd-contracts,
     * and adding a field there means api-time must redeploy in lockstep or
     * the sync strips/rejects the blob. A storyFlag syncs today, unchanged.
     */
    async hasClaimedRaid(weekKey: string): Promise<boolean> {
        return this.getStoryFlag(raidClaimFlag(weekKey));
    }

    /** Record that this week's raid reward has been taken. */
    async markRaidClaimed(weekKey: string): Promise<void> {
        await this.setStoryFlag(raidClaimFlag(weekKey), true);
    }

    // ─── party management (doc 08 §5: editing only in the hub) ───

    /**
     * Promote a roster member to leader; the old leader takes its slot. Never
     * the partner inside a fusion (doc 113 §3), nor does it join the party
     * (`moveToParty`).
     */
    async setLeader(id: string): Promise<void> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === this.rosterIdentity.currentId(id));
        if (!target || target.partySlot === 0 || fusionLinks(roster).insideOf.has(target.id)) return;
        // From storage it would join the party: it needs a home (doc 65).
        if (target.partySlot < 0 && !housingFor(target, await this.campHousing(roster)).housed) return;
        const oldLeader = roster.find(r => r.partySlot === 0);
        const vacated = target.partySlot;
        await this.updateRosterEntry(target.id, { partySlot: 0 });
        if (oldLeader) {
            await this.updateRosterEntry(oldLeader.id, { partySlot: vacated });
        }
    }

    /** Move a storage member into the first open party slot; false when the party is full. */
    async moveToParty(id: string): Promise<boolean> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === id);
        if (!target) return false;
        if (target.partySlot >= 0) return true;
        if (fusionLinks(roster).insideOf.has(target.id)) return false;
        // Homeless recruits rest in storage until their camp is bought (doc 65).
        if (!housingFor(target, await this.campHousing(roster)).housed) return false;
        const occupied = roster.map(r => r.partySlot);
        for (let slot = 1; slot <= MAX_PARTY_SLOT; slot++) {
            if (!occupied.includes(slot)) {
                await this.updateRosterEntry(id, { partySlot: slot });
                return true;
            }
        }
        return false;
    }

    // ─── camps (doc 65: friend areas as base camps) ───

    /**
     * Run the camp ledger pass (`planCampLedger`): grandfather the party on a
     * save's first pass and keep the hero's and the Partner's habitats owned.
     * Idempotent and cheap when there is nothing to write; called on hub entry
     * and before every housing check, so no path can see a save that has not
     * had its first pass.
     */
    async ensureCampLedger(roster?: readonly PmdRosterEntry[]): Promise<void> {
        const members = roster ?? (await this.getRoster());
        await this.mutateProfile(current => {
            const flags = applyCampLedger(current.storyFlags, planCampLedger(members, current));
            return { patch: flags ? { storyFlags: flags } : {}, result: null };
        }, { housekeeping: true });
    }

    /** Owned camps and the story anchors, after a ledger pass. */
    async campHousing(roster?: readonly PmdRosterEntry[]): Promise<HousingContext> {
        await this.ensureCampLedger(roster);
        return housingContext(await this.getProfile());
    }

    /**
     * Buy a camp: the debit and the deed are one profile write (see
     * camp-housing.ts), so a closed tab can never take the money without
     * the camp or hand the camp over for free.
     */
    async buyCamp(slug: FriendAreaSlug, price: number): Promise<'bought' | 'owned' | 'short'> {
        const flag = campOwnedFlag(slug);
        return this.mutateProfile(current => {
            if (current.storyFlags[flag]) return { patch: {}, result: 'owned' as const };
            if (current.money < price) return { patch: {}, result: 'short' as const };
            return {
                patch: { money: current.money - price, storyFlags: { ...current.storyFlags, [flag]: true } },
                result: 'bought' as const,
            };
        });
    }

    /**
     * Record that homeless recruits have asked for their home (each asks
     * once). Several ids are one profile write, so a plea that speaks for a
     * whole camp's waiters (`pleaSpeaksFor`) lands whole or not at all.
     */
    async markCampAsked(rosterIds: string | readonly string[]): Promise<void> {
        const ids = typeof rosterIds === 'string' ? [rosterIds] : rosterIds;
        if (ids.length === 0) return;
        await this.mutateProfile(current => {
            const storyFlags = { ...current.storyFlags };
            for (const id of ids) storyFlags[campAskedFlag(id)] = true;
            return { patch: { storyFlags }, result: null };
        });
    }

    /** Send a non-leader party member to storage. */
    async moveToStorage(id: string): Promise<boolean> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === id);
        if (!target || target.partySlot <= 0) return false;
        await this.updateRosterEntry(id, { partySlot: -1 });
        return true;
    }

    /**
     * A member leaves a run in play for storage with what it has now, in one
     * write. False, having written nothing, for the leader or one that is not
     * on the team.
     */
    async sendHome(
        id: string,
        now: Pick<PmdRosterEntry, 'level' | 'xp' | 'moves' | 'heldItem' | 'heldItemSticky'> & Pick<Partial<PmdRosterEntry>, 'pp' | 'moveLinks'>,
    ): Promise<boolean> {
        const target = await this.getRosterEntry(id);
        if (!target || target.partySlot <= 0) return false;
        await this.updateRosterEntry(target.id, { ...now, partySlot: -1 });
        return true;
    }

    // ─── bag ───

    /**
     * What is in the bag. An old piece of furniture whose place the art
     * packs' took (`isConvertedFurniture`) stays in the save, but is listed
     * nowhere, fills no slot and goes into no dungeon: only the upload, the
     * conversion and what a retired station was worth ask for it (`converted`).
     *
     * `moving` is for the copy of the save that leaves this device: it counts
     * the copies a move to storage has taken out of the bag and not yet put in
     * storage (`moveBagExtrasToStorage`, stopped by a closed tab), which are
     * otherwise in neither list.
     *
     * `homeward`, for that copy too: each row also names what it has received
     * of a returning run's bag (`LandedRow`), a row with none left included.
     */
    async getBag({ converted = false, moving = false, homeward = false } = {}): Promise<(BagRow & LandedRow)[]> {
        const collections = await this.db.collections();
        const docs = (await collections.pmdBag.find().exec()).filter(d => converted || !isConvertedFurniture(d.itemId));
        const landed = (d: { tutorialSkipReceipts?: Record<string, boolean> }) => (homeward ? landedOf(d.tutorialSkipReceipts) : {});
        if (moving) {
            const rows: (BagRow & LandedRow)[] = [];
            for (const doc of docs) {
                let qty = doc.qty;
                for (const { receipt, copies } of leftBagMoves(doc.tutorialSkipReceipts)) {
                    const stored = await collections.pmdStorage.findOne(doc.itemId).exec();
                    if (!hasReceipt(stored?.tutorialSkipReceipts, receipt)) qty += copies;
                }
                const home = landed(doc);
                if (qty > 0 || home.landed) rows.push({ itemId: doc.itemId, qty, stickyQty: doc.stickyQty ?? 0, ...home });
            }
            return rows;
        }
        return docs.filter(d => d.qty > 0 || landed(d).landed).map(d => ({ itemId: d.itemId, qty: d.qty, stickyQty: d.stickyQty ?? 0, ...landed(d) }));
    }

    /** Distinct-stack cap from the current rank tier (doc 04). */
    async getBagCap(): Promise<number> {
        const profile = await this.getProfile();
        return rankForRp(profile.rankPoints).bagSlots;
    }

    /** Whether every copy fits in the bag under the rank's slot cap. */
    async canAddToBag(itemId: string, qty = 1): Promise<boolean> {
        const [bag, cap] = await Promise.all([this.getBag(), this.getBagCap()]);
        return rowsFit(bag, itemId, qty, cap);
    }

    /**
     * Add to the bag. With `enforceCap` (hub shop buys, doc 04 DoD) items
     * that would need a slot the rank cap doesn't have are refused; reward
     * grants bypass the cap so earned items are never silently lost.
     *
     * All-or-nothing: a partial add would leave the caller believing the
     * purchase failed while some of it landed.
     *
     * With bag limits on (doc 104 §7) neither form fills more slots than the
     * bag has: what does not fit goes to storage, and true means every copy is
     * in one of the two (`deliverToBag` says how many went where).
     */
    async addToBag(itemId: string, qty = 1, opts: { enforceCap?: boolean } = {}): Promise<boolean> {
        return (await this.storageMutation(() => this.addToBagOwned(itemId, qty, opts))) ?? false;
    }

    private async addToBagOwned(itemId: string, qty: number, opts: { enforceCap?: boolean }): Promise<boolean> {
        if (opts.enforceCap && !(await this.canAddToBag(itemId, qty))) return false;
        await this.deliverToBagOwned(itemId, qty);
        return true;
    }

    /**
     * Hand `qty` copies to the player, for a purchase, a parcel or an item
     * coming back: what the bag has room for goes in it, the rest to storage,
     * and to its locked bin when storage is full. Never refused and never less
     * than `qty`. With bag limits off it all goes in the bag, whatever the cap,
     * as `addToBag` without `enforceCap` always did.
     *
     * Two places are two writes, so such a delivery is recorded in the grant
     * ledger first: if the tab dies in between, the next drain brings the rest.
     * `deliveryId` is for a caller that may ask again after a reload: the same
     * id is delivered once.
     */
    async deliverToBag(itemId: string, qty: number, deliveryId?: string): Promise<BagDelivery> {
        return (await this.storageMutation(() => this.deliverToBagOwned(itemId, qty, deliveryId))) ??
            { toBag: 0, toStorage: 0, locked: 0 };
    }

    private async deliverToBagOwned(itemId: string, qty: number, deliveryId?: string): Promise<BagDelivery> {
        if (!BALANCE.bagLimits.enabled) {
            await this.creditBag(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        }
        if (qty <= 0) return { toBag: 0, toStorage: 0, locked: 0 };
        const space = await readGrantSpace(this);
        const { toBag, toStorage, owed: locked } = splitGrant(space, itemId, qty, 'bag');
        const past = toStorage + locked;
        if (!deliveryId && (toBag === 0 || past === 0)) {
            if (toBag > 0) await this.creditBag(itemId, toBag);
            else await this.bankToStorageOwned(itemId, past);
            return { toBag, toStorage: past, locked };
        }
        const id = deliveryId ?? `bag:${mintId()}`;
        await this.grants.enqueueOwned({ id, itemId, qty, source: 'generic' }, () => true);
        const split = await this.deliverGrantOwned(id, () => true, { to: 'bag', lockRest: true });
        if (!split) return { toBag: 0, toStorage: 0, locked: 0 };
        return { toBag: split.toBag, toStorage: qty - split.toBag, locked: split.locked };
    }

    /**
     * The town bag when it needs more slots than it has (doc 104 §7), as one
     * from before the bag limits can: as many stacks as fit stay
     * (`bagOverflow`), and the rest moves to storage, or to its locked bin when
     * storage is full. Run on every visit to town, because a device on a build
     * from before the limits can sync such a bag again. Stuck copies stay, and
     * so does the Egg. Answers what moved, for the square to say.
     *
     * Bag and storage are two writes, so both carry one receipt. The bag's
     * says how many copies left it, in the write that takes them out, and
     * stays until storage has them, so a tab that dies in between leaves a
     * move the next visit finishes: no copy is lost, and none is added twice.
     * With limits off nothing new starts, and a move left half way is still
     * finished.
     */
    async moveBagExtrasToStorage(): Promise<MovedExtra[]> {
        return (await this.storageMutation(() => this.moveBagExtrasOwned(
            async () => bagOverflow(await this.getBag(), await this.getBagCap(), itemId => !isEggItem(itemId)),
        ))) ?? [];
    }

    /**
     * The town bag as a team sets out (doc 104 §7): at most one stack of each
     * item goes into the dungeon, and the rest moves to storage, or to its
     * locked bin when storage is full, the way `moveBagExtrasToStorage` moves
     * it. `inRun` is what a run being resumed already holds, which counts
     * toward its one stack. Answers what moved, for the square to say.
     */
    async moveSetOutExtrasToStorage(inRun: readonly ItemStack[] = []): Promise<MovedExtra[]> {
        return (await this.storageMutation(() => this.moveBagExtrasOwned(
            async () => setOutExtras(await this.getBag(), inRun),
        ))) ?? [];
    }

    /** `extras`: what leaves the bag, read once an earlier visit's half-way move is finished. */
    private async moveBagExtrasOwned(extras: () => Promise<{ itemId: string; qty: number }[]>): Promise<MovedExtra[]> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        const moved = new Map<string, MovedExtra>();
        const store = async (itemId: string, receipt: string, copies: number): Promise<void> => {
            const locked = await this.storeExtra(itemId, receipt, copies);
            const before = moved.get(itemId) ?? { itemId, qty: 0, locked: 0 };
            moved.set(itemId, { itemId, qty: before.qty + copies, locked: before.locked + locked });
        };
        // What an earlier visit left half way
        for (const doc of await pmdBag.find().exec()) {
            for (const { receipt, copies } of leftBagMoves(doc.tutorialSkipReceipts)) await store(doc.itemId, receipt, copies);
        }
        // A receipt whose bag half is already gone speaks for nothing
        for (const doc of await pmdStorage.find().exec()) {
            for (const { receipt } of leftBagMoves(doc.tutorialSkipReceipts)) await this.dropItemReceipts([doc.itemId], receipt);
        }
        const receipt = leftBagReceipt(mintId());
        for (const { itemId, qty } of await extras()) {
            const doc = await pmdBag.findOne(itemId).exec();
            await doc?.incrementalModify(current => ({
                ...current,
                qty: current.qty - qty,
                tutorialSkipReceipts: withCopiesReceived(current.tutorialSkipReceipts, receipt, qty, Infinity),
            }));
            await store(itemId, receipt, qty);
        }
        return [...moved.values()];
    }

    /**
     * The storage half of `moveBagExtrasOwned`, unless the visit that stopped
     * got that far, then both receipts, the bag's first: while it is there the
     * move is not over. Answers how many of the copies went to the locked bin.
     * (`Infinity`: a receipt of this move always spells its count.)
     */
    private async storeExtra(itemId: string, receipt: string, copies: number): Promise<number> {
        const { pmdStorage } = await this.db.collections();
        const stored = await pmdStorage.findOne(itemId).exec();
        let locked = Math.min(copies, stored?.lockedQty ?? 0);
        if (!hasReceipt(stored?.tutorialSkipReceipts, receipt)) {
            const fits = Math.min(copies, await this.storageRoom(itemId));
            locked = copies - fits;
            await this.creditPart('storage', itemId, fits, locked, receipt, Infinity, () => true);
        }
        await this.dropItemReceipts([itemId], receipt);
        return locked;
    }

    /**
     * Every Pokémon with a permanent boost above its limit
     * (`boost-return.ts`): the items it came from go to storage, or to its
     * locked bin when storage is full, and the boost comes down. Run on every
     * visit to town and as a Pokémon joins, because any save, another device
     * or another game can bring one that is above it. A boost inside its limit
     * is not touched, so a second run finds nothing. Answers whether any came
     * down.
     *
     * The items and the boost are two documents. The items go first, with a
     * mark of which boost they are for in the same write, so a tab that dies
     * in between leaves a boost the next run brings down for no more items.
     */
    async returnExtraBoosts(): Promise<boolean> {
        const over = async () => (await this.getRoster()).filter(({ species, statBoosts }) => boostReturns(species, statBoosts).length > 0);
        if ((await over()).length === 0) return false;
        await this.storageMutation(async () => {
            for (const { id } of await over()) await this.returnExtraBoostsOf(id);
        });
        return true;
    }

    /** One Pokémon's part of `returnExtraBoosts`; the caller holds the save queue. */
    private async returnExtraBoostsOf(id: string): Promise<void> {
        await this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            if (!doc) return;
            const returns = boostReturns(doc.species, doc.statBoosts);
            if (returns.length === 0) return;
            await this.storeBoostReturns(doc.id, returns);
            await doc.incrementalModify(current => ({ ...current, statBoosts: withReturnsTaken(current.statBoosts, returns) }));
        });
    }

    /** The storage half of a boost's return, once each; the caller holds the save queue. */
    private async storeBoostReturns(rosterId: string, returns: readonly BoostReturn[]): Promise<true> {
        const { pmdStorage } = await this.db.collections();
        for (const { stat, from, item } of returns) {
            if (!item) continue;
            const { itemId, qty: copies } = item;
            const receipt = boostReturnReceipt(rosterId, stat, from);
            const qty = Math.min(copies, await this.storageRoom(itemId));
            const lockedQty = copies - qty;
            const tutorialSkipReceipts = withCopiesReceived(undefined, receipt, copies, Infinity);
            let doc = await pmdStorage.findOne(itemId).exec();
            if (!doc) {
                try {
                    await pmdStorage.insert({ itemId, qty, ...(lockedQty > 0 ? { lockedQty } : {}), tutorialSkipReceipts });
                    continue;
                } catch (error) {
                    // Another tab made the row since the read above
                    doc = await pmdStorage.findOne(itemId).exec();
                    if (!doc) throw error;
                }
            }
            await doc.incrementalModify(current => hasReceipt(current.tutorialSkipReceipts, receipt) ? current : {
                ...current,
                qty: current.qty + qty,
                ...(lockedQty > 0 ? { lockedQty: (current.lockedQty ?? 0) + lockedQty } : {}),
                tutorialSkipReceipts: { ...current.tutorialSkipReceipts, ...tutorialSkipReceipts },
            });
        }
        return true;
    }

    /** Every mark a boost's return left in storage, and whether its boost is still up. */
    private async boostReturnMarks() {
        const { pmdStorage } = await this.db.collections();
        const marked = (await pmdStorage.find().exec()).flatMap(doc =>
            boostReturnsMarked(doc.tutorialSkipReceipts).map(mark => ({ ...mark, itemId: doc.itemId, locked: doc.lockedQty ?? 0 })));
        if (marked.length === 0) return [];
        const roster = new Map((await this.getRoster()).map(entry => [entry.id, entry]));
        return marked.map(mark => ({
            ...mark,
            up: roster.get(mark.rosterId)?.statBoosts?.[mark.stat as PermanentStat] === mark.from,
        }));
    }

    /** Bring down the boosts whose items a closed tab had stored already: a save sent before that would hold both. */
    private async finishBoostReturns(): Promise<void> {
        if ((await this.boostReturnMarks()).some(mark => mark.up)) await this.returnExtraBoosts();
    }

    /** What came back from boosts above the limit and the player has not been told of, a row an item. */
    async untoldBoostReturns(): Promise<MovedExtra[]> {
        const back = new Map<string, MovedExtra>();
        for (const { itemId, copies, locked, up } of await this.boostReturnMarks()) {
            if (up) continue;
            const qty = (back.get(itemId)?.qty ?? 0) + copies;
            back.set(itemId, { itemId, qty, locked: Math.min(qty, locked) });
        }
        return [...back.values()];
    }

    /** The player has been told of every return so far. */
    async boostReturnsTold(): Promise<void> {
        await this.storageMutation(async () => {
            for (const { itemId, receipt, up } of await this.boostReturnMarks()) {
                if (!up) await this.dropItemReceipts([itemId], receipt);
            }
        });
    }

    /** Add copies to an item's bag row, creating it if absent. No cap or limit is read here. */
    private async creditBag(itemId: string, qty: number): Promise<void> {
        const collections = await this.db.collections();
        const existing = await collections.pmdBag.findOne(itemId).exec();
        if (existing) {
            await existing.incrementalPatch({ qty: existing.qty + qty });
            return;
        }
        await collections.pmdBag.insert({ itemId, qty });
    }

    /**
     * Spend from the bag. Sticky copies are NOT spendable (doc 30 §1.4), so
     * a bag of 3 where 3 are stuck refuses a sale the same way the dungeon
     * refuses the throw — otherwise the Kecleon counter would be the
     * loophole that made the trap free.
     */
    async removeFromBag(
        itemId: string,
        qty = 1,
        opts: { includeSticky?: boolean } = {},
    ): Promise<boolean> {
        return (await this.storageMutation(() => this.removeFromBagOwned(itemId, qty, opts))) ?? false;
    }

    private async removeFromBagOwned(itemId: string, qty: number, opts: { includeSticky?: boolean }): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdBag.findOne(itemId).exec();
        if (!existing) return false;
        const sticky = existing.stickyQty ?? 0;
        // `includeSticky` is for the ONE caller that moves the bag rather
        // than spending from it: entering a dungeon carries the whole bag
        // into the run, stuck piles included (they come back stuck).
        const spendable = opts.includeSticky ? existing.qty : existing.qty - sticky;
        if (spendable < qty) return false;
        if (existing.qty === qty && !Object.keys(existing.tutorialSkipReceipts ?? {}).length) {
            await existing.remove();
        } else {
            const remaining = existing.qty - qty;
            // Spending takes loose copies only, so the stuck count survives.
            // A carry takes stuck copies FIRST (splitIntoStacks orders them
            // that way), so the row keeps only what the run left behind.
            await existing.incrementalPatch({
                qty: remaining,
                stickyQty: opts.includeSticky
                    ? Math.max(0, sticky - qty)
                    : Math.min(sticky, remaining),
            });
        }
        return true;
    }

    /** Replace the whole bag (run end writes the carried inventory back). */
    async setBag(entries: BagRowInput[]): Promise<void> {
        await this.storageMutation(() => this.setBagOwned(entries));
    }

    private async setBagOwned(entries: BagRowInput[]): Promise<void> {
        const collections = await this.db.collections();
        const docs = await collections.pmdBag.find().exec();
        for (const doc of docs) {
            if (Object.keys(doc.tutorialSkipReceipts ?? {}).length) await doc.incrementalPatch({ qty: 0, stickyQty: 0 });
            else await doc.remove();
        }
        for (const entry of entries.filter(e => e.qty > 0)) {
            const existing = await collections.pmdBag.findOne(entry.itemId).exec();
            const value = { itemId: entry.itemId, qty: entry.qty, stickyQty: Math.min(entry.stickyQty ?? 0, entry.qty) };
            if (existing) await existing.incrementalPatch(value);
            else await collections.pmdBag.insert(value);
        }
    }

    /**
     * Mark `qty` more saved copies of an item as stuck (doc 30 §1.4). The
     * run store owns stickiness DURING a run, and leaving the dungeon frees
     * it (`unstickAll`), so this is only `returnLootToBag`'s guard for a
     * stuck row handed to it. Additive rather than a setter: it must not
     * un-stick what was already stuck in the bag.
     */
    async markBagSticky(itemId: string, qty: number): Promise<void> {
        await this.storageMutation(() => this.markBagStickyOwned(itemId, qty));
    }

    private async markBagStickyOwned(itemId: string, qty: number): Promise<void> {
        if (qty <= 0) return;
        const collections = await this.db.collections();
        const existing = await collections.pmdBag.findOne(itemId).exec();
        if (!existing) return;
        await existing.incrementalPatch({
            stickyQty: Math.min((existing.stickyQty ?? 0) + Math.floor(qty), existing.qty),
        });
    }

    /**
     * Free every stuck item in the save: the bag's stuck counts and every
     * roster member's stuck held item (doc 30 §1.4). Stickiness is a
     * dungeon hazard and ends when the team leaves one (owner, 2026-12-04):
     * the run-end settlement, a Rest and the tutorial's way home all call
     * this, so nothing reaches town stuck. A frozen SOS run keeps its own
     * bag in the run state, which this does not touch: that bag is still in
     * the dungeon. Returns how many copies came loose (bag plus held).
     */
    async unstickAll(isActive?: () => boolean): Promise<number> {
        const write = async (owned: () => boolean): Promise<number> => {
            const collections = await this.db.collections();
            if (!owned()) return 0;
            let freed = 0;
            for (const doc of await collections.pmdBag.find().exec()) {
                if (!owned()) return freed;
                const stuck = doc.stickyQty ?? 0;
                if (stuck <= 0) continue;
                await doc.incrementalModify(current => owned() ? { ...current, stickyQty: 0 } : current);
                freed += Math.min(stuck, doc.qty);
            }
            for (const doc of await collections.pmdRoster.find().exec()) {
                if (!owned()) return freed;
                if (doc.heldItemSticky !== true) continue;
                await doc.incrementalModify(current => owned() ? { ...current, heldItemSticky: false } : current);
                freed++;
            }
            return freed;
        };
        if (isActive) {
            const owner = this.captureReturnOwnership(isActive);
            return (await this.db.withSaveMutation(owner.generation, owner.active, write)) ?? 0;
        }
        const account = this.auth.accountVersion;
        return (await this.db.withSaveMutation(this.db.saveGeneration,
            () => this.auth.accountVersion === account, write)) ?? 0;
    }

    // ─── Kangaskhan storage and home storage (doc 08 §4 / doc 09 §1 / doc 57) ───

    /**
     * What is in storage, without the converted furniture as `getBag`.
     * `restocks`: each row also names what a Pit restock has out of it, for
     * the cloud copy (`storageWithRestocksBack`). `moving`, also for the copy
     * that leaves this device: count the copies a refill has taken out and not
     * yet put in the bag (`refillBagOwned`, stopped by a closed tab).
     * `homeward`: as in `getBag`.
     */
    async getStorage({ converted = false, restocks = false, moving = false, homeward = false } = {}): Promise<({ itemId: string; qty: number; lockedQty: number; collapseReceipts?: Record<string, boolean>; restocks?: PitRestockHold[] } & LandedRow)[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdStorage.find().exec();
        const onTheWay = moving ? await this.refillsNotLanded(docs) : null;
        const qtyOf = (d: { itemId: string; qty: number }) => d.qty + (onTheWay?.get(d.itemId) ?? 0);
        // An `egg` row is never a storage row (doc 91 §3.4): the Egg waits in
        // the Eggs tab, which is its record, and every door here sends it
        // there (`keepEggInStorage`). A row a door missed is listed nowhere
        // and counts against no limit.
        const out = (d: { tutorialSkipReceipts?: Record<string, boolean> }) => (restocks ? pitRestockHolds(d.tutorialSkipReceipts) : []);
        const landed = (d: { tutorialSkipReceipts?: Record<string, boolean> }) => (homeward ? landedOf(d.tutorialSkipReceipts) : {});
        return docs.filter(d => (qtyOf(d) > 0 || (d.lockedQty ?? 0) > 0 || out(d).length > 0 || landed(d).landed) && !isEggItem(d.itemId) && (converted || !isConvertedFurniture(d.itemId))).map(d => ({ itemId: d.itemId, qty: qtyOf(d), lockedQty: d.lockedQty ?? 0,
            ...(d.collapseReceipts ? { collapseReceipts: d.collapseReceipts } : {}),
            ...(out(d).length > 0 ? { restocks: out(d) } : {}), ...landed(d) }));
    }

    /**
     * Every storage limit (doc 57 §1): Kangaskhan's is the rank tier's
     * `storageCap` (doc 04), home storage's follows the home tier, read off
     * `pmdHome` 'main' the way `growHome` reads it, and the two shelves' are
     * one flat number each: materials (§7) and exclusive items (§10).
     */
    async getStorageCaps(): Promise<StorageCaps> {
        const [profile, home] = await Promise.all([this.getProfile(), this.readHome()]);
        return {
            kangaskhan: rankForRp(profile.rankPoints).storageCap,
            home: homeStorageCap(home.tier),
            materials: materialShelfCap(),
            exclusive: exclusiveShelfCap(),
        };
    }

    /** Each limit's use vs. its cap, and the copies waiting over it. */
    async getStorageUsage(): Promise<StorageUsage> {
        const [storage, caps] = await Promise.all([this.getStorage(), this.getStorageCaps()]);
        return storageUsage(storage, caps);
    }

    /**
     * Rebalance the locked-overflow bin against the limits (2026-07-21,
     * per limit since doc 57). Runs on storage-dialog open, from the home
     * editor, at the top of every grant drain (so entering the hub settles a
     * returning save) and at the end of `importBlob`:
     * - a limit over its cap (pre-v1 saves banked straight past the cap, and
     *   an old save filled Kangaskhan with furniture): demote the excess into
     *   lockedQty so usable storage honors the limit again.
     * - a limit with room while its locked items wait: promote them into the
     *   free space — freeing room "unlocks" deliveries without extra ceremony.
     * Each limit is balanced on its own, by itemId order (`balanceStorage`),
     * so repeated runs settle identically, and only `qty`/`lockedQty` move:
     * nothing is removed.
     *
     * It cannot produce an over-cap STACK (doc 30 §1.4), and not by being
     * careful: a storage row is a bin holding a count, and the 99-item stack
     * boundaries are derived from that count by `splitIntoStacks` wherever
     * the row is shown or withdrawn. There is no stack field here to get
     * wrong. What the promotion CAN do is grow a bin past what the bag could
     * carry in one go, which is why `withdrawFromStorage` runs the withdrawn
     * amount through the bag's slot math rather than trusting the row.
     */
    private storageMutation<T>(write: () => Promise<T>): Promise<T | null> {
        const generation = this.db.saveGeneration;
        const account = this.auth.accountVersion;
        // Once admitted, finish the transfer on the old save even if its UI
        // closes. Replacement waits for this whole mutation; future old work
        // refuses admission. Do not nest this lock in private write helpers.
        return this.db.withSaveMutation(generation, () => this.auth.accountVersion === account, write);
    }

    async normalizeStorageOverflow(): Promise<void> {
        await this.storageMutation(() => this.normalizeStorageOverflowOwned());
    }

    private async normalizeStorageOverflowOwned(): Promise<void> {
        await this.settlePitRestocksOwned();
        await this.settleRefillsOwned();
        const collections = await this.db.collections();
        const [all, caps] = await Promise.all([
            collections.pmdStorage.find().exec(),
            this.getStorageCaps(),
        ]);
        const docs = all.filter(d => !isConvertedFurniture(d.itemId));
        const balanced = balanceStorage(
            docs.map(d => ({ itemId: d.itemId, qty: d.qty, lockedQty: d.lockedQty ?? 0 })),
            caps,
        );
        // Issued together, so the database writes them in a batch or two: the
        // visit after a limit goes up can move hundreds of rows. Each write
        // is one whole row, so one that fails or never lands leaves that row
        // as it was. All are waited for before the save's lock is let go.
        const writes: Promise<unknown>[] = [];
        for (const [i, doc] of docs.entries()) {
            const { qty, lockedQty } = balanced[i];
            if (qty <= 0 && lockedQty <= 0 && !Object.keys(doc.collapseReceipts ?? {}).length && !Object.keys(doc.tutorialSkipReceipts ?? {}).length) {
                // Sweep fully-empty rows left behind by locked-side withdrawals
                writes.push(doc.remove());
            } else if (qty !== doc.qty || lockedQty !== (doc.lockedQty ?? 0)) {
                writes.push(doc.incrementalPatch({ qty, lockedQty }));
            }
        }
        await this.allWritten(writes);
    }

    /** Every write has ended, or the first failure is thrown once all have. */
    private async allWritten(writes: readonly Promise<unknown>[]): Promise<void> {
        const failed = (await Promise.allSettled(writes)).find(write => write.status === 'rejected');
        if (failed) throw failed.reason;
    }

    /**
     * The largest qty of an item its own limit has room for right now
     * (`storageRoomFor`) — what a deposit or a grant is checked against.
     */
    private async storageRoom(itemId: string): Promise<number> {
        const [storage, caps] = await Promise.all([this.getStorage(), this.getStorageCaps()]);
        return storageRoomFor(storage, itemId, caps);
    }

    /** Add usable copies to an item's storage row, creating it if absent. */
    private async creditStorage(itemId: string, qty: number, lockedQty = 0): Promise<void> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (existing) {
            await existing.incrementalPatch({
                qty: existing.qty + qty,
                lockedQty: (existing.lockedQty ?? 0) + lockedQty,
            });
        } else if (lockedQty > 0) {
            await collections.pmdStorage.insert({ itemId, qty, lockedQty });
        } else {
            await collections.pmdStorage.insert({ itemId, qty });
        }
    }

    /**
     * Move items bag → storage; false when the item's own limit has no room
     * for them (`storageCost`, doc 57 — 22 Gravelerocks are one), when the
     * bag hasn't got them, or when the copies are STUCK.
     *
     * Sticky items refuse here for the same reason they refuse everywhere
     * else (doc 30 §1.4): handing the bag to Kangaskhan is exactly the kind
     * of "drop it somewhere else" the trap exists to prevent. `removeFromBag`
     * is the single enforcement point — it counts only the loose copies —
     * so nothing here needs to re-derive it.
     */
    async depositToStorage(itemId: string, qty = 1): Promise<boolean> {
        return (await this.storageMutation(() => this.depositToStorageOwned(itemId, qty))) ?? false;
    }

    private async depositToStorageOwned(itemId: string, qty: number): Promise<boolean> {
        // The Egg leaves the bag for the Eggs tab, never for the item list
        // (doc 91 §3.4): `EggService.leaveHere` moves it, in its own order.
        if (isEggItem(itemId)) return false;
        if (qty > (await this.storageRoom(itemId))) return false;
        if (!(await this.removeFromBagOwned(itemId, qty, {}))) return false;
        await this.creditStorage(itemId, qty);
        return true;
    }

    /**
     * "Deposit whole bag" (owner playtest 2026-09-27): every loose copy in
     * the bag goes to storage in ONE action, each into its own limit. The
     * plan is `planPoolDeposit`'s — bag order, a pile a limit cuts through
     * moves as far as it fits, a full home does not stop the berries, stuck
     * copies stay. Only the usable side of a storage row grows: the locked
     * over-cap bin is deliveries waiting for room, and a deposit is not one
     * of those.
     *
     * Returns the plan so the counter can say what did not fit.
     *
     * `pools` narrows the unpack to those limits' items: the home chest
     * (doc 58 §3.2) takes furniture, tools and materials (`HOME_CHEST_POOLS`)
     * and leaves every dungeon item in the bag, uncounted, for Kangaskhan's
     * counter.
     *
     * `keepFavorites` leaves every starred item in the bag (owner
     * 2026-12-29), counted as `kept`. The counter passes what its switch
     * shows, so what it said is what moves.
     */
    async depositBagToStorage(
        pools?: readonly StoragePool[],
        opts: { keepFavorites?: boolean } = {},
    ): Promise<PoolDepositPlan> {
        return (await this.storageMutation(() => this.depositBagToStorageOwned(pools, opts.keepFavorites ?? false))) ??
            { moves: [], leftover: perPool(0), sticky: 0, kept: 0 };
    }

    private async depositBagToStorageOwned(
        pools: readonly StoragePool[] | undefined,
        keepFavorites: boolean,
    ): Promise<PoolDepositPlan> {
        const [bag, storage, caps, keep] = await Promise.all([
            this.getBag(),
            this.getStorage(),
            this.getStorageCaps(),
            keepFavorites ? this.getFavoriteItems() : new Set<string>(),
        ]);
        // The Egg stays in the bag: it has its own tab and its own move (doc 91 §3.4).
        const loose = bag.filter(row => !isEggItem(row.itemId));
        const rows = pools ? loose.filter(row => pools.includes(storagePoolFor(row.itemId))) : loose;
        const plan = planPoolDeposit(rows, storage, caps, keep);
        const moves: PoolDepositPlan['moves'] = [];
        const leftover = { ...plan.leftover };
        for (const move of plan.moves) {
            if (!(await this.removeFromBagOwned(move.itemId, move.qty, {}))) {
                leftover[storagePoolFor(move.itemId)] += move.qty;
                continue;
            }
            await this.creditStorage(move.itemId, move.qty);
            moves.push(move);
        }
        return { moves, leftover, sticky: plan.sticky, kept: plan.kept };
    }

    /**
     * Run loot returning home (exit, abandon, collapse remainder) goes
     * STRAIGHT to storage, cap-exempt (2026-07-15): the rank-capped bag
     * can't safely absorb a whole expedition's haul, and dropping items a
     * player legitimately carried out is worse than briefly exceeding the
     * storage cap. Deliberately NOT for shop/board flows — those keep
     * depositToStorage's cap check.
     *
     * v1 (2026-07-21): the cap-exempt part lands in the LOCKED bin — what
     * fits under the item's own limit stores normally, the rest waits as a
     * withdraw-only delivery instead of inflating usable storage.
     */
    async bankToStorage(itemId: string, qty = 1): Promise<void> {
        await this.storageMutation(() => this.bankToStorageOwned(itemId, qty));
    }

    private async bankToStorageOwned(itemId: string, qty: number): Promise<void> {
        if (qty <= 0) return;
        if (isEggItem(itemId)) {
            await this.keepEggInStorage();
            return;
        }
        const fits = Math.max(0, Math.min(qty, await this.storageRoom(itemId)));
        await this.creditStorage(itemId, fits, qty - fits);
    }

    /** Recover only the captured local manifest, one receipt-bearing mutation at
     * a time. No visual visit owns goods after admission.
     *
     * `salvage` is the last pass (`TutorialSkipService`): an item that still
     * cannot be credited is listed in `unpaid` and passed over, so one bad
     * row can no longer hold Play shut forever (2026-10-20). Losing the save
     * or the account still stops it, salvage or not. */
    async settleTutorialSkipGoods(settlement: TutorialSkipSettlement, generation: number, active: () => boolean,
        opts: { salvage?: boolean; unpaid?: string[] } = {}): Promise<boolean> {
        const durable = await this.db.getTutorialSkipSettlement();
        if (!durable || durable.id !== settlement.id) return false;
        settlement = durable;
        const step = <T>(write: (owned: () => boolean) => Promise<T>) =>
            this.db.withSaveMutation(generation, active, async owned => {
                if ((await this.db.getTutorialSkipSettlement())?.id !== settlement.id || !owned()) return null;
                return write(owned);
            });
        // A salvaged item step that failed while the save is still ours is
        // passed over; one that failed because the save went is not.
        const passOver = async (label: string, write: () => Promise<unknown>): Promise<boolean> => {
            let done: unknown;
            try { done = await write(); } catch (error) { if (!opts.salvage) throw error; }
            if (done || !opts.salvage || !active()) return !!done;
            opts.unpaid?.push(label);
            return true;
        };
        const completed = tutorialSkipCompletedFlag(settlement.id);
        const paid = await step(owned => this.mutateProfile(profile => {
            const flag = `tutorial.skip.money.${settlement.id}`;
            if (!owned()) return { patch: {}, result: false };
            if (profile.storyFlags[completed] || profile.storyFlags[flag]) return { patch: {}, result: true };
            return { patch: { money: profile.money + settlement.money,
                storyFlags: { ...profile.storyFlags, [flag]: true } }, result: true };
        }));
        if (!paid) return false;
        for (const member of settlement.members) {
            const applied = await passOver(`member:${member.id}`, () => step(async owned => {
                if (await this.getStoryFlag(completed)) return owned();
                // Never manufacture or replace a roster identity from the intent.
                // A member no longer in the roster (released, sent away to
                // another game) has nothing to bank XP into, and waiting for
                // it to come back blocked Play for good: pass it over.
                return this.rosterIdentity.use(async () => {
                    const { pmdRoster } = await this.db.collections();
                    const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(member.id)).exec();
                    if (!doc) return owned();
                    if (!owned()) return false;
                    await doc.incrementalModify(current => !owned() || current.xp > member.xp ? current : { ...current, ...member, id: current.id });
                    return owned();
                });
            }));
            if (!applied) return false;
        }
        for (const good of settlement.goods) {
            if (good.stickyQty > 0) {
                const stuck = await passOver(`sticky:${good.itemId}`, () => step(async owned => {
                    if (await this.getStoryFlag(completed)) return owned();
                    return this.creditItemOnce('bag', good.itemId, good.stickyQty, good.stickyQty,
                        `${settlement.id}:sticky`, owned);
                }));
                if (!stuck) return false;
            }
            const qty = good.qty - good.stickyQty;
            if (qty <= 0) continue;
            const loose = await passOver(`loose:${good.itemId}`, () => step(async owned => {
                if (await this.getStoryFlag(completed)) return owned();
                const pending = await this.db.getTutorialSkipSettlement();
                const row = pending?.goods.find(item => item.itemId === good.itemId);
                if (!row || !owned()) return false;
                let destination = row.destination;
                if (!destination) {
                    destination = await this.canAddToBag(good.itemId, qty) ? 'bag'
                        : (await this.storageRoom(good.itemId)) >= qty ? 'storage' : 'owed';
                    if (!owned()) return false;
                    destination = await this.db.planTutorialSkipItem(settlement.id, good.itemId, destination, owned) ?? undefined;
                    if (!destination) return false;
                }
                if (!owned()) return false;
                if (destination === 'owed') {
                    await this.grants.enqueueOwned({ id: tutorialSkipGrantId(settlement.id, good.itemId),
                        itemId: good.itemId, qty, source: 'loot' }, owned);
                    return owned();
                }
                return this.creditItemOnce(destination, good.itemId, qty, 0, `${settlement.id}:loose`, owned);
            }));
            if (!loose) return false;
        }
        return true;
    }

    /** Caller owns the save queue. Quantity/stickiness and the local receipt
     * are ONE destination-document commit, including the first insertion.
     * The tutorial skip's goods and a parked run's (`returnParkedItems`) both
     * land through it, each under its own token in `tutorialSkipReceipts`. */
    private async creditItemOnce(destination: 'bag' | 'storage', itemId: string, qty: number,
        stickyQty: number, token: string, owned: () => boolean): Promise<boolean> {
        const collections = await this.db.collections();
        const collection = destination === 'bag' ? collections.pmdBag : collections.pmdStorage;
        const doc = await collection.findOne(itemId).exec();
        if (!owned()) return false;
        if (!doc) {
            await collection.insert({ itemId, qty, ...(stickyQty ? { stickyQty } : {}),
                tutorialSkipReceipts: { [token]: true } });
        } else {
            await doc.incrementalModify(current => !owned() || current.tutorialSkipReceipts?.[token] ? current : {
                ...current, qty: current.qty + qty,
                ...(destination === 'bag' ? { stickyQty: (current.stickyQty ?? 0) + stickyQty } : {}),
                tutorialSkipReceipts: { ...current.tutorialSkipReceipts, [token]: true },
            });
        }
        return owned();
    }

    /**
     * Land what is left of one delivery, for a caller that holds the save
     * queue. The copies in the bag and the copies in storage carry the same
     * receipt, each in the write that adds them (`delivery-receipts.ts`), so a
     * delivery that stopped between the two goes on from there: what the
     * receipts say has landed is never added again.
     *
     * `to` is the order the two sides are asked in:
     *
     * - absent: the item's own (`splitGrant`).
     * - `'bag'`: the bag, then storage.
     * - `'storage'`: storage only.
     *
     * What has no room stays `owed`, or with `lockRest`, and always for
     * `'storage'`, goes to storage's locked bin.
     *
     * Answers where all `qty` copies are now, an earlier pass's included, or
     * null when the save was replaced under it.
     */
    private async deliverOnce(
        space: GrantSpace,
        delivery: { itemId: string; qty: number; receipt: string; to?: 'bag' | 'storage'; lockRest?: boolean },
        owned: () => boolean,
    ): Promise<(GrantSplit & { locked: number }) | null> {
        const { itemId, qty, receipt, to } = delivery;
        const { pmdBag, pmdStorage } = await this.db.collections();
        const inBag = copiesReceived((await pmdBag.findOne(itemId).exec())?.tutorialSkipReceipts, receipt, qty);
        const inStorage = copiesReceived((await pmdStorage.findOne(itemId).exec())?.tutorialSkipReceipts, receipt, qty);
        const left = Math.max(0, qty - inBag - inStorage);
        const banked = Math.min(left, storageRoomFor(space.storage, itemId, space.storageCaps));
        const split = to === 'storage'
            ? { toBag: 0, toStorage: banked, owed: left - banked }
            : splitGrant(space, itemId, left, to);
        const locked = delivery.lockRest || to === 'storage' || isEggItem(itemId) ? split.owed : 0;
        if (split.toBag > 0 && !(await this.creditPart('bag', itemId, split.toBag, 0, receipt, qty, owned))) return null;
        if (split.toStorage + locked > 0) {
            if (isEggItem(itemId)) await this.keepEggInStorage();
            else if (!(await this.creditPart('storage', itemId, split.toStorage, locked, receipt, qty, owned))) return null;
        }
        return {
            toBag: inBag + split.toBag,
            toStorage: inStorage + split.toStorage + locked,
            owed: split.owed - locked,
            locked,
        };
    }

    /** One side of `deliverOnce`: the copies and the receipt that counts them, in one write. */
    private async creditPart(
        destination: 'bag' | 'storage',
        itemId: string,
        qty: number,
        lockedQty: number,
        receipt: string,
        total: number,
        owned: () => boolean,
    ): Promise<boolean> {
        const collections = await this.db.collections();
        const collection = destination === 'bag' ? collections.pmdBag : collections.pmdStorage;
        const doc = await collection.findOne(itemId).exec();
        if (!owned()) return false;
        const received = (book: Record<string, boolean> | undefined) =>
            withCopiesReceived(book, receipt, copiesReceived(book, receipt, total) + qty + lockedQty, total);
        if (!doc) {
            await collection.insert({ itemId, qty, ...(lockedQty ? { lockedQty } : {}), tutorialSkipReceipts: received(undefined) });
            return true;
        }
        let applied = false;
        await doc.incrementalModify(current => {
            applied = owned();
            return !applied ? current : {
                ...current,
                qty: current.qty + qty,
                ...(lockedQty ? { lockedQty: (current.lockedQty ?? 0) + lockedQty } : {}),
                tutorialSkipReceipts: received(current.tutorialSkipReceipts),
            };
        });
        return applied;
    }

    /**
     * Deliver one owed grant with bag limits on: what the bag has slots for, the
     * rest to storage, and what storage has no room for stays owed on the row
     * (`leaveOwed`) for the make-room panel. Answers where the row's copies
     * went, or null when there is nothing to deliver.
     */
    async deliverGrant(id: string, generation: number, active: () => boolean): Promise<GrantSplit | null> {
        return this.db.withSaveMutation(generation, active, owned => this.deliverGrantOwned(id, owned));
    }

    private async deliverGrantOwned(
        id: string,
        owned: () => boolean,
        opts: { to?: 'bag'; lockRest?: boolean } = {},
    ): Promise<(GrantSplit & { locked: number }) | null> {
        const row = await this.grants.get(id);
        if (row?.status !== 'queued' || !owned()) return null;
        const { itemId, qty } = row;
        const receipt = grantReceipt(row);
        const split = await this.deliverOnce(await readGrantSpace(this), { itemId, qty, receipt, ...opts }, owned);
        if (!split || !owned()) return null;
        const landed = landedAt(split);
        if (landed) await this.grants.settle(id, landed);
        else if (split.owed < qty) await this.grants.leaveOwed(id, split.owed);
        await this.dropItemReceipts([itemId], receipt);
        return split;
    }

    /** The queued row, not caller-supplied item/count, owns overflow delivery.
     * Receipts remain after a crash/spend until grant settlement commits. */
    async deliverTutorialSkipGrant(id: string, generation: number, active: () => boolean): Promise<'bag' | 'storage' | null> {
        if (!tutorialSkipGrantOwner(id)) return null;
        return (await this.db.withSaveMutation(generation, active, async owned => {
            if (!(await this.db.tutorialSkipGrantDeliverable(id)) || !owned()) return null;
            const row = await this.grants.get(id);
            if (!row || row.status === 'settled' || !owned()) return null;
            let destination = row.status === 'delivering' && (row.outcome === 'bag' || row.outcome === 'storage') ? row.outcome : null;
            if (!destination) {
                destination = await this.canAddToBag(row.itemId, row.qty) ? 'bag'
                    : (await this.storageRoom(row.itemId)) >= row.qty ? 'storage' : null;
                if (!destination || !owned()) return null;
                // Persist the chosen side before the atomic quantity+receipt.
                if (!(await this.grants.markDelivering(id, destination, row.qty))) return null;
                const claimed = await this.grants.get(id);
                if (!claimed || (claimed.outcome !== 'bag' && claimed.outcome !== 'storage')) return null;
                destination = claimed.outcome;
            }
            if (!owned() || !(await this.creditItemOnce(destination, row.itemId, row.qty, 0, id, owned))) return null;
            if (!owned() || !(await this.grants.settle(id, destination, owned))) return null;
            const collections = await this.db.collections();
            const collection = destination === 'bag' ? collections.pmdBag : collections.pmdStorage;
            const doc = await collection.findOne(row.itemId).exec();
            if (doc && owned()) await doc.incrementalModify(current => {
                const receipts = { ...current.tutorialSkipReceipts }; delete receipts[id];
                return { ...current, tutorialSkipReceipts: receipts };
            });
            return destination;
        })) ?? null;
    }

    /** Complete is durable BEFORE deleting the matching intent or raw receipts.
     * Stale siblings may clean, but can never credit again after this stamp.
     * `verify: false` is the salvage pass's stamp: it completes without the
     * per-item proof, which is what keeps anything left unpaid from being
     * credited later. `stamp: false` only retires the row and its receipts,
     * for a skip the profile already records as complete: re-stamping would
     * raise `tutorial-skip-home-pending` again after the welcome consumed it. */
    async finishTutorialSkip(settlement: TutorialSkipSettlement, generation: number, active: () => boolean,
        opts: { verify?: boolean; stamp?: boolean } = {}): Promise<boolean> {
        const stamp = opts.stamp !== false;
        return (await this.db.withSaveMutation(generation, active, async owned => {
            const pending = await this.db.getTutorialSkipSettlement();
            if (pending?.id !== settlement.id || !owned()) return false;
            const profile = await this.getProfile();
            if (stamp && opts.verify !== false && !profile.storyFlags[tutorialSkipCompletedFlag(settlement.id)]) {
                if (!profile.storyFlags[`tutorial.skip.money.${settlement.id}`]) return false;
                const collections = await this.db.collections();
                for (const good of pending.goods) {
                    if (good.stickyQty > 0 && !(await collections.pmdBag.findOne(good.itemId).exec())?.tutorialSkipReceipts?.[`${settlement.id}:sticky`]) return false;
                    if (good.qty <= good.stickyQty) continue;
                    if (good.destination === 'owed') {
                        const grant = await this.grants.get(tutorialSkipGrantId(settlement.id, good.itemId));
                        if (!grant || grant.itemId !== good.itemId || grant.qty !== good.qty - good.stickyQty || grant.status !== 'queued') return false;
                    } else {
                        if (!good.destination) return false;
                        const collection = good.destination === 'bag' ? collections.pmdBag : collections.pmdStorage;
                        if (!(await collection.findOne(good.itemId).exec())?.tutorialSkipReceipts?.[`${settlement.id}:loose`]) return false;
                    }
                }
            }
            if (!owned()) return false;
            const stamped = !stamp || await this.mutateProfile(profile => owned() ? {
                patch: { storyFlags: { ...profile.storyFlags, [tutorialSkipCompletedFlag(settlement.id)]: true,
                    ...(settlement.runInstanceId ? { [tutorialSkipInstanceFlag(settlement.runInstanceId)]: true } : {}),
                    'tutorial-skipped': true, 'tutorial-skip-home-pending': true } }, result: true,
            } : { patch: {}, result: false });
            if (!stamped || !owned()) return false;
            if (!(await this.db.clearTutorialSkipSettlement(settlement.id))) return false;
            const collections = await this.db.collections();
            for (const collection of [collections.pmdBag, collections.pmdStorage]) {
                for (const doc of await collection.find().exec()) {
                    if (!owned()) return false;
                    await doc.incrementalModify(current => {
                        const receipts = { ...current.tutorialSkipReceipts };
                        delete receipts[`${settlement.id}:sticky`]; delete receipts[`${settlement.id}:loose`];
                        return { ...current, tutorialSkipReceipts: receipts };
                    });
                }
            }
            return owned();
        })) === true;
    }

    /**
     * Move the wallet of every team waiting on an SOS, or left with Save &
     * leave, into its run, or finish a move a closed tab left halfway
     * (`sos-wallet.ts`). Called with the freeze or the leave, and before
     * anything reads such a run in town; a run whose wallet already moved is
     * left as it is, and one whose wallet is already out again is told so.
     * Receipts no run answers to any more go here too.
     */
    async holdSosWallets(accountActive: () => boolean = () => true): Promise<void> {
        await this.db.withSaveMutation(this.db.saveGeneration, accountActive, owned => this.holdSosWalletsOwned(owned));
    }

    private async holdSosWalletsOwned(owned: () => boolean): Promise<void> {
        const runs = await this.db.listRunStates();
        await this.dropSpentSosReceipts(runs, owned);
        for (const run of runs) {
            const id = run.collapseSettlementId;
            if (!id || !run.walletAtCollapse) continue;
            let held = run.walletAtCollapse;
            for (;;) {
                // A wallet that shrank since the freeze named its amount can
                // give only what is left: the run is told first, then debited.
                const outcome = await this.mutateProfile<'done' | 'back' | number>(profile => {
                    if (!owned()) return { patch: {}, result: 'done' };
                    if (profile.storyFlags[sosWalletBackFlag(id)]) return { patch: {}, result: 'back' };
                    if (profile.storyFlags[sosWalletHeldFlag(id)]) return { patch: {}, result: 'done' };
                    if (profile.money < held) return { patch: {}, result: profile.money };
                    return { patch: { money: profile.money - held,
                        storyFlags: { ...profile.storyFlags, [sosWalletHeldFlag(id)]: true } }, result: 'done' };
                });
                if (outcome === 'done') break;
                held = outcome === 'back' ? 0 : outcome;
                await this.db.setFrozenWallet(run, held);
                if (held === 0) break;
            }
        }
    }

    /**
     * Drop the wallet receipts of runs that are gone, or hold nothing under
     * that id any more, so a player who leaves often keeps a pair a parked
     * run and not a pair a leave. The caller holds the save queue, which
     * every write of a new settlement id goes through.
     */
    private async dropSpentSosReceipts(runs: readonly PmdRunState[], owned: () => boolean): Promise<void> {
        const live = new Set(runs.map(run => run.collapseSettlementId));
        const spent = (flag: string) => isSpentSosReceipt(flag, live);
        if (!Object.keys((await this.findProfile())?.storyFlags ?? {}).some(spent)) return;
        await this.mutateProfile(({ storyFlags }) => (owned()
            ? { patch: { storyFlags: Object.fromEntries(Object.entries(storyFlags).filter(([flag]) => !spent(flag))) }, result: null }
            : { patch: {}, result: null }));
    }

    /**
     * The player goes back into a run that holds the wallet (owner
     * 2026-12-23). In ONE profile write: the purse of this moment goes to
     * the bank, and the purse becomes the held Poké, so only what went down
     * with the team is at risk again. A run that holds nothing (an empty
     * purse at the faint, an SOS from before v23, a wallet already out)
     * moves nothing: there is no other Poké to keep the purse apart from,
     * and it goes along as it does on any resume.
     *
     * Resolves to what moved, or null when the save changed hands first, and
     * then the run must not be entered.
     */
    async resumeSosWallet(
        state: Pick<PmdRunState, 'dungeonId' | 'collapseSettlementId'>,
        accountActive: () => boolean,
    ): Promise<{ held: number; banked: number } | null> {
        return this.db.withSaveMutation(this.db.saveGeneration, accountActive, async owned => {
            await this.holdSosWalletsOwned(owned);
            const run = await this.db.getRunState(state.dungeonId);
            if (!owned()) return null;
            const id = run?.collapseSettlementId;
            const held = run?.walletAtCollapse ?? 0;
            if (!run || !id || id !== state.collapseSettlementId || held === 0) return { held: 0, banked: 0 };
            const moved = await this.mutateProfile<{ held: number; banked: number } | null>(profile => {
                if (!owned()) return { patch: {}, result: null };
                if (!sosWalletIsAway(profile.storyFlags, id)) return { patch: {}, result: { held: 0, banked: 0 } };
                return {
                    patch: { money: held, bankMoney: (profile.bankMoney ?? 0) + profile.money,
                        storyFlags: { ...profile.storyFlags, [sosWalletBackFlag(id)]: true } },
                    result: { held, banked: profile.money },
                };
            });
            if (moved !== null) await this.db.setFrozenWallet(run, 0);
            return moved;
        });
    }

    /** What going back into the run parked in `dungeonId` hands back (`resumeSosWallet`); 0 for none, or an SOS still open. */
    async heldSosWallet(dungeonId: string): Promise<number> {
        const run = await this.db.getRunState(dungeonId);
        return run?.status === 'active' ? (run.walletAtCollapse ?? 0) : 0;
    }

    /** A frozen collapse is recoverable: each debit/credit carries its receipt
     * in the SAME document write. UI visits never own financial completion.
     * The money it takes is the wallet the run holds (`sos-wallet.ts`), never
     * the wallet at home. With `BALANCE.collapseTakesHeldItems`, what the team
     * holds is drawn now and not before; `onTaken` hears what went. */
    async settleFrozenCollapse(
        state: PmdRunState,
        accountActive: () => boolean,
        onTaken?: (losses: CollapseLosses) => void,
    ): Promise<boolean> {
        const generation = this.db.saveGeneration;
        // An SOS offer a crash left between its writes is finished first, in
        // the same mutation, so the run's `rescueRewardItem` read here is the
        // one in escrow, and returned whole (`RescueOfferEscrowService`).
        const identified = await this.db.withSaveMutation(generation, accountActive, async owned => {
            if (!owned()) return null;
            await this.rescueOffers.reconcileOwned(owned);
            // Nor may a wallet still halfway into the run be left at home.
            await this.holdSosWalletsOwned(owned);
            return owned() ? this.db.identifyFrozenCollapse(state) : null;
        });
        if (!identified?.collapseSettlementId) return false;
        const frozen = identified;
        const receipt = identified.collapseSettlementId;
        const penalty = `collapse.penalty.${receipt}`;
        const completed = `collapse.completed.${receipt}`;
        const debit = await this.db.withSaveMutation(generation, accountActive, async owned => {
            return this.mutateProfile(profile => {
                if (!owned()) return { patch: {}, result: false };
                if (profile.storyFlags[penalty]) return { patch: {}, result: true };
                // An SOS from before v23 holds no wallet: its Poké is still at home.
                const atStake = frozen.walletAtCollapse ?? profile.money;
                const atHome = profile.money - (frozen.walletAtCollapse === undefined ? atStake : 0);
                return { patch: { money: atHome + atStake - Math.floor(atStake * BALANCE.collapseMoneyLossPct),
                    storyFlags: { ...profile.storyFlags, [penalty]: true } }, result: true };
            });
        });
        if (!debit) return false;
        const done = await this.getStoryFlag(completed);
        const goods = new Map<string, number>();
        // The cut is an item's, not a stack's, as in a live collapse: with bag
        // limits a stack holds few copies, and each would round down alone.
        for (const item of frozen.inventory) goods.set(item.itemKey, (goods.get(item.itemKey) ?? 0) + item.count);
        for (const [itemId, held] of goods) {
            const kept = !BALANCE.collapseTakesHeldItems && isFormeItem(itemId) ? held : Math.floor(held * (1 - BALANCE.collapseItemLossPct));
            if (kept > 0) goods.set(itemId, kept);
            else goods.delete(itemId);
        }
        if (frozen.rescueRewardItem) goods.set(frozen.rescueRewardItem, (goods.get(frozen.rescueRewardItem) ?? 0) + 1);
        if (BALANCE.collapseTakesHeldItems) {
            const tools = toolsLost(frozen.inventory.map(({ itemKey }) => ({ itemId: itemKey })), [...goods.keys()].map(itemId => ({ itemId })));
            const settled = await this.db.withSaveMutation(generation, accountActive, async owned => {
                if (!owned()) return null;
                const row = await this.drawnFrozenRow(frozen, receipt, tools);
                return { taken: row && (await this.takeDrawn(row)) };
            });
            if (!settled) return false;
            if (settled.taken) onTaken?.(settled.taken);
        }
        if (!done) {
            for (const [itemId, qty] of goods) {
                const credited = await this.db.withSaveMutation(generation, accountActive, async owned => {
                    // A sibling may have completed/cleaned while this caller
                    // was between steps: its durable completed stamp wins.
                    if (await this.getStoryFlag(completed)) return owned();
                    const collections = await this.db.collections();
                    let doc = await collections.pmdStorage.findOne(itemId).exec();
                    if (!owned()) return false;
                    if (!doc) {
                        try { await collections.pmdStorage.insert({ itemId, qty: 0 }); }
                        catch (error) { if (!(await collections.pmdStorage.findOne(itemId).exec())) throw error; }
                        doc = await collections.pmdStorage.findOne(itemId).exec();
                        if (!doc) return false;
                    }
                    const fits = Math.max(0, Math.min(qty, await this.storageRoom(itemId)));
                    if (!owned()) return false;
                    await doc.incrementalModify(current => !owned() || current.collapseReceipts?.[receipt] ? current : {
                        ...current, qty: current.qty + fits, lockedQty: (current.lockedQty ?? 0) + qty - fits,
                        collapseReceipts: { ...current.collapseReceipts, [receipt]: true },
                    });
                    return owned();
                });
                if (!credited) return false;
            }
            const parked = await this.db.listRunStates();
            const stamped = await this.db.withSaveMutation(generation, accountActive, async owned =>
                this.mutateProfile(profile => owned()
                    ? { patch: { storyFlags: { ...profile.storyFlags, [completed]: true },
                        ...settingsPatch(profile.settings, withRunOver(profile.settings, frozen, parked)) }, result: true }
                    : { patch: {}, result: false }));
            if (!stamped) return false;
        }
        return (await this.db.withSaveMutation(generation, accountActive, async owned => {
            if (!owned()) return false;
            const cleared = await this.db.clearFrozenCollapse(frozen);
            if (!cleared || !owned()) return false;
            // Complete is durable BEFORE removal/cleanup. A spent empty stack
            // keeps its pending receipt until this point; cleanup is optional.
            const collections = await this.db.collections();
            for (const itemId of goods.keys()) {
                const doc = await collections.pmdStorage.findOne(itemId).exec();
                if (!doc || !owned()) continue;
                await doc.incrementalModify(current => {
                    const receipts = { ...current.collapseReceipts };
                    delete receipts[receipt];
                    return { ...current, collapseReceipts: receipts };
                });
            }
            return true;
        })) === true;
    }

    /** The frozen row with its draw on it, made the first time it is asked for. Null when a sibling has cleared it. */
    private async drawnFrozenRow(frozen: PmdRunState, settlement: string, tools: readonly string[]): Promise<PmdRunState | null> {
        const { pmdRunState } = await this.db.collections();
        const doc = await pmdRunState.findOne(frozen.id).exec();
        if (!doc || doc.collapseSettlementId !== settlement) return null;
        const row = doc.toJSON() as PmdRunState;
        if (isDrawn(row)) return row;
        const drawn = await this.drawCollapse(settlement, { team: teamThatFell(row), tools }, row.dungeonId);
        const written = await doc.incrementalModify(current => ({ ...current, party: withDraw(current.party ?? [], drawn) }));
        return written.toJSON() as PmdRunState;
    }

    /**
     * An Egg a run's bag brings home with no room for it in the bag goes to
     * Kangaskhan's Eggs tab (doc 91 §3.4), never into storage's item list:
     * its waiting record's place becomes `storage`, and no storage row is
     * written. The item is in the caller's hand (a run's bag coming home),
     * so the record is read as carried; read without it, an Egg kept in the
     * bag would read as lost and this write would drop it. Nothing changes
     * when no Egg is waiting (an `egg` item with no record is nothing).
     *
     * The town-records lock, not the save mutation's, so it nests inside a
     * storage or return mutation without queueing behind itself.
     */
    private async keepEggInStorage(): Promise<void> {
        await this.mutateTownRecords(current => {
            const record = eggRecordOf(current.eggs, true);
            const next = withEggPlace(record, 'storage');
            return { patch: next === record ? {} : { eggs: next }, result: undefined };
        });
    }

    /**
     * Deliver a granted item straight into storage, UNDER its own limit —
     * false (and no write) when it would not fit, which is the signal
     * ItemGrantService turns into the make-room step.
     *
     * Deliberately not `bankToStorage`: the locked over-cap bin is for loot
     * the player physically carried out of a dungeon, and routing forced
     * grants into it is what produced the full-bag/full-storage dead end
     * (owner playtest 2026-09-12) — the item landed somewhere it could only
     * be withdrawn from, and withdrawing needs the bag space that was the
     * problem in the first place.
     */
    async storeGranted(itemId: string, qty = 1): Promise<boolean> {
        return (await this.storageMutation(() => this.storeGrantedOwned(itemId, qty))) ?? false;
    }

    private async storeGrantedOwned(itemId: string, qty: number): Promise<boolean> {
        if (qty <= 0) return true;
        if (isEggItem(itemId)) {
            await this.keepEggInStorage();
            return true;
        }
        if (qty > (await this.storageRoom(itemId))) return false;
        await this.creditStorage(itemId, qty);
        return true;
    }

    /**
     * A successful expedition coming home (2026-07-28): loot goes back into
     * the BAG, which is where the player carried it and where they expect to
     * find it. What the rank-capped bag can't hold goes to storage, and what
     * storage can't hold either is OWED rather than binned.
     *
     * Entering a dungeon MOVES the home bag into the run (so parked runs
     * can't duplicate stacks), so without this every clear emptied the bag
     * into storage — including the supplies you walked in with.
     *
     * The third bucket is new (owner, 2026-09-12). Overflow used to go
     * cap-exempt into the withdraw-only locked bin, which is precisely why
     * item space carried no weight: a haul that did not fit anywhere was
     * absorbed silently and forever, so players stockpiled dozens of items
     * with no repercussion. Now the cap holds and the surplus waits in the
     * grant ledger, where hub entry offers the make-room panel — clear a
     * slot on either side and keep it, or leave it behind by name. Nothing
     * is destroyed without the player saying so.
     *
     * `runKey` makes the grant ids unique per expedition (a haul repeats;
     * a mission reward does not), so re-entering this for the same run
     * cannot owe the same loot twice. It names the run and not only its
     * seed, which can be played again (`runLootKey`, `runLootRound`).
     *
     * Deliberately NOT the collapse / awaiting-rescue path: those still hold
     * or bank the haul, which is the anti-duplication rule.
     *
     * With bag limits on, one item can be in all three (`returnLootSplit`).
     *
     * Returns the split so the results screen can report it honestly.
     */
    async returnLootToBag(
        inventory: BagRowInput[],
        runKey = 'run',
        isActive?: () => boolean,
    ): Promise<ReturnedLoot> {
        if (BALANCE.bagLimits.enabled) return this.returnLootSplit(inventory, runKey, isActive);
        if (isActive) return this.returnLootIfOwned(inventory, runKey, isActive);
        const toBag: { itemId: string; qty: number }[] = [];
        const toStorage: { itemId: string; qty: number }[] = [];
        const owed: { itemId: string; qty: number }[] = [];
        for (const row of inventory) {
            if (row.qty <= 0) continue;
            // Stuck copies (doc 30 §1.4) skip the three-bucket split: they
            // can't be stored (Kangaskhan can't take what won't come off the
            // bag) and they can't be owed (a grant is claimed into the bag,
            // and it would arrive unstuck). They land in the bag, cap-exempt,
            // still stuck. The run-end settlement unsticks its rows first
            // (`unstickReturnedRows`, owner 2026-12-04), so today no exit
            // hands this branch a stuck copy; it stays so the bag can never
            // lose or duplicate one if a caller does.
            const stuck = Math.min(row.stickyQty ?? 0, row.qty);
            if (stuck > 0) {
                await this.addToBag(row.itemId, stuck);
                await this.markBagSticky(row.itemId, stuck);
                toBag.push({ itemId: row.itemId, qty: stuck });
            }
            const entry = { itemId: row.itemId, qty: row.qty - stuck };
            if (entry.qty <= 0) continue;
            if (await this.addToBag(entry.itemId, entry.qty, { enforceCap: true })) {
                toBag.push(entry);
            } else if (await this.storeGranted(entry.itemId, entry.qty)) {
                // Bag is out of stack slots — the rest waits in storage
                toStorage.push(entry);
            } else {
                await this.grants.enqueue({
                    id: `loot:${runKey}:${entry.itemId}`,
                    itemId: entry.itemId,
                    qty: entry.qty,
                    source: 'loot',
                });
                owed.push(entry);
            }
        }
        return { toBag, toStorage, owed };
    }

    /**
     * `returnLootToBag` with bag limits on (doc 104 §7): each item takes the
     * slots the bag has free, the rest goes to storage, and what storage has no
     * room for is owed. Bag first for every item, as with limits off.
     *
     * All of it lands under one receipt, so the same return asked for again
     * after it stopped at any write goes on from there. The receipt names the
     * goods as well as `runKey`, so a run resumed after its return stopped
     * is not refused what it picked up since.
     *
     * Stuck copies stay in the bag whatever its slots, for the reason given there.
     */
    private async returnLootSplit(inventory: readonly BagRowInput[], runKey: string, isActive?: () => boolean) {
        const split = { toBag: [] as { itemId: string; qty: number }[],
            toStorage: [] as { itemId: string; qty: number }[], owed: [] as { itemId: string; qty: number }[] };
        const goods = new Map<string, { loose: number; stuck: number }>();
        for (const row of inventory) {
            if (row.qty <= 0) continue;
            const stuck = Math.max(0, Math.min(row.stickyQty ?? 0, row.qty));
            const sum = goods.get(row.itemId) ?? { loose: 0, stuck: 0 };
            goods.set(row.itemId, { loose: sum.loose + row.qty - stuck, stuck: sum.stuck + stuck });
        }
        const receipt = `loot:${runKey}:${hashString(JSON.stringify([...goods])).toString(36)}`;
        const write = async (owned: () => boolean): Promise<typeof split> => {
            if (!(await this.returnIsClosed([...goods.keys()], receipt))) {
                for (const [itemId, { loose, stuck }] of goods) {
                    if (stuck > 0 && !(await this.creditItemOnce('bag', itemId, stuck, stuck, `${receipt}:stuck`, owned))) return split;
                    // Read for each item: `landed` counts copies an earlier, stopped pass placed
                    const space = await readGrantSpace(this);
                    const landed = loose > 0
                        ? await this.returnItemOwned(space, { itemId, qty: loose, receipt, to: 'bag' }, `${receipt}:${itemId}`, owned)
                        : { toBag: 0, toStorage: 0, owed: 0 };
                    if (!landed) return split;
                    if (landed.toBag + stuck > 0) split.toBag.push({ itemId, qty: landed.toBag + stuck });
                    if (landed.toStorage > 0) split.toStorage.push({ itemId, qty: landed.toStorage });
                    if (landed.owed > 0) split.owed.push({ itemId, qty: landed.owed });
                }
            }
            if (owned()) await this.closeReturn([...goods.keys()], receipt);
            return split;
        };
        if (!isActive) return (await this.storageMutation(() => write(() => true))) ?? split;
        const owner = this.captureReturnOwnership(isActive);
        return (await this.db.withSaveMutation(owner.generation, owner.active, write)) ?? split;
    }

    /**
     * One item of a run's bag coming home, for a caller that holds the save
     * queue: `deliverOnce`, then the grant ledger for what has no room. The
     * ledger row is the last write, so finding it means the item is done.
     * Null when the save was replaced under it.
     */
    private async returnItemOwned(
        space: GrantSpace,
        delivery: { itemId: string; qty: number; receipt: string; to: 'bag' | 'storage' },
        grantId: string,
        owned: () => boolean,
    ): Promise<GrantSplit | null> {
        const { itemId } = delivery;
        // With limits off a banked return never looked at the ledger, and still does not
        const mayOwe = BALANCE.bagLimits.enabled || delivery.to === 'bag';
        const waiting = mayOwe ? await this.grants.get(grantId) : null;
        if (waiting) return { toBag: 0, toStorage: 0, owed: waiting.status === 'settled' ? 0 : waiting.qty };
        const split = await this.deliverOnce(space, delivery, owned);
        if (!split) return null;
        if (split.owed > 0) await this.grants.enqueueOwned({ id: grantId, itemId, qty: split.owed, source: 'loot' }, owned);
        return owned() ? split : null;
    }

    /**
     * Bring a parked run's bag home, once per parked row, when the run ends
     * from town or is replaced. Stuck copies come home free.
     *
     * - `'bag'` splits it as `returnLootToBag` does: the home bag under its
     *   cap, then storage under its limit, then the grant ledger. With bag
     *   limits on, one item can be in all three.
     * - `'storage'` banks it as `bankToStorage` does: what storage has no
     *   room for waits in the locked bin.
     *
     * The row is marked before the first copy moves (`bagHomewardFlag`), so
     * a return that stopped part way is finished and never resumed
     * (`finishBagReturns`). Each item's receipt lands in the same write as its
     * copies, so it goes on from where it stopped, whichever way the run ends
     * next. Once all of it is home a story flag of the receipt's name
     * (`parkedRunItemsFlag`) says so, which the cloud save carries, and a
     * retry after the row's delete failed finds it and adds nothing. The save
     * lists the run as over in the same write (`runs-over.ts`), an empty bag's too.
     */
    async returnParkedItems(state: ParkedBag, to: 'bag' | 'storage'): Promise<void> {
        if (!state.inventory.some(stack => stack.count > 0) && ownHandItems(state).length === 0) {
            await this.storageMutation(() => this.runIsHome(state, null));
            return;
        }
        await this.storageMutation(() => this.bringBagHome(state, { to, round: null }));
    }

    /**
     * A run played to its end hands its bag over: `'bag'` for a live exit,
     * `'storage'` for what a collapse left (both as in `returnParkedItems`).
     *
     * The parked row is what a reload would resume, so it becomes the return
     * itself before any copy moves: the bag as it comes home, under a mark
     * that it is on its way. The page can then die at any write. Before the
     * row is written the run is still the one last saved, with nothing of it
     * home; after, `finishBagReturns` brings home exactly what is missing.
     *
     * `round` names the run on its seed, for what has no room
     * (`runLootRound`). `pay` is what the run earned: its Poké, and the value
     * of what it stole, which costs rank points. It rides in the same row, so
     * it is settled once too (`payFinishedRun`). `run.pitParty` is the Pit's
     * team as it ended, for what its copies held of their own
     * (`parked-hands.ts`). `fell` is a collapse that takes held items too
     * (`collapse-hands.ts`): its name, the team, and the fusion tools the bag's
     * cut took. What is drawn rides in the same row, so it is drawn once. Answers
     * where every copy went, and what the run cost.
     */
    async settleRunBag(
        run: Pick<PmdRunState, 'dungeonId' | 'runSeed' | 'floorNumber' | 'belly' | 'pitParty'>,
        inventory: readonly BagRowInput[],
        way: {
            to: 'bag' | 'storage';
            round: number;
            pay?: { money: number; stolenValue: number };
            fell?: { settlement: string; team: readonly string[]; tools: readonly string[] };
        },
    ): Promise<ReturnedLoot & RunCost> {
        const split = await this.storageMutation(async () => {
            // An earlier run's return, still waiting under this id, is not written over
            for (const row of await this.homewardRuns(run.dungeonId)) await this.finishBagReturn(row);
            const parked = await this.db.getRunState(run.dungeonId);
            const { dungeonId, runSeed, floorNumber, belly, pitParty } = run;
            const drawn = way.fell && way.to === 'storage'
                ? await this.drawCollapse(way.fell.settlement, way.fell, dungeonId) : null;
            const row: PmdRunState = {
                ...(parked?.runSeed === runSeed ? parked : {}),
                ...(parked?.walletAtCollapse
                    ? { walletAtCollapse: parked.walletAtCollapse, collapseSettlementId: parked.collapseSettlementId } : {}),
                id: dungeonId, dungeonId, runSeed, floorNumber, belly,
                ...(pitParty?.length ? { pitParty } : {}),
                ...(drawn ? { party: withDraw([], drawn) } : {}),
                inventory: inventory.flatMap(({ itemId, qty, stickyQty }) => {
                    const stuck = Math.max(0, Math.min(stickyQty ?? 0, qty));
                    return [
                        ...(stuck > 0 ? [{ itemKey: itemId, count: stuck, sticky: true }] : []),
                        ...(qty > stuck ? [{ itemKey: itemId, count: qty - stuck }] : []),
                    ];
                }),
                status: 'active',
                money: way.pay?.money ?? 0,
                shopTheftValue: way.pay?.stolenValue ?? 0,
                // Never the parked row's own stamp, which the mark would then speak for
                updatedAt: new Date(Math.max(Date.now(), parked ? (Date.parse(parked.updatedAt) || 0) + 1 : 0)).toISOString(),
            };
            await this.mutateProfile(({ storyFlags }) => ({ patch: { storyFlags: withBagHomeward(storyFlags, row, way) }, result: null }));
            await this.db.writeSettlingRun(row);
            return this.finishBagReturn(row);
        });
        return split ?? { toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 };
    }

    /**
     * Finish every bag that was on its way home when the page died, and
     * delete its row: before town offers the parked runs, before a dungeon
     * entry writes over one, and before a cloud save is built. `dungeonId`
     * asks about one activity. Resolves whether there was one; rejects when
     * one could not be finished, which leaves it for the next call.
     */
    async finishBagReturns(dungeonId?: string): Promise<boolean> {
        if (dungeonId === undefined) {
            await this.nameRunsFromNow();
            await this.finishBoostReturns();
        }
        if ((await this.homewardRuns(dungeonId)).length === 0) return false;
        // One still being settled in this tab has finished by the time this has the queue
        await this.storageMutation(async () => {
            for (const row of await this.homewardRuns(dungeonId)) await this.finishBagReturn(row);
        });
        return true;
    }

    /**
     * Run `read` while no write to the save is under way, so that the bag,
     * storage, the parked runs and the grant ledger are one moment's. Never
     * from inside a save write.
     */
    async atRest<T>(read: () => Promise<T>): Promise<T> {
        const quiet = () => this.db.withSaveMutation(this.db.saveGeneration, () => true, async () => ({ value: await read() }));
        // Replaced while this waited: the save that replaced it, once it is in. Closed for good: as it reads.
        const done = (await quiet()) ?? (await quiet());
        return done ? done.value : read();
    }

    /**
     * What a copy of the save has to say of the items still owed
     * (`owed-upload.ts`): every open row, with its copies that have not landed.
     * Read it `atRest` with `runs`, the parked rows the copy carries, after
     * `profile`.
     *
     * Left out, and still on this device's ledger only:
     * - what had no room of a run still in `runs`: the copy's run has it
     *   (`runsWithoutWhatIsHome`);
     * - what the copy's own profile pays by itself (spares' thanks, and Gold's
     *   old bow on a save it is not for);
     * - an Egg, which storage never lists;
     * - any past `OWED_COUNTED_MAX`, the newest.
     */
    async owedForCopy(profile: Pick<PmdProfile, 'rankPoints' | 'storyFlags' | 'settings'>, runs: readonly PmdRunState[]): Promise<OwedForCopy> {
        const inRuns = runs.flatMap(run => {
            const way = bagWayHome(profile.storyFlags, run);
            return [bagOwedId(run, null, ''), ...(way && way.round !== null ? [bagOwedId(run, way.round, '')] : [])];
        });
        const inARun = (id: string) => inRuns.some(prefix => id.startsWith(prefix));
        const thanks = parseSpareThanks(profile.settings?.[SPARE_THANKS_SETTING]).owed?.grantId;
        const leftOut = ({ id, itemId }: PmdPendingGrant) => inARun(id) || id === thanks || isEggItem(itemId)
            || (id === OLD_GOLD_GIFT.grantId && oldGoldGiftState(profile) !== 'owed');
        const counted: OwedCopies[] = [];
        for (const row of await this.grants.queued()) {
            // All landed and not yet settled is none to count, and still a debt the copy has paid
            if (!leftOut(row) && counted.length < OWED_COUNTED_MAX) counted.push({ id: row.id, itemId: row.itemId, qty: await this.copiesNotLanded(row), createdAt: row.createdAt });
        }
        const counts = new Set(counted.map(({ id }) => id));
        const rows = await this.grants.all();
        const ledger = rows
            .filter(row => !inARun(row.id) && tutorialSkipGrantOwner(row.id) === null)
            .map((row): PmdPendingGrant => counts.has(row.id) ? { ...row, status: 'settled', outcome: 'storage', settledAt: new Date().toISOString() } : row);
        return { counted, paid: rows.filter(row => row.status === 'settled'), ledger };
    }

    /** Note in the save that a reward asked for on every visit was given (`GrantRequest.everyVisit`), once. */
    async noteGiven(id: string, owned: () => boolean): Promise<void> {
        const flag = givenFlag(id);
        if ((await this.findProfile())?.storyFlags[flag]) return;
        await this.mutateProfile(current => ({
            patch: owned() ? { storyFlags: { ...current.storyFlags, [flag]: true } } : {}, result: null,
        }), { housekeeping: true });
    }

    /**
     * Ask this before a prize is paid for or hauled up (`prize-grants.ts`).
     * While the save does not have it, whatever is remembered of `grantId`,
     * on this device's ledger or in the save's flags, is of a purchase that
     * went with a replaced save, and would refuse the piece now paid for. A
     * prize the save has is left alone, so it still comes once. In the save
     * queue, which every ledger write waits for: a purchase made meanwhile
     * is never the one forgotten.
     */
    async forgetPrizeNotHad(grantId: string): Promise<void> {
        await this.db.withSaveMutation(this.db.saveGeneration, () => true, async owned => {
            if (await this.grants.get(grantId) && isPrizeNotHad(await this.getTownRecords(), grantId)) await this.forgetReward(grantId, owned);
        });
    }

    /** Nothing here says any more that the reward `id` was had: no ledger row, no flag. The caller holds the save and knows that it was not. */
    private async forgetReward(id: string, owned: () => boolean): Promise<void> {
        if (!owned()) return;
        await this.grants.forget(row => row.id === id);
        await this.mutateProfile(({ storyFlags }) => ({
            patch: owned() && hadReward(storyFlags, id) ? { storyFlags: withoutReward(storyFlags, id) } : {}, result: null,
        }), { housekeeping: true });
    }

    /** How many of an owed row's copies are not in the bag or storage yet: a closed tab can leave some there. */
    private async copiesNotLanded(row: PmdPendingGrant): Promise<number> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        const [bag, storage] = await Promise.all([pmdBag.findOne(row.itemId).exec(), pmdStorage.findOne(row.itemId).exec()]);
        if (row.status === 'delivering' && tutorialSkipGrantOwner(row.id) === null) {
            // `ItemGrantService.resumeInterrupted`'s reading
            const stack = (row.outcome === 'storage' ? storage : bag)?.qty ?? 0;
            return stack >= (row.expectQty ?? 0) ? 0 : row.qty;
        }
        const receipt = tutorialSkipGrantOwner(row.id) === null ? grantReceipt(row) : row.id;
        const landed = [bag, storage].reduce((sum, doc) => sum + copiesReceived(doc?.tutorialSkipReceipts, receipt, row.qty), 0);
        return Math.max(0, row.qty - landed);
    }

    /** What a returning bag's item with no room became, by `bagOwedId`: still owed, or settled. Null when it was never owed. */
    owedGrant(id: string): Promise<Pick<PmdPendingGrant, 'qty' | 'status'> | null> {
        return this.grants.get(id);
    }

    /** The run parked under `dungeonId`, or null. */
    async parkedRun(dungeonId: string): Promise<PmdRunState | null> {
        return (await this.db.listRunStates()).find(row => row.dungeonId === dungeonId) ?? null;
    }

    /** Is `itemId` in a parked run's bag? A run takes the town bag in with it, so neither bag nor storage says. */
    async inParkedBag(itemId: string): Promise<boolean> {
        return (await this.db.listRunStates()).some(run => run.inventory.some(slot => slot.itemKey === itemId && slot.count > 0));
    }

    /** The parked rows whose bag is on its way home (`bagWayHome`). */
    private async homewardRuns(dungeonId?: string): Promise<PmdRunState[]> {
        const rows = (await this.db.listRunStates()).filter(row => dungeonId === undefined || row.dungeonId === dungeonId);
        if (rows.length === 0) return [];
        const { storyFlags } = await this.getProfile();
        return rows.filter(row => bagWayHome(storyFlags, row) !== null);
    }

    /** What is left of one row's return, then the row; the caller holds the save queue. */
    private async finishBagReturn(row: PmdRunState): Promise<ReturnedLoot & RunCost> {
        const way = bagWayHome((await this.getProfile()).storyFlags, row) ?? { to: 'bag', round: null };
        const cost = way.round === null ? { moneyLost: 0, rpLost: 0 } : await this.payFinishedRun(row, way.to === 'storage');
        const taken = await this.takeDrawn(row);
        const split = await this.bringBagHome(row, way);
        await this.creditParkedRunMoney(row);
        await this.db.clearRunState(row.dungeonId);
        if (way.round !== null) {
            await this.mutateProfile(({ storyFlags }) => ({ patch: { storyFlags: withoutBagReturn(storyFlags, row) }, result: null }));
        }
        return { ...split, ...cost, ...(taken ? { taken } : {}) };
    }

    /**
     * What a collapse takes from each of `team`, by roster id
     * (`collapse-hands.ts`): what it holds, or nothing. Reads and writes
     * nothing but the save as it is; the caller writes the answer on the run's
     * row and then asks `takeDrawn`. A fusion tool lost from the bag ends its
     * fusions only when the player has no other copy.
     */
    private async drawCollapse(
        settlement: string,
        { team, tools }: { team: readonly string[]; tools: readonly string[] },
        dungeonId: string,
    ): Promise<Map<string, CollapseTaken>> {
        const roster = await this.getRoster();
        const heldBy = new Map(roster.map(({ id, heldItem }) => [id, heldItem]));
        const drawn = new Map<string, CollapseTaken>();
        for (const id of new Set(team.map(member => this.rosterIdentity.currentId(member)))) {
            const heldItem = heldBy.get(id);
            drawn.set(id, heldItem && handIsLost(settlement, id) ? { heldItem } : {});
        }
        for (const tool of tools) {
            if (await this.hasOutside(tool, dungeonId)) continue;
            for (const entry of roster) {
                if (entry.fusedWith && fusionOf(entry)?.itemId === tool) {
                    drawn.set(entry.id, { ...drawn.get(entry.id), fusedWith: entry.fusedWith.id });
                }
            }
        }
        return drawn;
    }

    /** Is a copy of `itemId` in the bag, in storage or in a saved run other than `dungeonId`'s? */
    private async hasOutside(itemId: string, dungeonId: string): Promise<boolean> {
        const [bag, storage, runs] = await Promise.all([this.getBag(), this.getStorage(), this.db.listRunStates()]);
        return bag.some(row => row.itemId === itemId)
            || storage.some(row => row.itemId === itemId)
            || runs.some(run => run.dungeonId !== dungeonId && run.inventory.some(slot => slot.itemKey === itemId && slot.count > 0));
    }

    /**
     * Take what is drawn on this row, and say on it that it is taken. The
     * caller holds the save queue. The hands go first and the row after, so a
     * page that dies in between does the same again, and finds the slots empty.
     * A slot that holds another item by now keeps it.
     */
    private async takeDrawn(row: PmdRunState): Promise<CollapseLosses | undefined> {
        const drawn = (row.party ?? []).filter(({ taken }) => taken?.heldItem || taken?.fusedWith);
        if (drawn.length === 0) return undefined;
        const hands: HandLost[] = [];
        const fusions: FusionLost[] = [];
        for (const { rosterId, taken } of drawn) {
            if (taken?.heldItem) {
                const holder = await this.loseHeldItem(rosterId, taken.heldItem);
                if (holder) hands.push({ itemId: taken.heldItem, name: pokemonName(holder), rosterId: holder.id });
            }
            if (taken?.fusedWith) {
                const ended = await this.loseFusion(rosterId, taken.fusedWith);
                if (ended) fusions.push(ended);
            }
        }
        const { pmdRunState } = await this.db.collections();
        const doc = await pmdRunState.findOne(row.id).exec();
        await doc?.incrementalModify(current => (current.runSeed === row.runSeed && current.party
            ? { ...current, party: current.party.map(member => (member.taken ? { ...member, taken: {} } : member)) }
            : current));
        return { hands, fusions };
    }

    /** Empty a slot that still holds `itemId`, and announce it: the form the item gave is how it looks in town. */
    private async loseHeldItem(id: string, itemId: string): Promise<PmdRosterEntry | null> {
        return this.rosterIdentity.use(async () => {
            const { pmdRoster } = await this.db.collections();
            const doc = await pmdRoster.findOne(this.rosterIdentity.currentId(id)).exec();
            const before = doc?.toJSON() as PmdRosterEntry | undefined;
            if (!doc || before?.heldItem !== itemId) return null;
            const written = await doc.incrementalModify(current =>
                current.heldItem === itemId ? { ...current, heldItem: null, heldItemSticky: false } : current);
            const after = written.toJSON() as PmdRosterEntry;
            this.rosterIdentity.publish({ before, after });
            return after;
        });
    }

    /** Separate `id` from `partnerId`, when they are still the two. */
    private async loseFusion(id: string, partnerId: string): Promise<FusionLost | null> {
        const roster = await this.getRoster();
        const base = roster.find(entry => entry.id === this.rosterIdentity.currentId(id));
        const note = base?.fusedWith;
        const tool = base && fusionOf(base)?.itemId;
        if (!base || !note || !tool || note.id !== this.rosterIdentity.currentId(partnerId)) return null;
        if (!(await this.setFusedWith(base.id, null))) return null;
        const partner = roster.find(entry => entry.id === note.id);
        return { itemId: tool, name: pokemonName(base), partner: partner ? pokemonName(partner) : note.species };
    }

    /**
     * Did this member go down with a team that waits for a rescue? What it
     * holds is then at stake with the team's bag (`collapse-hands.ts`), and
     * stays where it is.
     */
    async waitsForRescue(id: string): Promise<boolean> {
        return (await this.db.listRunStates()).some(run => run.status === 'awaiting-rescue' && teamThatFell(run).includes(id));
    }

    /**
     * What a run played to its end pays and costs, from its settling row
     * (`settleRunBag`): its Poké, the rank points of a theft, and on a
     * collapse the purse's share (doc 03 §4). ONE profile commit holds all of
     * it and the receipt (`parkedRunMoneyFlag`), which goes with the row's
     * other marks. An SOS wallet still in the row is `creditParkedRunMoney`'s.
     */
    private payFinishedRun(row: PmdRunState, collapsed: boolean): Promise<RunCost> {
        const receipt = parkedRunMoneyFlag(row);
        const earned = Math.max(0, row.money ?? 0);
        return this.mutateProfile(current => {
            const moneyLost = collapsed ? Math.floor(current.money * BALANCE.collapseMoneyLossPct) : 0;
            const { rpLost, patch } = rankPointsDocked(current, shopTheftRpPenalty(row.shopTheftValue ?? 0));
            if (current.storyFlags[receipt] === true || (earned === 0 && moneyLost === 0 && rpLost === 0)) {
                return { patch: {}, result: { moneyLost: 0, rpLost: 0 } };
            }
            return {
                patch: {
                    ...patch,
                    money: current.money - moneyLost + earned,
                    storyFlags: { ...current.storyFlags, ...patch.storyFlags, [receipt]: true },
                },
                result: { moneyLost, rpLost },
            };
        });
    }

    /**
     * Every copy of a parked row's bag, each once; the caller holds the save
     * queue. And what the Pit's copies held of their own (`ownHandItems`),
     * which goes to storage whichever way the bag goes, as a released
     * member's item does: past its limit it waits in the locked bin.
     */
    private async bringBagHome(state: ParkedBag, asked: BagWayHome): Promise<ReturnedLoot> {
        const split: ReturnedLoot = { toBag: [], toStorage: [], owed: [] };
        const { storyFlags } = await this.getProfile();
        const begun = bagWayHome(storyFlags, state);
        // How it is owed was settled when it set out; where it goes is the latest answer
        const round = begun ? begun.round : asked.round;
        const goods = new Map<string, { loose: number; stuck: number }>();
        for (const { itemKey, count, sticky } of state.inventory) {
            if (count <= 0) continue;
            const sum = goods.get(itemKey) ?? { loose: 0, stuck: 0 };
            // A run ended from town frees its stuck copies; a played one says itself what is stuck
            if (sticky && round !== null) sum.stuck += count;
            else sum.loose += count;
            goods.set(itemKey, sum);
        }
        const held = new Map<string, number>();
        for (const itemId of ownHandItems(state)) held.set(itemId, (held.get(itemId) ?? 0) + 1);
        const receipt = parkedRunItemsFlag(state);
        if (storyFlags[receipt] !== true) {
            if (!begun) {
                await this.mutateProfile(current => ({
                    patch: { storyFlags: withBagHomeward(current.storyFlags, state, asked) }, result: null,
                }));
            }
            for (const [itemId, { loose, stuck }] of goods) {
                if (stuck > 0) await this.creditItemOnce('bag', itemId, stuck, stuck, `${receipt}:stuck`, () => true);
                // Read for each item: `landed` counts copies an earlier, stopped pass placed
                const space = await readGrantSpace(this);
                const landed = loose > 0
                    ? await this.returnItemOwned(space, { itemId, qty: loose, receipt, to: asked.to }, bagOwedId(state, round, itemId), () => true)
                    : { toBag: 0, toStorage: 0, owed: 0 };
                if (!landed) continue;
                if (landed.toBag + stuck > 0) split.toBag.push({ itemId, qty: landed.toBag + stuck });
                if (landed.toStorage > 0) split.toStorage.push({ itemId, qty: landed.toStorage });
                if (landed.owed > 0) split.owed.push({ itemId, qty: landed.owed });
            }
            for (const [itemId, qty] of held) {
                const landed = await this.returnItemOwned(
                    await readGrantSpace(this), { itemId, qty, receipt: `${receipt}:held`, to: 'storage' }, bagOwedId(state, round, `held:${itemId}`), () => true);
                const stored = split.toStorage.find(row => row.itemId === itemId);
                if (stored) stored.qty += landed?.toStorage ?? 0;
                else if (landed) split.toStorage.push({ itemId, qty: landed.toStorage });
            }
            await this.runIsHome(state, round, flags => withBagHome(flags, state));
        }
        await this.dropItemReceipts([...goods.keys()], receipt);
        await this.dropItemReceipts([...goods.keys()], `${receipt}:stuck`);
        await this.dropItemReceipts([...held.keys()], `${receipt}:held`);
        return split;
    }

    /**
     * All of a run's bag is home, or owed under `round`: the one profile write
     * that says so, with the run on the save's list of runs that are over
     * (`runs-over.ts`). The device then notes what only it knows of that end.
     */
    private async runIsHome(
        run: ParkedBag,
        round: number | null,
        home?: (flags: PmdProfile['storyFlags']) => PmdProfile['storyFlags'],
    ): Promise<void> {
        const parked = await this.db.listRunStates();
        const name = await this.mutateProfile(({ storyFlags, settings }) => ({
            patch: { ...(home ? { storyFlags: home(storyFlags) } : {}), ...settingsPatch(settings, withRunOver(settings, run, parked)) },
            result: runNameIn(settings, run),
        }));
        if (name !== null) noteEndedHere({ name, owed: bagOwedId(run, round, ''), at: new Date().toISOString() });
    }

    /** Runs an older build parked here have no name (`namesRunsHere`). Before this page parks one of its own, or brings one in. */
    async nameRunsFromNow(): Promise<void> {
        await namesRunsHere(async () => this.noteRunsNameless(await this.db.listRunStates()));
    }

    /**
     * These runs have no name on this device from now on (`runs-over.ts`), so
     * nothing a cloud save says of one by name touches its bag.
     */
    async noteRunsNameless(runs: readonly Pick<PmdRunState, 'dungeonId' | 'runSeed' | 'coatSalt'>[]): Promise<void> {
        const parked = await this.db.listRunStates();
        await this.mutateProfile(
            ({ settings }) => ({ patch: settingsPatch(settings, withRunsNameless(settings, runs, parked)), result: null }),
            { housekeeping: true },
        );
    }

    /**
     * Which run of this save on `runSeed` is being entered (`run-loot-round.ts`),
     * for the receipts of the loot it will owe.
     *
     * `savedAt` is null for a fresh entry: a run after every one the save has
     * a receipt of. A resume passes its parked row's `updatedAt` and gets the
     * round its entry settled. Without one remembered (parked by a build from
     * before rounds, or its flags replaced by a restore), a row owed before
     * that save is an earlier run's, and one owed since is this run's own,
     * from a return the page died in.
     */
    async runLootRound(run: { activityId: string; runSeed: number; savedAt: string | null }): Promise<number> {
        const { activityId, runSeed, savedAt } = run;
        if (savedAt !== null) {
            const remembered = rememberedLootRound((await this.getProfile()).storyFlags, activityId, runSeed);
            if (remembered !== null) return remembered;
        }
        const owed = (await this.grants.all()).filter(row => lootRoundOf(row.id, runSeed) !== null);
        const earlier = owed.filter(row => savedAt === null || row.createdAt < savedAt).map(row => row.id);
        if (savedAt === null) {
            // A return that stopped before it owed anything left its receipts on the item rows
            const { pmdBag, pmdStorage } = await this.db.collections();
            const rows = [...(await pmdBag.find().exec()), ...(await pmdStorage.find().exec())];
            earlier.push(...rows.flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})));
        }
        const round = 1 + Math.max(0, ...earlier.map(id => lootRoundOf(id, runSeed) ?? 0));
        const flag = owed.length > 0 || round > 1 ? runLootFlag(activityId, runSeed, round) : null;
        await this.mutateProfile(current => {
            const stale = Object.keys(current.storyFlags).filter(key => key.startsWith(runLootFlagPrefix(activityId)) && key !== flag);
            if (stale.length === 0 && (flag === null || current.storyFlags[flag] === true)) return { patch: {}, result: null };
            const storyFlags = { ...current.storyFlags, ...(flag === null ? {} : { [flag]: true }) };
            for (const key of stale) delete storyFlags[key];
            return { patch: { storyFlags }, result: null };
        });
        return round;
    }

    /**
     * The first half of a Pit restock (doc 104 §6): what it takes leaves the
     * player's own storage, and what it brings is announced there, each item's
     * receipt in the write that does it. The parked row decides both
     * (`save/pit-restock.ts`); the caller writes that row next and then asks
     * `settlePitRestock`, whatever happened.
     *
     * All of `moves` or none: false, with nothing written, when storage holds
     * too little or has no room (town's rules: locked copies stay, the Egg is
     * never an item here), when this restock is used or already under way, or
     * when the save was replaced.
     */
    async openPitRestock(ref: PitRestockRef, moves: RestockMoves): Promise<boolean> {
        const name = pitRestockReceipt(ref);
        const opened = await this.storageMutation(async () => {
            // What an earlier try left half done is settled first
            await this.settlePitRestocksOwned();
            const { pmdStorage, pmdRunState } = await this.db.collections();
            if (this.liveRestocks.has(name)) return false;
            if (runHoldsRestock(await pmdRunState.find().exec(), ref)) return false;
            const [rows, caps] = await Promise.all([this.getStorage(), this.getStorageCaps()]);
            const holds = ({ itemId, qty }: RestockItem) => (rows.find(row => row.itemId === itemId)?.qty ?? 0) >= qty;
            if (!moves.take.every(holds) || [...moves.take, ...moves.store].some(({ itemId, qty }) => isEggItem(itemId) || qty < 1)) return false;
            if (storageOverfilled(rows, caps, moves).length > 0) return false;
            this.liveRestocks.add(name);
            // No total on a receipt: a hold is always counted, never "all of it"
            for (const { itemId, qty } of moves.take) {
                await (await pmdStorage.findOne(itemId).exec())!.incrementalModify(current => ({
                    ...current,
                    qty: current.qty - qty,
                    tutorialSkipReceipts: withCopiesReceived(current.tutorialSkipReceipts, name, qty, Infinity),
                }));
            }
            const incoming = pitRestockIncoming(ref);
            for (const { itemId, qty } of moves.store) {
                const doc = await pmdStorage.findOne(itemId).exec();
                if (!doc) {
                    await pmdStorage.insert({ itemId, qty: 0, tutorialSkipReceipts: withCopiesReceived({}, incoming, qty, Infinity) });
                    continue;
                }
                await doc.incrementalModify(current => ({
                    ...current,
                    tutorialSkipReceipts: withCopiesReceived(current.tutorialSkipReceipts, incoming, qty, Infinity),
                }));
            }
            return true;
        });
        return opened ?? false;
    }

    /**
     * End a restock `openPitRestock` began. `'joined'`: the parked run names it,
     * so it happened, both ways. `'returned'`: it does not, and storage is as it
     * was. Null when the save was replaced under it.
     */
    async settlePitRestock(ref: PitRestockRef): Promise<'joined' | 'returned' | null> {
        this.liveRestocks.delete(pitRestockReceipt(ref));
        return this.storageMutation(async () => {
            const { pmdRunState } = await this.db.collections();
            const joined = runHoldsRestock(await pmdRunState.find().exec(), ref);
            await this.settlePitRestocksOwned();
            return joined ? ('joined' as const) : ('returned' as const);
        });
    }

    /** Restocks this page is in the middle of: a sweep must not settle them. */
    private readonly liveRestocks = new Set<string>();

    /**
     * Settle every restock a closed tab left half done; the caller holds the
     * save queue. Runs with the storage rebalance (so on the way into town)
     * and before a new restock. The copies and their receipt go in one write,
     * so a sweep that stops goes on from there.
     */
    private async settlePitRestocksOwned(): Promise<void> {
        const { pmdStorage, pmdRunState } = await this.db.collections();
        const ended = (book: Record<string, boolean> | undefined) =>
            pitRestockHolds(book).filter(hold => !this.liveRestocks.has(pitRestockReceipt(hold)));
        const docs = (await pmdStorage.find().exec()).filter(doc => ended(doc.tutorialSkipReceipts).length > 0);
        if (docs.length === 0) return;
        const runs = await pmdRunState.find().exec();
        for (const doc of docs) {
            await doc.incrementalModify(current => {
                const holds = ended(current.tutorialSkipReceipts);
                return settleHolds(current, holds, runs);
            });
        }
    }

    /** Take a settled receipt off the item rows that carry it; the caller holds the save queue. */
    private async dropItemReceipts(itemIds: readonly string[], receipt: string): Promise<void> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        for (const collection of [pmdBag, pmdStorage]) {
            for (const itemId of itemIds) {
                const doc = await collection.findOne(itemId).exec();
                if (!hasReceipt(doc?.tutorialSkipReceipts, receipt)) continue;
                await doc?.incrementalModify(current =>
                    ({ ...current, tutorialSkipReceipts: withoutReceipt(current.tutorialSkipReceipts, receipt) }));
            }
        }
    }

    /** Is every copy of this return (`returnLootSplit`) home, with only its receipts left to drop? */
    private async returnIsClosed(itemIds: readonly string[], receipt: string): Promise<boolean> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        for (const collection of [pmdBag, pmdStorage]) {
            for (const itemId of itemIds) {
                if ((await collection.findOne(itemId).exec())?.tutorialSkipReceipts?.[`${receipt}:closed`]) return true;
            }
        }
        return false;
    }

    /**
     * Drop a finished return's receipts. They go one row at a time, so one row
     * says "closed" first and is cleared last: a stop half way through is never
     * read as a return with those items still to come.
     */
    private async closeReturn(itemIds: readonly string[], receipt: string): Promise<void> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        const closed = `${receipt}:closed`;
        const mine = (book: Record<string, boolean> | undefined): boolean =>
            !!book?.[closed] || !!book?.[`${receipt}:stuck`] || hasReceipt(book, receipt);
        const rows: { collection: typeof pmdBag | typeof pmdStorage; itemId: string; closed: boolean }[] = [];
        for (const collection of [pmdBag, pmdStorage]) {
            for (const itemId of itemIds) {
                const book = (await collection.findOne(itemId).exec())?.tutorialSkipReceipts;
                if (mine(book)) rows.push({ collection, itemId, closed: !!book?.[closed] });
            }
        }
        const edit = async (row: (typeof rows)[number], change: (book: Record<string, boolean>) => Record<string, boolean>) => {
            const doc = await row.collection.findOne(row.itemId).exec();
            await doc?.incrementalModify(current => ({ ...current, tutorialSkipReceipts: change({ ...current.tutorialSkipReceipts }) }));
        };
        const last = rows.find(row => row.closed) ?? rows.at(-1);
        if (!last) return;
        if (rows.length > 1 && !last.closed) await edit(last, book => ({ ...book, [closed]: true }));
        for (const row of [...rows.filter(other => other !== last), last]) {
            await edit(row, book => {
                delete book[closed];
                delete book[`${receipt}:stuck`];
                return withoutReceipt(book, receipt);
            });
        }
    }

    /** Only opt-in tutorial return callers use visit/session ownership.
     * Ordinary transfers keep their existing admitted-transfer policy. */
    private captureReturnOwnership(isActive: () => boolean): { generation: number; active: () => boolean } {
        const generation = this.db.saveGeneration, account = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        return { generation, active: () => isActive() && this.db.saveGeneration === generation &&
            this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn };
    }

    private async returnLootIfOwned(inventory: BagRowInput[], runKey: string, isActive: () => boolean) {
        const owner = this.captureReturnOwnership(isActive);
        const split = { toBag: [] as { itemId: string; qty: number }[],
            toStorage: [] as { itemId: string; qty: number }[], owed: [] as { itemId: string; qty: number }[] };
        // One replacement barrier. Public bag/storage helpers also queue on
        // it, so never nest them here. This is ownership, not a crash journal.
        return (await this.db.withSaveMutation(owner.generation, owner.active, async owned => {
            for (const row of inventory) {
                if (!owned()) break;
                if (row.qty <= 0) continue;
                const stuck = Math.max(0, Math.min(row.stickyQty ?? 0, row.qty));
                if (stuck > 0) {
                    if (!(await this.creditOwnedReturnItem('bag', row.itemId, stuck, stuck, owned))) break;
                    split.toBag.push({ itemId: row.itemId, qty: stuck });
                }
                if (!owned()) break;
                const entry = { itemId: row.itemId, qty: row.qty - stuck };
                if (entry.qty <= 0) continue;
                const [bag, cap] = await Promise.all([this.getBag(), this.getBagCap()]);
                if (!owned()) break;
                if (rowsFit(bag, entry.itemId, entry.qty, cap)) {
                    if (!(await this.creditOwnedReturnItem('bag', entry.itemId, entry.qty, 0, owned))) break;
                    split.toBag.push(entry);
                    continue;
                }
                if (isEggItem(entry.itemId)) {
                    await this.keepEggInStorage();
                    if (!owned()) break;
                    split.toStorage.push(entry);
                    continue;
                }
                const room = await this.storageRoom(entry.itemId);
                if (!owned()) break;
                if (entry.qty <= room) {
                    if (!(await this.creditOwnedReturnItem('storage', entry.itemId, entry.qty, 0, owned))) break;
                    split.toStorage.push(entry);
                } else {
                    await this.grants.enqueueOwned({ id: `loot:${runKey}:${entry.itemId}`,
                        itemId: entry.itemId, qty: entry.qty, source: 'loot' }, owned);
                    if (!owned()) break;
                    split.owed.push(entry);
                }
            }
            return split;
        })) ?? split;
    }

    /** A sticky return is ONE quantity+stickiness row mutation, so retirement
     * cannot land a clean quantity and skip its later sticky marking. */
    private async creditOwnedReturnItem(destination: 'bag' | 'storage', itemId: string,
        qty: number, stickyQty: number, owned: () => boolean): Promise<boolean> {
        const collections = await this.db.collections();
        if (!owned()) return false;
        const collection = destination === 'bag' ? collections.pmdBag : collections.pmdStorage;
        const doc = await collection.findOne(itemId).exec();
        if (!owned()) return false;
        if (!doc) {
            await collection.insert({ itemId, qty, ...(stickyQty ? { stickyQty } : {}) });
            return true;
        }
        let applied = false;
        await doc.incrementalModify(current => {
            applied = owned();
            if (!applied) return current;
            return { ...current, qty: current.qty + qty,
                ...(stickyQty ? { stickyQty: Math.min((current.stickyQty ?? 0) + stickyQty, current.qty + qty) } : {}) };
        });
        return applied;
    }

    /**
     * Remove items from storage WITHOUT routing through the bag (2026-07-21):
     * used when an item is given away directly (SOS thank-you reward).
     */
    async consumeFromStorage(itemId: string, qty = 1): Promise<boolean> {
        return (await this.storageMutation(() => this.consumeFromStorageOwned(itemId, qty))) ?? false;
    }

    private async consumeFromStorageOwned(itemId: string, qty: number): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || existing.qty < qty) return false;
        if (existing.qty === qty && (existing.lockedQty ?? 0) === 0 && !Object.keys(existing.collapseReceipts ?? {}).length && !Object.keys(existing.tutorialSkipReceipts ?? {}).length) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ qty: existing.qty - qty });
        }
        return true;
    }

    /**
     * Spend several items at once, across the bag and storage — a craft's
     * inputs (doc 53 §3.4). ONE write on its own queue, so two spends can
     * never both pass their checks against the same copies.
     *
     * All-or-nothing. Every step is checked against a fresh read before
     * anything moves, and the whole spend is refused (false, no write, no
     * `record`) when any of them no longer fits: an input traded or sold
     * since the caller planned. Steps are counted the way the craft resolver
     * counts "have": a bag step takes loose copies only (stuck ones "can't be
     * used", doc 30 §1.4), a `storage` step free copies, a `storageLocked`
     * step the withdraw-only ones.
     *
     * `record` is the durable note of what the spend buys, and it is written
     * AFTER the check and BEFORE the first removal: the owed-grant row for a
     * crafted item, the wardrobe piece for a crafted accessory. RxDB has no
     * transaction across the bag, storage and that note, so the order picks
     * which way a tab dying mid-spend errs, and this order means it can never
     * have taken the inputs without the output being owed. A `record` that
     * answers false (the output is not owed after all — say a racing craft
     * already owned the accessory) refuses the spend with nothing removed; one
     * that throws spends nothing either, and the rejection reaches the caller.
     *
     * Storage deposits, withdrawals and collapse credits share the save's
     * mutation queue, so no stale storage quantity can overwrite a receipt's
     * credited goods. Bag writes join the same barrier; owned helpers never nest the queue.
     */
    spendItems(steps: readonly ItemSpendStep[], opts: { record?: () => Promise<boolean> } = {}): Promise<boolean> {
        return this.storageMutation(() => this.writeItemSpend(steps, opts.record)).then(result => result ?? false);
    }

    private async writeItemSpend(
        steps: readonly ItemSpendStep[],
        record: (() => Promise<boolean>) | undefined,
    ): Promise<boolean> {
        // One entry per row and side, so each document takes one write.
        const totals = new Map<string, { bag: number; storage: number; storageLocked: number }>();
        for (const step of steps) {
            if (!Number.isInteger(step.qty) || step.qty <= 0) return false;
            const total = totals.get(step.itemId) ?? { bag: 0, storage: 0, storageLocked: 0 };
            total[step.from] += step.qty;
            totals.set(step.itemId, total);
        }

        const collections = await this.db.collections();
        const rows = await Promise.all(
            [...totals].map(async ([itemId, take]) => ({
                take,
                bag: take.bag > 0 ? await collections.pmdBag.findOne(itemId).exec() : null,
                storage:
                    take.storage + take.storageLocked > 0
                        ? await collections.pmdStorage.findOne(itemId).exec()
                        : null,
            })),
        );
        const fits = rows.every(({ take, bag, storage }) => {
            const loose = bag ? bag.qty - (bag.stickyQty ?? 0) : 0;
            return (
                loose >= take.bag &&
                (storage?.qty ?? 0) >= take.storage &&
                (storage?.lockedQty ?? 0) >= take.storageLocked
            );
        });
        if (!fits) return false;

        if (record && !(await record())) return false;

        for (const { take, bag, storage } of rows) {
            if (bag) {
                const remaining = bag.qty - take.bag;
                if (remaining === 0 && !Object.keys(bag.tutorialSkipReceipts ?? {}).length) await bag.remove();
                else await bag.incrementalPatch({ qty: remaining, stickyQty: Math.min(bag.stickyQty ?? 0, remaining) });
            }
            if (storage) {
                const qty = storage.qty - take.storage;
                const lockedQty = (storage.lockedQty ?? 0) - take.storageLocked;
                if (qty === 0 && lockedQty === 0 && !Object.keys(storage.collapseReceipts ?? {}).length && !Object.keys(storage.tutorialSkipReceipts ?? {}).length) await storage.remove();
                else await storage.incrementalPatch({ qty, lockedQty });
            }
        }
        return true;
    }

    /** Claim a locked over-cap delivery into the bag (bag cap enforced). */
    async withdrawLockedFromStorage(itemId: string, qty = 1): Promise<boolean> {
        return (await this.storageMutation(() => this.withdrawLockedFromStorageOwned(itemId, qty))) ?? false;
    }

    private async withdrawLockedFromStorageOwned(itemId: string, qty: number): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || (existing.lockedQty ?? 0) < qty) return false;
        if (!(await this.addToBagOwned(itemId, qty, { enforceCap: true }))) return false;
        const remainingLocked = (existing.lockedQty ?? 0) - qty;
        if (existing.qty <= 0 && remainingLocked <= 0 && !Object.keys(existing.collapseReceipts ?? {}).length && !Object.keys(existing.tutorialSkipReceipts ?? {}).length) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ lockedQty: remainingLocked });
        }
        return true;
    }

    /** Move items storage → bag; false when missing or the bag is full. */
    async withdrawFromStorage(itemId: string, qty = 1): Promise<boolean> {
        return (await this.storageMutation(() => this.withdrawFromStorageOwned(itemId, qty))) ?? false;
    }

    private async withdrawFromStorageOwned(itemId: string, qty: number): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || existing.qty < qty) return false;
        if (!(await this.addToBagOwned(itemId, qty, { enforceCap: true }))) return false;
        if (existing.qty === qty && !(existing.lockedQty ?? 0) && !Object.keys(existing.collapseReceipts ?? {}).length && !Object.keys(existing.tutorialSkipReceipts ?? {}).length) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ qty: existing.qty - qty });
        }
        return true;
    }

    /**
     * "Refill quick slots" at Kangaskhan's counter (owner 2026-12-27): every
     * quick slot's item topped up from storage to one stack in the bag, in one
     * turn of the save queue. `planBagRefill` decides on a fresh read, so
     * a second press finds nothing left to do. A row's free copies go before
     * its waiting ones. Null when the save was replaced under it.
     *
     * Storage and bag are two writes, so both carry one receipt, as in
     * `moveBagExtrasToStorage`. Storage's is written with the copies it gives
     * up, the bag's with the copies it gets, and `settleRefillsOwned` ends the
     * move. A tab that closes in between leaves the marks it needs to do that
     * on the next visit: no copy is lost, and none is added twice.
     */
    async refillQuickSlots(): Promise<BagRefill | null> {
        return this.storageMutation(() =>
            this.refillBagOwned(profile => parseQuickSlots(profile.settings?.[QUICK_SLOTS_SETTING])));
    }

    /** "Refill starred items" (owner 2026-12-29): the same move for every starred item, in the order they were starred. */
    async refillFavorites(): Promise<BagRefill | null> {
        return this.storageMutation(() => this.refillBagOwned(favoriteItemsOf));
    }

    private async refillBagOwned(wanted: (profile: PmdProfile) => Iterable<string | null>): Promise<BagRefill> {
        await this.settleRefillsOwned();
        const [profile, bag, stored, cap] = await Promise.all([
            this.getProfile(),
            this.getBag(),
            this.getStorage(),
            this.getBagCap(),
        ]);
        const plan = planBagRefill(wanted(profile), bag, stored, cap);
        if (plan.filled.length === 0) return plan;
        const { pmdStorage } = await this.db.collections();
        const receipt = refillReceipt(mintId());
        await this.allWritten(plan.filled.map(async ({ itemId, qty }) => {
            const doc = await pmdStorage.findOne(itemId).exec();
            await doc!.incrementalModify(current => {
                const waiting = Math.max(0, qty - current.qty);
                return {
                    ...current,
                    qty: current.qty - (qty - waiting),
                    ...(waiting > 0 ? { lockedQty: (current.lockedQty ?? 0) - waiting } : {}),
                    tutorialSkipReceipts: withCopiesReceived(current.tutorialSkipReceipts, receipt, qty, Infinity),
                };
            });
        }));
        await this.allWritten(plan.filled.map(({ itemId, qty }) =>
            this.creditPart('bag', itemId, qty, 0, receipt, Infinity, () => true)));
        await this.settleRefillsOwned();
        return plan;
    }

    /**
     * End every refill that still has a mark; the caller holds the save queue.
     * Copies the bag has a receipt for are the bag's. The others go back to
     * storage, in the write that takes storage's mark off. The bag's marks come
     * off last: until storage's are gone they say where the copies are.
     */
    private async settleRefillsOwned(): Promise<void> {
        const { pmdBag, pmdStorage } = await this.db.collections();
        const marked = (await pmdStorage.find().exec()).filter(doc => refillMoves(doc.tutorialSkipReceipts).length > 0);
        const back = await this.refillsNotLanded(marked);
        const unmarked = (book: Record<string, boolean> | undefined) =>
            refillMoves(book).reduce((left, { receipt }) => withoutReceipt(left, receipt), { ...book });
        await this.allWritten(marked.map(doc => doc.incrementalModify(current => ({
            ...current,
            qty: current.qty + (back.get(current.itemId) ?? 0),
            tutorialSkipReceipts: unmarked(current.tutorialSkipReceipts),
        }))));
        const landed = (await pmdBag.find().exec()).filter(doc => refillMoves(doc.tutorialSkipReceipts).length > 0);
        await this.allWritten(landed.map(doc => doc.incrementalModify(current =>
            ({ ...current, tutorialSkipReceipts: unmarked(current.tutorialSkipReceipts) }))));
    }

    /** Copies of each item a refill took out of these storage rows that the bag never got. */
    private async refillsNotLanded(
        stored: readonly { itemId: string; tutorialSkipReceipts?: Record<string, boolean> }[],
    ): Promise<Map<string, number>> {
        const { pmdBag } = await this.db.collections();
        const away = new Map<string, number>();
        for (const { itemId, tutorialSkipReceipts } of stored) {
            for (const { receipt, copies } of refillMoves(tutorialSkipReceipts)) {
                const held = await pmdBag.findOne(itemId).exec();
                if (!hasReceipt(held?.tutorialSkipReceipts, receipt)) away.set(itemId, (away.get(itemId) ?? 0) + copies);
            }
        }
        return away;
    }

    // ─── missions (doc 05) ───

    /**
     * Every mission read and write runs on this chain (2026-09-23). The
     * dungeon's completion writes are issued from event handlers that cannot
     * wait for them, and a claim at the board used to be able to overtake one
     * — a `completed` landing after `claimed` re-opened the job for a second
     * payout. Queued, a claim is ordered after every write issued before it,
     * and `setMissionStatus`'s state machine refuses the rest.
     */
    private missionWrites: Promise<unknown> = Promise.resolve();
    /** Cleared by `importBlob`: a restored snapshot gets normalised again. */
    private missionsNormalised = false;

    private queueMissionWrite<T>(run: () => Promise<T>): Promise<T> {
        if (!this.missionsNormalised) {
            this.missionsNormalised = true;
            this.missionWrites = this.missionWrites
                .then(() => this.normaliseMissions())
                .catch(() => undefined);
        }
        const queued = this.missionWrites.then(run, run);
        this.missionWrites = queued.then(
            () => undefined,
            () => undefined,
        );
        return queued;
    }

    /** The unqueued read. Callers must already hold the mission queue. */
    private async readMissions(): Promise<PmdMissionDoc[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdMissions.find().exec();
        return docs.map(d => d.toJSON() as PmdMissionDoc);
    }

    /**
     * The load-time repair (`normaliseMissionDocs`, and the unfinishable
     * escorts `unfinishableEscortJobs` names), once per session and again
     * after a snapshot restore. Logs what it healed and dropped, once.
     */
    private async normaliseMissions(): Promise<void> {
        const stored = await this.readMissions();
        const dropped = unfinishableEscortJobs(stored);
        const droppedIds = new Set(dropped.map(doc => doc.id));
        const heals = normaliseMissionDocs(stored.filter(doc => !droppedIds.has(doc.id)));
        await this.sweepMissionClaimReceipts(stored.filter(doc => !droppedIds.has(doc.id)));
        if (heals.length === 0 && dropped.length === 0) return;
        const collections = await this.db.collections();
        if (dropped.length > 0) {
            // Owner ruling 2026-12-04: an escort to floor 1 cannot be
            // finished and should never have been posted. It paid nothing,
            // so it goes with no refund.
            for (const id of droppedIds) {
                const doc = await collections.pmdMissions.findOne(id).exec();
                if (doc) await doc.remove();
            }
            console.warn(
                '[missions] dropped unfinishable escort jobs on load',
                dropped.map(doc => doc.id),
            );
        }
        if (heals.length === 0) return;
        for (const heal of heals) {
            const doc = await collections.pmdMissions.findOne(heal.id).exec();
            if (doc) await doc.incrementalPatch({ status: heal.to });
        }
        console.warn('[missions] healed inconsistent mission docs on load', heals);
    }

    /**
     * The turn-in receipts a tab left behind by dying between the status flip
     * and their clear (doc 82 §6, `staleMissionClaimReceipts`), cleared in
     * one profile write. Reads the profile without creating it: a save with
     * no profile has no receipts, and this pass must not write one into it.
     */
    private async sweepMissionClaimReceipts(docs: readonly PmdMissionDoc[]): Promise<void> {
        const collections = await this.db.collections();
        const profile = (await collections.pmdProfile.findOne(PROFILE_ID).exec())?.toJSON() as PmdProfile | undefined;
        if (!profile || staleMissionClaimReceipts(profile.storyFlags ?? {}, docs).length === 0) return;
        const cleared = await this.mutateProfile(current => {
            const stale = new Set(staleMissionClaimReceipts(current.storyFlags, docs));
            if (stale.size === 0) return { patch: {}, result: [] as string[] };
            return {
                patch: { storyFlags: Object.fromEntries(Object.entries(current.storyFlags).filter(([flag]) => !stale.has(flag))) },
                result: [...stale],
            };
        });
        if (cleared.length > 0) console.warn('[missions] cleared turn-in receipts of claimed or missing jobs on load', cleared);
    }

    /** Queued behind every mission write issued before it. */
    getMissions(): Promise<PmdMissionDoc[]> {
        return this.queueMissionWrite(async () => {
            await this.pruneClaimedHistory();
            return this.readMissions();
        });
    }

    /**
     * Accept a mission from the board; cap `BOARD.maxAcceptedMissions` active
     * (doc 05 §1), and of those `BOARD.maxAcceptedRescues` player rescues
     * (`rescues-full`, which only a player rescue can get). A finished
     * player rescue counts toward neither (`holdsJobPlace`).
     */
    async acceptMission(mission: Mission): Promise<MissionAcceptance> {
        // A run parked in the job's OWN dungeon was saved before the job
        // existed: resuming it could complete the job against old floors.
        // Finish or abandon that run first. A run parked anywhere else has
        // nothing to do with it (`parkedRunBlocksJob`). Applies to EVERY
        // board (daily/story/rescue all accept through here).
        if (parkedRunBlocksJob(await this.db.listRunStates(), mission.dungeonId)) return 'expedition';
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const missions = await this.readMissions();
            if (missions.some(m => m.id === mission.id)) return 'duplicate';
            const active = missions.filter(holdsJobPlace);
            if (active.length >= BOARD.maxAcceptedMissions) return 'full';
            if (isPlayerRescueMissionId(mission.id) && countActiveRescues(active) >= BOARD.maxAcceptedRescues) {
                return 'rescues-full';
            }
            await collections.pmdMissions.insert({
                id: mission.id,
                boardDate: mission.id.startsWith('daily-') ? mission.id.slice(6, 16) : '',
                missionJson: mission as unknown as Record<string, unknown>,
                status: 'accepted',
                progress: {},
                acceptedAt: new Date().toISOString(),
            });
            return 'accepted';
        });
    }

    /**
     * Replace the carried terms of an ACCEPTED mission with `mission` (same
     * id), keeping its status, progress and acceptance time. The dungeon
     * entry uses it when another rescuer took a shared rescue's reward item
     * meanwhile: the job now pays rescue points only, and the Accepted tab
     * says so. Nothing happens to a missing doc or to one already completed
     * or claimed: those terms are what was earned. Resolves true when it wrote.
     */
    refreshAcceptedMission(mission: Mission): Promise<boolean> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(mission.id).exec();
            if (!doc || doc.status !== 'accepted') return false;
            await doc.incrementalPatch({ missionJson: mission as unknown as Record<string, unknown> });
            return true;
        });
    }

    abandonMission(id: string): Promise<void> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(id).exec();
            if (doc && doc.status !== 'claimed') await doc.remove();
        });
    }

    /**
     * Take every daily board job whose turn-in window has closed by game day
     * `today` off the list (`board-claim-window.ts`: the posting's day and the
     * day after, api-time's window). Resolves the docs removed, so the caller
     * can tell the player; a claimed job is history and stays.
     */
    expireBoardMissions(today: string): Promise<PmdMissionDoc[]> {
        return this.queueMissionWrite(async () => {
            const expired = expiredBoardJobs(await this.readMissions(), today);
            if (expired.length === 0) return [];
            const collections = await this.db.collections();
            for (const job of expired) {
                const doc = await collections.pmdMissions.findOne(job.id).exec();
                if (doc && doc.status !== 'claimed') await doc.remove();
            }
            return expired;
        });
    }

    /**
     * Keep claimed history from filling the save (`claimed-history.ts`):
     * drop the claimed daily board jobs older than a week
     * (`staleClaimedBoardJobs`) and the claimed board rescues accepted more
     * than a week ago (`staleClaimedRescueJobs`), then, if the ledger is
     * still over `SAVE_LIMITS.missionsMax`, the oldest claimed docs until it
     * fits (`claimedHistoryOverflow`), so the cloud can never refuse the save
     * as too large on the ledger's account (PMD-ONLINE-CV). Story quests and
     * anything not yet claimed are never touched. Every push reads the ledger
     * through `getMissions`, so this runs before each one. The clock is the
     * device's: a week of margin makes a day's drift irrelevant. The caller
     * holds the mission queue.
     */
    private async pruneClaimedHistory(): Promise<void> {
        const docs = await this.readMissions();
        const now = new Date();
        const stale = [
            ...staleClaimedBoardJobs(docs, gameDayKey(now)),
            ...staleClaimedRescueJobs(docs, now.getTime()),
        ];
        const staleIds = new Set(stale.map(doc => doc.id));
        const overflow = claimedHistoryOverflow(docs.filter(doc => !staleIds.has(doc.id)));
        if (stale.length === 0 && overflow.length === 0) return;
        const collections = await this.db.collections();
        for (const job of [...stale, ...overflow]) {
            const doc = await collections.pmdMissions.findOne(job.id).exec();
            if (doc && doc.status === 'claimed') await doc.remove();
        }
        if (overflow.length > 0) {
            console.warn(
                '[missions] the ledger was over the save cap after pruning; dropped the oldest claimed docs',
                overflow.map(doc => doc.id),
            );
        }
    }

    updateMissionProgress(id: string, patch: Record<string, boolean>): Promise<void> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(id).exec();
            if (!doc || doc.status === 'claimed') return;
            await doc.incrementalPatch({ progress: { ...doc.progress, ...patch } });
        });
    }

    /**
     * Move a mission along its state machine (`canTransitionMission`):
     * accepted → completed → claimed, nothing backwards, `claimed` terminal.
     * Resolves true when the doc now holds `status` because of THIS call;
     * false for a refusal, a missing doc, or a doc already there — so a claim
     * that gets false must not pay.
     *
     * `claim` is what the turn-in paid (doc 82 §9), written in the SAME
     * patch as the flip to `claimed`, so a doc never reads claimed with a
     * record from another turn-in or a record without the flip. A refused
     * flip writes none. It is ignored for any other status.
     */
    setMissionStatus(id: string, status: PmdMissionStatus, claim?: PmdMissionClaim): Promise<boolean> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(id).exec();
            if (!doc || !this.mayMoveMission(id, doc.status, status)) return false;
            await doc.incrementalPatch(status === 'claimed' && claim ? { status, claim } : { status });
            return true;
        });
    }

    /**
     * An objective finished in the dungeon: the progress flag and the
     * `completed` status in ONE queued write, so the board can never read
     * one without the other. Same refusals as `setMissionStatus`.
     */
    completeMission(id: string, progress: Record<string, boolean>): Promise<boolean> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(id).exec();
            if (!doc || !this.mayMoveMission(id, doc.status, 'completed')) return false;
            await doc.incrementalPatch({
                status: 'completed',
                progress: { ...doc.progress, ...progress },
            });
            return true;
        });
    }

    /**
     * Debug escape hatch (`__pmdTestApi.resetMissions`): drop one mission doc
     * — or every one — whatever its status, `claimed` included, and nothing
     * else in the profile. Resolves the number removed.
     */
    resetMissions(id?: string): Promise<number> {
        return this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const docs = await collections.pmdMissions.find().exec();
            const doomed = docs.filter(doc => id === undefined || doc.id === id);
            await Promise.all(doomed.map(doc => doc.remove()));
            return doomed.length;
        });
    }

    /** The state-machine gate; warns (dev) on a real refusal, not a repeat. */
    private mayMoveMission(id: string, from: PmdMissionStatus, to: PmdMissionStatus): boolean {
        if (from === to) return false;
        if (canTransitionMission(from, to)) return true;
        if (isDevMode()) {
            console.warn(`[missions] refused ${id}: ${from} → ${to}`);
        }
        return false;
    }

    // ─── move ranks (doc 87 §5) ───

    /**
     * The team's move rank points as the profile holds them, read
     * tolerantly (`moveRankPointsOf`): what a run starts from.
     */
    async moveRankPoints(): Promise<Record<string, number>> {
        return moveRankPointsOf((await this.getProfile()).moveRanks);
    }

    /**
     * Fold a run's earned move rank points into the profile (`moveRanks`),
     * each move held to rank 5's threshold. Called where the run banks its
     * experience (a floor advance, a Rest, the run's end), so a failed run
     * keeps what it earned. Inside the profile lock, so two banks in a row
     * add up rather than the second writing over the first. Nothing to bank
     * writes nothing.
     */
    async bankMoveRankPoints(earned: Readonly<Record<string, number>>): Promise<void> {
        if (Object.keys(moveRankPointsOf(earned)).length === 0) return;
        await this.mutateProfile(current => ({
            patch: { moveRanks: addMoveRankPoints(current.moveRanks, earned) },
            result: null,
        }));
    }

    // ─── rank points (doc 04) ───

    /**
     * Award RP and apply crossed-tier money + item rewards (doc 04). Rank-ups
     * only ever happen through here — and this is only called from hub flows.
     * A tier's money and items pay once per save (`rankUpsFor`, owner
     * 2026-12-19); a tier crossed again comes back with `repeat` and its
     * small reward instead.
     */
    async awardRp(amount: number): Promise<{ oldRp: number; newRp: number; crossed: RankUp[] }> {
        // RP and the tier reward are computed from the balances INSIDE the
        // lock: two awards racing (a mission claim and a run payout) would
        // otherwise both start from the same RP and the second would erase
        // the first's points and its reward money together.
        const { oldRp, newRp, crossed, storyAtGrant } = await this.mutateProfile(current => {
            const oldRp = current.rankPoints;
            const newRp = oldRp + Math.max(0, amount);
            const { rankUps, money, paidFlags } = rankUpsFor(oldRp, newRp, current.storyFlags);
            return {
                patch: {
                    rankPoints: newRp,
                    money: current.money + money,
                    ...(Object.keys(paidFlags).length > 0 ? { storyFlags: { ...current.storyFlags, ...paidFlags } } : {}),
                },
                // The story record as it stood INSIDE the lock, carried out so
                // the audit rows below describe the same profile the tiers were
                // crossed against rather than a re-read one.
                result: { oldRp, newRp, crossed: rankUps, storyAtGrant: current.story },
            };
        });
        // No receipt to replay here, so each award's repeat reward is its own grant.
        await this.finishRankAward(crossed, newRp, storyAtGrant, mintId('rp'));
        return { oldRp, newRp, crossed };
    }

    /** Money, RP, tier money and the pay-once receipt land in ONE profile commit.
     * Boolean tier receipts survive export/reload and repair deterministic rank
     * item enqueues if the process stops after that commit. Audit rows remain
     * first-claim-only advisory, like awardRp: retries must not mint new random
     * event IDs for the same unlock. */
    async claimStoryReward(flag: string, money: number, rp: number): Promise<{ claimed: boolean; crossed: RankUp[] }> {
        const award = await this.mutateProfile<ClaimedRankAward>(current => {
            const claimed = current.storyFlags[flag] !== true;
            const oldRp = current.rankPoints;
            const newRp = claimed ? oldRp + Math.max(0, rp) : oldRp;
            const receipt = (tier: number): string => `${flag}:rank:${tier}`;
            if (!claimed) {
                return { patch: {}, result: { claimed, crossed: rankUpReceipts(current.storyFlags, receipt), newRp, storyAtGrant: current.story } };
            }
            const ups = rankUpsFor(oldRp, newRp, current.storyFlags);
            return {
                patch: {
                    money: current.money + Math.max(0, money) + ups.money,
                    rankPoints: newRp,
                    storyFlags: { ...current.storyFlags, [flag]: true, ...ups.paidFlags, ...rankUpReceiptFlags(ups.rankUps, receipt) },
                },
                result: { claimed, crossed: ups.rankUps, newRp, storyAtGrant: current.story },
            };
        });
        await this.finishRankAward(award.crossed, award.newRp, award.storyAtGrant, flag, award.claimed, true);
        return { claimed: award.claimed, crossed: award.claimed ? award.crossed : [] };
    }

    /**
     * Pay a completed mission's money and rank points (doc 82 §6), once
     * across a reload. ONE profile commit holds the money, the rank points,
     * the money of every tier crossed, the quest's `flags`, the receipt
     * `claim:<missionId>` and one `claim:<missionId>:rank:<tier>` per tier
     * crossed. The status flip comes after this (`setMissionStatus`), and the
     * receipts are cleared after the flip (`clearMissionClaimReceipts`).
     *
     * - Null, and nothing written, unless the doc is `completed`: a claimed
     *   job is paid, and the status read and the commit are one step on the
     *   mission queue, so a claim cannot slip in after another one's flip.
     * - A receipt already there is a replay (the tab died before the flip):
     *   nothing is added, `claimed` is false, and `crossed` is the tiers the
     *   first claim recorded, so the replay still shows the rank-up ceremony
     *   it owes.
     *
     * Audit rows and tier prizes go through `finishRankAward` as in
     * `claimStoryReward`: audit rows on the first claim only, tier prizes
     * enqueued again on a replay (their grant ids are fixed).
     */
    async claimMissionReward(
        missionId: string,
        reward: { money: number; rp: number; flags?: readonly string[] },
    ): Promise<{ claimed: boolean; crossed: RankUp[] } | null> {
        const award = await this.queueMissionWrite(async () => {
            const collections = await this.db.collections();
            const doc = await collections.pmdMissions.findOne(missionId).exec();
            if (doc?.status !== 'completed') return null;
            const receipt = missionClaimReceipt(missionId);
            const tierReceipt = (tier: number): string => missionClaimRankReceipt(missionId, tier);
            return this.mutateProfile<ClaimedRankAward>(current => {
                const claimed = current.storyFlags[receipt] !== true;
                const oldRp = current.rankPoints;
                const newRp = claimed ? oldRp + Math.max(0, reward.rp) : oldRp;
                if (!claimed) {
                    return { patch: {}, result: { claimed, crossed: rankUpReceipts(current.storyFlags, tierReceipt), newRp, storyAtGrant: current.story } };
                }
                const ups = rankUpsFor(oldRp, newRp, current.storyFlags);
                return {
                    patch: {
                        money: current.money + Math.max(0, reward.money) + ups.money,
                        rankPoints: newRp,
                        storyFlags: {
                            ...current.storyFlags,
                            ...Object.fromEntries((reward.flags ?? []).map(flag => [flag, true])),
                            [receipt]: true,
                            ...ups.paidFlags,
                            ...rankUpReceiptFlags(ups.rankUps, tierReceipt),
                        },
                    },
                    result: { claimed, crossed: ups.rankUps, newRp, storyAtGrant: current.story },
                };
            });
        });
        if (!award) return null;
        // Outside the mission queue: the audit snapshot and the grant ledger
        // are other services, and nothing they do may wait on this queue.
        await this.finishRankAward(award.crossed, award.newRp, award.storyAtGrant, missionId, award.claimed, true);
        return { claimed: award.claimed, crossed: award.crossed };
    }

    /**
     * Drop a mission's turn-in receipts (`claimMissionReward`), once its doc
     * is `claimed`. One profile write; nothing to drop writes nothing.
     */
    async clearMissionClaimReceipts(missionId: string): Promise<void> {
        await this.mutateProfile(current => {
            const kept = Object.entries(current.storyFlags).filter(([flag]) => !isMissionClaimReceiptOf(flag, missionId));
            return kept.length === Object.keys(current.storyFlags).length
                ? { patch: {}, result: null }
                : { patch: { storyFlags: Object.fromEntries(kept) }, result: null };
        });
    }

    private async finishRankAward(
        crossed: readonly RankUp[],
        newRp: number,
        storyAtGrant: PmdProfile['story'],
        repeatKey: string,
        audit = true,
        requirePersisted = false,
    ): Promise<void> {
        // Every rank-up passes through here (see the method docblock), which is
        // what makes this the one place the unlock audit ledger has to be told
        // about a tier (owner 2026-09-21). The snapshot carries `newRp` because
        // that is the total the tier was crossed WITH — `oldRp` would describe
        // a player who had not earned it yet, and the server's check compares
        // the tier against the points in the snapshot.
        // A repeat tier was recorded on the climb that first paid it.
        for (const tier of audit ? crossed.filter(up => !up.repeat) : []) {
            await this.unlockLedger.record(
                'rank-tier',
                String(tier.tier),
                await this.unlockLedger.snapshot({ story: storyAtGrant, rankPoints: newRp }),
            );
        }
        // Tier prizes are QUEUED, not credited here (2026-09-12). awardRp is
        // called from the dungeon's run-end teardown as well as from the
        // board, so this is not a place a make-room dialog may open — and
        // the prize must not silently blow past the bag cap either. The
        // ledger row is durable; ItemGrantService.drain() places it at the
        // next safe point (hub entry, board claim) and asks the player to
        // free space only if it genuinely does not fit.
        //
        // A repeat tier pays its prizes no second time (owner 2026-12-19):
        // one small item instead, keyed by the award so a replayed claim
        // queues the same row and a later climb a new one.
        for (const tier of crossed) {
            const prizes = tier.repeat
                ? [{ id: rankRepeatGrantId(tier.tier, repeatKey), ...BALANCE.rankRepeatReward }]
                : tier.rewardItems.map(reward => ({ id: `rank:${tier.tier}:${reward.itemId}`, ...reward }));
            // The replay of a turn-in committed before Gold opened a quest:
            // that commit wrote no quest flag, so the bow itself is still due.
            if (!tier.repeat && tier.tier === OLD_GOLD_GIFT.tier && oldGoldGiftState(await this.getProfile()) === 'owed') {
                prizes.push({ id: OLD_GOLD_GIFT.grantId, itemId: OLD_GOLD_GIFT.itemId, qty: OLD_GOLD_GIFT.qty });
            }
            for (const prize of prizes) {
                const queued = await this.grants.enqueue({ id: prize.id, itemId: prize.itemId, qty: prize.qty, source: 'rank' });
                // A failed insert may be reported as a duplicate by the store.
                // The tutorial must remain due until that prize is really durable.
                if (requirePersisted && queued !== 'queued' && !(await this.grants.get(prize.id))) {
                    throw new Error('Rank reward was not persisted');
                }
            }
        }
    }

    /**
     * Dock rank points (doc 30 §1.3 thievery). Deliberately NOT `awardRp`
     * with a negative — that path pays tier rewards on the way up and its
     * `Math.max(0, amount)` ignores negatives outright. A penalty only ever
     * subtracts, clamps at zero, and never un-earns a tier's prizes: the
     * guild's opinion of you drops, and the tier it costs you is not paid
     * again when you climb back (`rankUpsFor`). The same commit records
     * every tier the team held as paid, for a save from before that record.
     *
     * Returns the points actually lost (0 when the team had none).
     */
    async penalizeRp(amount: number): Promise<number> {
        if (amount <= 0) return 0;
        return this.mutateProfile(current => {
            const { rpLost, patch } = rankPointsDocked(current, amount);
            return { patch, result: rpLost };
        });
    }

    // ─── snapshot sync extras (doc 21 §3.6) ───

    /**
     * Every document of an opaque extra collection, or undefined when this
     * build has no such collection — the caller omits the blob key entirely
     * rather than writing an empty array a future importer would read as
     * "the player deleted their home".
     */
    async getSyncExtra(key: OpaqueExtraKey): Promise<Record<string, unknown>[] | undefined> {
        const collection = await this.db.optionalCollection(OPAQUE_EXTRA_COLLECTIONS[key]);
        if (!collection) return undefined;
        const docs = await collection.find().exec();
        return docs.map(d => d.toJSON() as Record<string, unknown>);
    }

    /**
     * Replace an opaque extra collection from a restored blob. A blob without
     * the key leaves the local collection alone (an older client wrote it and
     * never knew about the collection); an empty array wipes it.
     */
    async importSyncExtra(key: OpaqueExtraKey, value: unknown): Promise<void> {
        if (value === undefined || value === null) return;
        const collection = await this.db.optionalCollection(OPAQUE_EXTRA_COLLECTIONS[key]);
        if (!collection) return;
        const docs = await collection.find().exec();
        await Promise.all(docs.map(d => d.remove()));
        for (const entry of Array.isArray(value) ? value : [value]) {
            await collection.insert(entry as Record<string, unknown>);
        }
    }

    // ─── snapshot restore (doc 09 §2) ───

    /** A save with no quiz and no roster is safe to overwrite silently. */
    async isFreshInstall(): Promise<boolean> {
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        return !profile.quizCompletedAt && roster.length === 0;
    }

    /**
     * Replace the entire local save with a server snapshot. The blob was
     * already validated against PmdSaveBlobSchema by the caller. One this
     * build's collections cannot hold rejects with `SaveMisfitError`, with
     * nothing on the device changed.
     *
     * Resolves to what the import kept of the local save (`ImportBlobResult`):
     * how many known recipes the blob did not carry, and whether the local
     * play time raised the restored record. Nothing is kept without the
     * matching `ImportBlobOptions` flag.
     */
    async importBlob(blob: PmdSaveBlob, options: ImportBlobOptions = {}): Promise<ImportBlobResult> {
        // Refuse malformed input BEFORE invalidating the current save/run.
        const validated = PmdSaveBlobSchema.parse(blob);
        // And one row per item id, also before anything is wiped: a second
        // row of one item is a CONFLICT on insert, halfway through the
        // import, with the save already gone (`withUniqueItemRows`).
        const { blob: unique, merged } = withUniqueItemRows(validated);
        if (merged.length) this.logger.warn('save/import-merged-duplicate-rows', merged);
        // And every document this build's collections would refuse: a newer
        // build's save, met by a tab left open over the deploy (`save-fit.ts`).
        const misfit = saveMisfit(unique);
        if (misfit) {
            if (misfit.newer) void this.updates.offerIfStale();
            throw misfit;
        }
        this.rosterIdentity.forgetRenames();
        return this.db.replaceSave(() => this.importSaveBlob(unique, options));
    }

    private async importSaveBlob(blob: PmdSaveBlob, options: ImportBlobOptions): Promise<ImportBlobResult> {
        const collections = await this.db.collections();
        await this.nameRunsFromNow();
        // Read before anything is wiped: the town records are replaced below.
        const knownBefore = options.keepKnownRecipes ? await this.storedKnownRecipes() : [];
        const playtimeBefore = options.keepPlaytime ? await this.storedPlaytime() : null;

        const wipe = async (collection: {
            find(): { exec(): Promise<{ remove(): Promise<unknown> }[]> };
        }) => {
            const docs = await collection.find().exec();
            await Promise.all(docs.map(d => d.remove()));
        };

        // The profile is replaced wholesale rather than patched, but it still
        // queues: dropping the document out from under a mutation in flight
        // would make that mutation's upsert resurrect the save we just wiped.
        // Wholesale is also what retires an in-flight deed receipt: the blob
        // carries no `deedPurchase`, and a refund owed by the replaced save
        // must not be paid into this one — the same rule the transfer ledger
        // is cleared under below.
        // A validated replacement deliberately cancels old local recovery.
        // Retire its intent/grants BEFORE changing profile ownership: a crash
        // after the new profile insert must never replay old goods into it.
        // This does not make the whole multi-collection import rollback-atomic.
        // A same-account restore keeps the plain parked runs, by leaving their
        // rows where they are (never a clear and a re-insert, which a closed
        // tab in between would turn into the very loss this prevents), and
        // writes the blob's beside them (`mergeSuspendedRuns`). Any other
        // import replaces them with the blob's.
        const blobRuns = blobSuspendedRuns(blob);
        // Sent up mid-floor, its roster can be a give or a take ahead of the bag its run is parked with
        const settled = settledSave(blobRuns ?? [], blob.roster, blob.profile.storyFlags);
        const there = new RunsThere(blobRuns, blob.profile);
        let runsKept = 0;
        let { settings } = blob.profile;
        let broughtIn: readonly PmdRunState[];
        if (options.keepSuspendedRuns) {
            const here = (await this.findProfile())?.settings;
            const kept = await this.mergeRunStates(
                collections, blobRuns && settled.runs, options.acceptedRuns ?? new Set(), blob.profile.storyFlags, runsByName(there, here, toldEnded()));
            runsKept = kept.count;
            broughtIn = kept.written;
            // A run with no name here (`runs-over.ts`) has none in the save it is kept beside
            settings = withRunsNameless(settings, kept.rows.filter(row => isNameless(here, row)), kept.rows);
        } else {
            await this.db.clearRunState(undefined, true);
            broughtIn = await this.writeCarriedRuns(collections, settled.runs);
        }
        // Nor has one that came in and that save does not vouch for
        settings = withRunsNameless(settings, broughtIn.filter(row => there.nameOf(row) === null), broughtIn);
        await this.db.clearTutorialSkipGrants();
        if (options.grants === 'device') {
            await this.grants.settleCounted(blob.profile.storyFlags);
            await this.forgetOwedOfRunsThere(there, broughtIn);
        } else await this.grants.changeSave(options.grants ?? []);
        await this.queueProfileWrite(async () => {
            await wipe(collections.pmdProfile);
            await collections.pmdProfile.insert({ ...blob.profile, ...settingsPatch(blob.profile.settings, settings), id: PROFILE_ID });
        });
        // A whole roster, so a fusion whose partner is not in it ends before it is ever written
        const roster = withTrueFusions(settled.roster) as PmdSaveBlob['roster'];
        const rosterFilled = await this.replaceRoster(collections.pmdRoster, roster, options.rosterLocal ?? [])
            || roster !== settled.roster;
        await wipe(collections.pmdBag);
        await wipe(collections.pmdStorage);
        await wipe(collections.pmdProgress);

        for (const entry of blob.bag) {
            await collections.pmdBag.insert(entry);
        }
        for (const entry of blob.storage ?? []) {
            await collections.pmdStorage.insert(entry);
        }
        // On the mission queue, so a write already in flight lands on the
        // save it was issued against rather than on the restored one; and
        // the restored docs get the load-time normaliser like any other load.
        await this.queueMissionWrite(async () => {
            await wipe(collections.pmdMissions);
            for (const mission of blob.missions ?? []) {
                await collections.pmdMissions.insert(mission as PmdMissionDoc);
            }
        });
        this.missionsNormalised = false;
        await collections.pmdProgress.insert({ ...blob.progress, id: 'main' });

        // Opaque extras last: their collections may not exist in this build,
        // in which case the blob keys are carried but not applied.
        await this.importSyncExtra('home', blob.home);
        // Never a cached attestation from the cloud copy (doc 93 §6 A0): it
        // names another device's key, or this one's over an older register,
        // and this device asks for its own.
        await this.importSyncExtra('townRecords', townRecordsForSave(blob.townRecords));
        // The ledger stays on the device, and now speaks for this save alone.
        // A prize goes by the town records as they now are, which a save from
        // before them leaves alone: one this save did not buy has its tickets
        // back, so it is neither owed nor had. Any other reward that landed
        // here goes by this save's flags: one it never had went with the bag
        // just replaced, and can be earned again. Rows kept beside another
        // save are that save's own, and say more than its flags do.
        const [bought] = (await this.getSyncExtra('townRecords')) ?? [];
        await this.grants.forget(row => isPrizeGrant(row.id)
            ? isPrizeNotHad(bought, row.id)
            : options.grants === 'device' && wentWithSave(row, blob.profile.storyFlags));
        const recipesKept = await this.keepKnownRecipes(knownBefore);
        const playtimeRaised = playtimeBefore ? await this.keepPlaytime(playtimeBefore) : false;

        // An open transfer row counted `expectOwned` against the save that
        // was just replaced, and the home it named is gone too. Repairing
        // the restored save against those numbers would move a piece on the
        // strength of a fact about a different save, so the ledger goes with
        // the save it described.
        await this.transfers.clear();

        // Done AFTER the restore, or the blob would put the queue straight
        // back. A restore replaces the roster wholesale, so queued MINTS now
        // name local ids that no longer exist — replaying them would seal
        // Pokémon this save never had. Queued RELEASES survive: a surrendered
        // seal is a fact about the register, not about the local roster, and
        // it still has to reach the server. Queued wild-recruit REDEMPTIONS
        // survive too: each names a server grant by its keys, and the drain
        // posts one only while the restored roster still holds that grant's
        // own entry (doc 28 §3.1.9), so a restore cannot aim one elsewhere.
        // Read through the same optional handle the extras use, so a build
        // without the town-records collection simply has no queue to clear.
        const townCollection = await this.db.optionalCollection('pmdTownRecords');
        const townDoc = await townCollection?.findOne('main').exec();
        const queued = (townDoc?.toJSON() as PmdTownRecords | undefined)?.pendingRegistrations;
        if (townCollection && queued && queued.length > 0) {
            await townCollection.upsert({
                ...(townDoc!.toJSON() as Record<string, unknown>),
                pendingRegistrations: [],
                updatedAt: new Date().toISOString(),
            });
        }

        // Last, once the restored home is in: a snapshot can be over a limit
        // (taken before doc 57, or at a higher rank or home tier), and its
        // rows are balanced like any other save's.
        await this.normalizeStorageOverflowOwned();
        return { recipesKept, playtimeRaised, runsKept, ...(rosterFilled ? { rosterFilled } : {}) };
    }

    /**
     * The import's roster: every Pokémon off, then the blob's in, one write
     * each. A thousand of them one by one was a thousand transactions, and as
     * many places for a closed tab to stop between. True when `rosterLocal`
     * filled in what the blob left out (`filledIn`).
     */
    private async replaceRoster(
        collection: Awaited<ReturnType<DatabaseService['collections']>>['pmdRoster'],
        roster: PmdSaveBlob['roster'],
        rosterLocal: 'device' | readonly RosterLocalRow[],
    ): Promise<boolean> {
        const replaced = await collection.find().exec();
        const local = new Map((rosterLocal === 'device' ? replaced.map(doc => doc.toJSON() as PmdRosterEntry) : rosterLocal).map(row => [row.id, row]));
        // One document an id: a second one would refuse the whole insert,
        // with the old roster already gone.
        const incoming = new Map(roster.map(entry => [entry.id, withRosterLocal(rosterEntryDoc(entry), local.get(entry.id))]));
        const removed = await collection.bulkRemove(replaced);
        const inserted = removed.error.length > 0 ? null : await collection.bulkInsert([...incoming.values()]);
        const [refused] = inserted?.error ?? removed.error;
        if (refused) throw new Error(`The save's roster was not replaced: ${refused.documentId} (${refused.status})`);
        return roster.some(entry => filledIn(entry, incoming.get(entry.id)!));
    }

    /**
     * A same-account import's runs (`mergeSuspendedRuns`): every row it does
     * not keep removed, and the blob's runs written beside the kept ones.
     * Resolves to how many kept rows the blob did not carry. Direct, like the
     * rest of the import: `replaceSave` holds every save write off.
     *
     * A blob's run has all of its bag that the blob's bag and storage do not,
     * what was owed for lack of room too. So what the ledger here has of that
     * bag's return is over (`returnOf`): it counts copies that were in the bag
     * just replaced, and would say they are still home. The same goes for a
     * bag part way home here whose run the blob has over or later on (`byName`).
     */
    private async mergeRunStates(
        collections: Awaited<ReturnType<DatabaseService['collections']>>,
        blobRuns: readonly PmdRunState[] | null,
        accepted: ReadonlySet<string>,
        storyFlags: Readonly<Record<string, boolean>>,
        byName: RunByName,
    ): Promise<{ count: number; rows: PmdRunState[]; written: PmdRunState[] }> {
        const docs = await collections.pmdRunState.find().exec();
        const rows = docs.map(doc => doc.toJSON() as PmdRunState);
        const { keep, adopt } = mergeSuspendedRuns(rows, blobRuns, accepted, byName);
        const flagsHere = (await this.findProfile())?.storyFlags ?? {};
        const partWay = rows.filter(row => !keep.includes(row) && bagWayHome(flagsHere, row) && (byName.over(row) || byName.later(row)));
        const kept = new Set(keep.map(row => row.id));
        const rewritten = new Set(adopt.map(suspendedRunKey));
        for (const doc of docs) {
            // The same row in the cloud's words is written over below: never a moment with neither
            if (!kept.has(doc.id) && doc.id === doc.dungeonId && rewritten.has(suspendedRunKey(doc))) continue;
            if (!kept.has(doc.id)) await doc.remove();
            // Every cloud save counts a wallet in a run as still in the purse
            // (`SyncService.buildSaveBlob`), and that purse is the one coming
            // in: a run kept beside it holds none, or it would pay it twice.
            // And the roster coming in was never in that run: what it holds
            // stays (`parked-hands.ts`).
            else if (doc.walletAtCollapse || hasLiveHands(doc)) {
                await doc.incrementalModify(({ walletAtCollapse: _held, collapseSettlementId: _id, ...row }) => withSettledHands(row));
            }
        }
        const written = await this.writeCarriedRuns(collections, adopt);
        const returned = [...written.map(row => returnOf(row, storyFlags)), ...partWay.map(row => returnOf(row, flagsHere))];
        await this.grants.forget(grant => returned.some(over => over(grant)));
        const carried = new Set((blobRuns ?? []).map(suspendedRunKey));
        return { count: keep.filter(row => !carried.has(suspendedRunKey(row))).length, rows: keep, written };
    }

    /**
     * What this device still owes of a run that ended here (`ended-here.ts`),
     * once the whole of that run's bag has come in with the other save: in the
     * run, at whichever moment it is parked there, when that row was
     * `broughtIn`, or at home, where it ended there too. Not on a word that
     * can be this device's own (`told`).
     */
    private async forgetOwedOfRunsThere(there: RunsThere, broughtIn: readonly PmdRunState[]): Promise<void> {
        const back = new Set(broughtIn.map(row => suspendedRunKey(row)));
        const isBack = (run: PmdRunState | null) => run !== null && back.has(suspendedRunKey(run));
        const over = readEndedHere()
            .filter(({ name, told }) => isBack(there.parkedAs(name)) || (there.isOver(name) && !told))
            .map(owedByRun);
        if (over.length > 0) await this.grants.forget(grant => over.some(theirs => theirs(grant)));
    }

    /**
     * The blob's parked runs, written as they were carried (`carriedRunOf`
     * read them): `updatedAt` kept, so each names the same run here as on the
     * device that parked it. One the store refuses is left out rather than
     * failing the import: the save is worth more than one parked run.
     * Resolves to the rows written.
     */
    private async writeCarriedRuns(
        collections: Awaited<ReturnType<DatabaseService['collections']>>,
        rows: readonly PmdRunState[],
    ): Promise<PmdRunState[]> {
        const written: PmdRunState[] = [];
        for (const row of rows) {
            try {
                await collections.pmdRunState.upsert({ ...row, id: row.dungeonId });
                written.push(row);
            } catch (error) {
                this.logger.warn('save/carried-run-refused', row.dungeonId, error);
            }
        }
        return written;
    }

    /** `crafting.known` as the local town records hold it now (doc 53 §5). */
    private async storedKnownRecipes(): Promise<string[]> {
        const town = await this.db.optionalCollection('pmdTownRecords');
        const doc = await town?.findOne(TOWN_RECORDS_ID).exec();
        return craftingRecordOf((doc?.toJSON() as PmdTownRecords | undefined)?.crafting).known;
    }

    /** `playtime` as the local town records hold it now (#5150). */
    private async storedPlaytime(): Promise<PmdPlaytimeRecord> {
        const town = await this.db.optionalCollection('pmdTownRecords');
        const doc = await town?.findOne(TOWN_RECORDS_ID).exec();
        return playtimeRecordOf((doc?.toJSON() as PmdTownRecords | undefined)?.playtime);
    }

    /**
     * Merge `before` into the restored town records' `playtime`
     * (`mergePlaytime`, per device the larger count), and say whether that
     * raised anything. Each device only ever raises its own entry, so the
     * local copy can hold play the snapshot has not seen (this device's,
     * since its last push) and never less than it should: the merge can only
     * add play that really happened. Written only when it changed something;
     * every other town record is the snapshot's.
     *
     * Direct, like `keepKnownRecipes`: `replaceSave` holds every save write off.
     */
    private async keepPlaytime(before: PmdPlaytimeRecord): Promise<boolean> {
        if (Object.keys(before.devices).length === 0) return false;
        const town = await this.db.optionalCollection('pmdTownRecords');
        if (!town) return false;
        const doc = await town.findOne(TOWN_RECORDS_ID).exec();
        const restored = doc ? (doc.toJSON() as Record<string, unknown>) : null;
        const record = playtimeRecordOf(restored?.['playtime']);
        const merged = mergePlaytime(record, before);
        if (samePlaytime(merged, record)) return false;
        await town.upsert({
            ...(restored ?? { id: TOWN_RECORDS_ID }),
            playtime: merged,
            updatedAt: new Date().toISOString(),
        });
        return true;
    }

    /**
     * Merge another copy's play time into the local town records
     * (`mergePlaytime`), on the town-records queue, and say whether that
     * raised anything. For a copy of this account's save whose play really
     * happened: the cloud copy a player chose to fork away from
     * (`SyncService.keepLocalSave`), or one that differs from the local save
     * only in play time. Writes nothing (and creates no document) when
     * `other` adds nothing, or in a build without the town records.
     *
     * Never asks for a push: the caller pushes when it means to.
     */
    async mergeTownPlaytime(other: PmdPlaytimeRecord): Promise<boolean> {
        if (Object.keys(other.devices).length === 0) return false;
        if (!(await this.db.optionalCollection('pmdTownRecords'))) return false;
        return this.mutateTownRecords(current => {
            const record = playtimeRecordOf(current.playtime);
            const merged = mergePlaytime(record, other);
            return samePlaytime(merged, record)
                ? { patch: {}, result: false }
                : { patch: { playtime: merged }, result: true };
        });
    }

    /**
     * Union `before` into the restored town records' `crafting.known`, and
     * say how many of those recipes the restored save did not know. A recipe
     * is never unlearned (doc 53 §3), so one learned here and not yet pushed
     * survives a restore of a snapshot another device pushed in the meantime.
     * Every other town record is the snapshot's, as before.
     *
     * Direct, like the rest of the import: `replaceSave` already holds every
     * save write off, and the town-records queue is not taken here.
     */
    private async keepKnownRecipes(before: readonly string[]): Promise<number> {
        if (!before.length) return 0;
        const town = await this.db.optionalCollection('pmdTownRecords');
        if (!town) return 0;
        const doc = await town.findOne(TOWN_RECORDS_ID).exec();
        const restored = doc ? (doc.toJSON() as Record<string, unknown>) : null;
        const record = craftingRecordOf(restored?.['crafting']);
        const merged = learnRecipes(record, before);
        if (merged === record) return 0;
        await town.upsert({
            ...(restored ?? { id: TOWN_RECORDS_ID }),
            crafting: merged,
            updatedAt: new Date().toISOString(),
        });
        return merged.known.length - record.known.length;
    }

    /**
     * Back to a fresh install, in place (e2e only — `__pmdTestApi.resetGame`).
     *
     * The Playwright suite used to buy test isolation with a page load: every
     * spec booted its own browser context, so every spec got its own empty
     * IndexedDB and paid a full Angular bootstrap, RxDB open and Phaser boot
     * for it (~120 of those in a 92-test run). A shared page has to get the
     * same clean save without the reload, and this is it.
     *
     * Wipe, don't re-insert: every reader in this service creates its
     * document on first use (`readOrCreateProfile`, `getProgress`,
     * `readHome`), so a wiped collection IS the fresh-install state and there
     * is no second definition of "default" to drift from the real one.
     *
     * The profile wipe queues behind the write chain for the same reason
     * `importBlob`'s does: dropping the document out from under a mutation in
     * flight would let that mutation's upsert resurrect the save just wiped.
     *
     * Local frozen runs are wiped with the profile, before new review work
     * is admitted. Of the local-only rows (`pmdLocal`, doc 74 §4.4) the
     * ledgers go (`RESET_WIPES_LOCAL_KINDS`) and the install id and quiz
     * answers stay (`RESET_KEEPS_LOCAL_KINDS`), by kind: a new kind is in
     * neither list until somebody decides, and a spec fails until then.
     */
    resetSave(): Promise<void> {
        this.rosterIdentity.forgetRenames();
        return this.db.replaceSave(() => this.resetLocalSave());
    }

    /**
     * Dev tools (owner 2026-12-24): start over with the Pokémon there are.
     * The roster stays, with who leads and who partners, the team's name,
     * the quiz's answer and the settings; everything else goes as in
     * `resetSave`.
     */
    resetAllButTeam(): Promise<void> {
        return this.db.replaceSave(async () => {
            const { teamName, quizCompletedAt, quizNature, heroRosterId, partnerRosterId, settings } = await this.queueProfileWrite(() => this.readOrCreateProfile());
            await this.resetLocalSave(['pmdRoster']);
            await this.queueProfileWrite(async () => {
                const collections = await this.db.collections();
                await this.readOrCreateProfile();
                // The runs it ended went with the rest
                const { [RUNS_OVER_SETTING]: _over, ...keptSettings } = settings ?? {};
                const kept = { teamName, quizCompletedAt, quizNature, heroRosterId, partnerRosterId, settings: settings && keptSettings };
                // The document may not hold a field at undefined.
                await (await collections.pmdProfile.findOne(PROFILE_ID).exec())?.incrementalPatch({
                    ...Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined)),
                    updatedAt: new Date().toISOString(),
                });
            });
        });
    }

    private async resetLocalSave(keep: readonly string[] = []): Promise<void> {
        const collections = (await this.db.collections()) as unknown as Record<
            string,
            { find(): { exec(): Promise<{ remove(): Promise<unknown> }[]> } } | undefined
        >;

        // A name this build does not open is a wipe that did not happen, not
        // one to skip: the four ledgers left `pmdLocal`'s place unwiped in
        // silence the day their collections became its kinds (doc 74).
        const wipe = async (name: string) => {
            const collection = collections[name];
            if (!collection) throw new Error(`resetSave: the save has no ${name} collection to wipe`);
            const docs = await collection.find().exec();
            await Promise.all(docs.map(d => d.remove()));
        };
        const { pmdLocal } = await this.db.collections();
        const wipeKind = async (kind: PmdLocalKind) => {
            const docs = await localRows(pmdLocal, kind).find();
            await Promise.all(docs.map(d => d.remove()));
        };

        // Same durable ownership ordering as import: no old intent may
        // survive a crash immediately after the profile is removed.
        await this.db.clearRunState(undefined, true);
        await this.db.clearTutorialSkipGrants();
        await this.queueProfileWrite(() => wipe('pmdProfile'));
        for (const name of [
            'pmdRoster',
            'pmdBag',
            'pmdStorage',
            'pmdMissions',
            'pmdProgress',
            'pmdHome',
            'pmdTownRecords',
        ]) {
            if (!keep.includes(name)) await wipe(name);
        }
        for (const kind of RESET_WIPES_LOCAL_KINDS) await wipeKind(kind);
    }

    // ─── money ───

    async earnMoney(amount: number, isActive?: () => boolean): Promise<number> {
        if (isActive) {
            const owner = this.captureReturnOwnership(isActive);
            const result = await this.db.withSaveMutation(owner.generation, owner.active, async owned =>
                this.mutateProfile(current => owned()
                    ? { patch: { money: current.money + Math.max(0, amount) }, result: current.money + Math.max(0, amount) }
                    : { patch: {}, result: current.money }));
            // Refusal must remain read/write-free: getProfile would create a
            // profile in a replacement save that is deliberately still empty.
            return result ?? 0;
        }
        return this.mutateProfile(current => {
            const money = current.money + Math.max(0, amount);
            return { patch: { money }, result: money };
        });
    }

    /**
     * False (and no change) when funds are insufficient. The affordability
     * check and the debit are one mutation, so two purchases racing the same
     * balance cannot both read "affordable" and both go through.
     */
    async spendMoney(amount: number): Promise<boolean> {
        return this.mutateProfile(current =>
            current.money < amount
                ? { patch: {}, result: false }
                : { patch: { money: current.money - amount }, result: true },
        );
    }

    /**
     * Credit a friend-plot refund (doc 22 §6.4: a deed of before ended) into carried Poké, once per server refund id.
     *
     * The claim and the credit run under one save-ownership barrier, claim
     * first, exactly like a Vault hand-off: a crash between the two loses
     * one refund rather than paying it twice. `'already'` means this save
     * was credited on an earlier pass, so the caller may ack it; null means
     * the save or account changed and nothing was written, so it may not.
     */
    async creditPlotRefund(
        refundId: number,
        amount: number,
        isActive: () => boolean,
    ): Promise<'credited' | 'already' | null> {
        const owner = this.captureReturnOwnership(isActive);
        const ledgerId = `plot-refund:${refundId}`;
        return this.db.withSaveMutation(owner.generation, owner.active, async owned => {
            const claimed = await this.mutateTownRecords(records => {
                const collected = records.collectedIds ?? [];
                if (!owned()) return { patch: {}, result: null };
                if (collected.includes(ledgerId)) return { patch: {}, result: false };
                return { patch: { collectedIds: [...collected, ledgerId] }, result: true };
            });
            if (claimed === null) return null;
            if (!claimed) return 'already';
            await this.mutateProfile(current => ({ patch: { money: current.money + Math.max(0, amount) }, result: null }));
            return 'credited';
        });
    }

    /**
     * Credit an accepted money gift into carried Poké, once per save (doc 81
     * §4). The amount and the receipt (`giftMoneyFlag`) land in ONE profile
     * commit, so a replay finds the receipt and adds nothing: the
     * `claimStoryReward` pattern. Under the save-ownership barrier, with the
     * accept's own `isActive`: a sign-out, an account switch or a restore
     * while the accept was out writes nothing.
     *
     * `'credited'` added the money now; `'already'` found this save credited
     * on an earlier pass; null means the save or account changed and nothing
     * was written, so the caller keeps its ledger entry for a later load.
     */
    creditGiftMoney(giftId: string, amount: number, isActive: () => boolean): Promise<'credited' | 'already' | null> {
        return this.creditUnderReceipt(giftMoneyFlag(giftId), amount, isActive);
    }

    /** Credit a collected guild night reward (doc 107 §7), once per save: the rule and the answers of `creditGiftMoney`. */
    creditGuildNightReward(rewardId: number, amount: number, isActive: () => boolean): Promise<'credited' | 'already' | null> {
        return this.creditUnderReceipt(guildNightRewardFlag(rewardId), amount, isActive);
    }

    /** Carried Poké and the story flag that says it was paid, in one profile commit. */
    private async creditUnderReceipt(flag: string, amount: number, isActive: () => boolean): Promise<'credited' | 'already' | null> {
        const owner = this.captureReturnOwnership(isActive);
        return this.db.withSaveMutation(owner.generation, owner.active, async owned =>
            this.mutateProfile(current => {
                if (!owned()) return { patch: {}, result: null };
                if (current.storyFlags[flag] === true) return { patch: {}, result: 'already' as const };
                return {
                    patch: { money: current.money + Math.max(0, amount), storyFlags: { ...current.storyFlags, [flag]: true } },
                    result: 'credited' as const,
                };
            }));
    }

    /**
     * Credit a parked run's locked Poké into carried Poké, once per parked
     * row, when the run ends from town or is replaced: what it found, and
     * the wallet it still holds from its SOS or its Save & leave
     * (`sos-wallet.ts`; neither run is a lost one, so nothing of it is). The amounts and their
     * receipts (`parkedRunMoneyFlag`, `sosWalletBackFlag`) land in ONE
     * profile commit, as a money gift's do, so a retry after the row's
     * delete failed finds the receipts and adds nothing. Resolves to whether
     * it credited now.
     */
    async creditParkedRunMoney(
        state: Pick<PmdRunState, 'dungeonId' | 'updatedAt' | 'money' | 'walletAtCollapse' | 'collapseSettlementId'>,
    ): Promise<boolean> {
        const found = Math.max(0, state.money ?? 0);
        const held = Math.max(0, state.walletAtCollapse ?? 0);
        const id = state.collapseSettlementId;
        const flag = parkedRunMoneyFlag(state);
        if (found === 0 && held === 0) return false;
        return this.mutateProfile(current => {
            const flags: Record<string, boolean> = {};
            let amount = 0;
            if (found > 0 && current.storyFlags[flag] !== true) {
                amount += found;
                flags[flag] = true;
            }
            if (held > 0 && id && sosWalletIsAway(current.storyFlags, id)) {
                amount += held;
                flags[sosWalletBackFlag(id)] = true;
            }
            return amount === 0
                ? { patch: {}, result: false }
                : { patch: { money: current.money + amount, storyFlags: { ...current.storyFlags, ...flags } }, result: true };
        });
    }

    /**
     * Credit payments a town ledger recorded as owed (the café's,
     * `RestaurantRecordsService`) into carried Poké, each once. The ledger is
     * another document in another collection, and RxDB writes one document at
     * a time, so the two cannot be one commit: the amounts and their
     * receipts (`owedPokeFlag`) land in ONE profile commit instead, and a
     * retry after a tab closed in between finds the receipts and adds
     * nothing. Returns the Poké added now.
     */
    async creditOwedPoke(rows: readonly { id: string; amount: number }[]): Promise<number> {
        if (rows.length === 0) return 0;
        return this.mutateProfile(current => {
            const due = rows.filter(row => current.storyFlags[owedPokeFlag(row.id)] !== true);
            const amount = due.reduce((sum, row) => sum + Math.max(0, row.amount), 0);
            if (due.length === 0) return { patch: {}, result: 0 };
            const receipts = Object.fromEntries(due.map(row => [owedPokeFlag(row.id), true]));
            return {
                patch: { money: current.money + amount, storyFlags: { ...current.storyFlags, ...receipts } },
                result: amount,
            };
        });
    }

    /** Drop the receipts of payments the ledger no longer lists: only then can nothing pay them again. */
    async dropOwedPokeReceipts(ids: readonly string[]): Promise<void> {
        const flags = new Set(ids.map(owedPokeFlag));
        await this.mutateProfile(current => {
            const kept = Object.entries(current.storyFlags).filter(([flag]) => !flags.has(flag));
            return kept.length === Object.keys(current.storyFlags).length
                ? { patch: {}, result: null }
                : { patch: { storyFlags: Object.fromEntries(kept) }, result: null };
        });
    }

    // ─── Trade Post withdrawal (doc 24 §5) ───

    /**
     * Whether this server hand-off id was already applied here.
     *
     * A withdrawal id is a row id (a number) on the wire; the ledger below has
     * always been a list of strings and is part of the persisted save, so the
     * id is stringified on the way in rather than migrating the collection.
     */
    async hasCollected(ackId: string | number): Promise<boolean> {
        return (await this.getTownRecords()).collectedIds!.includes(String(ackId));
    }

    /**
     * Claim an ack id. Returns false when it was ALREADY claimed — the caller
     * must then not apply anything. Claiming happens BEFORE the goods land:
     * the application below is local RxDB writes with no network in the way,
     * so "claimed but not applied" is a far narrower window than "applied
     * twice", and duplicating tradeable goods is the one failure the market's
     * integrity can't absorb.
     */
    private async claimCollected(ackId: string): Promise<boolean> {
        return this.mutateTownRecords(records => {
            const collected = records.collectedIds ?? [];
            // The check and the claim are one mutation: two hand-offs racing
            // the same ack id must not both read "unclaimed".
            if (collected.includes(ackId)) return { patch: {}, result: false };
            return { patch: { collectedIds: [...collected, ackId] }, result: true };
        });
    }

    /**
     * Apply a Trade Post withdrawal (doc 24 §5) — the ONE way a server-side
     * Vault good enters the client-authoritative save, and a one-way door:
     * nothing here reads the bag, storage or roster to send anywhere.
     *
     * - items land in the bag under the rank slot cap, with the remainder in
     *   the locked over-cap bin exactly like returning run loot;
     * - a Pokémon joins the roster in STORAGE under the server uuid, stamped
     *   `origin: 'vault'` so it stays verified (doc 28);
     * - Poké goes to the Persian Bank balance — gated until the sync blob
     *   carries `bankMoney` (doc 21 M-A), because a withdrawal the next cloud
     *   restore would strip is worse than a withdrawal that waits.
     *
     * Idempotent by withdrawal id; never throws for a good the client can't
     * place. Its one caller is `VaultWithdrawalService.deliver`, which
     * checkpoints with `SyncService.markDirty()` afterwards (SaveService
     * deliberately doesn't inject SyncService — SyncService injects IT) and
     * then acks the withdrawal to the Post.
     */
    async applyVaultWithdrawal(withdrawal: Withdrawal): Promise<VaultWithdrawalOutcome> {
        const { id, payload } = withdrawal;

        // Validate BEFORE claiming the id, so a good this build can't place
        // stays unclaimed here: the Post never gets an ack for it, keeps the
        // withdrawal on its recovery list, and a build that can place it
        // finishes it on a later visit (VaultWithdrawalService.recover).
        if (payload.kind === 'item' && !getItemDef(payload.itemId)) {
            return { applied: false, reason: 'unsupported-item' };
        }
        if (payload.kind === 'poke' && !BLOB_CARRIES_BANK_MONEY) {
            return { applied: false, reason: 'poke-gated' };
        }
        // A full roster is the same kind of "not here, not yet" (doc 93 §5.3):
        // a Pokémon past the cap fails the cloud save's schema whole, so it
        // waits at the Post, unclaimed here, and the recovery list brings it
        // back once a Set free has made room. One this save already holds
        // under the server uuid takes no room, so its replay goes through.
        if (
            payload.kind === 'pokemon' &&
            !(await this.rosterHolds(payload.pokemon.id)) &&
            !(await this.canAddToRoster())
        ) {
            return { applied: false, reason: 'roster-full' };
        }
        if (!(await this.claimCollected(String(id)))) {
            return { applied: false, reason: 'duplicate' };
        }

        switch (payload.kind) {
            case 'item': {
                const { itemId, qty } = payload;
                if (BALANCE.bagLimits.enabled) {
                    const deliveryId = `vault-withdrawal:${id}`;
                    // Claimed for the first time by this save: what the ledger knows of it is a replaced save's
                    await this.db.withSaveMutation(this.db.saveGeneration, () => true, owned => this.forgetReward(deliveryId, owned));
                    // What fits in the bag, the rest in storage (doc 104 §7)
                    const { toBag, toStorage } = await this.deliverToBag(itemId, qty, deliveryId);
                    return { applied: true, kind: 'item', itemId, toBag, toStorage };
                }
                const toBag = (await this.addToBag(itemId, qty, { enforceCap: true })) ? qty : 0;
                if (toBag === 0) {
                    // Bag is out of stack slots — the delivery waits in the
                    // locked storage bin instead of being dropped.
                    await this.bankToStorage(itemId, qty);
                }
                return {
                    applied: true,
                    kind: 'item',
                    itemId,
                    toBag,
                    toStorage: qty - toBag,
                };
            }
            case 'pokemon': {
                // The gameplay half of a registered Pokémon lives in `mirror`
                // and is mirrored off a save at sync (doc 28 §4) — a row the
                // server minted but nobody has played yet simply has none, so
                // it arrives at level 1 with no moves rather than being
                // refused for a fact the register never claimed to own.
                const { pokemon } = payload;
                const entry = await this.addToRoster(pokemon.species, pokemon.mirror?.level ?? 1, {
                    id: pokemon.id,
                    moves: pokemon.mirror?.moves ?? [],
                    shiny: pokemon.shiny,
                    gender: pokemon.gender ?? undefined,
                    iq: pokemon.mirror?.iq,
                    toStorage: true,
                    origin: 'vault',
                    vaultId: pokemon.id,
                });
                return { applied: true, kind: 'pokemon', rosterId: entry.id };
            }
            case 'poke': {
                const bankMoney = await this.mutateProfile(current => {
                    const next = (current.bankMoney ?? 0) + payload.poke;
                    return { patch: { bankMoney: next }, result: next };
                });
                return { applied: true, kind: 'poke', amount: payload.poke, bankMoney };
            }
        }
    }

    // ─── Persian Bank (doc 08) — banked Poké survives a team collapse ───

    /** Move carried Poké into the bank. False (and no change) when short. */
    async depositMoney(amount: number): Promise<boolean> {
        const clean = Math.floor(amount);
        return this.mutateProfile(current => {
            if (clean <= 0 || current.money < clean) return { patch: {}, result: false };
            return {
                patch: {
                    money: current.money - clean,
                    bankMoney: (current.bankMoney ?? 0) + clean,
                },
                result: true,
            };
        });
    }

    /*
     * Spending BANKED Poké directly — without it passing through the bag —
     * is `buyHomeDeed`'s own mutation now, and there is no general
     * `spendBankMoney` to reach for. A vault spend is still the rule for a
     * deed (doc 22 §1.1: a collapse on the way to the bank must never cost
     * you a house), but the debit cannot be a standalone write: it has to
     * carry its receipt in the same patch, or the purchase's second write
     * has nothing to be recovered against. A second vault-spending feature
     * should take the same shape, not a bare debit.
     */

    /** Move banked Poké back into the bag. False (and no change) when short. */
    async withdrawMoney(amount: number): Promise<boolean> {
        const clean = Math.floor(amount);
        return this.mutateProfile(current => {
            const banked = current.bankMoney ?? 0;
            if (clean <= 0 || banked < clean) return { patch: {}, result: false };
            return {
                patch: { money: current.money + clean, bankMoney: banked - clean },
                result: true,
            };
        });
    }

    // ─── Play Yard (doc 26 §5) ───

    /**
     * Play Yard records as of `now` (`ServerClock.now()` — the caller's, so
     * this service never holds a clock), defaulted for saves that have never
     * visited it. Read-only unless the game-day heal moved the stamp, which
     * is persisted on this read: unpersisted, a stamp ahead of today reads as
     * "today" again after the next rollover and its tickets count twice.
     */
    async getYardRecords(now: Date): Promise<YardRecords> {
        const stored = (await this.getTownRecords()).yard ?? emptyYardRecords();
        const healed = yardRecordsForDay(stored, now);
        if (healed === stored) return healed;
        return this.mutateTownRecords(current => {
            const before = current.yard ?? emptyYardRecords();
            const yard = yardRecordsForDay(before, now);
            return { patch: yard === before ? {} : { yard }, result: yard };
        });
    }

    /**
     * Pay for one finished table, atomically: the read the award is computed
     * from and the write that stores it happen inside one town-records
     * mutation, so a yard win and a dojo win in the same session cannot
     * clobber each other.
     *
     * MP-1: only ever called with a result this client computed from its own
     * finished table — nothing a peer asserted reaches the ledger. The day
     * key is the game day of `now` (`ServerClock.now()`, #1453).
     */
    async recordYardTable(gameId: string, result: YardResult, now: Date): Promise<YardAward> {
        return this.mutateTownRecords(current => {
            const records = yardRecordsForDay(current.yard ?? emptyYardRecords(), now);
            const award = recordYardResult(records, gameId, result, gameDayKey(now));
            return { patch: { yard: award.records }, result: award };
        });
    }
}

/** The story flag an owed payment leaves in the profile while its ledger row still stands (`creditOwedPoke`). */
export function owedPokeFlag(id: string): string {
    return `owed.poke.${id}`;
}

/** Rank points taken off a team, never below none, with every tier it held recorded as paid (`SaveService.penalizeRp`). */
function rankPointsDocked(
    current: PmdProfile,
    amount: number,
): { rpLost: number; patch: Partial<Pick<PmdProfile, 'rankPoints' | 'storyFlags'>> } {
    const rpLost = Math.min(current.rankPoints, Math.floor(amount));
    if (rpLost <= 0) return { rpLost: 0, patch: {} };
    const held = unrecordedHeldTierFlags(current.rankPoints, current.storyFlags);
    return {
        rpLost,
        patch: {
            rankPoints: current.rankPoints - rpLost,
            ...(Object.keys(held).length > 0 ? { storyFlags: { ...current.storyFlags, ...held } } : {}),
        },
    };
}

/** What a pay-once claim's profile commit hands `finishRankAward`. */
interface ClaimedRankAward {
    claimed: boolean;
    crossed: RankUp[];
    newRp: number;
    storyAtGrant: PmdProfile['story'];
}

/**
 * The receipt flags of a claim's rank-ups: one per tier crossed, and a
 * `:repeat` beside it for a tier paid on an earlier climb, so a replay
 * shows the ceremony the first claim owed.
 */
function rankUpReceiptFlags(rankUps: readonly RankUp[], receipt: (tier: number) => string): Record<string, true> {
    return Object.fromEntries(
        rankUps.flatMap(up => [[receipt(up.tier), true] as const, ...(up.repeat ? [[`${receipt(up.tier)}:repeat`, true] as const] : [])]),
    );
}

/** The rank-ups a claim's receipts record (`rankUpReceiptFlags`), for its replay. */
function rankUpReceipts(flags: Readonly<Record<string, boolean>>, receipt: (tier: number) => string): RankUp[] {
    return RANK_TIERS.filter(tier => flags[receipt(tier.tier)] === true).map(tier =>
        flags[`${receipt(tier.tier)}:repeat`] === true ? { ...tier, repeat: true as const } : tier,
    );
}
