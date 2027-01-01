import type { PmdLocalKind } from './database.schema';
import { localRows, toLocalRow, type PmdLocalCollection, type PmdLocalRow, type PmdLocalRowOf } from './local-rows';

/**
 * One document per save collection, carrying every field today's schema
 * declares: what the save-migration specs write and read back.
 *
 * TEST-ONLY. `database.migration-round-trip.spec.ts` writes each with the
 * previous version's schema and opens it with today's build;
 * `database.fold-round-trip.spec.ts` (doc 74 §7.1) builds a pre-merge save
 * from them, the six local-only rows into their retired collections, and
 * folds it. A new collection needs a row in `SAVE_SAMPLES`, a new `pmdLocal`
 * kind one in `LOCAL_SAMPLES`; the round-trip spec says so.
 */

type Doc = Record<string, unknown>;

/** The surviving collections' documents, keyed by collection. */
export const SAVE_SAMPLES: Record<string, Doc> = {
    pmdProgress: {
        id: 'main',
        highestUnlockedIndex: 4,
        clearedIds: ['tiny-woods', 'thunderwave-cave'],
        unlockedIds: ['tiny-woods', 'thunderwave-cave', 'mt-steel'],
        arrivedRegionIds: ['treasure-town'],
        firstClearedAt: { 'tiny-woods': '2026-01-03T00:00:00.000Z' },
        updatedAt: '2026-01-04T00:00:00.000Z',
    },
    pmdProfile: {
        id: 'main',
        teamName: 'Team Returning',
        quizCompletedAt: '2026-01-01T00:00:00.000Z',
        quizNature: 'brave',
        money: 1234,
        bankMoney: 5000,
        deedPurchase: {},
        rankPoints: 321,
        storyFlags: { metWigglytuff: true },
        story: { arc: 'guild', beats: { joined: true } },
        heroRosterId: 'hero-1',
        partnerRosterId: 'partner-1',
        settings: { musicVolume: 0.4, language: 'en', reducedMotion: false },
        activityTickets: {},
        updatedAt: '2026-01-05T00:00:00.000Z',
    },
    pmdRoster: {
        id: 'hero-1',
        species: 'pikachu',
        dexNo: 25,
        level: 12,
        xp: 3400,
        moves: ['thunder-shock', 'quick-attack', 'growl'],
        pp: [20, 25, 30],
        moveLinks: [true, false],
        heldItem: 'oran-berry',
        heldItemSticky: false,
        partySlot: 0,
        isBossRecruit: false,
        shiny: false,
        iq: 40,
        gender: 'M',
        statBoosts: { atk: 1 },
        origin: 'quiz',
        vaultId: '00000000-0000-4000-8000-000000000001',
        recruitedAt: '2026-01-01T00:00:00.000Z',
        registered: true,
        registeredAt: '2026-01-02T00:00:00.000Z',
        favorite: true,
        forme: 'Pirouette',
        iqSkillsOff: ['Gap Prober', 'Item Catcher'],
    },
    pmdTownRecords: {
        id: 'main',
        tickets: { dojo: 2 },
        ticketDay: { dojo: { day: '2026-01-05', earned: 1 } },
        quickChatUnlocked: ['hello'],
        mutedPeers: ['peer-x'],
        chatOptIn: true,
        fishing: { log: {} },
        dojo: { belts: {} },
        yard: { tickets: 1 },
        daily: { coinFlip: { day: '2026-01-05' } },
        home: { sleptDay: '2026-01-04' },
        shopRefreshes: { dateUtc: '2026-01-05', counts: { items: 1 } },
        shopSales: { dateUtc: '2026-01-05', sold: { items: { '0': { 'oran-berry': 1 } } } },
        restaurant: { xp: 10 },
        wardrobe: { owned: ['toque'] },
        crafting: { v: 1, known: ['plank-shelf'] },
        playtime: { devices: { 'device-a': 3600 } },
        eggs: {
            v: 1,
            eggs: [{ id: 'mission:d1:egg', species: 'Pichu', gender: 'M', floor: 3, receivedAt: null, place: 'bag', steps: 12, state: 'waiting', rosterId: null, itemId: null, hatchedAt: null }],
        },
        bossesTaken: { v: 1, marks: ['mt-thunder:7919:4242:10'] },
        dungeonClears: { v: 1, byDungeon: { 'mt-thunder': { count: 11, run: '7919:4242' } } },
        pendingRegistrations: [],
        pendingReceipts: [{ kind: 'recruit', id: 'whismur-1', at: '2026-01-05T00:00:00.000Z', join: { species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild', gender: 'F' } }],
        pendingReleases: [],
        pendingRunReports: [],
        pendingPrizes: [],
        collectedIds: ['vault-1'],
        attestation: null,
        updatedAt: '2026-01-05T00:00:00.000Z',
    },
    pmdBag: { itemId: 'oran-berry', qty: 5, stickyQty: 1 },
    pmdStorage: { itemId: 'apple', qty: 40, lockedQty: 2 },
    pmdMissions: {
        id: 'mission-1',
        boardDate: '2026-01-05',
        missionJson: { kind: 'rescue', target: 'caterpie' },
        status: 'claimed',
        progress: { found: true },
        acceptedAt: '2026-01-05T01:00:00.000Z',
        claim: { at: '2026-01-05T03:00:00.000Z', via: 'board', money: 120, rp: 10, rewardItemIds: ['oran_berry'] },
    },
    pmdHome: {
        id: 'main',
        tier: 1,
        visibility: 'friends',
        terrain: 'meadow',
        house: 'tent',
        seededTerrains: ['meadow'],
        rooms: [{ id: 'main', placed: [] }],
        placed: [],
        residents: ['partner-1'],
        updatedAt: '2026-01-05T05:00:00.000Z',
    },
    pmdRunState: {
        id: 'tiny-woods',
        dungeonId: 'tiny-woods',
        runSeed: 12345,
        floorNumber: 3,
        belly: 80,
        inventory: [{ itemKey: 'apple', count: 1 }],
        party: [{ rosterId: 'hero-1', hp: 30, maxHp: 35, pp: [20, 25, 30] }],
        turnCount: 120,
        turnsOnFloor: 14,
        shopHostile: false,
        shopTheftValue: 0,
        status: 'active',
        rescueJobId: null,
        rescueRewardItem: null,
        rescueCode: null,
        mode: 'story',
        lootedTiles: ['3,4'],
        money: 50,
        raidWeekKey: '2026-W01',
        publicSeed: 12345,
        layoutSource: 'offline',
        storyGuest: {
            id: 'story-guest-tyranitar',
            level: 30,
            hp: 88,
            maxHp: 104,
            moves: ['crunch', 'rock-slide'],
            pp: [15, 10],
            moveLinks: [false],
        },
        updatedAt: '2026-01-05T06:00:00.000Z',
    },
};

/**
 * One row per `pmdLocal` kind (doc 74 §4.2), each exactly what its retired
 * collection held, keyed by kind.
 */
export const LOCAL_SAMPLES: { [K in PmdLocalKind]: PmdLocalRowOf[K] } = {
    grant: {
        id: 'mission:mission-1:reward',
        itemId: 'reviver-seed',
        qty: 1,
        source: 'mission',
        status: 'queued',
        createdAt: '2026-01-05T02:00:00.000Z',
    },
    unlock: {
        id: '00000000-0000-4000-8000-000000000002',
        kind: 'dungeon',
        unlockId: 'mt-steel',
        occurredAt: '2026-01-05T03:00:00.000Z',
        snapshot: { clearedIds: ['tiny-woods'] },
        status: 'queued',
    },
    transfer: {
        id: 'furniture:to-home:inst-1',
        itemId: 'straw-bed',
        direction: 'to-home',
        instanceId: 'inst-1',
        expectOwned: 0,
        status: 'open',
        createdAt: '2026-01-05T04:00:00.000Z',
    },
    trade: {
        id: 'AAAAAAAAAAAAAAAAAAAAAA',
        role: 'requester',
        phase: 'escrowed',
        h: 123456789,
        out: [['oran-berry', 3]],
        in: [['apple', 2]],
        expectOut: { 'oran-berry': 2 },
        outTaken: true,
        peerKey: 'BBBBBBBBBBB',
        peerName: 'Teddiursa',
        peerSpecies: 'teddiursa',
        createdAt: 1767585600000,
        settledAt: null,
    },
    install: {
        id: 'main',
        installId: '6f1c2a9e-0b7d-4d8e-9a3f-2c5e7b1d4a60',
        createdAt: '2026-11-02T12:00:00.000Z',
        sentAt: null,
    },
    quiz: {
        id: 'q1_1727000000000',
        questionId: 'q1',
        selectedOption: 2,
        timestamp: '2026-01-02T03:04:05.000Z',
    },
};

/** Every kind, in `LOCAL_SAMPLES`' order. */
export const LOCAL_KINDS = Object.keys(LOCAL_SAMPLES) as PmdLocalKind[];

/** `kind`'s sample as the `pmdLocal` document that stores it. */
export function localSampleRow<K extends PmdLocalKind>(kind: K): PmdLocalRow {
    return toLocalRow(kind, LOCAL_SAMPLES[kind]);
}

/** Write `kind`'s sample into `pmdLocal` the way the game does, through `localRows`. */
export function insertLocalSample<K extends PmdLocalKind>(pmdLocal: PmdLocalCollection, kind: K): Promise<void> {
    return localRows(pmdLocal, kind).insert(LOCAL_SAMPLES[kind]);
}
