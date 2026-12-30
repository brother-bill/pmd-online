import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';

import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_ID } from '../../../shared/config/pit-config';
import { bossWasTaken, withBossTaken, type BossMet, type PmdBossesTakenRecord } from '../../../shared/lib/boss-taken/boss-taken';
import type { PrizeToHold } from '../../../shared/lib/registry/registry-types';
import { bossRecruitChance, bossRecruitRoll } from '../lib/progression';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import type { BossFloor } from './boss-floor';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A boss joins once per run (owner, 2026-12-23: "need to make sure people
 * can't duplicate"). The parked row outlives the recruit, because it holds
 * the run's bag until the settlement ends, so a reload while the "joined"
 * box is up resumes the same boss fight with the same coat and the same
 * roll. The row says the boss was taken before the roster does
 * (`BossFloor.payBossOnce`).
 *
 * The run service, the scene's seam and the database's run-state methods are
 * the real ones; the rows stand on the fake collections.
 */

const DEF = getDungeonById('mt-thunder')!;
const BAG = [{ itemKey: 'oran_berry', count: 3, sticky: false }];

/** A run seed whose shared roll asks even at the plain boss chance, and one that refuses the best. */
const seedWhere = (asks: (roll: number) => boolean): number => {
    for (let seed = 1; ; seed++) if (asks(bossRecruitRoll(seed * 7919, DEF.id))) return seed * 7919;
};
const ASKING = seedWhere(roll => roll < bossRecruitChance());
const REFUSING = seedWhere(roll => roll >= bossRecruitChance({ rankBonus: 1, itemBonus: 1 }));

interface VisitOptions {
    shiny?: boolean;
    accept?: boolean;
    /** The "joined" box stays up: the reload comes while it does. */
    boxStaysUp?: boolean;
    full?: boolean;
    addFails?: boolean;
}

/** One save on one device, across reloads. */
function device() {
    const db = new FakeDatabaseService();
    const roster: { species: string; shiny: boolean; markedFirst: number | undefined }[] = [];
    const held: { prize: PrizeToHold; markedFirst: number | undefined }[] = [];
    let bossesTaken: PmdBossesTakenRecord | undefined;
    const rowOf = async (id: string) => (await db.getRunState(id)) as PmdRunState | null;

    /** The boss floor of `run`, just beaten. */
    function visit(run: DungeonRunService, floor: number, id: string, options: VisitOptions = {}) {
        const offers: string[] = [];
        const advanceFloor = vi.fn(async () => undefined);
        const mark = async () => (await rowOf(id))?.bossTakenFloor;
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            trans: { instant: (key: string) => key },
            registerList: { askLine: () => undefined },
            session: { selfId: 'us', isActive: () => false, peers: () => [] },
            run, db,
            crashReports: { reportRejection: () => () => undefined },
            saveService: {
                hasBossRecruit: async () => false,
                getProfile: async () => ({ rankPoints: 0 }),
                getLeader: async () => ({ heldItem: '' }),
                canAddToRoster: async () => options.full !== true,
                getRosterEntry: async () => undefined,
                addToRoster: async (species: string, _level: number, o: { shiny?: boolean }) => {
                    if (options.addFails) throw new Error('the roster refused the row');
                    roster.push({ species, shiny: o.shiny === true, markedFirst: await mark() });
                    return {};
                },
                noteBossTaken: async (boss: BossMet, taken: boolean) => {
                    bossesTaken = withBossTaken(bossesTaken, boss, taken);
                },
                wasBossTaken: async (boss: BossMet) => bossWasTaken(bossesTaken, boss),
            },
            guildRegistry: { holdPrize: async (prize: PrizeToHold) => void held.push({ prize, markedFirst: await mark() }) },
            dialogService: {
                confirm: async (o: { title: string }) => {
                    offers.push(o.title);
                    return options.accept !== false;
                },
                open: () => ({ closed: options.boxStaysUp ? NEVER : of(undefined) }),
            },
            dungeonTurnStore: { addMessage: vi.fn(), floorNumber: () => floor, resumeDungeon: vi.fn() },
        });
        Object.defineProperty(scene, 'advanceFloor', { value: advanceFloor });
        const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
        boss.shinySlots = options.shiny ? [0] : [];
        return { boss, offers, advanceFloor };
    }

    const park = (run: DungeonRunService, id: string, floor: number) => db.saveRunState({
        dungeonId: id, runSeed: run.runSeed(), floorNumber: floor, belly: 80, inventory: BAG, money: 120,
        status: 'active', rescueJobId: null, ...run.coatRecord(floor),
    });
    return { db, roster, held, rowOf, visit, park };
}

const newRun = () => TestBed.runInInjectionContext(() => new DungeonRunService());

