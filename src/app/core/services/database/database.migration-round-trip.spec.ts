import { describe, expect, it } from 'vitest';
import { createRxDatabase, type RxCollectionCreator, type RxJsonSchema } from 'rxdb';
import { saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { SAVE_SCHEMA_HISTORY, type HistoricalSchema } from './save-schema-history.fixture';

/**
 * What a returning player does: a save written by an OLD build, opened by
 * THIS one.
 *
 * `database.schema-migrations.spec.ts` checks that a strategy exists for
 * every version. This checks that it WORKS: for every schema each save
 * collection has ever shipped (`save-schema-history.fixture.ts`, read out of
 * git), a document is written with that schema into a real RxDB, and the
 * database is then opened exactly the way `DatabaseService` opens it — with
 * today's `saveCollections()`, through `openSaveDatabase`. It must open,
 * migrate, and hand back the document with its data intact.
 *
 * Had this existed on 2026-09-27, #436 (pmdTownRecords v6, no strategy 6)
 * would have failed here with DM4 instead of on every returning player's
 * machine.
 *
 * Every current strategy is the identity (each version only ADDED optional
 * fields), so "intact" means equal. A strategy that genuinely reshapes a
 * document will need its expected value written out below — that is the
 * point at which this spec should grow, not be loosened.
 */

const logger = { info: () => undefined };
const creators = saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;

type Doc = Record<string, unknown>;

/**
 * One document per collection, carrying (at least) every field today's schema
 * declares. Older versions get this with the fields their schema did not have
 * yet taken out — a save from back then simply could not hold them.
 */
const SAMPLES: Record<string, Doc> = {
    quizAnswers: {
        id: 'q1_1727000000000',
        questionId: 'q1',
        selectedOption: 2,
        timestamp: '2026-01-02T03:04:05.000Z',
    },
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
        pendingRegistrations: [],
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
        status: 'accepted',
        progress: { found: false },
        acceptedAt: '2026-01-05T01:00:00.000Z',
    },
    pmdPendingGrants: {
        id: 'mission:mission-1:reward',
        itemId: 'reviver-seed',
        qty: 1,
        source: 'mission',
        status: 'queued',
        createdAt: '2026-01-05T02:00:00.000Z',
    },
    pmdUnlockLedger: {
        id: '00000000-0000-4000-8000-000000000002',
        kind: 'dungeon',
        unlockId: 'mt-steel',
        occurredAt: '2026-01-05T03:00:00.000Z',
        snapshot: { clearedIds: ['tiny-woods'] },
        status: 'queued',
    },
    pmdFurnitureTransfers: {
        id: 'furniture:to-home:inst-1',
        itemId: 'straw-bed',
        direction: 'to-home',
        instanceId: 'inst-1',
        expectOwned: 0,
        status: 'open',
        createdAt: '2026-01-05T04:00:00.000Z',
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
        updatedAt: '2026-01-05T06:00:00.000Z',
    },
};

/**
 * The one field whose TYPE changed between versions rather than being added:
 * pmdHome v0 declared `residents` as records, v1 retyped it to roster ids
 * with an identity strategy, on the grounds that nothing had written the
 * field yet (see `saveCollections`). A v0 save therefore has no residents,
 * and that is the save this builds — a v0 save that DID hold records would
 * fail v1's validation mid-migration, which is the claim that comment makes.
 */
const WITHOUT_AT_VERSION: Record<string, Record<number, string[]>> = {
    pmdHome: { 0: ['residents'] },
};

/** The sample as a save written with `schema` could have held it. */
function docFor(collection: string, schema: HistoricalSchema['schema']): Doc {
    const absent = WITHOUT_AT_VERSION[collection]?.[schema.version] ?? [];
    return Object.fromEntries(
        Object.entries(SAMPLES[collection]).filter(
            ([key]) => key in schema.properties && !absent.includes(key),
        ),
    );
}

