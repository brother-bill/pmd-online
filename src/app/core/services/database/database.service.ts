import { z } from 'zod';
import { DestroyRef, Injectable, isDevMode, inject, signal } from '@angular/core';
import { defer, from, map, switchMap, type Observable } from 'rxjs';
import type { RxDatabase, RxCollection, RxCollectionCreator, RxStorage } from 'rxdb';
import { addRxPlugin, removeRxDatabase } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { validatedSaveStorage } from './save-validation';
import { RETIRED_SAVE_COLLECTIONS, RUN_COATS_TAKEN_MAX, foldRank, pmdBagMigrations, pmdBagSchema, pmdRunStateSeedsMigration, pmdHomeSchema, pmdLocalSchema, pmdMissionMigrations, pmdMissionSchema, pmdProfileSchema, pmdProgressSchema, pmdRosterMigrations, pmdRosterSchema, pmdRunStateSchema, pmdStorageSchema, pmdTownRecordsSchema } from './database.schema';
import { retryFailedRead } from './failed-save-read';
import { localRows, type PmdLocalRow } from './local-rows';
import type {
    PendingPrize,
    QueuedAcquisition,
    QueuedRegistration,
    QueuedRelease,
    QueuedRunReport,
    SignedAttestation,
} from '../../../shared/lib/registry/registry-types';
import type { WaitingRow } from '../../../shared/lib/registry/waiting-receipts';
import type { FusionNote } from '../../../shared/lib/pokemon-data/fusions';
import { LoggerService } from '../logger/logger.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { BerryGuardTurns } from '../../../shared/lib/berry-guards/berry-guards';
import type { ParkedCharge } from '../../../shared/lib/parked-charge/parked-charge';
import { getDungeonById, parkedFloorFor } from '../../../shared/config/dungeon-registry';
import { CrashReportService } from '../crash-report/crash-report.service';
import {
    STORAGE_DELETED_CODE,
    SaveDatabaseOpenError,
    closeSaveDatabase,
    openLockName,
    openSaveDatabase,
    toSaveDatabaseOpenError,
    webLock,
    type ResetMigration,
} from './open-save-database';
import { deleteRetiredDatabase, dexieDatabaseName, retireMigratedStorage } from './retire-migrated-database';
import { SaveMigrationDisk } from './save-migration-disk';
import { deferOpenFailure, isUnreadableError, unreadableOpenError } from './save-unreadable';
import { answerHandover, askTabsToLetGo, openHandoverChannel } from './save-handover';
import { slotRosterIds } from './slot-roster-ids';
import { TEST_SCHEMA_BUMP_GLOBAL, withTestSchemaBump } from './test-schema-bump';
import { environment } from '../../../../environments/environment';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { activeSaveSlot, saveDatabaseName } from '../save-slots/save-slot-pointer';
import { clearVerifiedBase } from '../sync/verified-base';
import { withSkipMemberIds } from '../save/member-ids';
import { closeAllRestocksOf, closeRestocksOf, runHoldsRestock } from '../save/pit-restock';
import type { YardRecords } from '../../../shared/lib/minigames/yard-tickets';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import type { PmdPickupsRecord } from '../../../shared/types/records/pickups';
import type { ArrivedAs, PmdMissionClaim, PmdSaveBlob, PmdStoryRecord, RescueThanksJournal } from '@singularity/pmd-contracts';
import type { PmdDailyRecord } from '../../../shared/lib/records/daily-records';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';
import type { StoredRestaurantRecord } from '../../../shared/types/records/restaurant';
import type { PmdWardrobeRecord } from '../wardrobe/wardrobe-records';
import type { PmdCraftingRecord } from '../../../shared/lib/records/crafting-records';
import type { PmdBossesTakenRecord } from '../../../shared/lib/boss-taken/boss-taken';
import type { PmdDungeonClearsRecord } from '../../../shared/lib/records/dungeon-clears';
import { isSameCoat, withRecruitAsk, withoutRecruitAsk, type PmdRecruitAsk, type ShinyCoat } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { PmdEggsRecord } from '../../../shared/lib/records/egg-records';
import type { PmdPlaytimeRecord } from '../../../shared/lib/records/playtime-records';
import type { ShopSalesRecord } from '../../../shared/types/records/shop-sales';
import type { LayoutSource } from '../../../shared/lib/run-seeds/run-seeds';
import type { ParkedPitOrder } from '../../../shared/lib/pit-order/pit-order';
import type { FoodRestockRecord } from '../../../shared/lib/records/food-restock';
import type { ShopBuybackRecord } from '../../../shared/lib/records/shop-buyback';
import type { LateNumber } from '../../../shared/lib/registry/late-number';
import { SaveDatabaseClosedService, closedSaveGuard, watchSaveCollections, watchSaveConnection, type SaveClosedDetail, type SaveClosedVia } from './save-database-closed';
import { SaveOpenPutAwayService } from './save-open-put-away';
import { SaveReopen, boundedReopen, reopenTag, whenVisible, type SaveConnection, type SaveReopenOutcome } from './save-database-reopen';
import { SAVE_DELETED_REPORT, SaveDatabaseDeletedService, isSaveStorageDeletedError } from './save-database-deleted';
import { SAVE_STORAGE_UNAVAILABLE_REPORT, isQuotaExceededError, saveStorageUnavailable, type SaveStorageUnavailable } from './save-storage-unavailable';
import type { FoldOrphan, SaveFold } from './save-fold';
import { storedDocOnConflict } from './stored-doc-on-conflict';
import { repairDexNumbers, type DexNoRepair } from './dex-no-repair';
import { LEVEL_CAP_REPAIR_REPORT, repairLevelsOverCap, repairedAny, type LevelCapRepair } from './level-cap-repair';
import { trackBackgroundChunkLoad } from '../../../shared/lib/util/background-chunk-loads';
import { mintId } from '../../../shared/lib/util/mint-id';
import { RunStateEvents } from './run-state-events';
import { UnlockEvents } from './unlock-events';
export type {
    PmdFurnitureTransfer,
    PmdFurnitureTransferDirection,
    PmdFurnitureTransferOutcome,
    PmdGrantOutcome,
    PmdInstall,
    PmdPendingGrant,
    PmdTrade,
    PmdUnlockLedgerRow,
    QuizAnswer,
} from './local-row-types';
import { SAVE_INDEXED_DB } from './save-indexed-db';


/**
 * Structured story record (doc 14 §8): typed, arc-scoped persistence behind
 * StoryStateService. The flat `storyFlags` stays for legacy/simple gates;
 * new story systems read/write this record.
 *
 * Re-exported from the sync contract rather than declared twice. Two
 * independently maintained copies of this shape is precisely what doc 21 §3.6
 * is about: the wire schema silently dropped whatever the local one had grown.
 * `PmdStoryRecordSchema` is `.passthrough()`, so the type also admits the
 * `standing`/`tokens`/`keys` fields docs 20/21 add later — a client can write
 * them before the contract names them and they still survive a cloud restore.
 */
export type { PmdStoryRecord };

export interface PmdProfile {
    id: string;
    teamName: string;
    quizCompletedAt?: string | null;
    /**
     * The HERO's nature once a hero exists; before that, the first sitting's
     * verdict waiting on the starter choice. A retake never writes it, and a
     * starter chosen outside the nature's pair leaves it null. Read through
     * `heroNature` (`shared/lib/save-repair/hero-nature.ts`): a save from
     * before 2026-12-03 may hold a retake's nature here.
     */
    quizNature?: string | null;
    money: number;
    /** Persian Bank balance (absent = 0) — safe from the collapse penalty. */
    bankMoney?: number;
    rankPoints: number;
    storyFlags: Record<string, boolean>;
    /** Structured story state (absent = nothing seen). */
    story?: PmdStoryRecord;
    /** The quiz starter — the body the human woke up in (doc 13 §13). */
    heroRosterId?: string | null;
    /** The one-time post-quiz partner pick (doc 13 §13). */
    partnerRosterId?: string | null;
    settings?: Record<string, string | number | boolean>;
    /**
     * A home deed whose loan has left the vault but whose tier may not have
     * reached `pmdHome` yet (profile schema v5). Written in the same patch
     * as the debit — same document, one atomic write — so a process killed
     * between the two halves of a purchase leaves proof the money moved.
     * `SaveService.recoverDeedPurchase()` reads it against the home and
     * refunds or clears; see `shared/lib/save-repair/deed-recovery.ts`.
     *
     * Typed loosely because the stored field is free-form and a settled
     * purchase clears it to `{}`; `readDeedReceipt` is the only reader.
     */
    deedPurchase?: Record<string, unknown>;
    /**
     * Rescue thank-yous sent and received (profile schema v6), keyed and
     * shaped as pmd-contracts' `RescueThanksJournal` — the type the cloud
     * save carries. The stored field is free-form, so `readThanksJournal`
     * re-validates it on every read and refuses one it cannot fully parse.
     */
    rescueThanksJournal?: RescueThanksJournal;
    /**
     * Move ranks (profile schema v7, doc 87 §5): the team's rank points per
     * move dex id, 0 to 250. Read through `moveRankPointsOf`, written only
     * by `SaveService.bankMoveRankPoints`. Absent = no points.
     */
    moveRanks?: Record<string, number>;
    /**
     * DEAD (profile schema v4). A second, spend-only ticket ledger that used
     * `BALANCE.dojoTicketCapPerDay` as a SPEND cap while the dojo record used
     * the same constant as an EARN cap — two counters, one number, neither
     * aware of the other, and its `'maze'` arm never had a caller. There is
     * one ledger now (`pmdTownRecords.dojo`, shared/lib/records/dojo-tickets).
     *
     * Nothing reads or writes this. It stays declared because dropping the
     * field from `pmdProfileSchema` costs a schema version and a migration to
     * delete data that is already ignored — an existing save simply carries a
     * few stale bytes, and a fresh one never writes them.
     */
    activityTickets?: Record<string, unknown>;
    updatedAt: string;
}

export interface PmdRosterEntry {
    id: string;
    species: string;
    dexNo: number;
    level: number;
    xp: number;
    moves: string[];
    /** Remaining PP parallel to `moves`; absent = fully rested. */
    pp?: number[];
    /**
     * Move links (doc 30 §1.6): one flag per GAP in `moves` — `moveLinks[i]`
     * true means slot i chains into slot i+1, so casting slot i spends both
     * on one turn. Absent = nothing linked. Never trusted raw: every reader
     * goes through `normalizeMoveLinks`, which trims it to the moveset it
     * actually has and cuts any chain past `BALANCE.maxLinkedMoves`.
     *
     * Travels with the cloud save, by the rule of `iqSkillsOff` below: links
     * that arrive win, all false included, and an entry without any leaves
     * this device's alone (`withRosterLocal`).
     */
    moveLinks?: boolean[];
    heldItem?: string | null;
    /**
     * The held item is STUCK (Sticky Trap, doc 30 §1.4; schema v7). It can't
     * be taken back, swapped, given away, shaken loose or sold — a Cleanse
     * Orb is the only way off. Absent = clean.
     */
    heldItemSticky?: boolean;
    /** 0 = leader, 1-2 = active party, -1 = storage. */
    partySlot: number;
    isBossRecruit: boolean;
    /** Pit prize legendaries wear their shiny coat (doc: pit-config). */
    shiny?: boolean;
    /** IQ points (0–999) raised by feeding Gummis; absent = 0 (doc 16). */
    iq?: number;
    /** 'M'/'F' for gendered species; absent = genderless (gates gender evos, doc 16). */
    gender?: 'M' | 'F';
    /**
     * Permanent stat boosts from vitamins (Protein/Iron/Calcium/Zinc, doc 06
     * §4) — applied on top of computed stats at dungeon entry; absent = none.
     */
    statBoosts?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp', number>>;
    /**
     * Server uuid it was withdrawn under (schema v6); absent = local-born.
     */
    vaultId?: string;
    recruitedAt: string;
    /**
     * Guild Register seal (doc 28, schema v6). Absent/false = unregistered:
     * fully playable solo, but barred from battles against other players.
     * Set together with the id rewrite to the server uuid.
     */
    registered?: boolean;
    /** When the register sealed it (absent while unregistered). */
    registeredAt?: string;
    /**
     * The register uuid a server-granted wild recruit was reserved under
     * (doc 28 §3.1.4, schema v9). Set only by accepting a slot grant, and
     * then equal to `id`; absent on everything else, which is what every
     * Pokémon recruited before the protocol, offline or unsealed means. A
     * marker, never a seal (`registered` is that) and never evidence: the
     * register only redeems the grant named by its own keys.
     */
    acquisitionKey?: string;
    /**
     * The exact form it arrived as from another game, where PMD shows it as
     * its species (schema v10; `ArrivedAs` in pmd-contracts): a Minecraft
     * Unown B is an Unown with `{ id: 'unownb', name: 'Unown-B' }`. It
     * drives art (`arrivedFormVariant`) and the "Shown as …, arrived as …"
     * line, nothing else. Copied from the register row on a Bring; cleared
     * when it evolves, since the form named belongs to the species it was.
     */
    arrivedAs?: ArrivedAs;
    /**
     * The nature of the quiz sitting that brought this starter (schema v11),
     * only when the species is one of the two that nature suits
     * (`quizNatureFor`). Absent = none known. Read through `natureOf`
     * (`shared/lib/save-repair/hero-nature.ts`), never raw: the hero's nature
     * is the profile's `quizNature`, and a save from before v11 has only that.
     *
     * Local for now: `PmdRosterEntrySchema` does not declare it, so a cloud
     * push strips it and a restored retake starter shows no nature.
     */
    quizNature?: string;
    /**
     * The name the player gave it (schema v12), 1 to `NICKNAME_MAX_LENGTH`
     * characters and already through `checkNickname`. Absent = called by its
     * species. Every surface that names this Pokémon reads `pokemonName`
     * (`shared/lib/team/pokemon-nickname.ts`); species stays the identity
     * (sprites, stats, evolution), and evolving keeps the nickname.
     *
     * Travels with the cloud save: `PmdRosterEntrySchema` declares it
     * (`@singularity/pmd-contracts`, at most 10 characters, the same bound
     * as the RxDB field), so neither this client's restore
     * (`SaveService.importBlob`) nor an api-time built on that contract
     * strips it. An api-time still on an older pmd-shared drops it on PUT.
     */
    nickname?: string;
    /**
     * Starred at Chansey (schema v13, owner 2026-12-06): sorts first in the
     * box under every sort and fills the Favorites tab. `true` or absent,
     * never `false` (`SaveService.setFavorite` deletes the key to unstar).
     *
     * Travels with the cloud save (owner): `PmdRosterEntrySchema` declares
     * it as `true` or absent, kept the same way as `nickname`, and a `false`
     * would be refused there rather than stored.
     */
    favorite?: true;
    /**
     * The forme it is kept in and enters dungeons in (schema v14): the dex
     * forme suffix, the species catalogue's `forme` ('Pirouette' for a
     * Meloetta). Absent = its base forme (Aria, for that Meloetta), never an
     * empty string (`SaveService.setForme` deletes the key for the base).
     *
     * Travels with the cloud save: `PmdRosterEntrySchema` declares it
     * (`@singularity/pmd-contracts`, 1 to 24 characters, the same bound as
     * the RxDB field), kept the same way as `nickname`. Which formes are legal
     * for a species is the client's call, so this is read only through
     * `entryFormeSpecies` / `townFormeChoices`
     * (`shared/lib/pokemon-data/battle-formes.ts`), never raw.
     */
    forme?: string;
    /**
     * The IQ skills the player switched off for it (schema v15, owner
     * 2026-12-10; Discord asked for Gap Prober and Item Catcher above all):
     * still learned and still listed, no effect in a dungeon (or at the
     * Kecleon counter, for Haggler) until switched back on. Absent or empty =
     * every skill on: absent when none was ever switched, empty once the last
     * one came back on (`SaveService.setIqSkillOn`). Read through
     * `normalizeIqSkillsOff`, never raw.
     *
     * Travels with the cloud save: `PmdRosterEntrySchema` declares it, and a
     * list that arrives, empty or not, replaces this device's. An entry that
     * arrives without one leaves it alone (`withRosterLocal`).
     */
    iqSkillsOff?: string[];
    /**
     * Its look (schema v16, player request 2026-12-15): alt n of
     * SpriteCollab's alternate colors for its species, picked at Chansey's
     * desk. Absent = its usual colors, never 0 (`SaveService.setLook`
     * deletes the key). Cosmetic, and kept through an evolution (alt 1 of
     * the new species). Read through `lookForm` / `lookChoices`
     * (`shared/lib/pokemon-data/altcolor-look.ts`), never raw.
     *
     * Local for now: `PmdRosterEntrySchema` does not declare it, so a cloud
     * push strips it and a restore on another device shows the usual colors.
     */
    look?: number;
    /**
     * A Spinda's spot seed (schema v17, doc 94 §7): the 32-bit seed, 1 to
     * 0xFFFFFFFF, its own spot pattern is painted from. Rolled once when a
     * Spinda joins (`SaveService.addToRoster`, from `crypto`, never the
     * gameplay stream) unless the caller hands one over, and pinned by
     * `adoptRegisteredId` before a seal re-keys the entry, so the pattern
     * never changes. Only Spinda carries one; a Spinda saved before v17 has
     * none and derives it from its id. Read through `spotSeedOf`
     * (`shared/lib/sprites/spot-seed.ts`), never raw.
     *
     * Travels with the cloud save: `PmdRosterEntrySchema` (pmd-contracts)
     * declares it, so a push carries it and a restore on another device
     * paints the same spots.
     */
    spotSeed?: number;
    /**
     * The Pokémon it is fused with (schema v18, doc 113 §4), by roster id and
     * species; absent = not fused. This note is the whole fusion: the partner
     * stays on the roster as it is, so taking the key off separates the two
     * (`SaveService.setFusedWith`). Read through `entryFormeSpecies`
     * (`shared/lib/pokemon-data/battle-formes.ts`), never raw, and removed
     * when it is no longer true (`SaveService.endFalseFusions`).
     *
     * Travels with the cloud save: `PmdRosterEntrySchema` declares it, and an
     * entry that arrives without one is not fused.
     */
    fusedWith?: FusionNote;
    /**
     * How it joined (doc 28 §3); absent reads as 'unfiled' (pre-v6 saves).
     * 'vault' means withdrawn from the Trade Post — server-minted and
     * verified (doc 24 §5), and the only kind that may go back out
     * through the Post.
     */
    origin?: RosterOrigin;
}

