import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';

import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_ID, pitMiniBossLevel } from '../../../shared/config/pit-config';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { provideGameClock } from '../../../core/services/clock/game-clock';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from '../../../core/services/registry/device-key.store';
import { RecruitReceiptsService } from '../../../core/services/registry/recruit-receipts.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../core/services/sync/sync.service';
import { DungeonStateManager } from '../lib/dungeon-state';
import { pitMiniBossAsks, pitMiniBossId, pitMiniBossShiny, pitMiniBossSpecies } from '../lib/pit-mini-boss';
import { getDefaultMoveset } from '../lib/turn-system';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonScene } from './dungeon.scene';
import { PitMiniBoss, type PitMiniBossHost } from './pit-mini-boss';

/**
 * A beaten mini boss asks to join (doc 103 §2.3, §6), from its fall to the
 * roster: the scene's own seams, the run, the save and the database's methods
 * are real, over an in-memory save. A "page" is a scene and a run of its own
 * over that save; a reload drops one and resumes the parked row in the next.
 * What opens the question is `pit-mini-boss.spec.ts`. Nobody is signed in here:
 * the receipt one that joins gets is `recruit-yes-reload.spec.ts`.
 */

const SEED = 7;
/** Only a run in the order of a day has mini bosses. */
const ORDER = { pitDay: '2027-01-04', pitRule: 1 };
const FLOOR = 10;
const POOL = ['Dwebble', 'Litleo', 'Deerling', 'Rattata'];
const SPECIES = pitMiniBossSpecies(SEED, FLOOR, POOL)!;
const saltWhere = (asks: boolean, shiny: boolean): number => {
    for (let coatSalt = 1; ; coatSalt++) {
        const visit = { runSeed: SEED, coatSalt };
        if (pitMiniBossAsks(visit, FLOOR, {}) === asks && pitMiniBossShiny(visit, FLOOR) === shiny) return coatSalt;
    }
};
const PLAIN = saltWhere(true, false);
const SHINY = saltWhere(true, true);
const SILENT = saltWhere(false, false);

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
const shipped = miniSwitch.enabled;
let db: FakeDatabaseService;
let save: SaveService;

const parked = () => db.getRunState(PIT_ID);
const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero');

async function page({ salt = PLAIN, resume = false, party = false } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    store.startDungeon();
    run.startPitRun(SEED, ORDER);
    run.setCoatSalt(salt);
    if (resume) {
        const row = (await parked())!;
        run.setResume(parkedRunResume(row, row.floorNumber));
    }
    run.pitAdvanceTo(FLOOR);
    while (store.floorNumber() < FLOOR) store.advanceFloor();
    const log: string[] = [];
    vi.spyOn(store, 'addMessage').mockImplementation(((line: string | { key: string }) =>
        void log.push(typeof line === 'string' ? line : line.key)) as never);
    const bodies: DungeonEntity[] = [];
    const engine = {
        findEnemyBody: (id: string) => bodies.find(body => body.id === id),
        addEnemy: () => false,
        leaderRecruitMods: () => ({ rankBonus: 0, itemBonus: 0, iqBonus: 1 }),
        isLive: () => true,
        getTurnsOnFloor: () => 12,
    };
    const questions: { icon?: string; title: string; note?: string; answer: (yes: boolean) => void }[] = [];
    const reported: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db, saveService: save, recruitReceipts: TestBed.inject(RecruitReceiptsService), dungeonTurnStore: store, dungeonState: new DungeonStateManager(), turnEngine: engine,
        session: { selfId: 'me', isActive: () => party, peers: () => [{ id: 'mate' }] },
        floorSync: { sharedEnemyRoster: () => null },
        snapshotPartyVitals: () => [], pitPartyToSave: () => ({}),
        pickupSfx: { pickedUp: vi.fn() },
        grants: { grant: async () => undefined },
        trans: { instant: (key: string) => key },
        registerList: { askLine: (receipt?: object) => `can register: ${receipt !== undefined}`, sayNoAccount: async () => undefined },
        acquisitionRun: {
            runId: run.runInstanceId(), grant: null,
            ask: { dungeonId: PIT_ID, entryKind: 'pit', numberKey: crypto.randomUUID(), loadout: [], requestKey: 'entry-1' },
        },
        dialogService: {
            confirm: ({ icon, title, note }: { icon?: string; title: string; note?: string }) => new Promise<boolean>(answer => questions.push({ icon, title, note, answer })),
        },
        crashReports: { reportRejection: (where: string) => (error: unknown) => void reported.push(`${where}: ${String(error)}`) },
    });
    const host = (DungeonScene as unknown as { pitMiniBossHost(scene: unknown): PitMiniBossHost }).pitMiniBossHost(scene);
    const boss = new PitMiniBoss(host);
    if (!resume) bodies.push({ id: pitMiniBossId(FLOOR), position: { x: 4, y: 5 }, stats: { hp: 9 } } as unknown as DungeonEntity);
    await boss.arm(POOL);
    return {
        run, log, questions, reported,
        /** It falls, and the run is saved. */
        beat: async () => {
            bodies[0].stats.hp = 0;
            bodies.length = 0;
            boss.poll();
            await vi.waitFor(async () => expect((await parked())?.bossTakenFloor).toBe(FLOOR));
        },
        /** What the floor build does with the parked questions, once the floor is up. */
        askAgain: () => proto['askOpenRecruits'].call(scene) as Promise<void>,
        openAsks: async () => ((await parked())?.recruitAsks ?? []).length,
    };
}
type Page = Awaited<ReturnType<typeof page>>;

