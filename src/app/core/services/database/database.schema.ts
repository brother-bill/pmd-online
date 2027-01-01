/** Player profile singleton (doc 09 §1): quiz result, currencies, story flags, settings. */
export const pmdProfileSchema = {
    version: 7,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        teamName: {
            type: 'string',
        },
        quizCompletedAt: {
            type: ['string', 'null'],
        },
        quizNature: {
            type: ['string', 'null'],
        },
        money: {
            type: 'number',
        },
        /** Persian Bank balance — exempt from the collapse money penalty (doc 03 §4). */
        bankMoney: {
            type: 'number',
        },
        /**
         * v5 (2026-09-21): the receipt for a home deed whose loan has left
         * the vault but whose tier has not yet been written to `pmdHome`
         * (doc 22 §1.1). It is here, on the profile, for one reason: RxDB
         * has no cross-document transaction, so the ONLY way to know
         * afterwards that the money actually moved is to stamp the fact in
         * the same document write that moved it. A ledger collection — the
         * shape `pmdFurnitureTransfers` uses, because its two halves share
         * no document — would just add a third write to be interrupted
         * between.
         *
         * Free-form rather than a typed sub-schema: a declared object costs
         * a profile version for each field it ever grows, and the reader
         * (`shared/lib/save-repair/deed-recovery.ts`) validates the shape anyway
         * before letting it credit anything. `{}` — what a settled purchase
         * writes, since a merge patch cannot delete a key — and absent both
         * mean "no purchase in flight", which is what every pre-v5 save has.
         */
        deedPurchase: {
            type: 'object',
        },
        /**
         * v6 (2026-10-16): the rescue thank-you journal (`RescueThanksJournal`
         * in pmd-contracts) — one entry per gift sent or received, kept for
         * good once complete. On the profile for `deedPurchase`'s reason: a
         * Poké gift's debit or credit and the journal step that records it
         * have to be ONE document write. Free-form here and validated by the
         * contracts schema on every read (`features/dungeon/lib/rescue-thanks/rescue-thanks-journal.ts`),
         * which is also the shape the cloud save carries.
         */
        rescueThanksJournal: {
            type: 'object',
        },
        rankPoints: {
            type: 'number',
        },
        /**
         * v7 (2026-12-13): move ranks (doc 87 §5), the team's rank points
         * per move dex id. Only points are stored; the rank is computed from
         * `BALANCE.moveRanks.thresholds`, so re-tuning them needs no
         * migration. Points stop at rank 5's threshold, the bound here and
         * pmd-contracts' `SAVE_LIMITS.moveRankPointsMax`. Absent = no points.
         */
        moveRanks: {
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 0, maximum: 250 },
        },
        storyFlags: {
            type: 'object',
        },
        /** Structured story record (doc 14 §8): beats, choices, witnessed scenes. */
        story: {
            type: 'object',
        },
        /** Story cast anchors (doc 13 §13): roster ids survive evolution. */
        heroRosterId: {
            type: ['string', 'null'],
        },
        partnerRosterId: {
            type: ['string', 'null'],
        },
        settings: {
            type: 'object',
        },
        /**
         * v4 (2026-09-10): a second ticket ledger, now DEAD. It spent against
         * `dojoTicketCapPerDay` while the dojo record earned against the same
         * constant, so "one ledger, one cap" was false twice over. Sparring
         * spends the dojo's balance now (shared/lib/records/dojo-tickets) and
         * nothing reads this field. Left in place rather than migrated out:
         * removing it would cost a schema version to delete bytes that are
         * already ignored.
         */
        activityTickets: {
            type: 'object',
            properties: {
                day: { type: 'string' },
                spent: { type: 'object' },
            },
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id', 'teamName', 'money', 'rankPoints', 'storyFlags', 'updatedAt'],
};