/**
 * Where a roster entry came from (doc 28 §3) — 'unfiled' when unknown.
 *
 * `quiz`, `partner`, `wild`, `boss`, `raid`, `pond`; `vault` = withdrawn
 * from the Trade Post (doc 24 §5), server-minted; `brobot` = brought over
 * from the Twitch bot (brobot migration plan §4), server-minted; `unfiled`.
 *
 * Derived from the shared save contract rather than restated here. Every
 * roster entry round-trips through `PmdRosterEntrySchema.origin` on cloud
 * sync, so the two lists have to agree exactly — and while this was a
 * hand-kept copy, the contract gaining a value made the restore path stop
 * compiling until someone edited this file to match. One list, in the
 * contract, and this type follows it.
 */
export type RosterOrigin = NonNullable<PmdSaveBlob['roster'][number]['origin']>;

/** Local-only return manifest. Never included in the canonical cloud blob. */
export const TUTORIAL_SKIP_ACTIVITY = 'tutorial-skip';
export const TutorialSkipSettlementSchema = z.object({
    id: z.uuid(),
    runInstanceId: z.uuid().optional(),
    money: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    goods: z.array(z.object({
        itemId: z.string().min(1).max(64), qty: z.number().int().min(1).max(2147483647),
        stickyQty: z.number().int().min(0).max(2147483647),
        destination: z.enum(['bag', 'storage', 'owed']).optional(),
    }).strict().refine(row => row.stickyQty <= row.qty)).max(256),
    members: z.array(z.object({
        id: z.string().min(1).max(64), level: z.number().int().min(1).max(100),
        xp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        moves: z.array(z.string().min(1).max(64)).max(4),
        pp: z.array(z.number().int().min(0)).max(4).optional(),
        moveLinks: z.array(z.boolean()).max(3).optional(),
    }).strict()).max(32),
}).strict().refine(value => new Set(value.goods.map(row => row.itemId)).size === value.goods.length &&
    new Set(value.members.map(row => row.id)).size === value.members.length);
export type TutorialSkipSettlement = z.infer<typeof TutorialSkipSettlementSchema>;
/** The same skip, whatever destinations recovery has chosen and whichever of its members the register has named anew since. */
export function sameTutorialSkip(a: TutorialSkipSettlement, b: TutorialSkipSettlement, idOf: (id: string) => string): boolean {
    const captured = (skip: TutorialSkipSettlement) => JSON.stringify({ ...withSkipMemberIds(skip, idOf),
        goods: skip.goods.map(({ destination: _destination, ...row }) => row) });
    return captured(a) === captured(b);
}
export function tutorialSkipCompletedFlag(id: string): string { return `tutorial.skip.completed.${id}`; }
export function tutorialSkipInstanceFlag(id: string): string { return `tutorial.skip.instance.${id}`; }
export function tutorialSkipGrantId(id: string, itemId: string): string { return `loot:tutorial-skip:${id}:${itemId}`; }
export function tutorialSkipGrantOwner(id: string): string | null {
    if (!id.startsWith('loot:tutorial-skip:')) return null;
    const candidate = id.slice('loot:tutorial-skip:'.length).split(':')[0];
    return z.uuid().safeParse(candidate).success ? candidate : '';
}

export interface PmdBagEntry {
    itemId: string;
    qty: number;
    /** Storage only (schema v1): over-cap deliveries, withdraw-only. */
    lockedQty?: number;
    /** Storage only: atomic pending-collapse credits. */
    collapseReceipts?: Record<string, boolean>;
    /** Local-only skip credits; retained even at qty zero until completion. */
    tutorialSkipReceipts?: Record<string, boolean>;
    /**
     * Bag only (schema v1, doc 30 §1.4): how many of `qty` are stuck. The
     * row stays a multiset — the stack layout is derived from (qty,
     * stickyQty) by `splitIntoStacks`, so no save can hold an over-cap or
     * otherwise impossible stack. Absent = nothing stuck, which is what
     * every pre-sticky save means.
     */
    stickyQty?: number;
}


export type PmdMissionStatus = 'accepted' | 'completed' | 'claimed';

export interface PmdMissionDoc {
    /** Mission id (unique per board day). */
    id: string;
    boardDate: string;
    missionJson: Record<string, unknown>;
    status: PmdMissionStatus;
    progress: Record<string, boolean>;
    acceptedAt: string;
    /**
     * What the turn-in paid (doc 82 §9, schema v1), written in the same patch
     * as the flip to `claimed`. Absent on a doc claimed before v1, or restored
     * from a blob a server on the old contract stripped: that reads as plain
     * "Claimed".
     */
    claim?: PmdMissionClaim;
}

export interface PmdProgress {
    id: string;
    /**
     * Doc 21 §3.4: a permissive upper bound over `unlockedIds`, kept only
     * because api-time's rescue sanity check reads it from the synced blob.
     * Never the unlock rule — ask `ProgressService.isUnlocked(dungeonId)`.
     */
    highestUnlockedIndex: number;
    clearedIds: string[];
    /** Doc 21 §3.5: every dungeon this save may enter. Absent = pre-web save. */
    unlockedIds?: string[];
    /** Doc 21 §2.2: every region arrived at. Absent = pre-web save. */
    arrivedRegionIds?: string[];
    /** dungeonId → ISO timestamp of the first clear (doc 08 §1 silhouette reveal). */
    firstClearedAt?: Record<string, string>;
    updatedAt: string;
}

export type PmdRunStatus = 'active' | 'awaiting-rescue';

/** Per-member vitals snapshotted at floor boundaries (doc 09 §1 runState). */
export interface PmdRunPartyMember {
    rosterId: string;
    hp: number;
    maxHp: number;
    /** Remaining PP parallel to the member's move list. */
    pp: number[];
    /** Turns left on each cure berry's guard (doc 07 §6). Absent = none up. */
    guards?: BerryGuardTurns;
    /** The two-turn move it was charging, and its aim (doc 83 §3.8). Absent = none. */
    charge?: ParkedCharge;
    /** What it holds, while `handLive`. The Pit says it on its copies (`PmdPitPartyMember`). */
    heldItem?: string | null;
    /**
     * This row, not the roster member's slot, says what it holds: it was
     * saved with the run in play (`save/parked-hands.ts`). Absent = the
     * roster does.
     */
    handLive?: boolean;
    /**
     * On the leader's row: the partners that fainted on the way, who are in no
     * row of their own, by roster id. A collapse takes from their hands too
     * (`save/collapse-hands.ts`). Absent = none.
     */
    fallen?: string[];
    /**
     * What the collapse of this run takes from this member. Drawn once and
     * written here before anything is taken; empty once it is, or when nothing
     * was drawn. Absent = not drawn.
     */
    taken?: CollapseTaken;
}

/** What a collapse takes from one member (`save/collapse-hands.ts`). */
export interface CollapseTaken {
    /** The item out of its hands. */
    heldItem?: string;
    /** Its fusion, by the partner's roster id: the tool that made it was lost with the bag (doc 113). */
    fusedWith?: string;
}

/** Pit copies snapshot their WHOLE in-run identity (level/moves/xp). */
export interface PmdPitPartyMember {
    rosterId: string;
    species: string;
    dexNo: number;
    level: number;
    xp: number;
    moves: string[];
    /**
     * The copy's own move links (doc 30 §1.6), made on `moves` during the
     * run. Never the roster's: the copy's moveset is not the roster's, and
     * the roster keeps its own links for when the run is over. Absent on a
     * snapshot from before links were parked, which resumes with none.
     */
    moveLinks?: boolean[];
    heldItem?: string | null;
    /**
     * This row, not the roster member's slot, says what the copy holds: it
     * was saved with the run in play (`save/parked-hands.ts`). Absent = the
     * roster does, whatever `heldItem` says here.
     */
    handLive?: boolean;
    /**
     * Its member had left the roster when the run resumed, so what it holds is
     * the copy's own, in no slot, and goes to storage when the run ends.
     */
    handOwn?: boolean;
    /**
     * What such copies held as they fainted, on the leader's row, because a
     * copy that faints leaves the snapshot. Absent = nothing.
     */
    fallenHands?: string[];
    /**
     * Moves this run has bought from the Pit's relearner (doc 97 §3), on the
     * LEADER's row: the limit is the player's, not the copy's, and a partner
     * who faints leaves the snapshot. Absent = none.
     */
    tutorMoves?: number;
    /**
     * The floor of this run's last refill from storage (doc 104 §6), on the
     * leader's row for the same reason. It says two things: that restock is
     * used, and its items are in this row's bag (`save/pit-restock.ts`).
     * Absent = none.
     */
    restockFloor?: number;
    /**
     * The order this run's dungeons come in (doc 106 §5.3, `pitRunOrderOf`):
     * the game day it began on and its rule, on the leader's row. Absent =
     * the main quest's order, which every run parked before them is on. The
     * row's own `pitOrder` goes first; this is what older games read.
     */
    pitDay?: string;
    pitRule?: number;
}

/** What a run's shortcuts skipped (doc 105): all the floors so far, and the floor the last one came out on. */
export interface PmdRunShortcuts {
    skipped: number;
    landing: number;
}

/**
 * A story guest standing with the team at the park (v19, bug #7010): the
 * Silent Chasm's Tyranitar, the Paths' Chime, Jirachi and Tyranitar. The
 * guest walks later floors only in the scene's memory (`allyCarry`), so
 * without this a resumed run lost it.
 */
export interface PmdRunStoryGuest {
    /** The guest's `StoryGuestDef.id`, e.g. `story-guest-tyranitar`. */
    id: string;
    level: number;
    hp: number;
    maxHp: number;
    moves: string[];
    /** Remaining PP parallel to `moves`. */
    pp: number[];
    /** The guest's own move links (doc 30 §1.6), one per gap in `moves`. */
    moveLinks?: boolean[];
    /** Turns left on each cure berry's guard (v22, doc 07 §6). Absent = none up. */
    guards?: BerryGuardTurns;
}

/**
 * A parked run as it reads against TODAY's dungeon lengths (2026-10-26
 * floor rebalance). Floor counts are authored now and most got shorter, so a
 * run parked deeper than its dungeon's boss floor has walked every floor the
 * dungeon still has: it reads as standing at the boss floor (`parkedFloorFor`),
 * and `launchFrozenRun` resumes it on the last regular floor, one staircase
 * from the boss. The board, the SOS code and the resume all read this one
 * value, so none of them can name a floor that no longer exists.
 *
 * Read-side, not a schema migration: `floorNumber` keeps its type and range,
 * the clamp is idempotent, and the stored row is rewritten by the next
 * quicksave anyway. The Pit, a raid and any id outside the registry keep
 * their own floor rules and pass through untouched.
 */
export function withParkedFloorInRange(state: PmdRunState): PmdRunState {
    const def = getDungeonById(state.dungeonId);
    if (!def) return state;
    const floorNumber = parkedFloorFor(state.floorNumber, def.floors);
    return floorNumber === state.floorNumber ? state : { ...state, floorNumber };
}

/**
 * Mid-run quicksave (doc 05 §4): floor-granular, one parked run per
 * activity (id = dungeonId / 'the-pit') so several expeditions can wait
 * on the hub board at once.
 */