/** Into the dungeon's boss floor, saved on arrival as every floor is. */
async function enter(d: ReturnType<typeof device>, seed: number, options: VisitOptions = {}) {
    const run = newRun();
    run.startRun(DEF, seed);
    const floor = run.totalFloors();
    await d.park(run, DEF.id, floor);
    return { run, floor, ...d.visit(run, floor, DEF.id, options) };
}

/** The page reloads, and the parked row is resumed as the town does it (`launchFrozenRun`). */
async function resume(d: ReturnType<typeof device>, options: VisitOptions = {}) {
    const row = (await d.rowOf(DEF.id))!;
    const run = newRun();
    run.startRun(DEF, row.runSeed);
    run.rerollFloorContents();
    run.setResume(parkedRunResume(row, row.floorNumber));
    // The resumed floor saves itself on arrival too
    await d.park(run, DEF.id, row.floorNumber);
    return { run, row, ...d.visit(run, row.floorNumber, DEF.id, options) };
}

/**
 * The party's run taken up again by its host, and followed with no parked copy
 * of our own (`HubWorldScene.followPartyRun`): the host's seed and kept coats.
 */
async function followHost(d: ReturnType<typeof device>, host: DungeonRunService, options: VisitOptions = {}) {
    const run = newRun();
    run.startRun(DEF, host.runSeed());
    const floor = run.totalFloors();
    run.setJoinFloor(floor);
    run.setContentsSalt(host.contentsSalt());
    run.setCoatSalt(host.coatSalt(1));
    await d.park(run, DEF.id, floor);
    return { run, floor, ...d.visit(run, floor, DEF.id, options) };
}

/** The host's run after its own reload: fresh contents, the same coats. */
function hostResumed(first: DungeonRunService): DungeonRunService {
    const host = newRun();
    host.startRun(DEF, first.runSeed());
    host.setCoatSalt(first.coatSalt(1));
    return host;
}

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(CutsceneDirector.prototype, 'flashWhite').mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a boss that joined is not offered again by a resume', () => {
    it.each([
        ['a shiny boss, which always asks', true, REFUSING],
        ['a plain boss, on the same shared roll', false, ASKING],
    ])('%s: reloaded on the "joined" box', async (_what, shiny, seed) => {
        const d = device();
        const first = await enter(d, seed, { shiny, boxStaysUp: true });
        void first.boss.maybeRecruitBoss(DEF);
        await vi.waitFor(() => expect(d.roster).toHaveLength(1));
        // The row said so before the roster did, and still holds the bag
        expect(d.roster[0]).toMatchObject({ shiny, markedFirst: first.floor });
        expect(await d.rowOf(DEF.id)).toMatchObject({ inventory: BAG, money: 120, floorNumber: first.floor });

        const again = await resume(d, { shiny });
        // The same boss in the same coat: the resume keeps the coat salt
        expect(again.run.contentsRunSeed(1)).toBe(first.run.contentsRunSeed(1));
        await again.boss.maybeRecruitBoss(DEF);
        expect(again.offers).toEqual([]);
        expect(d.roster).toHaveLength(1);

        // …nor by a reload of that one
        const third = await resume(d, { shiny });
        await third.boss.maybeRecruitBoss(DEF);
        expect(third.offers).toEqual([]);
        expect(d.roster).toHaveLength(1);
        expect(third.row.inventory).toEqual(BAG);
    });

    it('a declined boss is not taken, and may ask again on the resume', async () => {
        const d = device();
        const first = await enter(d, REFUSING, { shiny: true, accept: false });
        await first.boss.maybeRecruitBoss(DEF);
        expect(first.offers).toHaveLength(1);
        expect(await d.rowOf(DEF.id)).not.toHaveProperty('bossTakenFloor');

        const again = await resume(d, { shiny: true });
        await again.boss.maybeRecruitBoss(DEF);
        expect(again.offers).toHaveLength(1);
        expect(d.roster).toHaveLength(1);
    });

    it('a join the roster refused gives the mark back, so the resume may ask', async () => {
        const d = device();
        const first = await enter(d, REFUSING, { shiny: true, addFails: true });
        await expect(first.boss.maybeRecruitBoss(DEF)).rejects.toThrow('the roster refused the row');
        expect(await d.rowOf(DEF.id)).not.toHaveProperty('bossTakenFloor');
        const again = await resume(d, { shiny: true });
        await again.boss.maybeRecruitBoss(DEF);
        expect(d.roster).toHaveLength(1);
    });

    it('a row the mark cannot be written to hands nothing over', async () => {
        const d = device();
        const first = await enter(d, REFUSING, { shiny: true });
        vi.spyOn(d.db, 'noteRunBossTaken').mockRejectedValue(new Error('the save is closed'));
        await expect(first.boss.maybeRecruitBoss(DEF)).rejects.toThrow('the save is closed');
        expect(d.roster).toEqual([]);
    });

    it('a row parked before the field asks as it always did, and a fresh run of the dungeon asks too', async () => {
        const d = device();
        await enter(d, REFUSING, { shiny: true });
        const old = await resume(d, { shiny: true });
        await old.boss.maybeRecruitBoss(DEF);
        expect(old.offers).toHaveLength(1);

        const fresh = await enter(d, REFUSING, { shiny: true });
        await fresh.boss.maybeRecruitBoss(DEF);
        expect(fresh.offers).toHaveLength(1);
        expect(d.roster).toHaveLength(2);
    });
});