/** One doc per recruited Pokémon (doc 09 §1). partySlot 0 = leader, 1–2 = party, -1 = storage. */
export const pmdRosterSchema = {
    version: 18,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 64,
        },
        species: {
            type: 'string',
        },
        dexNo: {
            type: 'number',
        },
        level: {
            type: 'number',
        },
        xp: {
            type: 'number',
        },
        moves: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        pp: {
            type: 'array',
            items: {
                type: 'number',
            },
        },
        /**
         * v8: move links (doc 30 §1.6) — one flag per GAP in `moves`, so
         * `moveLinks[i]` means slot i chains into slot i+1. Stored parallel
         * to `moves` exactly the way `pp` is; absent = nothing linked, which
         * is every Pokémon in every save written before this landed.
         *
         * This is v8 and not v7 because `heldItemSticky` took v7 first: both
         * fields were authored as "the next version" on branches that had not
         * met yet, and a merge cannot notice that two additions claimed one
         * number. A save already migrated to v7 would then never run a
         * strategy for this field at all.
         */
        moveLinks: {
            type: 'array',
            items: {
                type: 'boolean',
            },
        },
        heldItem: {
            type: ['string', 'null'],
        },
        /**
         * v7 (doc 30 §1.4): the held item is STUCK — a Sticky Trap glued it
         * on, and it cannot be taken back, swapped, given away or shaken
         * loose until a Cleanse Orb frees it. Absent means clean, which is
         * exactly what every pre-v7 Pokémon was.
         *
         * It lives HERE rather than in the run quicksave for the same reason
         * the equip itself does (doc 06 §3.5): the scene writes it the
         * moment the trap fires, so it survives a reload, a collapse and a
         * cloud round-trip without any run-end path having to remember it.
         */
        heldItemSticky: {
            type: 'boolean',
        },
        partySlot: {
            type: 'number',
        },
        isBossRecruit: {
            type: 'boolean',
        },
        /** Pit prize legendaries (pit-config) — shiny sprite variant. */
        shiny: {
            type: 'boolean',
        },
        /** IQ points raised by feeding Gummis (doc 16); absent = 0. */
        iq: {
            type: 'number',
        },
        /** 'M'/'F' for gendered species (doc 16); absent = genderless. */
        gender: {
            type: 'string',
        },
        /** Permanent vitamin boosts (doc 06 §4); absent = none. */
        statBoosts: {
            type: 'object',
            properties: {
                atk: { type: 'number' },
                def: { type: 'number' },
                spAtk: { type: 'number' },
                spDef: { type: 'number' },
                speed: { type: 'number' },
                maxHp: { type: 'number' },
            },
        },
        /**
         * v6 (doc 24 §5): where this member came from. Absent = recruited in a
         * dungeon, the ordinary case. 'vault' = withdrawn from the Trade Post,
         * which is what makes it a VERIFIED, server-minted mon (doc 28).
         */
        origin: {
            type: 'string',
        },
        /** v6: the server uuid this member was withdrawn under; absent = local. */
        vaultId: {
            type: 'string',
        },
        recruitedAt: {
            type: 'string',
        },
        /**
         * Guild Register seal (doc 28, v6): true once the server minted a row
         * for this Pokémon. Absent/false = unregistered — playable in every
         * solo mode, but it cannot enter a battle against another player.
         * When the mint lands the entry's `id` is REWRITTEN to the server
         * uuid, so this flag and the id always travel together.
         */
        registered: {
            type: 'boolean',
        },
        /** ISO stamp the register sealed it (absent while unregistered). */
        registeredAt: {
            type: 'string',
        },
        /**
         * v9 (doc 28 §3.1.4): the register uuid a server-granted wild recruit
         * was reserved under, equal to `id`. Absent = no grant, which is every
         * Pokémon that predates the acquisition protocol. Declared so a cloud
         * restore (PmdRosterEntrySchema carries it) can insert it.
         */
        acquisitionKey: {
            type: 'string',
            maxLength: 36,
        },
        /**
         * v10: the exact form it arrived as from another game, where PMD
         * shows it as its species (`ArrivedAs` in pmd-contracts: Minecraft's
         * Unown B on an Unown). Absent = shown as itself, which is every
         * Pokémon saved before this. Declared so a cloud restore
         * (PmdRosterEntrySchema carries it) can insert it.
         */
        arrivedAs: {
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 40 },
                name: { type: 'string', maxLength: 64 },
            },
            required: ['id', 'name'],
        },
        /**
         * v11: the nature of the quiz sitting that brought this starter
         * (`shared/lib/save-repair/hero-nature.ts`), set only when the
         * species is one of the two that nature suits. Absent = none known,
         * which is every Pokémon saved before this and every one the quiz
         * did not bring. The hero's nature is also the profile's
         * `quizNature`, which is the one that survives a cloud restore.
         */
        quizNature: {
            type: 'string',
            maxLength: 32,
        },
        /**
         * v12: the name the player gave it (Explorers of Sky's naming, owner
         * 2026-12-06), already checked by `checkNickname`
         * (`shared/lib/team/pokemon-nickname.ts`). Absent = called by its
         * species, which is every Pokémon saved before this and every one
         * whose nickname was cleared. Read through `pokemonName`, never raw.
         */
        nickname: {
            type: 'string',
            maxLength: 10,
        },
        /**
         * v13: starred at Chansey (owner 2026-12-06, dec7 review): a
         * favorite sorts first in the box under every sort and has a tab of
         * its own. Only ever `true` or absent (`SaveService.setFavorite`
         * deletes the key to unstar), so the box's `favorite: 'desc'` sort
         * has exactly two groups. Absent = not a favorite, which is every
         * Pokémon saved before this.
         */
        favorite: {
            type: 'boolean',
        },
        /**
         * v14: the forme it is kept in and enters dungeons in, as the dex
         * forme suffix (the species catalogue's `forme`, `'Pirouette'` for a
         * Meloetta). Absent = its base forme, which is every Pokémon saved
         * before this. At most 24 characters, the bound
         * `PmdRosterEntrySchema` puts on it. Read through `entryFormeSpecies`
         * / `townFormeChoices`, never raw.
         */
        forme: {
            type: 'string',
            maxLength: 24,
        },
        /**
         * v15: the IQ skills the player switched off for it at the team
         * desk (owner 2026-12-10): still learned, no effect in a dungeon
         * until switched back on. Names from the IQ table, at most one per
         * skill (`IQ_SKILLS_OFF_MAX`). Absent or empty = every skill on;
         * absent is every Pokémon saved before this and the default for
         * every new one. Read through `normalizeIqSkillsOff`, never raw.
         */
        iqSkillsOff: {
            type: 'array',
            maxItems: 64,
            items: {
                type: 'string',
                maxLength: 32,
            },
        },
        /**
         * v16: its look, picked at Chansey (player request 2026-12-15): alt
         * n of SpriteCollab's alternate colors for its species, in their
         * form-number order. Absent = its usual colors, which is every
         * Pokémon saved before this. Cosmetic: read through `lookForm`
         * (`shared/lib/pokemon-data/altcolor-look.ts`), never raw.
         */
        look: {
            type: 'integer',
            minimum: 1,
            maximum: 9,
        },
        /**
         * v17: a Spinda's spot seed (doc 94 §7), the 32-bit seed its own
         * spot pattern is painted from, rolled once when it joins
         * (`SaveService.addToRoster`). Only Spinda carries one. Absent = a
         * Spinda saved before this, which derives its seed from its id.
         * Read through `spotSeedOf` (`shared/lib/sprites/spot-seed.ts`),
         * never raw.
         */
        spotSeed: {
            type: 'integer',
            minimum: 1,
            maximum: 4294967295,
        },
        /**
         * v18: the Pokémon it is fused with (doc 113 §4), by roster id and
         * species: a Kyurem whose partner is a Zekrom is Black Kyurem. The
         * partner's own document is untouched, so taking this one key off
         * separates them. Absent = not fused, which is every Pokémon saved
         * before this. The bounds are the contract's and this id's own. Read
         * through `entryFormeSpecies`, never raw.
         */
        fusedWith: {
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 64 },
                species: { type: 'string', maxLength: 64 },
            },
            required: ['id', 'species'],
        },
    },
    required: [
        'id',
        'species',
        'dexNo',
        'level',
        'xp',
        'moves',
        'partySlot',
        'isBossRecruit',
        'recruitedAt',
    ],
};

/**
 * pmdRoster migrations, exported (like `pmdBagMigrations`) so a spec can run
 * a real old document through the exact function the database registers,
 * rather than a copy of it that can drift.
 *
 * Every step so far is the IDENTITY: v1 pp, v2 shiny, v3 iq, v4 gender,
 * v5 statBoosts, v6 origin/vaultId/registered/registeredAt, v7
 * `heldItemSticky` (doc 30 §1.4), v8 `moveLinks` (doc 30 §1.6), v9
 * `acquisitionKey` (doc 28 §3.1.4), v10 `arrivedAs` (the form a Minecraft
 * arrival came as), v11 `quizNature` (the nature of the quiz sitting that
 * brought a starter; a saved Pokémon arrives with none, and the hero's
 * stays on the profile), v12 `nickname` (a saved Pokémon arrives with
 * none, so it is called by its species as before), v13 `favorite` (a
 * saved Pokémon arrives unstarred, so the box keeps its order), v14 `forme`
 * (a saved Pokémon arrives in its base forme, which is the one it was
 * always in), v15 `iqSkillsOff` (a saved Pokémon arrives with every IQ
 * skill on, which is what every skill always was), v16 `look` (a saved
 * Pokémon arrives in its usual colors, which is what it always wore), v17
 * `spotSeed` (a saved Spinda arrives with none and derives its pattern from
 * its id, so it keeps the one it is first drawn with), v18 `fusedWith` (a
 * saved Pokémon arrives fused with nobody, which is what it was). All
 * optional, none reshaping what was already stored — a saved Pokémon keeps
 * everything it had and simply arrives with nothing stuck to it and nothing
 * linked, which is what it was.
 */
export const pmdRosterMigrations = {
    1: (doc: unknown) => doc,
    2: (doc: unknown) => doc,
    3: (doc: unknown) => doc,
    4: (doc: unknown) => doc,
    5: (doc: unknown) => doc,
    6: (doc: unknown) => doc,
    7: (doc: unknown) => doc,
    8: (doc: unknown) => doc,
    9: (doc: unknown) => doc,
    10: (doc: unknown) => doc,
    11: (doc: unknown) => doc,
    12: (doc: unknown) => doc,
    13: (doc: unknown) => doc,
    14: (doc: unknown) => doc,
    15: (doc: unknown) => doc,
    16: (doc: unknown) => doc,
    17: (doc: unknown) => doc,
    18: (doc: unknown) => doc,
};

/**
 * Bag inventory entries (doc 09 §1).
 *
 * One row per item id — a MULTISET, not a stack layout. How many bag slots
 * the row costs, and where the 99-item stack boundaries fall, is derived by
 * `shared/lib/items/item-stacking.ts` (doc 30 §1.4). Keeping the derivation
 * out of the save is what makes an over-cap stack unrepresentable rather
 * than merely unwritten, and it is why the stacking rules landed as an
 * identity migration instead of a rewrite of every save on disk.
 */