export interface PmdRunState {
    id: string;
    dungeonId: string;
    /** The LAYOUT seed the run's floors are built from (doc 87 §9.2.1). */
    runSeed: number;
    /**
     * The run's public seed (v18): what Share seed shows and an SOS code
     * carries, an int32. Read with `layoutSource` through `runSeedsOf`
     * (`shared/lib/run-seeds`). Absent (a row carried in from an older
     * client) = `runSeed`, played offline.
     */
    publicSeed?: number;
    /** How `runSeed` came from `publicSeed` (v18). Absent = `'offline'`. */
    layoutSource?: LayoutSource;
    floorNumber: number;
    belly: number;
    /**
     * The run's bag, one entry per STACK (doc 30 §1.4) — the same layout the
     * run store holds, parked verbatim so a resumed expedition finds its bag
     * exactly as it left it, sticky piles and all. The schema declares this
     * array's items as opaque objects, which is why `sticky` landed without
     * a version bump; the entries have never been validated field-by-field.
     */
    inventory: { itemKey: string; count: number; sticky?: boolean }[];
    party?: PmdRunPartyMember[];
    turnCount?: number;
    /**
     * Turns spent on the SAVED FLOOR (v6, doc 30 §1.3) — the floor turn limit
     * survives a park. Absent on pre-v6 saves, which resume with a fresh
     * floor clock; that is a gift, not a bug.
     */
    turnsOnFloor?: number;
    /** Hostility on the saved floor; absent on older saves, which resume calm. */
    shopHostile?: boolean;
    /** Cumulative stolen value for the run-end rank penalty; legacy saves default to zero. */
    shopTheftValue?: number;
    status: PmdRunStatus;
    rescueJobId?: number | null;
    /** Persistent identity of this particular frozen run, not its reusable seed. */
    collapseSettlementId?: string;
    /**
     * The whole wallet, in the run from its SOS, or from a chosen Save &
     * leave (owner 2026-12-27), until the player resumes it (v23, owner
     * 2026-12-23): named with the row (`writeRunState`), moved
     * by `SaveService.holdSosWallets` (`save/sos-wallet.ts`). A run an
     * all-clear code thawed keeps it. Absent = frozen before v23, whose
     * wallet never moved.
     */
    walletAtCollapse?: number;
    /** Non-resumable, local-only skip recovery manifest. */
    tutorialSkipSettlement?: TutorialSkipSettlement;
    /** SOS thank-you item (v4): deducted at post, refunded on expiry/cancel. */
    rescueRewardItem?: string | null;
    /**
     * The shareable SOS code this run was frozen with (v9, doc 16 tier 3).
     * Present = the SOS went out as a CODE (no board reachable), so the run
     * waits for an A-OK code rather than for a job row to flip, and the hub
     * can show the code again. Absent = a board SOS, or no SOS at all.
     */
    rescueCode?: string | null;
    /** 'pit' runs resume from pitParty copies, not the roster. */
    mode?: 'story' | 'pit';
    pitParty?: PmdPitPartyMember[];
    /**
     * Looted "x,y" tiles on the current floor — resume must not respawn them.
     * Written and read by `DungeonStateManager` alone, which adds one entry
     * that is no tile: how many wares a shelf that was sold from has left.
     */
    lootedTiles?: string[];
    /**
     * "x,y" → times sprung, for the current floor's traps with a use limit
     * (v15: the Summon Trap, `BALANCE.trapSummonUses`). The floor is rebuilt
     * from its seed on resume with every trap unsprung, so without this a
     * spent trap would be armed again. Absent on older saves = none sprung.
     */
    trapUses?: Record<string, number>;
    /** Money found during the run — run-locked (collapse loses it). */
    money?: number;
    /** ISO week of a parked weekly raid (v5); stale weeks are not resumable. */
    raidWeekKey?: string;
    /**
     * Well rested's max-belly bonus the run started with (v10, doc 58 §4.2),
     * so a resume keeps the bigger belly. Absent on older saves = 0.
     */
    restedBellyBonus?: number;
    /**
     * Max belly the run's apples raised, eaten with the belly full (v16,
     * owner 2026-12-06), so a resume keeps the bigger belly. Absent on older
     * saves = 0.
     */
    maxBellyRaise?: number;
    /**
     * Move rank points the run earned and has not banked into the profile
     * yet (v17, doc 87 §5), by move dex id. Banked at the moments the run
     * banks experience, so this is what a park mid-floor carries. Absent =
     * none (every older save).
     */
    moveRankPoints?: Record<string, number>;
    /**
     * The Zosma café meal the run took (v14, doc 75 §4.3): the dish and its
     * buff's floors left on the parked floor, so a resume keeps both the
     * bigger belly and the floors. Absent = no meal (every older save).
     */
    cafeMeal?: { dish: string; floorsLeft: number };
    /**
     * The story descent this run is (v13, doc 68 §3.9): the boss beat that
     * capped it, or null for the dungeon's full depth. A resume replays it
     * rather than asking the director again, so a run parked at full depth
     * stays full depth when the Keeper's beat falls due meanwhile
     * (`parkedDescentBeat`). Absent on older rows, which infer it.
     */
    storyDescentBeat?: string | null;
    /**
     * The story guest standing with the team at the park (v19, bug #7010).
     * Absent = a row parked before v19, which the scene infers; `null` = no
     * guest was standing; a record = the guest, as it stood.
     */
    storyGuest?: PmdRunStoryGuest | null;
    /**
     * The salt the run's shiny coats rolled on (v20, owner 2026-12-19, epic
     * #85, `floor-contents.ts`): a resume rolls them on it again, so the
     * floors keep their shinies. Absent = a row parked before v20, or a run
     * whose contents replay; its resume rolls the visit's own.
     */
    coatSalt?: number;
    /**
     * The key of the run's number (v25, doc 28 §3.1.4), when `coatSalt` is
     * the number the server gave the run: a resume opens its own run under
     * it. Absent = a row parked before v25, or a run that has none.
     */
    numberKey?: string;
    /**
     * The number a run that started with none was given on its way (v29, doc
     * 28 §3.1.4): the floors from its `fromFloor` on roll on its `coatSalt`,
     * the ones before on the row's own. Absent = none came.
     */
    lateNumber?: LateNumber;
    /**
     * The first game day such a run may ask for a number on its way (v29).
     * Absent = it does not ask: it has one, or a row parked before v29.
     */
    numberAskDay?: string;
    /**
     * Coat draws on the parked floor whose shiny was knocked out (v20), so
     * the resume brings them back plain. Absent = none.
     */
    coatsTaken?: number[];
    /**
     * The boss floor of this run whose boss already joined this save, or
     * whose Pit trial already paid its prize (v21, owner 2026-12-23): a
     * resume fights it again but is offered and paid nothing for it. Or the
     * Pit floor whose mini boss fell (doc 103 §6): a resume finds nobody.
     * Absent = none has; a declined offer leaves it absent.
     */
    bossTakenFloor?: number;
    /**
     * What this run's shortcuts skipped (v26, doc 105 §8): all the floors so
     * far, and the floor the last one came out on. A resume still walks at
     * least half of the way, and its haul and café meal count floors walked.
     * Absent = it took none.
     */
    shortcuts?: PmdRunShortcuts;
    /**
     * The order a Pit run's dungeons come in (v27, doc 106 §5.3): the game
     * day it set out on and its rule, from its first save on, which comes
     * before it has a team to say it on. The main quest's is named by its
     * rule. Absent = a row parked before v27 (`parkedPitOrder`), or no Pit run.
     */
    pitOrder?: ParkedPitOrder;
    /**
     * Roster ids of the members sent home on this run (v28, owner
     * 2026-12-29): each stays in town until the run ends, also when the
     * player put it back on the team meanwhile. Absent = none.
     */
    sentHome?: string[];
    /**
     * Beaten shinies whose question to join has no answer yet (v24): a
     * resume asks again, and the answer takes the question off
     * (`closeRunRecruitAsk`). Absent = none is open.
     */
    recruitAsks?: PmdRecruitAsk[];
    updatedAt: string;
}

/**
 * Town-feature persistence (doc 19) — one doc, id 'main'. Every field is
 * optional: sibling feature tickets extend it with identity migrations.
 * Synced as the save blob's opaque `townRecords` (`z.unknown()` in
 * pmd-contracts), so each record is read through its own tolerant reader.
 */
export interface PmdTownRecords {
    id: string;
    /** ticketId → held count. */
    tickets?: Record<string, number>;
    /** ticketId → per-day earn ledger (doc 21 §4 day-caps). */
    ticketDay?: Record<string, { day: string; earned: number }>;
    quickChatUnlocked?: string[];
    mutedPeers?: string[];
    chatOptIn?: boolean;
    /** Whiscash Pond (doc 27 §7): the Log, tickets, contest, lines. */
    fishing?: PmdFishingRecord;
    /** Play Yard: tickets, per-game tallies, prizes claimed (doc 26 §5). */
    yard?: YardRecords;
    /** Marowak Dojo (dojo-config): belts, clears, tickets. */
    dojo?: PmdDojoRecord;
    /**
     * Daily one-shots (doc 21 §4). Today just the coin flip, mirrored from
     * the server's claim row — the server owns the outcome, this is the copy
     * that makes "today's flip is spent" survive a reload.
     */
    daily?: PmdDailyRecord;
    /** The west-road home's non-layout facts (doc 31 §2.3): the day you slept. */
    home?: PmdHomeRecord;
    /**
     * Spinda's Café (doc 45 §7.3, §16.6): café xp, the pay-once ledger, the
     * Poké budget, the run bank and checkpoints. Written only through
     * `RestaurantRecordsService`; read with `restaurantRecordOf`.
     */
    restaurant?: StoredRestaurantRecord;
    /**
     * The EARNED accessories this player owns (doc 45 §16.7) — game-wide, not
     * the café's, so any facility can grant a hat. Written only through
     * `WardrobeOwnershipService`; read with `wardrobeRecordOf`.
     */
    wardrobe?: PmdWardrobeRecord;
    /**
     * The recipes this player knows (doc 53 §5). Read with `craftingRecordOf`,
     * grown with `learnRecipes`; unknown ids are kept and filtered at display.
     */
    crafting?: PmdCraftingRecord;
    /**
     * Active play time per device (#5150, schema v9). Read with
     * `playtimeRecordOf`, raised with `addPlaytime`, merged with
     * `mergePlaytime`; other devices' entries are kept.
     */
    playtime?: PmdPlaytimeRecord;
    /**
     * Eggs (doc 91 §8, schema v10): the waiting Egg and the hatched ones
     * that bind an egg item. Read with `eggRecordOf`; written only through
     * `EggService` (`features/town`).
     */
    eggs?: PmdEggsRecord;
    /**
     * Bosses that joined, or whose Pit trial paid, and wild shinies that
     * joined, per run and floor (schema v11). Outlives the parked run.
     * Written only through `SaveService.noteBossTaken` and `noteShinyTaken`;
     * read with `wasBossTaken` and `wasShinyTaken`.
     */
    bossesTaken?: PmdBossesTakenRecord;
    /**
     * How often each dungeon was cleared (doc 105 §4, schema v13). Written
     * only through `TownRecordsService.recordDungeonClear`; read with
     * `TownRecordsService.dungeonClears`.
     */
    dungeonClears?: PmdDungeonClearsRecord;
    /**
     * Shop refreshes per day (doc 08 §3.1): tracks cost escalation. Its
     * `food` field is the green counter's food delivery after a dungeon
     * clear, read with `foodRestockOf` (`food-restock.ts`); it does not
     * follow the day. Its `buyback` field is what the player sold each
     * counter today, read with `shopBuybackOf` (`shop-buyback.ts`); it
     * carries its own day.
     */
    shopRefreshes?: {
        dateUtc: string;
        counts: Partial<Record<'items' | 'tms' | 'megas' | 'wares', number>>;
        food?: FoodRestockRecord;
        buyback?: ShopBuybackRecord;
    };
    /**
     * What each Kecleon counter has sold today, per refresh roll — so closing
     * and reopening the dialog does not restock it. Written through the shop
     * dialog; read with `shopSalesRecordOf` (`shop-sales.ts`).
     */
    shopSales?: ShopSalesRecord;
    pendingRegistrations: QueuedRegistration[];
    /**
     * Wild-recruit redemptions not yet confirmed (doc 28 §3.1.9, schema v8).
     * Optional because the town-records defaults fill it on read.
     */
    pendingAcquisitions?: QueuedAcquisition[];
    /**
     * Each yes to a Pokémon until the Pokémon is written and its receipt is
     * had (doc 28 §3.1.16, schema v12). Written through `KeptRecruitsStore`;
     * read with `waitingRowsOf`.
     */
    pendingReceipts?: WaitingRow[];
    pendingReleases: QueuedRelease[];
    pendingRunReports: QueuedRunReport[];
    /** Raid legendaries won while the roster was at cap — still claimable. */
    pendingPrizes: PendingPrize[];
    /** Vault hand-offs already applied (doc 19 §4) — the withdrawal ack ledger. */
    collectedIds?: string[];
    /** Cached signed attestation; honoured until its payload.expiresAt. */
    attestation?: SignedAttestation | null;
    updatedAt?: string;
}

/**
 * What the home records that is NOT its layout (doc 31 §2.3, D2 / §2.1, D4).
 *
 * `sleptDay` is the game day key (`gameDayKey`, #1453; a save from before
 * that may hold a device-local key, healed on read by `TownRecordsService`)
 * the player last slept through in their own bed — the only
 * in-home day advance there is, and what the garden tick reads to decide a
 * night has passed for this player.
 *
 * `garden` is D4's sub-object: the day pointer, the plot's breeding seed and
 * the Garden Ledger. It lives INSIDE this free-form object rather than as a
 * new top-level town-records field, which is exactly what `home` was made
 * free-form for (see the schema's own comment) — so the whole garden ships
 * with no RxDB version bump.
 *
 * `rested` is Well rested (doc 58 §4.2, item 5), the same way: the game day
 * of the last night that ADVANCED `sleptDay` (never a nap), written in the
 * same mutation, and cleared by `TownRecordsService.takeRested` when an
 * expedition spends it.
 */
export interface PmdHomeRecord {
    sleptDay?: string;
    rested?: { day: string };
    garden?: PmdGardenRecord;
    /**
     * Ground pickups' take stamps (ticket #3303, step 6): terrain → node id →
     * the garden day it was taken (`shared/lib/camp-pickups/camp-pickups.ts`). Free-form
     * `home` in the schema, so no version bump; read through `pickupStamps`.
     */
    pickups?: PmdPickupsRecord;
}

/**
 * The player's home on the west-road plot (doc 22 §4): singleton (id
 * 'main'), all fields optional beyond the id. T2a writes tier/visibility;
 * T2b writes rooms (with their placed furniture) and residents.
 */
