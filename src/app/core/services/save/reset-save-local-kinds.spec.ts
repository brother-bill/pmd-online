import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { RESET_KEEPS_LOCAL_KINDS, RESET_WIPES_LOCAL_KINDS, SaveService } from './save.service';
import { DatabaseService, saveCollections } from '../database/database.service';
import { RETIRED_SAVE_COLLECTIONS, type PmdLocalKind } from '../database/database.schema';
import { localRows, type PmdLocalCollection } from '../database/local-rows';
import { LOCAL_KINDS, insertLocalSample } from '../database/save-samples.testing';

/**
 * `resetSave` and the local-only rows (doc 74 §4.4), on a real RxDB with the
 * save's own collections.
 *
 * Before the switch it wiped the four ledgers by COLLECTION NAME and skipped
 * a name it could not find without a word, so the day those collections
 * became `pmdLocal` kinds the reset would have kept every owed grant, unlock,
 * transfer and trade of the save it threw away. It wipes them by kind now:
 * the ledgers go, this install's id and the quiz answers stay.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;

async function harness() {
    opened = await createRxDatabase({ name: `reset_kinds_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: 100 });
    const pmdLocal = opened.collections['pmdLocal'] as unknown as PmdLocalCollection;
    for (const kind of LOCAL_KINDS) await insertLocalSample(pmdLocal, kind);
    return { save, pmdLocal };
}

async function countOf(pmdLocal: PmdLocalCollection, kind: PmdLocalKind): Promise<number> {
    return (await localRows(pmdLocal, kind).find()).length;
}

describe('SaveService.resetSave: the local-only rows, by kind (doc 74 §4.4)', () => {
    afterEach(async () => {
        await opened?.remove();
        opened = undefined;
        TestBed.resetTestingModule();
    });

    it('wipes every grant, unlock, transfer and trade row', async () => {
        const { save, pmdLocal } = await harness();
        for (const kind of RESET_WIPES_LOCAL_KINDS) expect(await countOf(pmdLocal, kind), kind).toBe(1);

        await save.resetSave();

        const survivors = [];
        for (const kind of ['grant', 'unlock', 'transfer', 'trade'] as const) {
            if (await countOf(pmdLocal, kind)) survivors.push(kind);
        }
        expect(survivors, 'a ledger row of the save thrown away survived the reset').toEqual([]);
    });

    it('keeps the install id and the quiz answers, as it kept their collections', async () => {
        const { save, pmdLocal } = await harness();
        await save.resetSave();
        expect(await countOf(pmdLocal, 'install')).toBe(1);
        expect(await countOf(pmdLocal, 'quiz')).toBe(1);
        expect(RESET_KEEPS_LOCAL_KINDS).toEqual(['install', 'quiz']);
    });

    it('decides every kind: a new kind fails here until it is wiped or kept on purpose', () => {
        const decided = [...RESET_WIPES_LOCAL_KINDS, ...RESET_KEEPS_LOCAL_KINDS].sort();
        expect(decided).toEqual(RETIRED_SAVE_COLLECTIONS.map(retired => retired.kind).sort());
        expect(new Set(decided).size).toBe(decided.length);
        expect(LOCAL_KINDS.slice().sort()).toEqual(decided);
    });
});

describe('SaveService.resetAllButTeam', () => {
    afterEach(async () => {
        await opened?.remove();
        opened = undefined;
        TestBed.resetTestingModule();
    });

    it('starts over with the Pokémon there are, who leads them and the team\'s name', async () => {
        const { save } = await harness();
        const hero = await save.completeQuiz('Hardy', 'Eevee');
        await save.updateProfile({ teamName: 'Embers', rankPoints: 500, storyFlags: { seen: true }, settings: { sound: 'on', runsOver: 'abcdefg' } });
        const { quizNature, quizCompletedAt } = await save.getProfile();

        await save.resetAllButTeam();

        expect((await save.getRoster()).map(({ id }) => id)).toEqual([hero.id]);
        expect(await save.getProfile()).toMatchObject({ teamName: 'Embers', heroRosterId: hero.id, quizNature, quizCompletedAt, money: 0, rankPoints: 0, storyFlags: {}, settings: { sound: 'on' } });
        expect((await save.getProfile()).settings).not.toHaveProperty('runsOver');
    });
});
