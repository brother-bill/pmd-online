import { describe, expect, it } from 'vitest';
import { createRxDatabase, type RxCollectionCreator, type RxJsonSchema } from 'rxdb';
import { saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { SAVE_SCHEMA_FIXTURE, type SaveSchemaFixtureEntry } from './save-schema.fixture';
import { schemaFingerprint } from './schema-fingerprint';

/**
 * What a returning player does the day a schema version ships: a save written
 * by the PREVIOUS build, opened by this one.
 *
 * `database.schema-migrations.spec.ts` checks a strategy EXISTS for every
 * version. This checks the newest one WORKS: for each save collection, a
 * document is written with the previous version's schema (as committed — git
 * is read by `pnpm run generate:save-schema-fixture`) into a real RxDB, and
 * the database is opened exactly the way `DatabaseService` opens it, with
 * today's `saveCollections()` through `openSaveDatabase`. It must open,
 * migrate, and hand the document back intact. With pmdTownRecords' strategy 6
 * removed (#436), its case fails with DM4.
 *
 * Only the latest step is covered, on purpose (owner 2026-09-28: no real
 * users yet, so guard the latest and future migrations without a fixture of
 * every schema ever shipped). The first case is what makes it cover the
 * FUTURE ones: change a schema and it fails until the fixture is regenerated,
 * which moves "previous" to the version just shipped — so the new migration
 * is under test with no further work. The generator refuses a schema changed
 * without a version bump (RxDB DB6 for every existing save).
 *
 * Most strategies are the identity (each version only ADDED optional
 * fields), so "intact" means equal. A migration that genuinely reshapes a
 * document writes its expected value out in `MIGRATED` below — the spec
 * grows at that point, it is not loosened.
 */

const logger = { info: () => undefined };
const creators = saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;

type Doc = Record<string, unknown>;
type PreviousSchema = NonNullable<SaveSchemaFixtureEntry['previous']>['schema'];

/**
 * One document per collection, carrying every field today's schema declares.
 * The previous version's save gets it with the fields that version did not
 * have yet taken out — a save from back then simply could not hold them.
 * A new collection needs a row here; the spec says so.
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
        status: 'claimed',
        progress: { found: true },
        acceptedAt: '2026-01-05T01:00:00.000Z',
        claim: { at: '2026-01-05T03:00:00.000Z', via: 'board', money: 120, rp: 10, rewardItemIds: ['oran_berry'] },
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
    pmdTrades: {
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
    pmdInstall: {
        id: 'main',
        installId: '6f1c2a9e-0b7d-4d8e-9a3f-2c5e7b1d4a60',
        createdAt: '2026-11-02T12:00:00.000Z',
        sentAt: null,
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
 * What the newest step makes of the previous version's document, for the
 * collections whose newest strategy is not the identity.
 */
const MIGRATED: Record<string, (doc: Doc) => Doc> = {
    // v2: the claim record's `items` is `rewardItemIds`, same ids.
    pmdMissions: doc => {
        const { claim, ...rest } = doc;
        if (!('items' in (claim as Doc))) return doc;
        const { items, ...paid } = claim as Doc;
        return { ...rest, claim: { ...paid, rewardItemIds: items } };
    },
};

/**
 * A field a previous version held under another name, written the way that
 * build wrote it (keyed `collection vN`, so it lapses once the fixture's
 * previous version moves on). `MIGRATED` states what today's build makes of it.
 */
const AS_PREVIOUSLY_WRITTEN: Record<string, (doc: Doc) => Doc> = {
    // pmdMissions v1 named the claim's item ids `items`.
    'pmdMissions v1': ({ claim, ...doc }) => {
        const { rewardItemIds, ...paid } = claim as Doc;
        return { ...doc, claim: { ...paid, items: rewardItemIds } };
    },
};

/** The sample as a save written with `schema` could have held it. */
function docFor(collection: string, schema: PreviousSchema): Doc {
    const doc = Object.fromEntries(
        Object.entries(SAMPLES[collection]).filter(([key]) => key in schema.properties),
    );
    return AS_PREVIOUSLY_WRITTEN[`${collection} v${schema.version}`]?.(doc) ?? doc;
}

function identityStrategies(version: number): Record<number, (doc: Doc) => Doc> {
    return Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: Doc) => doc]));
}

/**
 * Write `doc` into `collection` exactly as the previous build did: a database
 * holding that version's schema, closed again the way a closed tab leaves it.
 */
async function writeWithPreviousBuild(name: string, collection: string, schema: PreviousSchema, doc: Doc) {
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

/** Every collection that has a previous version to come from. */
const CASES = Object.entries(SAVE_SCHEMA_FIXTURE)
    .filter(([, entry]) => entry.previous !== null)
    .map(([collection, entry]) => ({
        label: `${collection} v${entry.previous!.version} → v${entry.version}`,
        collection,
        previous: entry.previous!.schema,
    }));

describe("save migrations: the previous version of every save opens with today's build", () => {
    it('the fixture matches today\'s schemas (else: pnpm run generate:save-schema-fixture)', () => {
        const stale = Object.entries(creators)
            .filter(([collection, creator]) => {
                const entry = SAVE_SCHEMA_FIXTURE[collection];
                return (
                    !entry ||
                    entry.version !== creator.schema.version ||
                    entry.fingerprint !== schemaFingerprint(creator.schema)
                );
            })
            .map(([collection]) => collection);
        // A schema changed. Regenerate the fixture — which also puts the new
        // migration under test, and refuses a change that kept its version.
        expect(stale).toEqual([]);
    });

    it('every collection has a sample document', () => {
        expect(Object.keys(creators).filter(collection => !SAMPLES[collection])).toEqual([]);
    });

    it.each(CASES)('$label: opens, migrates and reads back intact', async ({ collection, previous }) => {
        const name = uniqueDbName(`rt-${collection}`);
        const doc = docFor(collection, previous);
        await writeWithPreviousBuild(name, collection, previous, doc);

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
            const found = await current.findOne(String(doc[previous.primaryKey])).exec();
            expect(found, 'the document survived the migration').not.toBeNull();
            const expected = MIGRATED[collection]?.(doc) ?? doc;
            expect(found!.toJSON()).toEqual(expected);
            // ...and invents no field the previous build did not write: a
            // v18 run row comes back with no `storyGuest`, which is what
            // tells the scene the row was parked before v19 (bug #7010).
            expect(Object.keys(found!.toJSON()).sort()).toEqual(Object.keys(expected).sort());
            expect(reset).toEqual([]);
        } finally {
            await database.close();
        }
    });
});