const asked = ({ questions }: Page, times = 1) => vi.waitFor(() => expect(questions).toHaveLength(times));

async function questionOpen(opts: Parameters<typeof page>[0] = {}) {
    const first = await page(opts);
    await first.beat();
    await asked(first);
    return first;
}

describe.each([['on', true], ['off', false]])('receipts %s', (_state, receipts) => {
    useRecruitReceipts(receipts);
    beforeEach(async () => {
        miniSwitch.enabled = true;
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        TestBed.configureTestingModule({ providers: [
            provideGameClock(),
            { provide: DatabaseService, useValue: db },
            { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
            { provide: PmdAuthService, useValue: {
                user: () => null, accountId: () => null, accountVersion: 0, isSignedIn: () => false, sessionStarted$: NEVER, renewSession: async () => false,
            } },
            { provide: SyncService, useValue: { pushSnapshot: async () => true } },
            answerPmdApiAsSent(() => 'offline'),
        ] });
        save = TestBed.inject(SaveService);
        await db.store['pmdRoster'].insert({
            id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
            isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
        });
        await save.updateProfile({ heroRosterId: 'hero' });
    });
    afterEach(() => {
        miniSwitch.enabled = shipped;
        vi.restoreAllMocks();
    });

    describe('the answer', () => {
        it('yes: it goes to storage as a boss recruit, at the level it fought at and with its level-up moves', async () => {
            const first = await questionOpen();
            expect(first.questions[0].title).toBe('story.dungeon.boss.recruit.title');
            expect(first.questions[0].icon).toBe('coop');
            expect(first.questions[0].note).toBe('can register: true');
            first.questions[0].answer(true);
            await vi.waitFor(() => expect(first.log).toContain('dungeon.log.recruit.stored'));
            const level = pitMiniBossLevel(FLOOR);
            const [joined] = await recruits();
            expect(joined).toMatchObject({
                species: SPECIES, level, moves: await getDefaultMoveset(SPECIES, level), partySlot: -1, isBossRecruit: true, origin: 'boss',
            });
            expect(joined.shiny).toBeUndefined();
            await vi.waitFor(async () => expect(await first.openAsks()).toBe(0));
            expect(first.reported).toEqual([]);
        });

        it('a shiny one is asked about as one, and joins in its coat', async () => {
            const first = await questionOpen({ salt: SHINY });
            expect(first.questions[0].title).toBe('story.dungeon.recruit.title-shiny');
            first.questions[0].answer(true);
            await vi.waitFor(async () => expect((await recruits())[0]?.shiny).toBe(true));
        });

        it('no: nothing joins, and no reload asks again', async () => {
            const first = await questionOpen();
            first.questions[0].answer(false);
            await vi.waitFor(async () => expect(await first.openAsks()).toBe(0));
            const back = await page({ resume: true });
            await back.askAgain();
            expect(back.questions).toEqual([]);
            expect(await recruits()).toEqual([]);
        });

        it('most of the time it just leaves its item', async () => {
            const first = await page({ salt: SILENT });
            await first.beat();
            expect(await first.openAsks()).toBe(0);
            expect(first.questions).toEqual([]);
        });
    });

    describe('a reload', () => {
        it('before the answer asks again, and it joins once', async () => {
            await questionOpen({ salt: SHINY });
            const back = await page({ resume: true, salt: SHINY });
            void back.askAgain();
            await asked(back);
            expect(back.questions[0].title).toBe('story.dungeon.recruit.title-shiny');
            back.questions[0].answer(true);
            await vi.waitFor(async () => expect(await back.openAsks()).toBe(0));
            expect(await recruits()).toHaveLength(1);
        });

        it('between the yes and the closed question finds it on the roster, and never brings a second', async () => {
            const first = await questionOpen();
            const row = (await parked())!;
            first.questions[0].answer(true);
            await vi.waitFor(async () => expect(await first.openAsks()).toBe(0));
            // The page went before the row could say so
            await db.saveRunState(row);
            const back = await page({ resume: true });
            await back.askAgain();
            expect(back.questions).toEqual([]);
            expect(await recruits()).toHaveLength(1);
            await vi.waitFor(async () => expect(await back.openAsks()).toBe(0));
        });

        it('a Rest that closed the question is no answer', async () => {
            const first = await questionOpen();
            first.run.endRun();
            first.questions[0].answer(false);
            await vi.waitFor(() => expect(first.log).toContain('dungeon.log.recruit.boss-declined'));
            expect(await first.openAsks()).toBe(1);
        });
    });

    it('with a full roster it says so, and may ask again on a resume with room', async () => {
        const room = vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
        const first = await page();
        await first.beat();
        await vi.waitFor(() => expect(first.log).toContain('story.register.cap.boss'));
        expect(first.questions).toEqual([]);
        expect(await first.openAsks()).toBe(1);

        room.mockResolvedValue(true);
        const back = await page({ resume: true });
        void back.askAgain();
        await asked(back);
    });

    describe('somebody who already has one from a boss (doc 103 §6)', () => {
        beforeEach(() => save.addToRoster(SPECIES, 20, { isBossRecruit: true, toStorage: true, origin: 'boss' }));

        it('is not asked in a party', async () => {
            const guest = await page({ party: true });
            await guest.beat();
            await vi.waitFor(() => expect(guest.log).toContain('dungeon.log.recruit.boss-owned-party'));
            expect(guest.questions).toEqual([]);
            await vi.waitFor(async () => expect(await guest.openAsks()).toBe(0));
        });

        it('is asked alone', async () => {
            await questionOpen();
        });
    });
});
