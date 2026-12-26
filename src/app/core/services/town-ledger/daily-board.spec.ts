import { TestBed } from '@angular/core/testing';
import {
    DAILY_JOBS_MAX,
    DAILY_JOBS_PER_DUNGEON,
    DAILY_POOLS_FROM_DAY,
    dungeonDailyJobs,
    generateDailyBoard,
    type Mission,
} from '@singularity/pmd-contracts';
import { signal } from '@angular/core';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { ServerClock } from '../clock/server-clock.service';
import { DatabaseService, type PmdTownRecords } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { TownRecordsService } from './town-records.service';

/**
 * The daily jobs on one team's board (doc 05 §2), over the real save service:
 * both screens ask `postDailyJobs`, so what it answers the second time is
 * what makes them show the same board.
 */

const DAY = DAILY_POOLS_FROM_DAY;
const NEXT_DAY = '2027-01-05';
const LAST_OLD_DAY = '2027-01-03';
const EVERY_ID = DUNGEON_REGISTRY.map(({ id }) => id);
const ids = (missions: readonly Mission[]) => missions.map(({ id }) => id);

function setup(today: string, seed: Partial<PmdTownRecords> = {}) {
    const town = new FakeCollection<PmdTownRecords & Record<string, unknown>>('id', [
        { id: 'main', updatedAt: 'before', ...seed } as PmdTownRecords & Record<string, unknown>,
    ]);
    const day = signal(today);
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: { collections: async () => ({ pmdTownRecords: town }), listRunStates: async () => [] } },
            { provide: ServerClock, useValue: { gameDay: day, now: () => new Date(`${day()}T17:00:00Z`) } },
        ],
    });
    const service = TestBed.inject(TownRecordsService);
    return {
        day,
        post: (reached: readonly string[], taken: readonly string[] = []) => service.postDailyJobs(new Set(reached), taken),
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

describe('the daily jobs posted for a team', () => {
    it('gives a team with one dungeon its three jobs, and keeps their ids for the day', async () => {
        const { post, stored } = setup(DAY);
        const jobs = await post(['tiny-woods']);
        expect(jobs).toHaveLength(DAILY_JOBS_PER_DUNGEON);
        expect(ids(jobs).sort()).toEqual(ids(dungeonDailyJobs(DAY, 'tiny-woods')).sort());
        expect(stored().daily?.board).toEqual({ day: DAY, jobs: expect.arrayContaining(ids(jobs)) });
    });

    it('answers the second screen with the same jobs in the same order, and writes nothing', async () => {
        const { post, stored } = setup(DAY);
        const reached = EVERY_ID.slice(0, 5);
        const first = await post(reached);
        const written = stored();
        expect(await post(reached)).toEqual(first);
        expect(stored()).toBe(written);
    });

    it('a dungeon reached at noon only adds jobs, up to eight', async () => {
        const { post } = setup(DAY);
        let board = ids(await post(EVERY_ID.slice(0, 1)));
        for (let reached = 2; reached <= 12; reached++) {
            const now = await post(EVERY_ID.slice(0, reached));
            expect(ids(now).slice(0, board.length), `${reached} dungeons`).toEqual(board);
            // The new place has a job on the board while there is room for one.
            if (board.length < DAILY_JOBS_MAX) {
                expect(now.map(job => job.dungeonId), `${reached} dungeons`).toContain(EVERY_ID[reached - 1]);
            }
            board = ids(now);
        }
        expect(board).toHaveLength(DAILY_JOBS_MAX);
    });

    it('posts a new board the next day in place of the old one', async () => {
        const { day, post, stored } = setup(DAY);
        await post(EVERY_ID);
        day.set(NEXT_DAY);
        const jobs = await post(EVERY_ID);
        expect(jobs).toHaveLength(DAILY_JOBS_MAX);
        expect(jobs.every(job => job.id.startsWith(`daily-${NEXT_DAY}-`))).toBe(true);
        expect(stored().daily?.board).toEqual({ day: NEXT_DAY, jobs: ids(jobs) });
    });

    it('a job already taken today is on the board even with no record, and one of another day is not', async () => {
        const [taken] = dungeonDailyJobs(DAY, 'mt-blaze');
        const [old] = dungeonDailyJobs(NEXT_DAY, 'mt-blaze');
        const { post } = setup(DAY);
        const jobs = ids(await post(['tiny-woods'], ['story-x', old.id, taken.id]));
        expect(jobs[0]).toBe(taken.id);
        expect(jobs).not.toContain(old.id);
    });

    it('leaves the rest of the daily record alone', async () => {
        const { post, stored } = setup(DAY, { daily: { digDay: DAY, digScore: 9 } });
        await post(['tiny-woods']);
        expect(stored().daily).toMatchObject({ digDay: DAY, digScore: 9 });
    });

    it('reads a damaged record as no jobs posted, and mends it', async () => {
        const damaged = { board: { day: DAY, jobs: [7, 'daily-x', null] } } as unknown as PmdTownRecords['daily'];
        const { post, stored } = setup(DAY, { daily: damaged });
        const jobs = await post(['tiny-woods']);
        expect(jobs).toHaveLength(DAILY_JOBS_PER_DUNGEON);
        expect(stored().daily?.board?.jobs).toEqual(ids(jobs));
    });

    it('before the first day of the pools it is the old board, less what is out of reach, and nothing is written', async () => {
        const old = generateDailyBoard(LAST_OLD_DAY);
        const { post, stored } = setup(LAST_OLD_DAY);
        const before = stored();
        expect(await post(EVERY_ID)).toEqual(old);
        expect(await post([old[0].dungeonId])).toEqual(old.filter(job => job.dungeonId === old[0].dungeonId));
        // A job already taken stays, in the board's own order.
        expect(await post([], [old[2].id, old[1].id])).toEqual([old[1], old[2]]);
        expect(stored()).toBe(before);
    });
});