export const pmdBagSchema = {
    version: 2,
    primaryKey: 'itemId',
    type: 'object',
    properties: {
        itemId: {
            type: 'string',
            maxLength: 64,
        },
        qty: {
            type: 'number',
        },
        /**
         * v1 (2026-09-14): how many of `qty` are sticky (Sticky Trap, doc 30
         * §1.4) — stuck items can't be used, thrown, given, dropped or sold
         * until a Cleanse Orb frees them, and that has to survive a save.
         * Absent means none, which is exactly what a pre-v1 bag held.
         */
        // A parked run's bag coming home leaves its receipts here too (`SaveService.returnParkedItems`).
        tutorialSkipReceipts: { type: 'object', additionalProperties: { type: 'boolean' } },
        stickyQty: {
            type: 'number',
        },
    },
    required: ['itemId', 'qty'],
};

/**
 * pmdBag migrations, exported so a spec can run a real pre-v1 document
 * through the exact function the database registers (rather than a copy of
 * it that can drift).
 *
 * v1 (2026-09-14, doc 30 §1.4) added optional `stickyQty`. Identity: a
 * saved row has always been "how many of this item you own", and the stack
 * layout is derived from it — so a v0 bag needs no reshaping. It simply
 * arrives with nothing stuck, which is what it was.
 */
/**
 * pmdRunState v18 (doc 87 §9.2.3): a parked run's public seed and how its
 * layout seed came from it. Every row before it was played unsalted, so its
 * public seed is its `runSeed` and its source is `'offline'`, which is what
 * it was. Exported so a spec runs a real v17 row through the exact function
 * the database registers.
 */
export function pmdRunStateSeedsMigration(doc: unknown): unknown {
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return doc;
    const row = doc as Record<string, unknown>;
    const runSeed = row['runSeed'];
    if (typeof runSeed !== 'number' || !Number.isFinite(runSeed)) return doc;
    return { ...row, publicSeed: runSeed | 0, layoutSource: 'offline' };
}

export const pmdBagMigrations = {
    2: (d: unknown) => d,
    1: (doc: unknown) => doc,
};

/** Kangaskhan storage inventory (doc 09 §1) — same shape as the bag. */
export const pmdStorageSchema = {
    version: 3,
    primaryKey: 'itemId',
    type: 'object',
    properties: {
        itemId: {
            type: 'string',
            maxLength: 64,
        },
        qty: {
            type: 'number',
        },
        /**
         * v1 (2026-07-21): over-cap deliveries. Run loot banks cap-exempt so
         * nothing a player carried out is ever dropped, but the excess lands
         * HERE — visible, withdraw-only — instead of silently inflating the
         * usable storage past the rank cap.
         */
        lockedQty: {
            type: 'number',
        },
        /** Pending credits survive full withdrawal until settlement completes. */
        tutorialSkipReceipts: { type: 'object', additionalProperties: { type: 'boolean' } },
        collapseReceipts: { type: 'object', additionalProperties: { type: 'boolean' } },
    },
    required: ['itemId', 'qty'],
};

/**
 * The unlock audit ledger's outbox (owner, 2026-09-21: "It should be
 * identifiable / logged / can be discovered if someone unlocked something that
 * wasn't available to them at the time").
 *
 * One row per progression unlock, queued the moment it is GRANTED and flushed
 * to api-time on the next successful sync. It is an outbox, not a second
 * source of truth: nothing in the game reads it to decide anything, and a
 * player whose flush never lands has lost a record, not progress. Every gate
 * stays offline (doc 21 §6, OFF-1).
 *
 * `id` IS the `eventId` the server deduplicates on, minted here and persisted
 * before the first send attempt — the register's rule (doc 28 §5). A key
 * minted per attempt would record the same unlock twice after a reconnect
 * through a half-delivered flush.
 *
 * A NEW collection at version 0 rather than another field on `pmdTownRecords`,
 * for two reasons. One row per unlock beats one array in one document: appends
 * from two writers are two inserts rather than a read-modify-write race. And a
 * new top-level property on that schema would move its hash and cost a version
 * bump; this costs nothing, exactly as `pmdPendingGrants` did.
 *
 * Local-only, like `pmdPendingGrants`: NOT in the sync blob. A restored save
 * arrives with an empty outbox, which is correct — the unlocks it describes
 * were already flushed from the device that made them, and the ones that were
 * not are that device's to deliver.
 */
const pmdUnlockLedgerSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        /** The client-minted `eventId`; the server's idempotency key. */
        id: {
            type: 'string',
            maxLength: 64,
        },
        /** `UnlockKind` from pmd-contracts. Stored as a plain string. */
        kind: {
            type: 'string',
            maxLength: 24,
        },
        unlockId: {
            type: 'string',
            maxLength: 96,
        },
        /** This device's clock when the unlock was granted. */
        occurredAt: {
            type: 'string',
            maxLength: 40,
        },
        /**
         * `UnlockPrereqSnapshot` — what the save held AT GRANT TIME. Free-form
         * here on purpose: the shape is owned by the contracts schema that
         * validates it on the way out, and duplicating it as JSON-schema here
         * would be a second copy to drift.
         */
        snapshot: {
            type: 'object',
        },
        /** 'queued' = not yet accepted; 'sent' = the server holds it. */
        status: {
            type: 'string',
            maxLength: 16,
        },
        sentAt: {
            type: 'string',
            maxLength: 40,
        },
    },
    required: ['id', 'kind', 'unlockId', 'occurredAt', 'snapshot', 'status'],
};

/**
 * Owed item grants, one row per grant (2026-09-12, owner playtest).
 *
 * A forced grant — a mission reward, a rank-up prize, a boss drop, the
 * daily coin pot — is written HERE first and delivered second, so the
 * delivery survives a reload. That ordering is the whole point: every
 * other pay-once bound in the save (`status: 'claimed'`, the coin-flip
 * row, `markCleared`) is recorded BEFORE the item is credited, so a
 * reload in between used to lose the item outright with the ledger
 * insisting it had been paid.
 *
 * `id` is a caller-minted deterministic grant id (`mission:<docId>:reward`),
 * which is what makes a confirm-spammer's second press a duplicate insert
 * rather than a second reward. A settled row stays as a tombstone so a
 * replayed id is refused after delivery too; ItemGrantService prunes the
 * settled tail.
 *
 * Local-only on purpose: NOT in the sync blob (pmd-contracts would need an
 * api-time redeploy to carry it), because a pending grant is an in-flight
 * UI transaction, not durable player property.
 */
const pmdPendingGrantSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 128,
        },
        itemId: {
            type: 'string',
            maxLength: 64,
        },
        qty: {
            type: 'number',
        },
        /** Where it came from, for the "why am I being asked" line. */
        source: {
            type: 'string',
        },
        /**
         * 'queued' = still owed; 'delivering' = claimed with the item write
         * in flight; 'settled' = paid, declined, or replayed.
         */
        status: {
            type: 'string',
        },
        /** Destination while delivering, then how the row ended. */
        outcome: {
            type: 'string',
        },
        /**
         * What the destination stack should read once the write lands — the
         * only way to tell, after a tab dies mid-delivery, whether the item
         * was credited. Guessing either way duplicates or loses it.
         */
        expectQty: {
            type: 'number',
        },
        createdAt: {
            type: 'string',
        },
        settledAt: {
            type: 'string',
        },
    },
    required: ['id', 'itemId', 'qty', 'status', 'createdAt'],
};