export interface PmdHome {
    id: string;
    /** Owned tier (home.config HOME_TIERS index); absent = no home yet. */
    tier?: number;
    /**
     * Who may visit (doc 22 §4). T2a's comment sketched `'party' | 'open'`
     * but nothing ever wrote either value; T2c settles on the doc's
     * vocabulary. `normalizeVisibility` still reads the old spellings, so a
     * save written by a half-landed build is never rejected — which is why
     * this needs no schema version bump (the stored type is `string`).
     */
    visibility?: 'private' | 'friends' | 'public';
    /**
     * The camp this base stands on and the structure on it (doc 33 §3, W5a) —
     * `TerrainId` / `HouseId`, stored as plain strings.
     *
     * Deliberately NOT typed to the unions here. This is the STORED shape,
     * which may have been written by a build that shipped a camp this one
     * does not, and the clamps (`sanitizeBaseTerrain`/`sanitizeHouseId`) are
     * what turn a stored string into a terrain we can actually draw — the
     * same arrangement `PlacedItemState` has with `FlowerState`.
     *
     * Absent means "never picked": the deed asks at tier 1, and until then a
     * campsite is a tent on the default ground.
     */
    terrain?: string;
    house?: string;
    /** Terrains whose own flower beds have already been seeded (doc 33 §2). */
    seededTerrains?: string[];
    rooms?: Record<string, unknown>[];
    placed?: Record<string, unknown>[];
    /** Roster ids of the Pokémon living here (doc 22 §7). */
    residents?: string[];
    updatedAt?: string;
}

export interface DatabaseCollections {
    pmdProgress: RxCollection<PmdProgress>;
    pmdProfile: RxCollection<PmdProfile>;
    pmdRoster: RxCollection<PmdRosterEntry>;
    pmdBag: RxCollection<PmdBagEntry>;
    pmdStorage: RxCollection<PmdBagEntry>;
    pmdMissions: RxCollection<PmdMissionDoc>;
    /**
     * The local-only rows, one kind per collection it replaced (doc 74):
     * read and written through `localRows(pmdLocal, kind)`, never directly.
     */
    pmdLocal: RxCollection<PmdLocalRow>;
    pmdRunState: RxCollection<PmdRunState>;
    pmdHome: RxCollection<PmdHome>;
    pmdTownRecords: RxCollection<PmdTownRecords>;
}

type MyDatabase = RxDatabase<DatabaseCollections>;

/**
 * The shape `optionalCollection()` promises: enough of RxCollection to read
 * every document and to replace the set on restore. Deliberately untyped past
 * that — the docs are opaque to the sync layer (doc 21 §3.6).
 */
export type OpaqueCollection = RxCollection<Record<string, unknown>>;

/**
 * Every save collection, its schema and its migrations. Exported so
 * database.schema-migrations.spec.ts can hold each collection to the rule RxDB
 * enforces only at runtime, on a player's machine: a schema at version N needs a
 * strategy for every version 1..N. v6 of pmdTownRecords shipped without one on
 * 2026-09-28 and no existing save could open (RxDB DM4).
 *
 * At most 13 of them (`save-collection-cap.spec.ts`): rxdb 17's free tier
 * opens no more (doc 74 §1). A local-only record is a `pmdLocal` kind, and a
 * name in `RETIRED_SAVE_COLLECTIONS` is never registered again.
 *
 * The logger went unused when `quizAnswers`, whose strategy logged, became a
 * `pmdLocal` kind (doc 74); the parameter stays for its callers.
 */
export function saveCollections(_logger?: Pick<LoggerService, 'info'>) {
    return {
        pmdProgress: {
            schema: pmdProgressSchema,
            // v1 added optional firstClearedAt; v2 added optional
            // unlockedIds + arrivedRegionIds (doc 21 §3.5) — both
            // backfilled lazily on first read by ProgressService, so
            // both steps are the identity transform.
            migrationStrategies: { 1: (d: unknown) => d, 2: (d: unknown) => d },
        },
        pmdProfile: {
            schema: pmdProfileSchema,
            // v1 added optional settings; v2 added optional bankMoney (absent = 0);
            // v3 added optional story/heroRosterId/partnerRosterId (backfilled
            // lazily by StoryStateService.cast()); v4 added optional
            // activityTickets (absent = nothing spent today); v5 added
            // optional deedPurchase (absent = no deed loan in flight, which
            // is what every save that predates the receipt means); v6 added
            // optional rescueThanksJournal (absent = no thank-you ever sent
            // or received); v7 added optional moveRanks (doc 87 §5: absent =
            // no rank points, which no older save had) — all optional, so
            // every step is the identity transform.
            // (#436 added a `6:` here, meant for pmdTownRecords. Production
            // ignores a strategy past the schema's version; RxDB's dev-mode
            // rejects the whole collection for it (COL12), and so does
            // database.schema-migrations.spec.ts now.)
            migrationStrategies: {
                1: (d: unknown) => d,
                2: (d: unknown) => d,
                3: (d: unknown) => d,
                4: (d: unknown) => d,
                5: (d: unknown) => d,
                6: (d: unknown) => d,
                7: (d: unknown) => d,
            },
        },
        pmdRoster: {
            schema: pmdRosterSchema,
            // v1 pp … v10 arrivedAs — every step optional and every
            // strategy the identity; see `pmdRosterMigrations` for
            // which version added what and why none of them reshape
            // a stored Pokémon.
            migrationStrategies: pmdRosterMigrations,
        },
        pmdTownRecords: {
            schema: pmdTownRecordsSchema,
            // v1 added optional `daily` (the coin flip's mirrored
            // claim row). Absent = never flipped, which is exactly
            // what a save that predates the daily cycle means, so
            // the identity transform IS the migration.
            // v2 added optional `home` (doc 31 §2.3: the day you last
            // slept in your own bed). Absent = never slept, which is
            // what every save that predates the bed means — identity
            // again.
            // v3 added optional `shopRefreshes` (doc 08 §3.1). Absent =
            // no refresh taken today — identity once more. This one
            // was missed when the feature shipped and cost a day of
            // rejected writes; see the schema comment.
            // v4 added optional `restaurant` (doc 45 §7.3). Absent =
            // never cooked — identity.
            // v5 added optional `wardrobe` (doc 45 §16.7). Absent =
            // no earned accessory owned — identity.
            // v6 added optional `shopSales` (the Kecleon sold ledger,
            // 2026-09-27). Absent = nothing sold today — identity.
            // v7 added optional `crafting` (doc 53 §5, the known
            // recipes). Absent = no recipe known — identity.
            // v8 added optional `pendingAcquisitions` (doc 28 §3.1.9,
            // the wild-recruit redemption queue). Absent = nothing
            // waiting — identity.
            // v9 added optional `playtime` (#5150, active seconds per
            // device). Absent = no play counted yet — identity.
            // v10 added optional `eggs` (doc 91 §8). Absent = no Egg
            // ever received — identity.
            // v11 added optional `bossesTaken` (owner 2026-12-23, bosses a
            // resumed run may not give twice). Absent = none noted — identity.
            // v12 added optional `pendingReceipts` (doc 28 §3.1.16, each yes
            // to a Pokémon until it is settled). Absent = none waits — identity.
            // v13 added optional `dungeonClears` (doc 105 §4, how often each
            // dungeon was cleared). Absent = none counted yet — identity.
            migrationStrategies: {
                1: (d: unknown) => d,
                2: (d: unknown) => d,
                3: (d: unknown) => d,
                4: (d: unknown) => d,
                5: (d: unknown) => d,
                6: (d: unknown) => d,
                7: (d: unknown) => d,
                8: (d: unknown) => d,
                9: (d: unknown) => d,
                10: (d: unknown) => d,
                11: (d: unknown) => d,
                12: (d: unknown) => d,
                13: (d: unknown) => d,
            },
        },
        pmdBag: {
            schema: pmdBagSchema,
            // v1 added optional stickyQty (doc 30 §1.4) — see
            // `pmdBagMigrations` for why it is the identity.
            migrationStrategies: pmdBagMigrations,
        },
        pmdStorage: {
            schema: pmdStorageSchema,
            // v1 added optional lockedQty (over-cap deliveries)
            migrationStrategies: { 1: (d: unknown) => d, 2: (d: unknown) => d, 3: (d: unknown) => d },
        },
        pmdMissions: {
            schema: pmdMissionSchema,
            // v1 added the optional `claim` record (doc 82 §9). Absent = a
            // doc claimed before it, or never claimed — identity. v2 renamed
            // its `items` to `rewardItemIds`; see `pmdMissionMigrations`.
            migrationStrategies: pmdMissionMigrations,
        },
        // New at version 0 (doc 74): the six local-only collections'
        // rows, one kind each, so the save opens within rxdb 17's cap
        // of 13. A save that predates it has its six collections folded
        // in on its first open (`saveFolds()`); a new save starts empty.
        // A new local-only record is a new kind here, never a new
        // collection (doc 74 §4.4).
        pmdLocal: {
            schema: pmdLocalSchema,
        },
        pmdHome: {
            schema: pmdHomeSchema,
            // v1 (T2b) retyped `residents` from records to roster
            // ids. Nothing had written the field yet, so the
            // identity passthrough every other collection uses is
            // the whole migration.
            // v2 (W5a) added optional `terrain`/`house`. Absent = the
            // player has never been asked which ground they want,
            // which is exactly what every save that predates the
            // deed's question means — identity again, and the
            // registries' defaults do the rest.
            migrationStrategies: { 1: (d: unknown) => d, 2: (d: unknown) => d },
        },
        pmdRunState: {
            schema: pmdRunStateSchema,
            // v1 added optional party vitals + turnCount;
            // v2 added optional mode + pitParty (multi-run parking);
            // v3 added optional lootedTiles (no floor-loot respawn);
            // v4 added optional rescueRewardItem (SOS thank-you);
            // v5 added optional raidWeekKey (weekly raid staleness);
            // v6 added optional turnsOnFloor (floor turn limit, G6);
            // v7 added optional shopHostile (keep retaliation on resume);
            // v8 added optional shopTheftValue (keep the run-end rank penalty);
            // v9 added optional rescueCode (an SOS posted as a shareable
            // code rather than to the board — absent means the run was
            // frozen before codes existed, i.e. a board SOS, which is
            // exactly what those saves are);
            // v10 added optional restedBellyBonus (Well rested, doc 58 §4.2 —
            // absent means the run was not rested, which those saves were not)
            // v13 added optional storyDescentBeat (the descent a parked run
            // resumes as — absent means a row parked before it, which
            // `parkedDescentBeat` infers from the floor)
            // v14 added optional cafeMeal (a Zosma café meal, doc 75 §4.3 —
            // absent means the run took no meal, which those saves did not)
            // v15 added optional trapUses (a Summon Trap's spent uses on the
            // parked floor — absent means none was sprung, which is what a
            // floor resumed from those saves has always assumed)
            // v16 added optional maxBellyRaise (the apples' max-belly raise,
            // owner 2026-12-06 — absent means none, which no older run had)
            // v17 added optional moveRankPoints (unbanked move rank points,
            // doc 87 §5 — absent means none, which no older run earned)
            // v18 added optional publicSeed + layoutSource (the layout salt,
            // doc 87 §9.2.3 — every older row played its runSeed unsalted,
            // so it gets publicSeed = runSeed and 'offline', which it was)
            // v19 added optional storyGuest (the story guest standing at the
            // park, bug #7010 — absent means parked before it, which the
            // scene infers)
            // v20 added optional coatSalt + coatsTaken (a resume keeps the
            // floors' shiny coats, owner 2026-12-19 — absent means parked
            // before it, whose resume rolls fresh coats as it always did)
            // v21 added optional bossTakenFloor (a boss that joined, or a Pit
            // trial that paid, is not offered again on a resume, owner
            // 2026-12-23 — absent means none has)
            // v22 added optional storyGuest.guards (a cure berry's guard on
            // the story guest, doc 07 §6 — absent means none was up)
            // v23 added optional walletAtCollapse (the wallet goes down with a
            // team that sends an SOS, owner 2026-12-23 — absent means frozen
            // before it, whose Poké is still in the wallet)
            // v24 added optional recruitAsks (a beaten shiny's question to
            // join, still unanswered: absent means none is open)
            // v25 added optional numberKey (the run's number, doc 28 §3.1.4:
            // absent means the run has none)
            // v26 added optional shortcuts (floors a run's shortcuts skipped,
            // doc 105: absent means it took none, which no older run did)
            // v27 added optional pitOrder (the order a Pit run set out in, doc
            // 106 §5.3: absent means parked before it, whose order its leader's
            // row says, `parkedPitOrder`)
            // v28 added optional sentHome (the members sent home on the run:
            // absent means none, which no older run could do)
            // v29 added optional lateNumber + numberAskDay (a run number that
            // came on the way, doc 28 §3.1.4: absent means none did, and that
            // the run does not ask)
            migrationStrategies: {
                1: (d: unknown) => d,
                2: (d: unknown) => d,
                3: (d: unknown) => d,
                4: (d: unknown) => d,
                5: (d: unknown) => d,
                6: (d: unknown) => d,
                7: (d: unknown) => d,
                8: (d: unknown) => d,
                9: (d: unknown) => d,
                10: (d: unknown) => d,
                11: (d: unknown) => d,
                12: (d: unknown) => d,
                13: (d: unknown) => d,
                14: (d: unknown) => d,
                15: (d: unknown) => d,
                16: (d: unknown) => d,
                17: (d: unknown) => d,
                18: pmdRunStateSeedsMigration,
                19: (d: unknown) => d,
                20: (d: unknown) => d,
                21: (d: unknown) => d,
                22: (d: unknown) => d,
                23: (d: unknown) => d,
                24: (d: unknown) => d,
                25: (d: unknown) => d,
                26: (d: unknown) => d,
                27: (d: unknown) => d,
                28: (d: unknown) => d,
                29: (d: unknown) => d,
            },
        },
    };
}

/**
 * The folds that move a pre-merge save's six local-only collections into
 * `pmdLocal` (doc 74 §5), in `RETIRED_SAVE_COLLECTIONS`' order: quiz,
 * install, unlock, transfer, trade, grant. Grants go last, so a fold that
 * fails partway leaves the owed items in their own collection longest.
 *
 * Run by `openSaveDatabase` on every open, after the collections are open
 * and migrated and before `ready`; on a save already folded each one costs
 * one read of the internal store. They stay in the code for good (§5.6): a
 * save last opened before the switch can come back months later.
 */
export function saveFolds(): SaveFold[] {
    return RETIRED_SAVE_COLLECTIONS.map(retired => ({
        from: retired.name,
        into: 'pmdLocal',
        kind: retired.kind,
        ref: row => row['id'] as string,
        precedence: foldRank(retired.precedence),
    }));
}

/**
 * The schema version of each collection the storage serves, for
 * `retireMigratedStorage`: this build's collections at their versions, and
 * every retired collection above any version it was ever stored at. So the
 * fold's removal of a retired collection (doc 74 §5.2 step 4) deletes its
 * IndexedDB databases too, as a migration's removal of an old version does,
 * and a tab still on the pre-merge build is told its save moved (the
 * "save closed, reload" prompt) rather than left on a collection RxDB took
 * away under it (doc 74 §5.5).
 */
