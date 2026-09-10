/** Player profile singleton (doc 09 §1): quiz result, currencies, story flags, settings. */
export const pmdProfileSchema = {
    version: 3,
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
        rankPoints: {
            type: 'number',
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
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id', 'teamName', 'money', 'rankPoints', 'storyFlags', 'updatedAt'],
};

/** One doc per recruited Pokémon (doc 09 §1). partySlot 0 = leader, 1 = partner, -1 = storage. */
export const pmdRosterSchema = {
    version: 6,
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
        heldItem: {
            type: ['string', 'null'],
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
 * Town-side server acknowledgements (doc 19 §4 / doc 24 §5). One doc, one
 * growing id list: every server hand-off the client has already APPLIED —
 * today, Trade Post withdrawal ack ids.
 *
 * Withdrawals are the only way a server good enters the client-authoritative
 * save, so they have to be exactly-once: a retried request, a replayed
 * response, or a second tab racing the same row must not mint the goods
 * twice. Recording the ack id before applying makes the operation idempotent
 * without the server having to remember what this device did.
 */
export const pmdTownRecordsSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        /** Applied server hand-off ids (withdrawal acks). */
        collectedIds: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id', 'collectedIds', 'updatedAt'],
};

/** Bag inventory entries (doc 09 §1). */
export const pmdBagSchema = {
    version: 0,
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
    },
    required: ['itemId', 'qty'],
};

/** Kangaskhan storage inventory (doc 09 §1) — same shape as the bag. */
export const pmdStorageSchema = {
    version: 1,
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
    },
    required: ['itemId', 'qty'],
};

/** Accepted missions (doc 05 §1): cap 8, mission payload stored verbatim. */
export const pmdMissionSchema = {
    version: 0,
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
    },
    required: ['id', 'boardDate', 'missionJson', 'status', 'progress', 'acceptedAt'],
};

/** Main-quest unlock chain (doc 02): single doc, linear progression. */
export const pmdProgressSchema = {
    version: 1,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        highestUnlockedIndex: {
            type: 'number',
        },
        clearedIds: {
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

/**
 * Mid-run quicksaves (doc 05 §4 + doc 09): ONE PARKED RUN PER ACTIVITY
 * (id = dungeonId / 'the-pit'), snapshotted at every floor advance and on
 * an explicit Rest. Powers refresh-resume, the hub expedition board, and
 * the awaiting-rescue lifecycle.
 */
export const pmdRunStateSchema = {
    version: 5,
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

export const quizAnswerSchema = {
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