/**
 * In-flight furniture transfers between the player's things and the home
 * (doc 22 §5.4, 2026-09-20).
 *
 * A transfer is two writes in two collections — the home layout and the
 * bag/storage stack — and RxDB has no cross-collection transaction. The
 * editor has always compensated (write the destination, then move the
 * source, undo the destination if the source refuses), but compensation
 * only covers a REFUSAL. A process that dies between the two writes, or a
 * rollback write that itself fails, leaves the piece in both places: the
 * furniture is placed AND still counted in the storeroom.
 *
 * So the transfer is recorded here before its first write and settled after
 * its last, exactly as `pmdPendingGrants` records a grant before crediting
 * it. A row left `open` is a transfer nobody finished, and the two facts it
 * carries — `instanceId` (did the home write land?) and `expectOwned` (did
 * the inventory write land?) — are what let the next load READ which half
 * happened instead of guessing. Guessing costs a duplicate one way and the
 * piece the other.
 *
 * Local-only, like the grant ledger: an in-flight transfer is not durable
 * player property and never enters the sync blob.
 */
const pmdFurnitureTransferSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 128,
        },
        /** Furniture id — the same string the bag/storage stack is keyed by. */
        itemId: {
            type: 'string',
            maxLength: 64,
        },
        /** 'to-home' (placing) or 'to-inventory' (picking up). */
        direction: {
            type: 'string',
        },
        /**
         * The placement this transfer creates or destroys. Present in the
         * home layout = the home write landed; absent = it did not. A
         * furniture id could not answer that — the player may own five
         * lamps and have three of them down.
         */
        instanceId: {
            type: 'string',
            maxLength: 64,
        },
        /**
         * What the player should own across bag + storage (locked copies
         * included, as the editor's catalogue counts them) once the
         * inventory half has landed. The other half of the read.
         */
        expectOwned: {
            type: 'number',
        },
        /** 'open' = unfinished, nobody knows which half landed; 'settled'. */
        status: {
            type: 'string',
        },
        /** How a settled row ended — see PmdFurnitureTransferOutcome. */
        outcome: {
            type: 'string',
        },
        createdAt: {
            type: 'string',
        },
        settledAt: {
            type: 'string',
        },
    },
    required: ['id', 'itemId', 'direction', 'instanceId', 'expectOwned', 'status', 'createdAt'],
};

/**
 * The player-trade ledger (doc 54 §4.1, TR-2): one row per trade this side
 * has put items behind.
 *
 * A trade moves items out of one bag and into another across two clients,
 * and nothing joins the writes: not two collections on this device (the
 * bag and the grant ledger), and certainly not the other player's. So every
 * decision is written HERE before any item moves, and each row carries the
 * facts a reload needs to READ how far the writes got instead of guessing:
 * `expectOut` (what each of my stacks reads once my side has left) and
 * `outTaken` (every removal landed, so the next step is the grants). The
 * credits go through `ItemGrantService` under deterministic ids
 * (`trade:<id>:<itemId>`), which is what makes a resend, a duplicate or a
 * replayed message a no-op instead of a second copy.
 *
 * A NEW collection at version 0, not a field on `pmdTownRecords`: one row
 * per trade beats a read-modify-write array, and a new top-level property
 * there would cost that schema a version bump (the precedent is
 * `pmdUnlockLedger`).
 *
 * Local-only, like `pmdPendingGrants` and `pmdFurnitureTransfers`: NOT in
 * the sync blob. An in-flight hand-over is not durable player property, and
 * pmd-contracts would need an api-time redeploy to carry it.
 */
const pmdTradeSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        /** The trade id the requester minted (22 base64url characters). */
        id: {
            type: 'string',
            maxLength: 64,
        },
        /** 'requester' (escrows first) or 'partner' (commits in one step). */
        role: {
            type: 'string',
        },
        /**
         * Requester: escrowing → escrowed → done | refunded | reclaimed.
         * Partner: committing → committed → done | void. A free string, as
         * `pmdFurnitureTransfers.status` is: the clamp belongs in code.
         */
        phase: {
            type: 'string',
        },
        /** The terms hash both sides pressed Ready on. */
        h: {
            type: 'number',
        },
        /** The rows I give, as `[itemId, qty]` pairs. */
        out: {
            type: 'array',
            items: { type: 'array' },
        },
        /** The rows I get, as `[itemId, qty]` pairs. */
        in: {
            type: 'array',
            items: { type: 'array' },
        },
        /**
         * Per item of `out`, my bag stack once that row has left. A stack
         * still above it is a removal that never landed.
         */
        expectOut: {
            type: 'object',
        },
        /**
         * Every removal of `out` landed. Written before the partner's
         * grants, because a grant of an item that is ALSO on my side would
         * lift that stack back above `expectOut` and read as "not removed".
         */
        outTaken: {
            type: 'boolean',
        },
        /** Requester only: the partner's reply key, which `take`/`void` must carry. */
        peerKey: {
            type: 'string',
        },
        /** Display only: the "unfinished trades" line. */
        peerName: {
            type: 'string',
        },
        peerSpecies: {
            type: 'string',
        },
        /** Epoch ms, this device's clock. */
        createdAt: {
            type: 'number',
        },
        settledAt: {
            type: ['number', 'null'],
        },
    },
    required: ['id', 'role', 'phase', 'h', 'out', 'in', 'expectOut', 'peerName', 'peerSpecies', 'createdAt'],
};

/**
 * This install of the game (#3524): one row, `id: 'main'`, holding the
 * random id api-time counts "trainers" by.
 *
 * Minted on the first save this browser writes, and posted to
 * `/api/pmd/installs` once; `sentAt` stays null until that POST has been
 * answered, so a first boot offline retries on the next one.
 *
 * Local-only, like `pmdTrades`: NOT in the sync blob, because a cloud
 * restore onto a second device must not make it the first device's install.
 * `resetSave` keeps it as well: starting a new save is the same install.
 */
const pmdInstallSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        /** Always 'main'. */
        id: {
            type: 'string',
            maxLength: 16,
        },
        /** A random UUID (`mintId`). */
        installId: {
            type: 'string',
        },
        /** ISO time it was minted. */
        createdAt: {
            type: 'string',
        },
        /** ISO time api-time acknowledged it; null until then. */
        sentAt: {
            type: ['string', 'null'],
        },
    },
    required: ['id', 'installId', 'createdAt'],
};

/**
 * Accepted missions (doc 05 §1): cap 8, mission payload stored verbatim.
 *
 * v1 (doc 82 §9) added the optional `claim`: what the turn-in paid, written
 * in the same patch as the flip to `claimed` (`SaveService.setMissionStatus`).
 * Absent on every doc from before and on a claimed doc a server on the old
 * contract stripped, both of which stay valid, so the strategy is the
 * identity. Its shape is pmd-contracts' `PmdMissionClaimSchema`.
 *
 * v2 renamed the claim's `items` to `rewardItemIds` (`items` is a Trade Post
 * request key, and the save and the Trade Post share no vocabulary: api-time's
 * `no-save-to-vault.spec`). `pmdMissionClaimRewardItemIdsMigration` carries a
 * v1 claim across.
 */
export const pmdMissionSchema = {
    version: 2,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 64,
        },
        boardDate: {
            type: 'string',
        },
        missionJson: {
            type: 'object',
        },
        status: {
            type: 'string',
        },
        progress: {
            type: 'object',
        },
        acceptedAt: {
            type: 'string',
        },
        /** v1: what the turn-in paid (doc 82 §9). Only ever on a `claimed` doc. */
        claim: {
            type: 'object',
            properties: {
                at: { type: 'string' },
                via: { type: 'string' },
                money: { type: 'number' },
                rp: { type: 'number' },
                rewardItemIds: {
                    type: 'array',
                    items: { type: 'string' },
                },
                egg: { type: 'string' },
                vaultPoke: { type: 'number' },
            },
            required: ['at', 'via', 'money', 'rp', 'rewardItemIds'],
        },
    },
    required: ['id', 'boardDate', 'missionJson', 'status', 'progress', 'acceptedAt'],
};