export function saveStorageVersions(creators: Readonly<Record<string, RxCollectionCreator>>): Record<string, number> {
    return {
        ...Object.fromEntries(RETIRED_SAVE_COLLECTIONS.map(retired => [retired.name, Number.POSITIVE_INFINITY])),
        ...Object.fromEntries(Object.entries(creators).map(([name, creator]) => [name, creator.schema.version])),
    };
}

@Injectable({
    providedIn: 'root',
})
export class DatabaseService {
    private logger = inject(LoggerService);
    private crashReports = inject(CrashReportService);
    private readonly closedSave = inject(SaveDatabaseClosedService);
    private readonly deletedSave = inject(SaveDatabaseDeletedService);
    private readonly openPutAway = inject(SaveOpenPutAwayService);
    /** A parked run written or removed (`run-state-events.ts`). */
    private readonly runStateEvents = inject(RunStateEvents);
    /** Told when `saveUnlocks` has opened a door. Absent on a service a spec builds without its constructor. */
    private readonly unlockEvents? = inject(UnlockEvents);
    /** A spec's own IndexedDB and name (`save-indexed-db.ts`); null in the app. */
    private readonly indexedDbSeam = inject(SAVE_INDEXED_DB);
    private readonly destroyRef = inject(DestroyRef);

    private database: MyDatabase | null = null;
    /**
     * The database's collections as they stood when it opened. RxDB deletes
     * a collection from `database.collections` (and its getter on the
     * database) once it has closed it, and another tab can close one under
     * this tab (`watchSaveCollections`). Read through this, a call on it
     * throws COL21, which is the closed save's notice and nothing else
     * (`isDatabaseClosedError`), instead of a TypeError on `undefined` that
     * reaches the crash reporter as a new fault (PMD-ONLINE-1J).
     */
    private openCollections: DatabaseCollections | null = null;
    /**
     * Settles when the next database opens. Made by the first read that
     * finds none open after `ready` (a recreate or a clear between its close
     * and its reopen), settled by `initDatabase`; see `collections()`.
     */
    private reopenWaiters: { promise: Promise<void>; resolve: () => void } | null = null;
    private saveOperations: Promise<unknown> = Promise.resolve();
    private readonly saveEpoch = signal(0);
    get saveGeneration(): number { return this.saveEpoch(); }

    /** Each mutation owns the current local save. Replacements invalidate queued
     * old work immediately, but wait for an already-started write to finish. */
    withSaveMutation<T>(generation: number, accountActive: () => boolean, write: (owned: () => boolean) => Promise<T>): Promise<T | null> {
        // A save closed under the tab for good (#3123) takes no more writes
        // until the page reloads; starting each one would only fail it again.
        // One that is reopening still does: its writes wait in the storage
        // guard until it is open (`save-database-closed.ts`). (`?.`: the
        // specs' constructor-less doubles of this service have no field.)
        const owned = () => generation === this.saveGeneration && accountActive() && this.closedSave?.isLost() !== true;
        const operation = (this.saveOperations ?? Promise.resolve()).then(() => owned() ? write(owned) : null);
        this.saveOperations = operation.then(() => undefined, () => undefined);
        return operation;
    }

    /** Told, before anything is written, that the local save is about to be replaced (`onSaveReplaced`). */
    private readonly replaceListeners = new Set<() => void>();

    /**
     * Hear every wholesale replacement of the local save (a restore, an
     * import, a reset, a recreate), synchronously and before the first of its
     * writes. For what must not take those writes for play: the roster rows'
     * push, which would send an import's wipe as a release of every Pokémon
     * (doc 96 §6.3). Returns the unsubscribe.
     */
    onSaveReplaced(listener: () => void): () => void {
        this.replaceListeners.add(listener);
        return () => { this.replaceListeners.delete(listener); };
    }

    replaceSave<T>(replace: () => Promise<T>): Promise<T> {
        this.saveEpoch.set(this.saveGeneration + 1);
        // (`?.`: the specs' constructor-less doubles have no field.)
        this.replaceListeners?.forEach(listener => listener());
        const operation = (this.saveOperations ?? Promise.resolve()).then(replace);
        this.saveOperations = operation.then(() => undefined, () => undefined);
        return operation;
    }

    /** What each holder of unwritten progress does before the tab lets go of the save (`onSaveLetGo`). */
    private readonly letGoListeners = new Set<() => Promise<unknown>>();

    /**
     * Write what is held only in memory, when a newer build has asked this
     * tab for the save (`save-handover.ts`): the last moment a write of this
     * tab is kept. Waited for, but not for long
     * (`BALANCE.saveHandover.letGoMs`). Returns the unsubscribe.
     */
    onSaveLetGo(write: () => Promise<unknown>): () => void {
        this.letGoListeners.add(write);
        return () => { this.letGoListeners.delete(write); };
    }

    /**
     * Resolves once every save operation queued so far has finished — a
     * restore (`replaceSave`) or a guarded write (`withSaveMutation`). Never
     * rejects; it says when, not whether.
     */
    saveSettled(): Promise<void> {
        return (this.saveOperations ?? Promise.resolve()).then(() => undefined);
    }

    /**
     * The roster ids in `slot`'s save on this device, a slot this page is not
     * playing; null when there is none to read. Its database is only read
     * (`slot-roster-ids.ts`), never opened as a save.
     */
    rosterIdsInSlot(slot: SaveSlotId): Promise<ReadonlySet<string> | null> {
        return slotRosterIds(this.indexedDbSeam?.indexedDB ?? globalThis.indexedDB, saveDatabaseName(slot));
    }

    /**
     * The active save slot's database (`save-slot-pointer.ts`), fixed for the
     * life of the page: slot 1 is `pmd_online_db`, as it always was, and a
     * switch to another slot reloads rather than reopening.
     */
    private readonly saveSlot = activeSaveSlot();
    private readonly DB_NAME = this.indexedDbSeam?.name ?? saveDatabaseName(this.saveSlot);
    /** The connections and revisions a reopen works from (`save-database-reopen.ts`). */
    private readonly reopen = new SaveReopen();
    /** What the first `close` of the current reopen said, for its report. */
    private reopenDetail: SaveClosedDetail = {};
    /**
     * What started the current reopen: the browser's `close`, or a call that
     * met a connection Dexie had lost (`write`, `reopenAfterFailure`).
     */
    private reopenVia: SaveClosedVia = 'close';
    /**
     * The Dexie databases this tab has deleted after migrating out of them
     * (`retireDatabase`); their connection events are this tab's own. Never
     * reopened by this page, so the set only grows, by one per migration.
     */
    private readonly retiringDatabases = new Set<string>();
    /** The save's files until the open's migrations are over (`save-migration-disk.ts`). */
    private readonly migrationDisk = new SaveMigrationDisk((file, wanted) => this.openFilesAgain(name => name === file, wanted));
    /**
     * The collections this build opens. The e2e build alone can raise one a
     * version, to play the next deploy beside today's (`test-schema-bump.ts`).
     */
    private readonly collectionCreators = withTestSchemaBump(
        saveCollections(this.logger) as unknown as Record<string, RxCollectionCreator>,
        environment.debugHooks ? (globalThis as Record<string, unknown>)[TEST_SCHEMA_BUMP_GLOBAL] : undefined,
    );
    /**
     * One storage for the life of the service: `recreate` removes through the
     * same one. Each collection's Dexie connection is watched for being
     * taken away from the tab; while the save reopens writes wait, and once
     * it is known closed for good no write reaches it
     * (`save-database-closed.ts`). The database a migration empties is
     * deleted, so a tab still on the previous build is told
     * (`retire-migrated-database.ts`). A file the disk fails before the
     * migrations are over is opened once more (`save-migration-disk.ts`): outermost,
     * so the reads of `checkReadable` and the reopen do not pass through it.
     */
    private readonly storage = this.migrationDisk.guard(
        closedSaveGuard(
            retireMigratedStorage(
                validatedSaveStorage(
                    getRxStorageDexie({
                        ...(this.indexedDbSeam ? { indexedDB: this.indexedDbSeam.indexedDB, IDBKeyRange: this.indexedDbSeam.IDBKeyRange } : {}),
                        onCreate: (dexie, name) => {
                            this.reopen.connectionCreated(dexie);
                            this.migrationDisk.connectionCreated(dexie, name);
                            if (this.isLiveDatabase(name) || this.migrationDisk.running()) deferOpenFailure(dexie);
                            watchSaveConnection(dexie, name, (via, detail) => this.saveConnectionClosed(via, detail, name, dexie));
                        },
                    }),
                ) as RxStorage<unknown, unknown>,
                saveStorageVersions(this.collectionCreators),
                name => this.retireDatabase(name),
                name => this.reopen.connectionRemoved(name),
                name => {
                    // Its delete is still queued, so this is still this tab's own doing.
                    this.retiringDatabases.add(name);
                    this.logger.warn(`Another tab still holds ${name}: its delete waits, the migration goes on`);
                },
            ),
            () => this.closedSave.writable(),
            (instance, unguarded) => this.reopen.track(instance, unguarded),
            detail => this.closedSave.reopenAfterFailure(detail),
        ),
    );
    private resolveReady!: () => void;
    /**
     * Resolves once collections exist — await before any DB access.
     *
     * It does NOT reject when the database fails to open, and that is on
     * purpose: sixty-odd callers await it, and a rejection would surface as
     * sixty unrelated errors in whatever each was doing. They wait instead,
     * and `openFailure` puts the one real error on screen
     * (`SaveDatabaseFailureHostService`).
     */
    readonly ready = new Promise<void>(resolve => (this.resolveReady = resolve));

    private readonly _openFailure = signal<SaveDatabaseOpenError | null>(null);
    /**
     * Why the save could not be opened this boot, or null. Before this
     * existed a failed open was one `logger.error` — invisible in production,
     * where the logger is quiet — and every caller of `ready` simply never
     * returned, which to a player is a Play button that does nothing
     * (2026-09-28).
     */
    readonly openFailure = this._openFailure.asReadonly();

    private readonly _levelCapRepair = signal<LevelCapRepair | null>(null);
    /**
     * What this boot's open brought down to `MAX_LEVEL`, or null before the
     * open (or when the repair failed). `SyncService.uploadRepairsAtOpen`
     * reads it to mark a mended save dirty, so the save that could not
     * upload goes up.
     */
    readonly levelCapRepair = this._levelCapRepair.asReadonly();

    private readonly _dexNoRepair = signal<DexNoRepair | null>(null);
    /**
     * The roster rows this boot's open gave their own dex number, or null
     * before the open (or when the repair failed). `SyncService` reads it so
     * the change is not taken for progress the player made.
     */
    readonly dexNoRepair = this._dexNoRepair.asReadonly();

    /**
     * Set while the open's repairs run: called when the save closes under
     * the tab meanwhile (`saveConnectionClosed`), so `ready` stops waiting
     * for repairs whose reads may never settle (`repairAtOpen`).
     */
    private repairInterrupted: (() => void) | null = null;

    private readonly _recreated = signal(false);
    /**
     * True once `recreate()` has thrown the local save away this session.
     * `SyncService` reads it so the boot reconciliation that was waiting on
     * `ready` does not mistake the empty database for a new player's and
     * push it over the cloud save being restored.
     */
    readonly recreated = this._recreated.asReadonly();

    constructor() {
        // A call that met a connection Dexie lost asks for the reopen here,
        // from the storage guard or from the crash reporter.
        this.closedSave.setReopener(detail => this.reopenAfterFailure(detail));
        // Set up plugins immediately. Nothing awaits this; it is tracked so
        // the unit suite can (`background-chunk-loads.ts`), since every spec
        // that builds a real DatabaseService starts it.
        if (isDevMode()) {
            void trackBackgroundChunkLoad(import('rxdb/plugins/dev-mode')).then(module => {
                module.disableWarnings();
                addRxPlugin(module.RxDBDevModePlugin);
                console.info('Dev mode enabled', module);
            });
        }
        void this.initDatabase();
    }

    private async initDatabase(): Promise<boolean> {
        this.deletedSave.beginOpen();
        // A page put away under the open reloads when it comes back.
        const stopWatching = this.openPutAway.watch();
        try {
            const database = (await this.openUnlessDeleted(
                openSaveDatabase({
                    name: this.DB_NAME,
                    storage: this.storage,
                    collections: this.collectionCreators,
                    folds: saveFolds(),
                    beforeMigrations: versions => this.askOtherTabs(versions),
                    onMigrationReset: reset => this.reportMigrationReset(reset),
                    onFoldOrphan: orphan => this.reportFoldOrphan(orphan),
                    checkReadable: () => this.checkReadable(),
                    disk: this.migrationDisk,
                }),
            )) as unknown as MyDatabase;
            // The browser deleted the storage under the open and Dexie
            // reopened what it could: not a save to play on. The open fails
            // like any other, and Reload opens a fresh one.
            if (this.deletedSave.deletion()) {
                await closeSaveDatabase(database);
                throw new SaveDatabaseOpenError(
                    STORAGE_DELETED_CODE,
                    null,
                    'the browser deleted the save while it was opening',
                );
            }
            this.database = database;
            this.deletedSave.endOpen('open');
            this.openCollections = { ...database.collections };
            this.reopenWaiters?.resolve();
            this.reopenWaiters = null;
            // Another tab migrating or removing a collection closes it here
            // too (COL21 on every call after); say so at once, not on the
            // next read.
            watchSaveCollections(database.collections, (via, detail) => this.saveConnectionClosed(via, detail));
            this.answerNewerBuilds();
            // Before `ready`, so nothing reads the save first: a Pokémon
            // above level 100 fails the save contract and stops the whole
            // save uploading (level-cap-repair.ts), and one saved with dex
            // number 0 has the wrong IQ group (dex-no-repair.ts).
            await this.repairAtOpen(database);
            this.logger.info('Database initialized successfully');
            this._openFailure.set(null);
            this.resolveReady();
            // What a reopen is checked against; not on the boot's path.
            void this.reopen.readAll().finally(stopWatching);
            return true;
        } catch (error) {
            stopWatching();
            if (this.openPutAway.interrupted()) {
                // Not a save that would not open: the page reloads when it
                // comes back (`save-open-put-away.ts`), so no dialog, no report.
                this.deletedSave.endOpen('failed');
                console.info('[save] the page was put away while the save was opening: it reloads when it comes back', error);
                return false;
            }
            const opened = toSaveDatabaseOpenError(error, null);
            const deleted = this.deletedSave.deletion() !== null || isSaveStorageDeletedError(error);
            const failure = deleted
                ? new SaveDatabaseOpenError(opened.code, opened.collection, opened.detail, opened.source, opened.storageFailed, true)
                : opened;
            const unavailable = deleted ? null : saveStorageUnavailable(failure.source);
            this.deletedSave.endOpen('failed', unavailable === 'quota');
            this.logger.error('Failed to initialize database:', failure);
            if (deleted) this.reportDeletedWhileOpening(failure);
            else if (unavailable) this.reportStorageUnavailable(failure, unavailable);
            else
                this.crashReports.captureException(failure, {
                    tags: {
                        'save_db.code': failure.code,
                        'save_db.collection': failure.collection ?? 'none',
                    },
                    extra: { detail: failure.detail, source: failure.source },
                    fingerprint: ['save-db-open', failure.code, failure.collection ?? 'none'],
                });
            this._openFailure.set(failure);
            return false;
        }
    }