describe('a guest who gave their own parked run up', () => {
    it('is not asked again by the boss when it follows the host into the same run', async () => {
        const d = device();
        const first = await enter(d, REFUSING, { shiny: true });
        await first.boss.maybeRecruitBoss(DEF);
        expect(d.roster).toHaveLength(1);

        await d.db.clearRunState(DEF.id);
        const again = await followHost(d, hostResumed(first.run), { shiny: true });
        await again.boss.maybeRecruitBoss(DEF);
        expect(again.offers).toEqual([]);
        expect(d.roster).toHaveLength(1);
    });

    it('is asked when it declined, or when the join failed', async () => {
        for (const options of [{ shiny: true, accept: false }, { shiny: true, addFails: true }]) {
            const d = device();
            const first = await enter(d, REFUSING, options);
            await first.boss.maybeRecruitBoss(DEF).catch(() => undefined);
            await d.db.clearRunState(DEF.id);
            const again = await followHost(d, hostResumed(first.run), { shiny: true });
            await again.boss.maybeRecruitBoss(DEF);
            expect(again.offers).toHaveLength(1);
        }
    });

    it('is asked by another run of the same seed, a teammate\'s included', async () => {
        const d = device();
        const first = await enter(d, REFUSING, { shiny: true });
        await first.boss.maybeRecruitBoss(DEF);
        await d.db.clearRunState(DEF.id);
        // A shared seed played again: the floors are the same, the run is not
        const host = newRun();
        host.startRun(DEF, REFUSING);
        const fresh = await followHost(d, host, { shiny: true });
        await fresh.boss.maybeRecruitBoss(DEF);
        expect(fresh.offers).toHaveLength(1);
    });
});

describe('a Pit trial pays once', () => {
    async function trial(d: ReturnType<typeof device>, from: PmdRunState | null, options: VisitOptions = {}) {
        const run = newRun();
        run.startPitRun(from?.runSeed ?? 77);
        run.pitAdvanceTo(PIT_BOSS_INTERVAL);
        if (from) run.setResume(parkedRunResume(from, from.floorNumber));
        await d.park(run, PIT_ID, PIT_BOSS_INTERVAL);
        return { run, ...d.visit(run, PIT_BOSS_INTERVAL, PIT_ID, options) };
    }

    it.each([
        ['into storage', false],
        ['held at the Guild Register on a full roster', true],
    ])('%s: a reload before the next floor is saved mints no second prize, and still descends', async (_what, full) => {
        const d = device();
        const first = await trial(d, null, { full });
        expect(await first.boss.handlePitBossVictory()).toBe('continue');
        expect([...d.roster, ...d.held]).toHaveLength(1);
        expect([...d.roster, ...d.held][0].markedFirst).toBe(PIT_BOSS_INTERVAL);

        // `advanceFloor` had not saved the next floor: the row is the trial's
        const row = (await d.rowOf(PIT_ID))!;
        expect(row).toMatchObject({ floorNumber: PIT_BOSS_INTERVAL, inventory: BAG });
        const again = await trial(d, row, { full });
        expect(await again.boss.handlePitBossVictory()).toBe('continue');
        expect(again.advanceFloor).toHaveBeenCalledOnce();
        expect([...d.roster, ...d.held]).toHaveLength(1);

        // Nor when the parked run was given up and the host's is followed back in
        await d.db.clearRunState(PIT_ID);
        const guest = newRun();
        guest.startPitRun(first.run.runSeed());
        guest.pitAdvanceTo(PIT_BOSS_INTERVAL);
        guest.setCoatSalt(first.run.coatSalt(1));
        const followed = d.visit(guest, PIT_BOSS_INTERVAL, PIT_ID, { full });
        expect(await followed.boss.handlePitBossVictory()).toBe('continue');
        expect(followed.advanceFloor).toHaveBeenCalledOnce();
        expect([...d.roster, ...d.held]).toHaveLength(1);

        // The next trial of the same run pays as ever
        again.run.pitAdvanceTo(PIT_BOSS_INTERVAL * 2);
        await d.park(again.run, PIT_ID, PIT_BOSS_INTERVAL * 2);
        await d.visit(again.run, PIT_BOSS_INTERVAL * 2, PIT_ID, { full }).boss.handlePitBossVictory();
        expect([...d.roster, ...d.held]).toHaveLength(2);
    });
});