/**
 * pmdMissions v2: a v1 claim record's `items` becomes `rewardItemIds`, the
 * same ids in the same order. A doc with no claim, or one already renamed,
 * passes through untouched.
 */
export function pmdMissionClaimRewardItemIdsMigration(doc: unknown): unknown {
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return doc;
    const row = doc as Record<string, unknown>;
    const claim = row['claim'];
    if (typeof claim !== 'object' || claim === null || Array.isArray(claim) || !('items' in claim)) return doc;
    const { items, ...rest } = claim as Record<string, unknown>;
    return { ...row, claim: { ...rest, rewardItemIds: rest['rewardItemIds'] ?? items } };
}

export const pmdMissionMigrations = {
    1: (doc: unknown) => doc,
    2: pmdMissionClaimRewardItemIdsMigration,
};

/**
 * Main-quest unlock state: single doc.
 *
 * v2 is doc 21 §3.5's migration off the linear chain (doc 02). Both new
 * fields are OPTIONAL and the strategy is the identity, which is the repo's
 * only migration pattern — absent `unlockedIds` means "pre-web save", and
 * `ProgressService.load()` backfills it lazily from `highestUnlockedIndex` ∪
 * `clearedIds` the first time it is read (`backfillUnlockedIds`).
 */
export const pmdProgressSchema = {
    version: 2,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        /**
         * Doc 21 §3.4: retained and still synced, but now a permissive upper
         * bound (`max(index over unlockedIds)`) rather than the unlock rule.
         * api-time's rescue sanity check keeps reading it and needs no change.
         */
        highestUnlockedIndex: {
            type: 'number',
        },
        clearedIds: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        /** Doc 21 §3.5 — the real unlock set, by dungeon id. */
        unlockedIds: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        /** Doc 21 §2.2 — regions arrived at. */
        arrivedRegionIds: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        firstClearedAt: {
            type: 'object',
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id', 'highestUnlockedIndex', 'clearedIds', 'updatedAt'],
};

/** The most knocked-out shinies a parked row holds for its floor (`pmdRunState.coatsTaken`). */
export const RUN_COATS_TAKEN_MAX = 256;

/**
 * Mid-run quicksaves (doc 05 §4 + doc 09): ONE PARKED RUN PER ACTIVITY
 * (id = dungeonId / 'the-pit'), snapshotted at every floor advance and on
 * an explicit Rest. Powers refresh-resume, the hub expedition board, and
 * the awaiting-rescue lifecycle.
 */
export const pmdRunStateSchema = {
    version: 29,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        dungeonId: {
            type: 'string',
        },
        runSeed: {
            type: 'number',
        },
        /** The run's public seed (v18, doc 87 §9.2.1): what Share seed shows
         *  and an SOS code carries. `runSeed` is the layout seed. */
        publicSeed: {
            type: 'integer',
            minimum: -2147483648,
            maximum: 2147483647,
        },
        /** How `runSeed` came from `publicSeed` (v18): 'salted' by the
         *  server's layout salt, 'offline' when it is the public seed. */
        layoutSource: {
            type: 'string',
            enum: ['salted', 'offline'],
        },
        floorNumber: {
            type: 'number',
        },
        belly: {
            type: 'number',
        },
        inventory: {
            type: 'array',
            items: {
                type: 'object',
            },
        },
        party: {
            type: 'array',
            items: {
                type: 'object',
            },
        },
        turnCount: {
            type: 'number',
        },
        /** Turns spent on the saved FLOOR (v6) — the floor turn limit and
         *  its wind warnings (doc 30 §1.3) survive a park. */
        turnsOnFloor: {
            type: 'number',
        },
        /** The saved floor's shop remains hostile after a resume (v7). */
        shopHostile: {
            type: 'boolean',
        },
        /** Run-wide stolen value survives parking and rescue (v8). */
        shopTheftValue: {
            type: 'number',
        },
        status: {
            type: 'string',
        },
        rescueJobId: {
            type: ['number', 'null'],
        },
        /** 'pit' runs resume level-5 copies from pitParty, not the roster. */
        mode: {
            type: 'string',
        },
        pitParty: {
            type: 'array',
            items: {
                type: 'object',
            },
        },
        /** "x,y" tiles whose floor item was already taken on the CURRENT
         *  floor (v3) — resume must not respawn looted items from the seed. */
        lootedTiles: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        /** "x,y" → times sprung, for the CURRENT floor's traps with a use
         *  limit (v15: the Summon Trap). Resume rebuilds the floor from its
         *  seed, so a spent trap must not come back armed. */
        trapUses: {
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 99 },
        },
        /** Money found DURING the run (v3) — run-locked like items: parked
         *  money can't be Persian-Bank-deposited to dodge the collapse. */
        money: {
            type: 'number',
        },
        /** Thank-you item attached to the SOS (v4, 2026-07-21): already
         *  deducted at post time; refunded to storage if the rescue
         *  expires/cancels, kept by the rescuer when it succeeds. */
        rescueRewardItem: {
            type: ['string', 'null'],
        },
        /** ISO week a parked weekly raid belongs to (v5). The schedule
         *  rotates, so a raid parked last week can't be resumed — its boss
         *  is no longer the one waiting at the summit. */
        raidWeekKey: {
            type: 'string',
        },
        /** The SOS code this run was frozen with (v9, doc 16 tier 3) — set
         *  when the board wasn't reachable, so the hub can show the code
         *  again instead of asking the player to have written it down, and
         *  so an offline SOS is told apart from a job that vanished. */
        rescueCode: {
            type: ['string', 'null'],
        },
        /** Well rested's max-belly bonus the run started with (v10, doc 58
         *  §4.2) — a resume keeps the bigger belly. Absent = not rested. */
        restedBellyBonus: {
            type: 'number',
        },
        /** Max belly the run's apples raised (v16): eaten with the belly
         *  full, each grows it, up to `BALANCE.maxBellyCeiling`. A resume
         *  keeps it. Absent = no raise. */
        maxBellyRaise: {
            type: 'integer',
            minimum: 0,
            maximum: 1000,
        },
        /** Move rank points the run earned and has not banked into the
         *  profile yet (v17, doc 87 §5), by move dex id, so a reload loses
         *  none. Absent = none. */
        moveRankPoints: {
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 250 },
        },
        /** The Zosma café meal the run took (v14, doc 75 §4.3): its dish and
         *  the buff's floors left on the parked floor. Absent = no meal. */
        cafeMeal: {
            type: 'object',
            additionalProperties: false,
            properties: {
                dish: { type: 'string', maxLength: 32 },
                floorsLeft: { type: 'integer', minimum: 0, maximum: 100 },
            },
            required: ['dish', 'floorsLeft'],
        },
        /** Unique per frozen instance, including repeated offline same-seed runs. */
        tutorialSkipSettlement: {
            type: 'object', additionalProperties: false,
            properties: {
                id: { type: 'string', maxLength: 36 }, runInstanceId: { type: 'string', maxLength: 36 },
                money: { type: 'integer', minimum: 0, maximum: 9007199254740991 },
                goods: { type: 'array', maxItems: 256, items: { type: 'object', additionalProperties: false,
                    properties: { itemId: { type: 'string', minLength: 1, maxLength: 64 },
                        qty: { type: 'integer', minimum: 1, maximum: 2147483647 },
                        stickyQty: { type: 'integer', minimum: 0, maximum: 2147483647 },
                        destination: { type: 'string', enum: ['bag', 'storage', 'owed'] } },
                    required: ['itemId', 'qty', 'stickyQty'] } },
                members: { type: 'array', maxItems: 32, items: { type: 'object', additionalProperties: false,
                    properties: { id: { type: 'string', minLength: 1, maxLength: 64 },
                        level: { type: 'integer', minimum: 1, maximum: 100 }, xp: { type: 'integer', minimum: 0, maximum: 9007199254740991 },
                        moves: { type: 'array', maxItems: 4, items: { type: 'string', minLength: 1, maxLength: 64 } },
                        pp: { type: 'array', maxItems: 4, items: { type: 'integer', minimum: 0 } },
                        moveLinks: { type: 'array', maxItems: 3, items: { type: 'boolean' } } },
                    required: ['id', 'level', 'xp', 'moves'] } },
            }, required: ['id', 'money', 'goods', 'members'],
        },
        collapseSettlementId: { type: 'string', maxLength: 64 },
        /** The wallet that went down with the team (v23, owner 2026-12-23):
         *  back on a rescue, lost on a give-up or expiry. Absent = frozen
         *  before it, or not frozen. */
        walletAtCollapse: { type: 'number', minimum: 0 },
        /** The story descent a parked run is (v13, doc 68 §3.9): its boss
         *  beat, or null for full depth. Absent = parked before it. */
        storyDescentBeat: {
            type: ['string', 'null'],
        },
        /** The story guest standing with the team at the park (v19, bug
         *  #7010), or null for none. Absent = parked before it. */
        storyGuest: {
            type: ['object', 'null'],
            additionalProperties: false,
            properties: {
                id: { type: 'string', minLength: 1, maxLength: 64 },
                level: { type: 'integer', minimum: 1, maximum: 100 },
                hp: { type: 'number', minimum: 0 },
                maxHp: { type: 'number', minimum: 1 },
                moves: { type: 'array', maxItems: 4, items: { type: 'string', minLength: 1, maxLength: 64 } },
                pp: { type: 'array', maxItems: 4, items: { type: 'integer', minimum: 0 } },
                moveLinks: { type: 'array', maxItems: 3, items: { type: 'boolean' } },
                /** Turns left on each cure berry's guard (v22, doc 07 §6). */
                guards: { type: 'object', additionalProperties: { type: 'integer', minimum: 1, maximum: 1000 } },
            },
            required: ['id', 'level', 'hp', 'maxHp', 'moves', 'pp'],
        },
        /** The salt the run's shiny coats rolled on (v20, owner 2026-12-19):
         *  a resume rolls them on it again. Absent = parked before it. */
        coatSalt: {
            type: 'integer',
            minimum: 1,
            maximum: 2147483647,
        },
        /** The key of the run's number (v25, doc 28 §3.1.4), when `coatSalt`
         *  is one: a resume opens its run under it. Absent = it has none. */
        numberKey: {
            type: 'string',
            minLength: 36,
            maxLength: 36,
        },
        /** The number the run was given on its way (v29, doc 28 §3.1.4), for
         *  its floors from `fromFloor` on; the ones before roll on
         *  `coatSalt`. Absent = none came. */
        lateNumber: {
            type: 'object',
            additionalProperties: false,
            properties: {
                numberKey: { type: 'string', minLength: 36, maxLength: 36 },
                coatSalt: { type: 'integer', minimum: 1, maximum: 2147483647 },
                fromFloor: { type: 'integer', minimum: 2, maximum: 100000 },
            },
            required: ['numberKey', 'coatSalt', 'fromFloor'],
        },
        /** The first game day the run may ask for a number on its way (v29).
         *  Absent = it does not. */
        numberAskDay: {
            type: 'string',
            minLength: 10,
            maxLength: 10,
        },
        /** Coat draws on the parked floor whose shiny was knocked out (v20):
         *  they come back plain on the resume. Absent = none. */
        coatsTaken: {
            type: 'array',
            maxItems: RUN_COATS_TAKEN_MAX,
            items: { type: 'integer', minimum: 0, maximum: 100000 },
        },
        /** The boss floor of this run whose boss already joined this save, or
         *  whose Pit trial already paid it (v21, owner 2026-12-23): a resume
         *  offers and pays it no second time. Absent = none has. */
        bossTakenFloor: {
            type: 'integer',
            minimum: 1,
            maximum: 100000,
        },
        /** The floors this run's shortcuts skipped so far, and the floor the
         *  last one came out on (v26, doc 105). Absent = it took none. */
        shortcuts: {
            type: 'object',
            additionalProperties: false,
            properties: {
                skipped: { type: 'integer', minimum: 1, maximum: 100000 },
                landing: { type: 'integer', minimum: 3, maximum: 100000 },
            },
            required: ['skipped', 'landing'],
        },
        /** The order a Pit run's dungeons come in (v27, doc 106 §5.3): the
         *  game day it set out on and its rule. Absent = parked before it, or
         *  no Pit run. */
        pitOrder: {
            type: 'object',
            additionalProperties: false,
            properties: {
                pitDay: { type: 'string', minLength: 10, maxLength: 10 },
                pitRule: { type: 'integer', minimum: 0, maximum: 1000 },
            },
            required: ['pitRule'],
        },
        /** Roster ids of the members sent home on this run (v28): a resume
         *  leaves them in town, whoever is on the team by then. Absent = none. */
        sentHome: {
            type: 'array',
            maxItems: 256,
            items: { type: 'string', minLength: 1, maxLength: 64 },
        },
        /** Beaten shinies whose question to join has no answer yet (v24): a
         *  resume asks again. Absent = none is open. The bounds are
         *  `recruit-ask.ts`'s, written out: this file imports nothing. */
        recruitAsks: {
            type: 'array',
            maxItems: 16,
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    species: { type: 'string', minLength: 1, maxLength: 64 },
                    level: { type: 'integer', minimum: 1, maximum: 100 },
                    moves: { type: 'array', maxItems: 4, items: { type: 'string', minLength: 1, maxLength: 64 } },
                    floor: { type: 'integer', minimum: 1, maximum: 100000 },
                    draw: { type: 'integer', minimum: 0, maximum: 100000 },
                    x: { type: 'integer', minimum: 0, maximum: 1000 },
                    y: { type: 'integer', minimum: 0, maximum: 1000 },
                    spotSeed: { type: 'integer', minimum: 1, maximum: 4294967295 },
                },
                required: ['species', 'level', 'moves', 'floor', 'draw', 'x', 'y'],
            },
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: [
        'id',
        'dungeonId',
        'runSeed',
        'floorNumber',
        'belly',
        'inventory',
        'status',
        'updatedAt',
    ],
};