    /** Whether `dexieName` holds one of the collections this build plays on, at this build's version. */
    private isLiveDatabase(dexieName: string): boolean {
        return Object.entries(saveStorageVersions(this.collectionCreators)).some(
            ([collection, version]) => dexieDatabaseName(this.DB_NAME, version, collection) === dexieName,
        );
    }

    /**
     * The last step of an open: read every collection once, because an open
     * that succeeded has not shown that any can be (`save-unreadable.ts`).
     * When the browser cannot open a collection's file, its connection is
     * opened once more (`openFilesAgain`). Still unreadable: the open fails,
     * and the save-failed dialog goes up.
     *
     * A file there was no room to make (`QuotaExceededError`: a collection
     * this build adds, with the storage full) fails it at once: opening it
     * again makes no room. Played on, the first call on that collection
     * closed the whole save, and the prompt's Reload led back to the same.
     *
     * Only those failures count. Anything else a read meets here is left to
     * whoever reads next, as before: a repair that fails for a reason of its
     * own does not keep a save that reads and writes from being played.
     */
    private async checkReadable(): Promise<void> {
        const unreadable = async () => {
            const failed = await this.reopen.unreadable(BALANCE.saveReopen.firstReadMs);
            const deleted = failed.find(({ error }) => isSaveStorageDeletedError(error));
            if (deleted) throw deleted.error;
            const full = failed.find(({ error }) => isQuotaExceededError(error));
            if (full) throw unreadableOpenError(full);
            return failed.filter(({ error }) => isUnreadableError(error));
        };
        const first = await unreadable();
        if (first.length === 0) return;
        const collections = first.map(({ collection }) => collection);
        await this.openFilesAgain(name => collections.some(collection => name.endsWith(`--${collection}`)));
        const [still] = await unreadable();
        if (still) throw unreadableOpenError(still);
        this.logger.warn('The browser could not open part of the save at first; it opened on the second try:', collections);
    }

    /**
     * Open the save files `files` picks once more, with the tab visible (iOS
     * refuses a hidden one) and after a pause (Dexie has just tried four
     * times without one), unless `wanted` has turned false by then. Never
     * rejects: the next read says how it went.
     */
    private async openFilesAgain(files: (name: string) => boolean, wanted: () => boolean = () => true): Promise<void> {
        const { settleMs, timeoutMs } = BALANCE.saveReopen;
        const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
        // Bounded: this tab holds the lock the other tabs open behind.
        await Promise.race([whenVisible(typeof document === 'undefined' ? undefined : document), pause(timeoutMs)]);
        await pause(settleMs);
        if (wanted()) await Promise.race([this.reopen.openAgain(files), pause(timeoutMs)]);
    }