/** Every (collection, version, shape) the history holds, oldest first. */
const CASES = Object.entries(SAVE_SCHEMA_HISTORY).flatMap(([collection, byVersion]) =>
    Object.entries(byVersion).flatMap(([version, shapes]) =>
        shapes.map((shape, index) => ({
            label: `${collection} v${version}${shapes.length > 1 ? ` (shape ${index + 1}/${shapes.length}, ${shape.commit})` : ''}`,
            collection,
            version: Number(version),
            shape,
        })),
    ),
);

function identityStrategies(version: number): Record<number, (doc: Doc) => Doc> {
    return Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: Doc) => doc]));
}

/**
 * Write `doc` into `collection` exactly as a build at that version did: a
 * database holding the historical schema, closed again the way a closed tab
 * leaves it.
 */
async function writeWithOldBuild(
    name: string,
    collection: string,
    schema: HistoricalSchema['schema'],
    doc: Doc,
): Promise<void> {
    const old = await createRxDatabase({ name, storage: saveTestStorage(), multiInstance: false });
    await old.addCollections({
        [collection]: {
            schema: structuredClone(schema) as RxJsonSchema<Doc>,
            // Nothing migrates: at the time, this WAS the newest version. The
            // strategies are there because RxDB's dev-mode refuses a collection
            // without exactly one per version (COL12), and whether dev-mode is
            // registered in this worker depends on which spec ran first.
            migrationStrategies: identityStrategies(schema.version),
            autoMigrate: false,
        },
    });
    await old.collections[collection].insert(doc);
    await old.close();
}

describe('save migrations: every historical schema opens with today\'s build', () => {
    it('the history fixture is current — its newest shape of every collection IS today\'s schema', () => {
        // If this fails, a schema changed and the fixture was not rebuilt:
        //   pnpm run generate:save-schema-history
        // (and if the change kept its version number, the round trip for
        // the older shape will fail next with DB6 — which is the real bug).
        for (const [collection, creator] of Object.entries(creators)) {
            const byVersion = SAVE_SCHEMA_HISTORY[collection];
            expect(byVersion, `${collection} is missing from the history fixture`).toBeDefined();
            const versions = Object.keys(byVersion).map(Number);
            const newest = Math.max(...versions);
            const shapes = byVersion[newest];
            expect(newest, collection).toBe(creator.schema.version);
            expect(JSON.parse(JSON.stringify(creator.schema)), collection).toEqual(
                shapes[shapes.length - 1].schema,
            );
        }
    });

    it('the history covers the versions the ticket names: every one for pmdTownRecords and pmdProfile, current-1 for the rest', () => {
        for (const collection of ['pmdTownRecords', 'pmdProfile']) {
            const version = creators[collection].schema.version;
            const held = Object.keys(SAVE_SCHEMA_HISTORY[collection]).map(Number);
            expect(held, collection).toEqual(Array.from({ length: version + 1 }, (_, v) => v));
        }
        for (const [collection, creator] of Object.entries(creators)) {
            const version = creator.schema.version;
            if (version === 0) continue;
            // quizAnswers reached v1 before this repository's history begins.
            if (collection === 'quizAnswers') continue;
            // pmdRoster went v3 -> v5 in one commit; no build ever shipped v4.
            const previous = collection === 'pmdRoster' && version === 5 ? 3 : version - 1;
            expect(SAVE_SCHEMA_HISTORY[collection][previous], `${collection} v${previous}`).toBeDefined();
        }
    });

    it.each(CASES)('$label → opens, migrates and reads back intact', async ({ collection, shape }) => {
        const name = uniqueDbName(`rt-${collection}`);
        const doc = docFor(collection, shape.schema);
        await writeWithOldBuild(name, collection, shape.schema, doc);

        const reset: unknown[] = [];
        const database = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: saveCollections(logger) as unknown as Record<string, RxCollectionCreator>,
            lock: noLock,
            multiInstance: false,
            onMigrationReset: r => reset.push(r),
        });
        try {
            const current = database.collections[collection];
            expect(await current.migrationNeeded()).toBe(false);
            const found = await current.findOne(String(doc[shape.schema.primaryKey])).exec();
            expect(found, 'the document survived the migration').not.toBeNull();
            expect(found!.toJSON()).toEqual(doc);
            expect(reset).toEqual([]);
        } finally {
            await database.close();
        }
    });
});