/**
 * Town-feature persistence (doc 19): tickets, chat prefs and the later
 * feature tickets' opaque records — one doc, id 'main', every field
 * optional so each sibling ticket lands as an identity migration.
 *
 * Synced: `SyncService.buildSaveBlob` sends this doc as the save contract's
 * `townRecords` field, which pmd-contracts declares `z.unknown()` (capped at
 * `SAVE_LIMITS.townRecordsBytes`, 256 KiB), so a new field here needs no
 * contract or api-time change. Nothing upstream checks the shape either,
 * which is why every opaque record below is read through its own tolerant
 * `*RecordOf` reader.
 */
export const pmdTownRecordsSchema = {
    version: 13,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        /** ticketId → held count (minigame/dojo currencies). */
        tickets: {
            type: 'object',
        },
        /** ticketId → { day, earned } — per-day earn caps (doc 21 §4). */
        ticketDay: {
            type: 'object',
        },
        /** Closed-vocabulary chat phrases unlocked (doc 20 §6 moderation rule). */
        quickChatUnlocked: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        mutedPeers: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        chatOptIn: {
            type: 'boolean',
        },
        /** Opaque records for the sibling feature tickets. */
        fishing: {
            type: 'object',
        },
        dojo: {
            type: 'object',
        },
        yard: {
            type: 'object',
        },
        /** Daily one-shots (doc 21 §4): the coin flip's mirrored claim row. */
        daily: {
            type: 'object',
        },
        /**
         * The home on the west-road plot, for the things that are NOT part of
         * its layout (doc 31 §2.3, D2): `{ sleptDay }`, the game day key the
         * player last slept through in their own bed.
         *
         * Here rather than in `pmdHome` because the layout document is a
         * picture of a house and this is a fact about the day — and because a
         * free-form object lets D4's garden tick add its own fields without
         * another version bump, the way `dojo`/`yard`/`fishing` already do.
         */
        home: {
            type: 'object',
        },
        /**
         * Kecleon shop refreshes taken today (doc 08 §3.1):
         * `{ dateUtc, counts: { items?, tms?, megas?, wares? } }`, read and
         * written by ShopRefreshService through the shop dialog. Opaque here
         * for the same reason `dojo`/`yard`/`home` are.
         *
         * Added in v3. The feature shipped (a5dea3a) with the TypeScript type
         * only; this schema has `additionalProperties: false`, so every
         * refresh write was rejected with RxDB VD2 and the shop never
         * refreshed in production (2026-09-22).
         */
        shopRefreshes: {
            type: 'object',
        },
        /**
         * What each Kecleon counter has sold today (owner playtest
         * 2026-09-27): `{ dateUtc, sold: { <kind>: { <refresh index>:
         * { <item id>: copies } } } }`, written by the shop dialog through
         * `recordShopSale` and read with `shopSalesRecordOf`. Without it
         * every reopen re-rolled the day's full quantities. Opaque like
         * `shopRefreshes`; added in v6 — WITH the schema this time.
         */
        shopSales: {
            type: 'object',
        },
        /**
         * Spinda's Café (doc 45 §7.3, §16.6) — opaque, like `dojo`/`yard`:
         * the record carries its own `v` and `restaurantRecordOf` reads it
         * field by field. Added in v4.
         */
        restaurant: {
            type: 'object',
        },
        /**
         * The earned accessories owned (doc 45 §16.7): `{ v: 1, owned }`,
         * opaque like `restaurant` — `wardrobeRecordOf` sanitises it. Added
         * in v5.
         */
        wardrobe: {
            type: 'object',
        },
        /**
         * Crafting (doc 53 §5): `{ v: 1, known }`, the recipe ids this player
         * has learned. Opaque like `restaurant` — `craftingRecordOf`
         * sanitises it, and keeps ids this build does not know so a save
         * from a newer build round-trips. Added in v7.
         */
        crafting: {
            type: 'object',
        },
        /**
         * Active play time (#5150): `{ devices }`, device id → whole active
         * seconds that device counted. Opaque like `crafting` —
         * `playtimeRecordOf` sanitizes it, and `mergePlaytime` (per-device
         * max) is how two devices' copies meet. Added in v9.
         */
        playtime: {
            type: 'object',
        },
        /**
         * Eggs (doc 91 §8): `{ v: 1, eggs }`, the waiting Egg and the hatched
         * ones that bind an egg item to their Pokémon. Opaque like `crafting`
         * — `eggRecordOf` sanitizes it and settles it against the bag's `egg`
         * row. Added in v10.
         */
        eggs: {
            type: 'object',
        },
        /**
         * Bosses already given on a run that may be resumed (owner
         * 2026-12-23): `{ v: 1, marks }`, bounded by its writer. Opaque like
         * `crafting` — `boss-taken.ts` reads it. Added in v11.
         */
        bossesTaken: {
            type: 'object',
        },
        /**
         * Clears of each dungeon (doc 105 §4): `{ v: 1, byDungeon }`. Opaque
         * like `crafting` — `dungeon-clears.ts` reads it. Added in v13.
         */
        dungeonClears: {
            type: 'object',
        },
        /** Mints that have not reached the server yet. */
        pendingRegistrations: {
            type: 'array',
            items: { type: 'object' },
        },
        /**
         * Wild-recruit redemptions not yet confirmed (doc 28 §3.1.9): one slot
         * grant each, with the Idempotency-Key it was queued under. Added in
         * v8.
         */
        pendingAcquisitions: {
            type: 'array',
            items: { type: 'object' },
        },
        /**
         * Each yes to a Pokémon until the Pokémon is written and its receipt
         * is had (doc 28 §3.1.16), read by `waiting-receipts.ts`. Added in
         * v12.
         */
        pendingReceipts: {
            type: 'array',
            items: { type: 'object' },
        },
        /** Releases (Set free) of already-registered Pokémon. */
        pendingReleases: {
            type: 'array',
            items: { type: 'object' },
        },
        /** Field reports (doc 28 §3.1) — run starts and ends. */
        pendingRunReports: {
            type: 'array',
            items: { type: 'object' },
        },
        /**
         * Won-but-unclaimed raid legendaries. A prize is never lost to a full
         * roster: it waits here and the Register page claims it once there is
         * space (doc 28 §4 "the raid prize stays claimable on the register").
         */
        pendingPrizes: {
            type: 'array',
            items: { type: 'object' },
        },
        /** Vault hand-offs already applied (doc 19 §4) — the withdrawal ack ledger. */
        collectedIds: {
            type: 'array',
            items: { type: 'string' },
        },
        /** Cached signed guild attestation, valid until its expiresAt. */
        attestation: {
            type: ['object', 'null'],
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id'],
};

/**
 * The player's home on the west-road plot (doc 22 §4): singleton doc
 * (id 'main'), everything optional beyond the id so later tickets (T2b
 * placement, T2c visiting, residents) can add writes without a migration.
 * T2a writes only `tier` and `visibility`.
 */
export const pmdHomeSchema = {
    version: 2,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        /** Owned home tier (home.config HOME_TIERS index); absent = no home yet. */
        tier: {
            type: 'number',
        },
        /**
         * Who may visit (doc 22 §4, T2c): 'private' | 'friends' | 'public'.
         * Stored as a free string, so the T2a→T2c vocabulary change needed
         * no version bump; `normalizeVisibility` reads both spellings.
         */
        visibility: {
            type: 'string',
        },
        /**
         * v2 (doc 33 §3, W5a): the camp the base stands on (`TerrainId`) and
         * the structure standing on it (`HouseId`).
         *
         * These DID need the bump. `rooms` is a free-form array and `home` on
         * `pmdProgress` is a free-form object, so both of those absorb new
         * fields for nothing — but a new TOP-LEVEL property changes this
         * schema's hash, and RxDB refuses to open a stored collection whose
         * hash moved without the version moving too. Checked, not assumed:
         * `database.schema.spec.ts` asserts the version.
         *
         * Plain strings rather than enums for the same reason `visibility`
         * is: a save written by a later build may name a camp this one has
         * never heard of, and the clamp that decides what we can draw belongs
         * in `terrain-registry.ts`, not in a stored schema.
         */
        terrain: {
            type: 'string',
        },
        house: {
            type: 'string',
        },
        /**
         * Camps whose own flower beds have already been handed over as yard
         * placements (doc 33 §2, W5a). One-shot per terrain: without it,
         * picking a bed up and walking out would plant it again on the way
         * back in.
         */
        seededTerrains: {
            type: 'array',
            items: { type: 'string' },
        },
        /**
         * Room layout records (T2b): `{ id, w, h, wallpaper?, floor?,
         * placed[] }`. Kept as free-form objects rather than a nested
         * schema — RxDB would need a version bump for every new furniture
         * field, and the editor already validates what it reads.
         */
        rooms: {
            type: 'array',
            items: {
                type: 'object',
            },
        },
        /** Exterior placements (T2b); interior pieces live inside `rooms`. */
        placed: {
            type: 'array',
            items: {
                type: 'object',
            },
        },
        /**
         * v1 (T2b): resident ROSTER IDS (doc 22 §7), not records. The roster
         * entry stays the truth about the Pokémon; `resident` is derived
         * from this list, which is why doc 22 §7 needed no pmdRoster bump.
         */
        residents: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id'],
};

/**
 * The personality quiz's raw answers, one row per answer. Written on every
 * answer and never read; kept because deleting player data is the owner's
 * call (doc 74 §9 Q2).
 *
 * RETIRED as a collection (doc 74), like the five local-only schemas above:
 * `pmdLocal` kind `quiz` stores these rows now, and its sub-schema is this
 * schema's `properties` and `required`. None of the six is exported, and
 * none is registered again: a save from before the switch still holds them,
 * and the fold (`saveFolds()`) reads each one there under the schema RxDB
 * stored for it, not under this copy. Their version and primary key are
 * kept so the code says what those saves hold; the generator's retired
 * section (`RETIRED_SAVE_SCHEMAS`) is what the specs build such a save from.
 */
const quizAnswerSchema = {
    version: 1,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100,
        },
        questionId: {
            type: 'string',
        },
        selectedOption: {
            type: 'number',
        },
        timestamp: {
            type: 'string',
        },
    },
    required: ['id', 'questionId', 'selectedOption', 'timestamp'],
};