    /**
     * The open, or its failure as the save deleted once the browser has
     * deleted the storage under it and the open has not ended by itself
     * within `BALANCE.saveDeletedMidOpen.openGraceMs`.
     *
     * Once the site's data is cleared, a query the open is waiting on may
     * never answer (the same storage under the level-cap repair, #2518), and
     * the open would then hold the failed-open dialog off for good: under
     * the full suite's load the deletion was heard, the crash reporter held
     * its raw errors back for the open to report, and the open never did
     * (deploy run 48169425582, `save-deleted-mid-open.spec.ts`'s `during`
     * case). An open given up on that still ends later is closed behind, never
     * played on.
     */
    private openUnlessDeleted(opening: Promise<RxDatabase>): Promise<RxDatabase> {
        return new Promise<RxDatabase>((resolve, reject) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            let settled = false;
            const settle = (): boolean => {
                if (settled) return false;
                settled = true;
                clearTimeout(timer);
                return true;
            };
            opening.then(
                database => {
                    if (settle()) resolve(database);
                    else void closeSaveDatabase(database);
                },
                (error: unknown) => {
                    if (settle()) reject(error);
                },
            );
            void this.deletedSave.whenDeleted().then(() => {
                if (settled) return;
                timer = setTimeout(() => {
                    if (!settle()) return;
                    reject(
                        new SaveDatabaseOpenError(
                            STORAGE_DELETED_CODE,
                            null,
                            'the browser deleted the save while it was opening, and the open did not end',
                        ),
                    );
                }, BALANCE.saveDeletedMidOpen.openGraceMs);
            });
        });
    }

    /**
     * This build is about to migrate the save: the tabs still on an older
     * one write what they hold and let go of it first (`save-handover.ts`).
     * Never rejects, and goes on without the ones that do not.
     */
    private async askOtherTabs(versions: Record<string, number>): Promise<void> {
        const channel = openHandoverChannel(this.DB_NAME);
        if (!channel) return;
        const outcome = await askTabsToLetGo(channel, mintId('ask'), versions, BALANCE.saveHandover);
        channel.close();
        if (outcome.answered > 0) this.logger.info('Asked the other tabs for the save before migrating it:', outcome);
    }

    /** True once this tab answers the builds that ask for the save (`answerNewerBuilds`). */
    private answering = false;

    /** From the first open on, let go of the save when a newer build asks (`save-handover.ts`). */
    private answerNewerBuilds(): void {
        if (this.answering) return;
        const channel = openHandoverChannel(this.DB_NAME);
        if (!channel) return;
        this.answering = true;
        const own = Object.fromEntries(Object.entries(this.collectionCreators).map(([name, creator]) => [name, creator.schema.version]));
        answerHandover(channel, mintId('tab'), own, collection => this.letGoOfSave(collection));
        this.destroyRef.onDestroy(() => channel.close());
    }

    /**
     * A newer build is about to migrate `collection`. Every write waiting
     * lands (`landWaitingWrites`), then the save is closed for good, as a
     * `versionchange` closes it: no write starts after it, and the
     * save-closed prompt asks for the reload. A tab that cannot finish in
     * time closes all the same, because the migration does not wait longer.
     */
    private async letGoOfSave(collection: string): Promise<void> {
        const database = this.database;
        if (!database || this.closedSave.isLost() || this.closedSave.replacing()) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<void>(resolve => (timer = setTimeout(resolve, BALANCE.saveHandover.letGoMs)));
        await Promise.race([this.landWaitingWrites(database).catch(() => undefined), late]);
        clearTimeout(timer);
        // Replaced while the writes landed: this is no longer the save that was asked for.
        if (this.database !== database) return;
        this.saveConnectionClosed('handover', { collection });
        this.reopen.closeAll();
    }

    /**
     * Everything this tab has not written yet, written: what its services
     * hold in memory (`onSaveLetGo`), the queued save operations, and what
     * RxDB has under way. Again while more came in meanwhile. A save that is
     * reopening is waited for first; its writes are waiting on that too.
     */
    private async landWaitingWrites(database: MyDatabase): Promise<void> {
        if (!(await this.closedSave.writable())) return;
        await Promise.allSettled([...this.letGoListeners].map(write => write()));
        let seen: Promise<unknown>;
        do {
            seen = this.saveOperations;
            await seen;
            await database.requestIdlePromise();
        } while (seen !== this.saveOperations);
    }

    /**
     * Mend what older builds saved wrong: every Pokémon above `MAX_LEVEL`
     * (`level-cap-repair.ts`), and every one with dex number 0
     * (`dex-no-repair.ts`). A repair that fails is reported and the open goes
     * on: a save that will not upload is still a save to play, and a `ready`
     * that never came is not.
     *
     * The same goes for a save that closes under the tab while a repair
     * reads it: the open stops waiting for the repairs then, and the closed
     * save takes over (the Reload prompt, or the reopen). Its reads may never
     * settle: with the site's data cleared just after the open, the roster's
     * query never answered, `ready` never came, and every read and write of
     * the boot waited on it (nightly 48027259741,
     * `save-deleted-mid-open.spec.ts`'s `after` case). The repairs go on
     * in the background and still record what they mended if they finish.
     */
    private async repairAtOpen(database: MyDatabase): Promise<void> {
        const levels = repairLevelsOverCap(database.collections).then(
            done => {
                this._levelCapRepair.set(done);
                if (!repairedAny(done)) return;
                this.logger.info('Brought Pokémon above the level cap down to it:', done);
                this.crashReports.captureDegradation(
                    LEVEL_CAP_REPAIR_REPORT.where,
                    LEVEL_CAP_REPAIR_REPORT.message,
                    { roster: String(done.roster), pit_copies: String(done.pitCopies) },
                    'info',
                );
            },
            (error: unknown) => this.crashReports.reportRejection('database/level-cap-repair')(error),
        );
        const dexNumbers = repairDexNumbers(database.collections).then(
            done => {
                this._dexNoRepair.set(done);
                if (done.rosterIds.length > 0) this.logger.info('Gave Pokémon saved with dex number 0 their own:', done);
            },
            (error: unknown) => this.crashReports.reportRejection('database/dex-no-repair')(error),
        );
        const interrupted = new Promise<void>(resolve => (this.repairInterrupted = resolve));
        try {
            await Promise.race([Promise.all([levels, dexNumbers]), interrupted]);
        } finally {
            this.repairInterrupted = null;
        }
    }

    /**
     * The browser deleted the save while it was opening (PMD-ONLINE-14,
     * -15): one degradation, tagged with how the open learned of it, since
     * the player asked for it and a reload copes.
     */
    private reportDeletedWhileOpening(failure: SaveDatabaseOpenError): void {
        const deletion = this.deletedSave.deletion();
        const tags: Record<string, string> = {
            cause: 'storage-deleted',
            via: deletion?.via ?? 'error',
            'save_db.code': failure.code,
            'save_db.collection': failure.collection ?? deletion?.detail.collection ?? 'none',
        };
        if (deletion?.detail.change) tags['change'] = deletion.detail.change;
        this.crashReports.captureDegradation(SAVE_DELETED_REPORT.where, SAVE_DELETED_REPORT.message, tags);
    }

    /**
     * The browser gives this page no storage to open the save in (no
     * IndexedDB, IndexedDB refused, storage full: `save-storage-unavailable.ts`,
     * PMD-ONLINE-9Z, -9A, -9R). A state of the browser, which the
     * save-failed dialog already puts to the player: one degradation, not
     * an error.
     */
    private reportStorageUnavailable(failure: SaveDatabaseOpenError, storage: SaveStorageUnavailable): void {
        this.crashReports.captureDegradation(SAVE_STORAGE_UNAVAILABLE_REPORT.where, SAVE_STORAGE_UNAVAILABLE_REPORT.message, {
            storage,
            'save_db.code': failure.code,
            'save_db.collection': failure.collection ?? 'none',
            storage_failed: String(failure.storageFailed),
        });
    }

    /**
     * Dexie says a collection's connection was taken away (another tab, the
     * browser). Only an OPEN save can close under the tab: while none is
     * (the open's own migrations, a recreate or a clear removing it) the
     * closes are this tab's own work.
     *
     * The browser closing it (`close`) is reopened in place, once the tab is
     * visible (`reopenWhenVisible`). Anything else closes the save for good.
     */
    private saveConnectionClosed(via: SaveClosedVia, detail: SaveClosedDetail = {}, dexieName?: string, connection?: SaveConnection): void {
        // This tab's own delete of a version it has just migrated out of
        // (`retireDatabase`). A connection this tab still had to that
        // database hears it as well as the old tab's. It is neither the save
        // closing under the tab nor the browser deleting it mid-open, in any
        // state; read as the latter, the open failed and `ready` never came.
        if (dexieName !== undefined && this.retiringDatabases.has(dexieName)) return;
        if (!this.database) {
            // During an open, the browser taking a connection away (a `close`,
            // or another page deleting the database) is the save deleted under
            // the open (`save-database-deleted.ts`). An upgrade is not: RxDB's
            // own opens never raise one, and the open goes on as it would.
            if (this.deletedSave.openState() === 'opening' && (via === 'close' || detail.change === 'delete')) {
                this.deletedSave.markDeleted({ via, detail });
            }
            return;
        }
        this.repairInterrupted?.();
        if (via === 'close' && connection && !this.closedSave.isLost()) {
            this.reopen.connectionClosed(connection);
            if (this.closedSave.markReopening()) {
                this.reopenDetail = detail;
                this.reopenVia = 'close';
                void this.reopenWhenVisible();
            }
            return;
        }
        this.crashReports.reportSaveClosed(via, detail);
    }

    /**
     * A read or write met Dexie's `DatabaseClosedError` while the save reads
     * open (PMD-ONLINE-G: 102 a day at `playtime/read`, the tab visible).
     * Dexie had lost its connection with no `close` event the tab heard: its
     * own reopen after a connection the browser was closing failed, or the
     * event never came. Before, the first such call closed the save for good
     * and put Reload up, though the database was there all along.
     *
     * Now it is the browser's `close` again: every connection Dexie no longer
     * holds is opened, every collection checked, and the calls waiting go
     * through (`reopenWhenVisible`). The save is called lost only when that
     * fails. True when this started the reopen; false when no save is open
     * (an open's or a recreate's own failures, which they report).
     */
    private reopenAfterFailure(detail: SaveClosedDetail): boolean {
        if (!this.database || this.closedSave.replacing()) return false;
        this.repairInterrupted?.();
        this.reopen.markDisconnected(connection => connection.name === undefined || !this.retiringDatabases.has(connection.name));
        if (!this.closedSave.markReopening()) return this.closedSave.state() === 'reopening';
        this.reopenDetail = detail;
        this.reopenVia = 'write';
        void this.reopenWhenVisible();
        return true;
    }

    /**
     * Wait for the tab to be visible (iOS closes the save while it is not,
     * and opening anything then can fail as well), let the burst of closes
     * settle, then reopen and check (`SaveReopen.reopen`). It worked: the
     * save is open and the writes held meanwhile go through. It did not: the
     * save is closed for good, reported with why, and the Reload prompt goes
     * up as it always did. A `versionchange` that arrives meanwhile has
     * already closed it for good, and the outcome then changes nothing.
     */
    private async reopenWhenVisible(): Promise<void> {
        const { settleMs, timeoutMs } = BALANCE.saveReopen;
        await whenVisible(typeof document === 'undefined' ? undefined : document);
        await new Promise(resolve => setTimeout(resolve, settleMs));
        let outcome: SaveReopenOutcome;
        const deadline = Date.now() + timeoutMs;
        do {
            outcome = await boundedReopen(this.reopen.reopen(), Math.max(0, deadline - Date.now()));
            // A connection that closed after the reopen had looked is opened by another pass.
        } while (outcome.ok && this.reopen.closedCount > 0);
        if (this.closedSave.state() !== 'reopening') return;
        const detail: SaveClosedDetail = { ...this.reopenDetail, reopen: reopenTag(outcome) };
        const via = this.reopenVia;
        if (outcome.ok) {
            this.closedSave.markReopened();
            this.crashReports.reportSaveReopened(detail, via);
            return;
        }
        console.error('[save] could not reopen the save after its connection closed', outcome);
        this.crashReports.reportSaveClosed(via, detail);
    }

    /**
     * TEST API ONLY: close the save's connections the way the browser does
     * (`SaveReopen.closeLikeTheBrowser`), so a spec can watch the tab reopen
     * them. Returns how many it closed.
     */
    closeSaveLikeTheBrowser(): number {
        return this.reopen.closeLikeTheBrowser();
    }

    /**
     * Delete the IndexedDB database of a collection version this build
     * migrated out of (`retireMigratedStorage`). Never rejects; a delete that
     * did not go through is a devtools line, as the old tab reports its own
     * close.
     */
    private async retireDatabase(name: string): Promise<void> {
        // Before the delete: its `versionchange` reaches this tab too.
        this.retiringDatabases.add(name);
        if (typeof indexedDB === 'undefined') return;
        const outcome = await deleteRetiredDatabase(indexedDB, name);
        if (outcome === 'deleted') this.logger.info(`Deleted ${name}: this build migrated it`);
        else this.logger.warn(`Deleting ${name} after its migration: ${outcome}`);
    }

    /**
     * A migration a previous boot left in ERROR, reset so this one can retry
     * (`resetFailedMigrations`). Worth knowing about even when the retry
     * works: it is how many players a bad release stranded.
     */
    private reportMigrationReset(reset: ResetMigration): void {
        const message = (reset.error as { message?: unknown } | undefined)?.message;
        this.crashReports.captureMessage('Save migration reset after a failed boot', {
            level: 'warning',
            tags: {
                'save_db.collection': reset.collection,
                'save_db.version': String(reset.version),
            },
            extra: { previousError: typeof message === 'string' ? message : reset.error },
            fingerprint: ['save-db-migration-reset', reset.collection, String(reset.version)],
        });
    }

    /**
     * A retired row the fold could not file under its kind (doc 74 §5.4),
     * kept as an orphan the game never reads. Told once per orphan: a re-run
     * finds it already filed. Rows written through the validating storage
     * should never fail, so each one is worth seeing.
     */
    private reportFoldOrphan(orphan: FoldOrphan): void {
        this.crashReports.captureMessage('Save fold filed a row as an orphan', {
            level: 'warning',
            tags: {
                'save_db.collection': orphan.from,
                'save_db.kind': orphan.kind,
            },
            extra: { into: orphan.into, ref: orphan.ref, reason: orphan.reason },
            fingerprint: ['save-db-fold-orphan', orphan.from],
        });
    }

    /**
     * Throw the local save away and open an empty one — the recovery screen's
     * "Restore from your cloud save", which imports the cloud snapshot into
     * it straight after. Destructive by definition; the caller has already
     * fetched the snapshot it is going to restore, so nothing is deleted on
     * the strength of a cloud save that turns out not to exist.
     *
     * The removal takes the same lock every open does, so no other tab of
     * this build is half-way through opening the database it deletes.
     * Resolves true when the fresh database is open (and `ready` with it).
     */
    recreate(): Promise<boolean> {
        return this.replaceSave(() => this.recreateSave());
    }

    private async recreateSave(): Promise<boolean> {
        this._recreated.set(true);
        // From the close until the fresh open has answered, the old
        // database's failures are this close, never the save closing.
        this.closedSave.beginReplace();
        try {
            await this.database?.close().catch(() => undefined);
            this.database = null;
            this.openCollections = null;
            // A fresh connection: the guard opens again for it, whatever
            // closed the old one (or the open fails on SaveNotWrittenError).
            this.closedSave.markReplaced();
            try {
                await webLock(openLockName(this.DB_NAME), () =>
                    removeRxDatabase(this.DB_NAME, this.storage),
                );
            } catch (error) {
                this.logger.error('Failed to remove the local save database:', error);
            }
            // The slot's lineage stamp described the save just thrown away
            // (`verified-base.ts`); a restore that follows stamps it again.
            clearVerifiedBase(this.saveSlot);
            return await this.initDatabase();
        } finally {
            this.closedSave.endReplace();
        }
    }

    /**
     * Direct collection access for the SaveService, once a save is open.
     *
     * The one guard for no database open. `ready` covers the first open; after
     * it there is none between a recreate's close and its reopen
     * (`recreateSave`, `clearDatabase`), and a read there was a TypeError on
     * `null`: PMD-ONLINE-1J, 150 events on 2026.12.02, the live build's most
     * frequent error, from whatever happened to read the save (the town
     * records, the playtime) while a slot reset, a "start a new save" or a
     * cloud restore recreated it. A read there now waits for the reopen, as a
     * read before the first open waits for `ready`. It never throws for want
     * of a database: it is not the closed-save error either, which would stop
     * the cloud restore that follows the recreate from writing. A reopen that
     * fails leaves it waiting, as a failed first open leaves `ready`, and
     * `openFailure` puts the one real error on screen. Every recreate ends in
     * a reload, so nothing waits past the page.
     */
    async collections(): Promise<DatabaseCollections> {
        await this.ready;
        for (;;) {
            const collections = this.openCollections ?? this.database?.collections;
            if (collections) return collections;
            await this.whenReopened();
        }
    }

    /** Settles when the next database opens (`reopenWaiters`). */
    private whenReopened(): Promise<void> {
        if (!this.reopenWaiters) {
            let resolve!: () => void;
            const promise = new Promise<void>(settle => (resolve = settle));
            this.reopenWaiters = { promise, resolve };
        }
        return this.reopenWaiters.promise;
    }

    /**
     * A collection that may not be registered yet — the player home (doc 22)
     * and the town records (doc 19 §8) are carried through cloud sync as
     * opaque blob fields before the tickets that create them land. Returns
     * null when this build has no such collection, so sync omits the key
     * rather than throwing.
     */
    async optionalCollection(name: string): Promise<OpaqueCollection | null> {
        const collections = (await this.collections()) as unknown as Record<string, unknown>;
        return (collections[name] as OpaqueCollection | undefined) ?? null;
    }

    /**
     * Load (or create) the single main-quest progress doc.
     *
     * Unqueued, so two callers here (the progress signals, sync, the unlock
     * ledger) can both miss on a fresh save, and `findOne('main')` can miss
     * while another tab's insert lands or a stale collection cache hides a
     * live doc. The insert's CONFLICT then names the stored doc, and that is
     * the answer, never an error (PMD-ONLINE-4J: a story moment's
     * `getProgress` failed on it).
     */
    async getProgress(): Promise<PmdProgress> {
        const { pmdProgress } = await this.collections();
        const existing = await pmdProgress.findOne('main').exec();
        if (existing) return existing.toJSON() as PmdProgress;
        const fresh: PmdProgress = {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: new Date().toISOString(),
        };
        try {
            await pmdProgress.insert(fresh);
        } catch (error) {
            const stored = storedDocOnConflict<PmdProgress>(error, 'main');
            if (!stored) throw error;
            return stored;
        }
        return fresh;
    }

    /**
     * The progress doc as it stands now and after every write to it, from
     * ANY path — `markDungeonCleared` here, but also `SaveService.importBlob`
     * (a cloud restore, silent or chosen), `resetSave`, and another tab.
     * `ProgressService` publishes its signals from this, which is what keeps
     * the cleared set from outliving the save it was read from.
     *
     * Emits null while the doc is absent — a restore wipes the collection
     * before it inserts the blob's doc. Deliberately NOT `getProgress()`'s
     * create-on-read: inserting into that gap would make the restore's own
     * insert collide with ours.
     */
    progressChanges(): Observable<PmdProgress | null> {
        return from(this.collections()).pipe(
            switchMap(collections => defer(() => collections.pmdProgress.findOne('main').$).pipe(retryFailedRead())),
            map(doc => (doc ? (doc.toJSON() as PmdProgress) : null)),
        );
    }

    /** Record a first (or repeat) clear; unlocks the next dungeon in the chain. */
    async markDungeonCleared(index: number, dungeonId: string): Promise<PmdProgress> {
        const current = await this.getProgress();
        const firstClear = !current.clearedIds.includes(dungeonId);
        const updated: PmdProgress = {
            ...current,
            highestUnlockedIndex: Math.max(current.highestUnlockedIndex, index + 1),
            clearedIds: firstClear ? [...current.clearedIds, dungeonId] : current.clearedIds,
            firstClearedAt: firstClear
                ? { ...current.firstClearedAt, [dungeonId]: new Date().toISOString() }
                : current.firstClearedAt,
            updatedAt: new Date().toISOString(),
        };
        await (await this.collections()).pmdProgress.upsert(updated);
        return updated;
    }

    /**
     * Persist a freshly evaluated web (doc 21 §2). `ProgressService` owns the
     * union — this writes what it is handed, which is always a superset of
     * what was there (§3.5's no-relocking rule).
     */
    async saveUnlocks(patch: {
        unlockedIds: string[];
        arrivedRegionIds: string[];
        highestUnlockedIndex: number;
    }): Promise<PmdProgress> {
        const current = await this.getProgress();
        const updated: PmdProgress = {
            ...current,
            unlockedIds: patch.unlockedIds,
            arrivedRegionIds: patch.arrivedRegionIds,
            // Monotone by construction, and belt-and-braces here: api-time
            // compares rescue jobs against this and a bound that fell would
            // start refusing claims the player had already earned.
            highestUnlockedIndex: Math.max(
                current.highestUnlockedIndex,
                patch.highestUnlockedIndex,
            ),
            updatedAt: new Date().toISOString(),
        };
        await (await this.collections()).pmdProgress.upsert(updated);
        this.unlockEvents?.emit();
        return updated;
    }

    /**
     * Debug reset (F3 menu): back to dungeon 1, nothing cleared.
     *
     * `unlockedIds`/`arrivedRegionIds` are left ABSENT rather than emptied,
     * so the reset save looks exactly like a pre-web one and takes the same
     * backfill path a real v1 save does — an empty array would mean "this
     * save has a web, and it is shut", which is a state no player can be in.
     */
    async resetProgress(): Promise<PmdProgress> {
        const fresh: PmdProgress = {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            firstClearedAt: {},
            updatedAt: new Date().toISOString(),
        };
        await (await this.collections()).pmdProgress.upsert(fresh);
        return fresh;
    }

    // ─── Town-facility records (doc 19) ───
    //
    // There is no get/updateTownRecords here. This service registers the
    // collection; SaveService OWNS the document — it is the documented single
    // choke point for save writes (doc 09 §1), it already owns pmdProfile and
    // pmdHome by the same pattern, and it is what the sync layer restores
    // through. A second read-modify-write facade over the same singleton row
    // meant a dojo win and a registry flush could interleave and clobber each
    // other's fields; see SaveService.mutateTownRecords.

    // ─── Run-state quicksaves (doc 05 §4): one parked run per activity ───

    /** Every parked run, newest first — the hub expedition board's rows. */
    async listRunStates(): Promise<PmdRunState[]> {
        const { pmdRunState } = await this.collections();
        const docs = await pmdRunState.find().exec();
        return docs
            .map(d => withParkedFloorInRange(d.toJSON() as PmdRunState))
            .filter(row => !row.tutorialSkipSettlement && row.dungeonId !== TUTORIAL_SKIP_ACTIVITY)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }

    /**
     * A parked run by activity (dungeonId / 'the-pit'); with no argument,
     * the most recent one (legacy single-run callers + e2e).
     */
    async getRunState(dungeonId?: string): Promise<PmdRunState | null> {
        const states = await this.listRunStates();
        if (dungeonId === undefined) return states[0] ?? null;
        return states.find(s => s.dungeonId === dungeonId) ?? null;
    }

    /**
     * Snapshot a run at a floor boundary (or freeze it awaiting rescue).
     * `leaving`: the player chose Save & leave, so the row names the wallet
     * as an SOS does, for `SaveService.holdSosWallets` to move. No other save
     * of a run in play does.
     */
    async saveRunState(state: Omit<PmdRunState, 'id' | 'updatedAt'>, leaving = false): Promise<void> {
        await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (owned()) await this.writeRunState(state, leaving);
        });
    }

    /**
     * A shiny on the parked floor was knocked out (`coatsTaken`, owner
     * 2026-12-19): add its coat draw to the parked row, so a reload before
     * the next quicksave does not stand it up again. Only the row of THIS
     * run on THIS floor (`runSeed`, `floorNumber`): another run's row, or a
     * row of a floor already left, is left alone. Resolves whether it wrote.
     *
     * `ask`: the shiny is about to ask the player to join. Its question goes
     * down in the same write, so no reload finds the shiny gone and nobody
     * asked (`recruitAsks`).
     */
    async noteRunCoatTaken(dungeonId: string, runSeed: number, floorNumber: number, draw: number, ask?: PmdRecruitAsk): Promise<boolean> {
        const wrote = await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (!owned()) return false;
            const { pmdRunState } = await this.collections();
            const doc = await pmdRunState.findOne(dungeonId).exec();
            if (!doc || doc.status !== 'active' || doc.runSeed !== runSeed || doc.floorNumber !== floorNumber) return false;
            const taken = doc.coatsTaken ?? [];
            const known = taken.includes(draw);
            if (known && !ask) return true;
            if (!known && taken.length >= RUN_COATS_TAKEN_MAX) return false;
            await doc.incrementalPatch({
                ...(known ? {} : { coatsTaken: [...taken, draw].sort((a, b) => a - b) }),
                ...(ask ? { recruitAsks: withRecruitAsk(doc.recruitAsks ?? [], ask) } : {}),
            });
            return true;
        });
        return wrote === true;
    }

    /**
     * The player answered this shiny (or it will not ask after all): its
     * question comes off this run's row, whatever floor the row is on by
     * now. The row keeps everything else: it still holds the run's bag.
     */
    async closeRunRecruitAsk(dungeonId: string, runSeed: number, coat: ShinyCoat): Promise<void> {
        await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (!owned()) return;
            const { pmdRunState } = await this.collections();
            const doc = await pmdRunState.findOne(dungeonId).exec();
            if (!doc || doc.runSeed !== runSeed || !doc.recruitAsks?.some(ask => isSameCoat(ask, coat))) return;
            await doc.incrementalModify(({ recruitAsks, ...row }) => {
                const left = withoutRecruitAsk(recruitAsks ?? [], coat);
                return left.length > 0 ? { ...row, recruitAsks: left } : row;
            });
        });
    }

    /**
     * This run's boss on `floor` has joined, or its Pit trial has paid
     * (`bossTakenFloor`, owner 2026-12-23). Written BEFORE the roster or
     * held-prize write, so no reload finds the Pokémon and an unmarked row.
     * `taken` false takes the mark back, for a join that then failed. The
     * row keeps everything else: it still holds the run's bag.
     *
     * Any row of THIS run up to that floor counts, not only one parked on
     * it: a failed save of the boss floor leaves the floor above's row, and
     * a resume from there reaches the same boss. Resolves whether it wrote.
     */
    async noteRunBossTaken(dungeonId: string, runSeed: number, floor: number, taken = true): Promise<boolean> {
        const wrote = await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (!owned()) return false;
            const { pmdRunState } = await this.collections();
            const doc = await pmdRunState.findOne(dungeonId).exec();
            if (!doc || doc.status !== 'active' || doc.runSeed !== runSeed || doc.floorNumber > floor) return false;
            if (taken) {
                await doc.incrementalPatch({ bossTakenFloor: floor });
            } else {
                await doc.incrementalModify(({ bossTakenFloor: _mark, ...row }) => row);
            }
            return true;
        });
        return wrote === true;
    }

    /**
     * This run was given its number on its way: on its row at once, so a
     * reload before the next floor's save does not ask for another.
     */
    async noteRunLateNumber(dungeonId: string, runSeed: number, lateNumber: LateNumber): Promise<void> {
        await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (!owned()) return;
            const { pmdRunState } = await this.collections();
            const doc = await pmdRunState.findOne(dungeonId).exec();
            if (!doc || doc.status !== 'active' || doc.runSeed !== runSeed || doc.numberKey !== undefined) return;
            await doc.incrementalModify(({ numberAskDay: _day, ...row }) => ({ ...row, lateNumber: { ...lateNumber } }));
        });
    }

    /**
     * One joined the team of this run since the row was saved (a wild
     * recruit): it stands on the row with the others from now on. The row
     * keeps everything else: it still holds the run's bag.
     */
    async noteRunTeammate(dungeonId: string, runSeed: number, member: PmdRunPartyMember): Promise<void> {
        await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            if (!owned()) return;
            const { pmdRunState } = await this.collections();
            const doc = await pmdRunState.findOne(dungeonId).exec();
            if (!doc || doc.status !== 'active' || doc.runSeed !== runSeed) return;
            await doc.incrementalModify(row => (row.party?.some(({ rosterId }) => rosterId === member.rosterId)
                ? row : { ...row, party: [...(row.party ?? []), member] }));
        });
    }

    /**
     * Write parked runs another device parked, as they were carried in the
     * cloud save (`SyncService`, before it asks restore-or-keep): each keeps
     * its own `updatedAt`, so it names the same run here as there
     * (`suspendedRunKey`), and replaces this device's row of its activity.
     * No `RunStateEvents`: no run here resumed or ended. A row the store
     * refuses is skipped; resolves to how many were written.
     */
    async adoptRunStates(rows: readonly PmdRunState[]): Promise<number> {
        if (rows.length === 0) return 0;
        const written = await this.withSaveMutation(this.saveGeneration, () => true, async owned => {
            const { pmdRunState, pmdStorage } = await this.collections();
            let count = 0;
            for (const row of rows) {
                if (!owned()) break;
                if (row.dungeonId === TUTORIAL_SKIP_ACTIVITY || row.tutorialSkipSettlement) continue;
                const docs = await pmdRunState.find().exec();
                try {
                    for (const doc of docs) {
                        if (doc.dungeonId === row.dungeonId && doc.id !== row.dungeonId) await doc.remove();
                    }
                    // A wallet this device's own row still holds is this
                    // save's, never the cloud run's to replace: a cloud save
                    // counts it at home (`save/sos-wallet.ts`).
                    const own = docs.find(doc => doc.id === row.dungeonId);
                    if (own) await closeAllRestocksOf(pmdStorage, own);
                    const holds = own?.walletAtCollapse
                        ? { walletAtCollapse: own.walletAtCollapse, collapseSettlementId: own.collapseSettlementId } : {};
                    await pmdRunState.upsert({ ...row, ...holds, id: row.dungeonId });
                    count++;
                } catch (error) {
                    this.logger.warn('save/adopted-run-refused', row.dungeonId, error);
                }
            }
            return count;
        });
        return written ?? 0;
    }

    private async writeRunState(written: Omit<PmdRunState, 'id' | 'updatedAt'>, leaving = false): Promise<void> {
        let state = written;
        if (state.dungeonId === TUTORIAL_SKIP_ACTIVITY || state.tutorialSkipSettlement) throw new Error('Reserved tutorial recovery row');
        const { pmdRunState, pmdProfile, pmdStorage } = await this.collections();
        const frozen = state.status === 'awaiting-rescue';
        // A wallet still in this row is never written over by a save that says
        // nothing of it (the same SOS saved again): it stays, under its own
        // receipts. A resume has taken it out by the time the dungeon saves.
        const own = (await pmdRunState.findOne(state.dungeonId).exec())?.toJSON() as PmdRunState | undefined;
        if (own?.walletAtCollapse && state.walletAtCollapse === undefined) {
            state = { ...state, walletAtCollapse: own.walletAtCollapse, collapseSettlementId: own.collapseSettlementId };
        }
        // (`?.`: some specs open the run-state collection alone.)
        const named = frozen || leaving
            ? (state.walletAtCollapse ?? (await pmdProfile?.findOne('main').exec())?.money)
            // Rescued by a code and not yet resumed: still holding it.
            : state.walletAtCollapse;
        // 0 says something of an SOS alone: this one was not from before v23.
        const walletAtCollapse = frozen ? named : (named || undefined);
        if (own && !runHoldsRestock([state], { runSeed: own.runSeed, floor: own.pitParty?.[0]?.restockFloor ?? 0 })) {
            await closeRestocksOf(pmdStorage, own);
        }
        // One parked run per activity: drop docs for the same dungeon under
        // OTHER primary keys (the pre-multi-run singleton used id 'active')
        const stale = await pmdRunState.find().exec();
        for (const doc of stale) {
            if (doc.dungeonId === state.dungeonId && doc.id !== state.dungeonId) {
                await doc.remove();
            }
        }
        await pmdRunState.upsert({
            ...state,
            collapseSettlementId: frozen || walletAtCollapse
                ? (state.collapseSettlementId ?? crypto.randomUUID()) : undefined,
            walletAtCollapse,
            id: state.dungeonId,
            updatedAt: new Date().toISOString(),
        });
        // (`?.`: the specs' constructor-less doubles of this service have no field.)
        this.runStateEvents?.emit(state.dungeonId);
    }

    /**
     * A finished run's row, over whatever its activity had parked: the bag as
     * it comes home, under the `updatedAt` its return was announced with
     * (`SaveService.settleRunBag`). The caller holds the save queue. A wallet
     * the row still holds stays in it, as in `writeRunState`.
     */
    async writeSettlingRun(row: PmdRunState): Promise<void> {
        const { pmdRunState } = await this.collections();
        for (const doc of await pmdRunState.find().exec()) {
            if (doc.dungeonId === row.dungeonId && doc.id !== row.id) await doc.remove();
        }
        await pmdRunState.upsert(row);
        // (`?.`: the specs' constructor-less doubles of this service have no field.)
        this.runStateEvents?.emit(row.dungeonId);
    }

    /** Raw local recovery read, deliberately separate from parked-run queries. */
    async getTutorialSkipSettlement(): Promise<TutorialSkipSettlement | null> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(TUTORIAL_SKIP_ACTIVITY).exec();
        if (!doc) return null;
        return TutorialSkipSettlementSchema.parse(doc.tutorialSkipSettlement);
    }

    /**
     * Caller holds the save mutation barrier; never admit a second manifest.
     * `idOf` is a member's present roster id: one the register renamed after
     * the capture is written by its new id, for the rename has already been
     * through the saved rows (`SaveService.adoptRegisteredId`).
     */
    async beginTutorialSkipSettlement(settlement: TutorialSkipSettlement, owned: () => boolean = () => true,
        idOf: (id: string) => string = id => id): Promise<boolean> {
        const captured = TutorialSkipSettlementSchema.parse(settlement);
        const collections = await this.collections();
        const prior = await this.getTutorialSkipSettlement();
        if (!owned()) return false;
        if (prior) return sameTutorialSkip(prior, captured, idOf);
        await collections.pmdRunState.insert({ id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY,
            runSeed: 0, floorNumber: 0, belly: 0, inventory: [], status: 'active',
            updatedAt: new Date().toISOString(), tutorialSkipSettlement: withSkipMemberIds(captured, idOf) });
        return true;
    }

    /** Capture a destination BEFORE its receipt-bearing item mutation. */
    async planTutorialSkipItem(id: string, itemId: string, destination: 'bag' | 'storage' | 'owed', owned: () => boolean = () => true): Promise<'bag' | 'storage' | 'owed' | null> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(TUTORIAL_SKIP_ACTIVITY).exec();
        if (!doc || doc.tutorialSkipSettlement?.id !== id || !owned()) return null;
        const updated = await doc.incrementalModify(current => {
            const value = current.tutorialSkipSettlement;
            if (!value || value.id !== id || !owned()) return current;
            return { ...current, tutorialSkipSettlement: { ...value, goods: value.goods.map(row =>
                row.itemId === itemId && !row.destination ? { ...row, destination } : row) } };
        });
        return owned() ? updated.tutorialSkipSettlement?.goods.find(row => row.itemId === itemId)?.destination ?? null : null;
    }

    async clearTutorialSkipSettlement(id: string): Promise<boolean> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(TUTORIAL_SKIP_ACTIVITY).exec();
        if (!doc || doc.tutorialSkipSettlement?.id !== id) return false;
        await doc.remove();
        return true;
    }

    /**
     * Remove a recovery row this build cannot read. `getTutorialSkipSettlement`
     * throws on it, so nothing can replay it, and while it stays every Play
     * fails on the same read. Caller holds the save mutation barrier. Refuses
     * a row that parses, so it can never drop a recoverable settlement.
     * Returns the raw row it removed, for the report.
     */
    async discardUnreadableTutorialSkipSettlement(owned: () => boolean): Promise<unknown> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(TUTORIAL_SKIP_ACTIVITY).exec();
        if (!doc || !owned() || TutorialSkipSettlementSchema.safeParse(doc.tutorialSkipSettlement).success) return null;
        const raw = doc.toJSON().tutorialSkipSettlement ?? null;
        await doc.remove();
        return raw ?? {};
    }

    /** The immutable manifest is the authority for skip-owned overflow enqueue. */
    async tutorialSkipGrantCanEnqueue(grant: { id: string; itemId: string; qty: number }): Promise<boolean> {
        const id = tutorialSkipGrantOwner(grant.id);
        if (id === null) return true;
        if (!id || await this.tutorialSkipGrantDeliverable(grant.id)) return false;
        const pending = await this.getTutorialSkipSettlement();
        return pending?.id === id && pending.goods.some(row => row.destination === 'owed' &&
            tutorialSkipGrantId(id, row.itemId) === grant.id && row.itemId === grant.itemId && row.qty - row.stickyQty === grant.qty);
    }

    /** Only completed skip grants may reach the normal placement/make-room flow. */
    async tutorialSkipGrantDeliverable(grantId: string): Promise<boolean> {
        const id = tutorialSkipGrantOwner(grantId);
        if (id === null) return true;
        if (!id) return false;
        const collections = await this.collections();
        const profile = await collections.pmdProfile.findOne('main').exec();
        return profile?.storyFlags?.[tutorialSkipCompletedFlag(id)] === true;
    }

    /** Within full-save replacement: these goods belong to the old local intent. */
    async clearTutorialSkipGrants(): Promise<void> {
        const collections = await this.collections();
        const docs = await localRows(collections.pmdLocal, 'grant').find();
        for (const doc of docs) if (tutorialSkipGrantOwner(doc.id) !== null) await doc.remove();
    }

    /** Backfill legacy frozen rows before the first financial mutation. */
    async identifyFrozenCollapse(state: PmdRunState): Promise<PmdRunState | null> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(state.id).exec();
        if (!doc || doc.runSeed !== state.runSeed || doc.status !== 'awaiting-rescue' ||
            (state.collapseSettlementId && doc.collapseSettlementId !== state.collapseSettlementId) ||
            (!state.collapseSettlementId && doc.updatedAt !== state.updatedAt)) return null;
        const updated = await doc.incrementalModify(current => current.collapseSettlementId
            ? current : { ...current, collapseSettlementId: crypto.randomUUID() });
        return updated.toJSON() as PmdRunState;
    }

    /** Caller holds withSaveMutation: what one run holds of the wallet (`save/sos-wallet.ts`). */
    async setFrozenWallet(state: Pick<PmdRunState, 'id' | 'collapseSettlementId'>, walletAtCollapse: number): Promise<void> {
        const { pmdRunState } = await this.collections();
        const doc = await pmdRunState.findOne(state.id).exec();
        await doc?.incrementalModify(current => current.collapseSettlementId === state.collapseSettlementId
            ? { ...current, walletAtCollapse } : current);
    }

    /** Caller holds withSaveMutation; never remove a replacement frozen run. */
    async clearFrozenCollapse(state: PmdRunState): Promise<boolean> {
        const collections = await this.collections();
        const doc = await collections.pmdRunState.findOne(state.id).exec();
        if (!doc || doc.collapseSettlementId !== state.collapseSettlementId) return false;
        await doc.remove();
        return true;
    }

    /**
     * Drop a parked run (finished, abandoned, or resumed); with no
     * argument, drop them all.
     */
    async clearRunState(dungeonId?: string, includeTutorialSkip = false): Promise<void> {
        const collections = await this.collections();
        const docs = await collections.pmdRunState.find().exec();
        for (const doc of docs) {
            if (!includeTutorialSkip && (doc.id === TUTORIAL_SKIP_ACTIVITY || doc.tutorialSkipSettlement)) continue;
            if (dungeonId === undefined || doc.dungeonId === dungeonId) {
                await closeRestocksOf(collections.pmdStorage, doc);
                await doc.remove();
                // One run ended or was handed back. A clear of every row is a
                // wipe of the save (a restore, a reset), which ends no run.
                if (dungeonId !== undefined) this.runStateEvents?.emit(dungeonId);
            }
        }
    }

    // Utility method for development
    async clearDatabase() {
        if (!isDevMode()) {
            throw new Error('Cannot clear database in production');
        }
        const database = this.database;
        if (database) {
            this.replaceListeners.forEach(listener => listener());
            // Not open while it is removed: its closes are this tab's own.
            this.database = null;
            this.openCollections = null;
            await database.remove();
            this.logger.info('Database cleared');
            await this.initDatabase();
        }
    }

    async saveQuizAnswer(questionId: string, selectedOption: number): Promise<void> {
        // Waits for the open save, like every other read and write: before
        // the first open or during a recreate this was a thrown "Database not
        // initialized".
        const { pmdLocal } = await this.collections();
        try {
            await localRows(pmdLocal, 'quiz').insert({
                id: `${questionId}_${Date.now()}`,
                questionId,
                selectedOption,
                timestamp: new Date().toISOString(),
            });
        } catch (error) {
            this.logger.error('Failed to save quiz answer:', error);
            throw error;
        }
    }
}
