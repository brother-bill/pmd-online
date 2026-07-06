/** Player profile singleton (doc 09 §1): quiz result, currencies, story flags, settings. */
export const pmdProfileSchema = {
    version: 1,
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
        rankPoints: {
            type: 'number',
        },
        storyFlags: {
            type: 'object',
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

/** One doc per recruited Pokémon (doc 09 §1). partySlot 0 = leader, 1-2 = party, -1 = storage. */
export const pmdRosterSchema = {
    version: 1,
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
 * Mid-run quicksave (doc 05 §4 + doc 09): a single doc snapshotted at every
 * floor advance. Powers refresh-resume and the awaiting-rescue lifecycle
 * (continue-from-floor after another player completes the rescue).
 */
export const pmdRunStateSchema = {
    version: 1,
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