/**
 * The kinds of row `pmdLocal` holds (doc 74 §4.2): one per local-only
 * collection it replaces. A closed vocabulary with no `|` in it, so a key
 * splits unambiguously at its first `|` whatever the `ref` holds.
 */
export type PmdLocalKind = 'grant' | 'unlock' | 'transfer' | 'trade' | 'install' | 'quiz';

/**
 * Local-only rows (doc 74 §4.2): never in the sync blob, one kind per former
 * collection. Registered by `saveCollections()` in place of the six
 * collections it replaces (`RETIRED_SAVE_COLLECTIONS`), whose rows the fold
 * (`saveFolds()`) moves here on a save's first open by this build. Every
 * store reads and writes it through `localRows` (`local-rows.ts`), the only
 * writer: nothing in this schema ties a row's `kind` to its sub-object.
 *
 * Each row is stored verbatim under its kind, with its own `id` included
 * (`ref === row.id`), so `doc.toJSON()[kind]` is exactly today's
 * `PmdPendingGrant` / `PmdTrade` / ... Each sub-object keeps its own
 * `required`, which the save's validator enforces on a nested object, so a
 * kind's validation survives the merge. A flat union of every kind's fields
 * would have lost that, and would have clashed on types (`createdAt` is an
 * ISO string on grants and transfers, epoch ms on trades) and on names (the
 * unlock row's own `kind`).
 *
 * The sub-schemas are the six retired collections' own `properties` and
 * `required`, the same objects, so every row a pre-merge save holds files
 * under its kind (`database.schema.spec.ts` holds them to the fixture's
 * retired section).
 *
 * A new local-only record is a new kind: a sub-schema here and therefore a
 * version bump, whose strategy switches on `doc.kind` and returns the other
 * kinds untouched (doc 74 §4.4).
 */
export const pmdLocalSchema = {
    version: 0,
    primaryKey: { key: 'key', fields: ['kind', 'ref'], separator: '|' },
    type: 'object',
    properties: {
        key: {
            type: 'string',
            maxLength: 150,
        },
        /** 'grant' | 'unlock' | 'transfer' | 'trade' | 'install' | 'quiz' | 'orphan' */
        kind: {
            type: 'string',
            maxLength: 16,
        },
        /** The row's own id: what its collection used to key it by. */
        ref: {
            type: 'string',
            maxLength: 128,
        },
        grant: {
            type: 'object',
            properties: pmdPendingGrantSchema.properties,
            required: pmdPendingGrantSchema.required,
        },
        unlock: {
            type: 'object',
            properties: pmdUnlockLedgerSchema.properties,
            required: pmdUnlockLedgerSchema.required,
        },
        transfer: {
            type: 'object',
            properties: pmdFurnitureTransferSchema.properties,
            required: pmdFurnitureTransferSchema.required,
        },
        trade: {
            type: 'object',
            properties: pmdTradeSchema.properties,
            required: pmdTradeSchema.required,
        },
        install: {
            type: 'object',
            properties: pmdInstallSchema.properties,
            required: pmdInstallSchema.required,
        },
        quiz: {
            type: 'object',
            properties: quizAnswerSchema.properties,
            required: quizAnswerSchema.required,
        },
        /** A retired row the fold could not file under its kind (doc 74 §5.4). Free-form, never read by the game. */
        orphan: {
            type: 'object',
        },
    },
    required: ['key', 'kind', 'ref'],
    indexes: ['kind'],
};

/**
 * How a fold decides between a retired row and the `pmdLocal` row already
 * under its key (doc 74 §5.3): `field`'s value, ranked. `foldRank` turns it
 * into the fold engine's `precedence`.
 */
export interface FoldPrecedence {
    readonly field: string;
    readonly rank: Readonly<Record<string, number>>;
}

/** One collection `pmdLocal` replaces (doc 74 §4.1). */
export interface RetiredSaveCollection {
    /** The collection's name, never to be registered again (doc 74 §4.4). */
    readonly name: string;
    /** The `pmdLocal` kind its rows are filed under. */
    readonly kind: PmdLocalKind;
    /** Null: the existing row always wins (an install id, a quiz answer). */
    readonly precedence: FoldPrecedence | null;
}

/**
 * The six collections `pmdLocal` replaces, in fold order (doc 74 §5.2): grants
 * last, so a fold that fails partway leaves the owed items in their own
 * collection longest. The names are permanent: a `saveCollections()` key that
 * reused one would be folded into `pmdLocal` on its own first open.
 */
export const RETIRED_SAVE_COLLECTIONS: readonly RetiredSaveCollection[] = [
    { name: 'quizAnswers', kind: 'quiz', precedence: null },
    { name: 'pmdInstall', kind: 'install', precedence: null },
    {
        name: 'pmdUnlockLedger',
        kind: 'unlock',
        precedence: { field: 'status', rank: { queued: 0, sent: 1 } },
    },
    {
        name: 'pmdFurnitureTransfers',
        kind: 'transfer',
        precedence: { field: 'status', rank: { open: 0, settled: 1 } },
    },
    {
        name: 'pmdTrades',
        kind: 'trade',
        precedence: {
            field: 'phase',
            rank: { escrowing: 0, committing: 0, escrowed: 1, committed: 1, done: 2, refunded: 2, reclaimed: 2, void: 2 },
        },
    },
    {
        name: 'pmdPendingGrants',
        kind: 'grant',
        precedence: { field: 'status', rank: { queued: 0, delivering: 1, settled: 2 } },
    },
];

/**
 * A kind's precedence as the fold engine takes it (`SaveFold.precedence`,
 * `save-fold.ts`): how far along a row is. The engine files an incoming row
 * over the stored one only when its rank is STRICTLY higher, so a settled
 * grant is never made owed again, which is the double payment the grant
 * ledger exists to prevent. A value this build does not rank (a later
 * build's status) is NaN, which compares higher than nothing, so the stored
 * row stays either way round. No precedence ranks every row the same: the
 * stored install id and quiz answer always win.
 */
export function foldRank(precedence: FoldPrecedence | null): (row: Readonly<Record<string, unknown>>) => number {
    return row => {
        if (!precedence) return 0;
        const value = row[precedence.field];
        return typeof value === 'string' && Object.hasOwn(precedence.rank, value) ? precedence.rank[value] : Number.NaN;
    };
}
