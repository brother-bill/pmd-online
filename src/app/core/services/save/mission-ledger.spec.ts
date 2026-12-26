import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';
import { PmdMissionDocSchema, SAVE_LIMITS } from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import type { PmdMissionDoc } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { missionForPickup } from '../../../shared/lib/mission-ledger/mission-status';
import { BOARD } from '../../../shared/config/balance.config';

/**
 * The accepted-mission ledger through SaveService (owner, 2026-09-23): two
 * Mt. Thunder jobs, one finished, both claimable. Every write below goes
 * through the service's mission queue and its state machine.
 */

function mission(id: string, over: Partial<Mission> = {}): Mission {
    return {
        id,
        kind: 'daily',
        type: 'find-item',
        dungeonId: 'mt-thunder',
        targetFloor: 3,
        client: 'Pichu',
        target: 'oran_berry',
        difficulty: 2,
        reward: { money: 200, rp: 20 },
        ...over,
    };
}

function missionDoc(id: string, over: Partial<PmdMissionDoc> = {}): PmdMissionDoc {
    return {
        id,
        boardDate: '2026-09-23',
        missionJson: mission(id) as unknown as Record<string, unknown>,
        status: 'accepted',
        progress: {},
        acceptedAt: '2026-09-23T08:00:00.000Z',
        ...over,
    };
}

function harness(missions: PmdMissionDoc[] = []) {
    const db = fakeDatabaseService({ missions: missions as never[] });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
    });
    const statusOf = (id: string) =>
        (db.collections.pmdMissions.rows as unknown as PmdMissionDoc[]).find(m => m.id === id)
            ?.status;
    return { save: TestBed.inject(SaveService), db, statusOf };
}

describe('mission ledger — accepting', () => {
    // Was the second half of e2e `mission-board.spec.ts`; the reload half is
    // `persistence.spec.ts`'s.
    it('refuses the same mission twice as a duplicate, and keeps one row', async () => {
        const { save, db } = harness();
        const job = mission('daily-2026-09-23-1');
        expect(await save.acceptMission(job)).toBe('accepted');
        expect(await save.acceptMission(job)).toBe('duplicate');
        expect(db.collections.pmdMissions.rows).toHaveLength(1);
        expect((await save.getMissions()).map(m => [m.id, m.status])).toEqual([
            ['daily-2026-09-23-1', 'accepted'],
        ]);
    });
});

describe('mission ledger — the rescue cap (BOARD.maxAcceptedRescues)', () => {
    const rescue = (id: string) => mission(id, { kind: 'player-rescue', type: 'rescue', reward: { money: 0, rp: 30 } });

    it('holds player rescues, board and code alike, to the rescue cap', async () => {
        const { save } = harness();
        const ids = Array.from({ length: BOARD.maxAcceptedRescues }, (_, i) =>
            i % 2 === 0 ? `player-rescue-${i}` : `player-rescue-code-CODE${i}`,
        );
        for (const id of ids) expect(await save.acceptMission(rescue(id))).toBe('accepted');
        expect(await save.acceptMission(rescue('player-rescue-99'))).toBe('rescues-full');
        expect(await save.acceptMission(rescue('player-rescue-code-NEXT'))).toBe('rescues-full');
        expect((await save.getMissions()).length).toBe(BOARD.maxAcceptedRescues);
    });

    it('still takes daily jobs, a daily rescue notice included, up to the job cap', async () => {
        const { save } = harness();
        for (let i = 0; i < BOARD.maxAcceptedRescues; i++) await save.acceptMission(rescue(`player-rescue-${i}`));
        const room = BOARD.maxAcceptedMissions - BOARD.maxAcceptedRescues;
        for (let i = 0; i < room; i++) {
            expect(await save.acceptMission(mission(`daily-2026-12-19-${i}`, { type: 'rescue', target: 'Pichu' }))).toBe('accepted');
        }
        expect(await save.acceptMission(mission('daily-2026-12-19-11'))).toBe('full');
    });

    it('frees a rescue slot when one is claimed', async () => {
        const claimed = Array.from({ length: BOARD.maxAcceptedRescues }, (_, i) =>
            missionDoc(`player-rescue-${i}`, { boardDate: '', status: i === 0 ? 'claimed' : 'accepted' }),
        );
        const { save } = harness(claimed);
        expect(await save.acceptMission(rescue('player-rescue-99'))).toBe('accepted');
        expect(await save.acceptMission(rescue('player-rescue-100'))).toBe('rescues-full');
    });

    it('takes new rescues and jobs while finished rescues wait for the guild to confirm them', async () => {
        const { save } = harness(Array.from({ length: BOARD.maxAcceptedMissions }, (_, i) =>
            missionDoc(i % 2 === 0 ? `player-rescue-${i}` : `player-rescue-code-CODE${i}`, { boardDate: '', status: 'completed' }),
        ));
        for (let i = 0; i < BOARD.maxAcceptedRescues; i++) {
            expect(await save.acceptMission(rescue(`player-rescue-${100 + i}`))).toBe('accepted');
        }
        expect(await save.acceptMission(rescue('player-rescue-199'))).toBe('rescues-full');
        expect(await save.acceptMission(mission('daily-2026-12-26-1'))).toBe('accepted');
        // Nothing finished was dropped to make the room.
        expect((await save.getMissions()).filter(m => m.status === 'completed')).toHaveLength(BOARD.maxAcceptedMissions);
    });

    it('still counts a finished daily job, which turns in on arrival', async () => {
        const { save } = harness(Array.from({ length: BOARD.maxAcceptedMissions }, (_, i) =>
            missionDoc(`daily-2026-12-26-${i}`, { boardDate: '2026-12-26', status: 'completed' }),
        ));
        expect(await save.acceptMission(rescue('player-rescue-1'))).toBe('full');
    });

    it('is the smaller cap: four rescues a run, inside the eight jobs', () => {
        expect(BOARD.maxAcceptedRescues).toBe(4);
        expect(BOARD.maxAcceptedRescues).toBeLessThan(BOARD.maxAcceptedMissions);
    });
});

describe('mission ledger — refreshing an accepted mission (a rescue whose reward went)', () => {
    const pointsOnly = mission('player-rescue-42', { kind: 'player-rescue', type: 'rescue', reward: { money: 0, rp: 30 } });
    const withItem = mission('player-rescue-42', { kind: 'player-rescue', type: 'rescue', reward: { money: 0, rp: 30, item: 'joy_seed' } });
    const doc = (over: Partial<PmdMissionDoc> = {}) => missionDoc('player-rescue-42', {
        boardDate: '', missionJson: withItem as unknown as Record<string, unknown>, progress: { reached: true }, ...over,
    });
    const rowOf = (db: ReturnType<typeof harness>['db']) =>
        (db.collections.pmdMissions.rows as unknown as PmdMissionDoc[]).find(m => m.id === 'player-rescue-42');

    it('replaces the carried terms of an accepted doc, keeping its status, progress and acceptance', async () => {
        const { save, db } = harness([doc()]);
        expect(await save.refreshAcceptedMission(pointsOnly)).toBe(true);
        expect(rowOf(db)).toEqual(doc({ missionJson: pointsOnly as unknown as Record<string, unknown> }));
    });

    it('does nothing for a missing doc', async () => {
        const { save, db } = harness();
        expect(await save.refreshAcceptedMission(pointsOnly)).toBe(false);
        expect(db.collections.pmdMissions.rows).toHaveLength(0);
    });

    it.each(['completed', 'claimed'] as const)('does nothing for a %s doc: those terms were earned', async status => {
        const { save, db } = harness([doc({ status })]);
        expect(await save.refreshAcceptedMission(pointsOnly)).toBe(false);
        expect(rowOf(db)).toEqual(doc({ status }));
    });
});

describe('mission ledger — one pickup completes one job', () => {
    it('two same-dungeon find-item jobs + one pickup → exactly one completed', async () => {
        const { save, statusOf } = harness();
        expect(await save.acceptMission(mission('daily-2026-09-23-1'))).toBe('accepted');
        expect(await save.acceptMission(mission('daily-2026-09-23-2'))).toBe('accepted');

        // What the dungeon scene does: load the run's jobs, take ONE pickup…
        const entries = (await save.getMissions()).map(doc => ({
            doc,
            mission: doc.missionJson as unknown as Mission,
        }));
        const hit = missionForPickup(entries, 'oran_berry')!;
        void save.updateMissionProgress(hit.mission.id, { found: true });

        // …then leave: the run-end block, found flags read from a fresh load.
        const fresh = await save.getMissions();
        for (const { mission: m } of entries) {
            if (fresh.find(d => d.id === m.id)?.progress['found']) {
                await save.setMissionStatus(m.id, 'completed');
            }
        }

        expect([statusOf('daily-2026-09-23-1'), statusOf('daily-2026-09-23-2')]).toEqual([
            'completed',
            'accepted',
        ]);
    });
});

describe('mission ledger — the status state machine', () => {
    it('refuses illegal transitions and warns about them', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { save, statusOf } = harness([
            missionDoc('fresh'),
            missionDoc('paid', { status: 'claimed' }),
        ]);

        // accepted → claimed skips the run
        expect(await save.setMissionStatus('fresh', 'claimed')).toBe(false);
        // nothing goes back to accepted — that state is entered by insert only
        expect(await save.setMissionStatus('paid', 'accepted')).toBe(false);
        expect(statusOf('fresh')).toBe('accepted');
        expect(statusOf('paid')).toBe('claimed');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('fresh: accepted → claimed'));

        expect(await save.setMissionStatus('fresh', 'completed')).toBe(true);
        expect(await save.setMissionStatus('fresh', 'claimed')).toBe(true);
        // A second claim is refused, so a board that asks twice pays once
        expect(await save.setMissionStatus('fresh', 'claimed')).toBe(false);
        warn.mockRestore();
    });

    it('refuses a late `completed` write that lands after the claim', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { save, statusOf } = harness([missionDoc('outlaw', { status: 'completed' })]);

        expect(await save.setMissionStatus('outlaw', 'claimed')).toBe(true);
        // The dungeon's fire-and-forget completion, arriving too late
        expect(await save.completeMission('outlaw', { defeated: true })).toBe(false);
        expect(await save.setMissionStatus('outlaw', 'completed')).toBe(false);

        expect(statusOf('outlaw')).toBe('claimed');
        warn.mockRestore();
    });

    it('orders a claim after a completion issued before it and not awaited', async () => {
        const { save, statusOf } = harness([missionDoc('client')]);

        // A bus handler cannot await; the board's claim comes next.
        void save.completeMission('client', { reached: true });
        expect(await save.setMissionStatus('client', 'claimed')).toBe(true);

        expect(statusOf('client')).toBe('claimed');
    });

    it('writes progress and status together', async () => {
        const { save } = harness([missionDoc('escort')]);

        await save.completeMission('escort', { escorted: true });

        const [doc] = await save.getMissions();
        expect(doc).toMatchObject({ status: 'completed', progress: { escorted: true } });
    });
});

describe('mission ledger — load-time normaliser and the debug reset', () => {
    it('repairs an unknown status on first access and logs it once', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { save, statusOf } = harness([
            missionDoc('odd', { status: 'done' as never }),
            missionDoc('fine', { status: 'claimed', boardDate: '' }),
        ]);

        await save.getMissions();
        await save.getMissions();

        expect(statusOf('odd')).toBe('accepted');
        expect(statusOf('fine')).toBe('claimed');
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it('drops an accepted escort to floor 1 on first access, refunding nothing (owner ruling 2026-12-04)', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const escort = (id: string, targetFloor: number) =>
            mission(id, { type: 'escort', target: undefined, targetFloor });
        const { save, db } = harness([
            missionDoc('daily-2026-12-04-3', {
                missionJson: escort('daily-2026-12-04-3', 1) as unknown as Record<string, unknown>,
            }),
            missionDoc('daily-2026-12-04-5', {
                missionJson: escort('daily-2026-12-04-5', 2) as unknown as Record<string, unknown>,
            }),
            missionDoc('daily-2026-12-04-7'),
        ]);
        const profileBefore = JSON.stringify(db.collections.pmdProfile.rows);

        expect((await save.getMissions()).map(m => m.id)).toEqual([
            'daily-2026-12-04-5',
            'daily-2026-12-04-7',
        ]);
        expect(db.collections.pmdMissions.rows).toHaveLength(2);
        expect(JSON.stringify(db.collections.pmdProfile.rows)).toBe(profileBefore);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it('resetMissions drops one doc, or all of them, claimed included', async () => {
        const { save } = harness([
            missionDoc('a', { status: 'claimed' }),
            missionDoc('b'),
            missionDoc('c', { status: 'completed' }),
        ]);

        expect(await save.resetMissions('a')).toBe(1);
        expect((await save.getMissions()).map(m => m.id)).toEqual(['b', 'c']);
        expect(await save.resetMissions()).toBe(2);
        expect(await save.getMissions()).toEqual([]);
    });
});

describe('mission ledger — board jobs expire with their claim window (api-time #549)', () => {
    it("takes unclaimed jobs older than yesterday's board off the list, and keeps the rest", async () => {
        const { save, db } = harness([
            missionDoc('daily-2026-11-08-1', { boardDate: '2026-11-08' }),
            missionDoc('daily-2026-11-08-2', { boardDate: '2026-11-08', status: 'completed' }),
            missionDoc('daily-2026-11-08-3', { boardDate: '2026-11-08', status: 'claimed' }),
            missionDoc('daily-2026-11-09-1', { boardDate: '2026-11-09', status: 'completed' }),
            missionDoc('daily-2026-11-10-1', { boardDate: '2026-11-10' }),
            missionDoc('story-whismur-lost-sibling', { boardDate: '' }),
        ]);

        const expired = await save.expireBoardMissions('2026-11-10');

        expect(expired.map(doc => doc.id)).toEqual(['daily-2026-11-08-1', 'daily-2026-11-08-2']);
        expect(
            (db.collections.pmdMissions.rows as unknown as PmdMissionDoc[])
                .map(doc => doc.id)
                .sort(),
        ).toEqual([
            'daily-2026-11-08-3',
            'daily-2026-11-09-1',
            'daily-2026-11-10-1',
            'story-whismur-lost-sibling',
        ]);
        // Nothing left to expire the second time round.
        expect(await save.expireBoardMissions('2026-11-10')).toEqual([]);
    });
});

describe('mission ledger — claimed daily jobs do not fill the save', () => {
    afterEach(() => vi.useRealTimers());

    it('reading the ledger drops claimed board jobs older than a week and keeps everything else', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-11T15:00:00Z'));
        const { save, db } = harness([
            missionDoc('daily-2026-11-01-1', { boardDate: '2026-11-01', status: 'claimed' }),
            missionDoc('daily-2026-12-03-1', { boardDate: '2026-12-03', status: 'claimed' }),
            missionDoc('daily-2026-12-05-1', { boardDate: '2026-12-05', status: 'claimed' }),
            missionDoc('daily-2026-12-11-1', { boardDate: '2026-12-11', status: 'claimed' }),
            missionDoc('daily-2026-11-01-2', { boardDate: '2026-11-01', status: 'completed' }),
            missionDoc('story-whismur-lost-sibling', { boardDate: '', status: 'claimed' }),
        ]);

        const ids = (await save.getMissions()).map(m => m.id).sort();

        expect(ids).toEqual([
            'daily-2026-11-01-2',
            'daily-2026-12-05-1',
            'daily-2026-12-11-1',
            'story-whismur-lost-sibling',
        ]);
        expect((db.collections.pmdMissions.rows as unknown as PmdMissionDoc[]).length).toBe(4);
    });
});

describe('mission ledger — claimed rescues do not fill the save (PMD-ONLINE-CV, 2026-12-16)', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const NOW = Date.parse('2026-12-16T15:00:00.000Z');
    const HOUR = 60 * 60 * 1000;
    const at = (ms: number) => new Date(ms).toISOString();
    /** The cloud's own check on the ledger, as the push parses it. */
    const fitsTheSave = (docs: readonly PmdMissionDoc[]) =>
        PmdMissionDocSchema.array().max(SAVE_LIMITS.missionsMax).safeParse(docs).success;

    function rescue(id: string, acceptedAt: string, status: PmdMissionDoc['status'] = 'claimed'): PmdMissionDoc {
        return missionDoc(id, {
            boardDate: '',
            status,
            acceptedAt,
            missionJson: mission(id, { kind: 'player-rescue', type: 'rescue', reward: { money: 0, rp: 30 } }) as unknown as Record<string, unknown>,
        });
    }

    function story(n: number): PmdMissionDoc {
        const id = `story-quest-${n}`;
        return missionDoc(id, {
            boardDate: '',
            status: 'claimed',
            acceptedAt: at(NOW - (200 + n) * 24 * HOUR),
            missionJson: mission(id, { kind: 'story' }) as unknown as Record<string, unknown>,
        });
    }

    function daily(day: string, n: number, status: PmdMissionDoc['status'] = 'claimed'): PmdMissionDoc {
        return missionDoc(`daily-${day}-${n}`, { boardDate: day, status, acceptedAt: `${day}T12:00:00.000Z` });
    }

    /**
     * User 1962's last cloud save (2026-12-11): 256 docs, 212 claimed board
     * rescues, 21 claimed story quests, 23 claimed daily jobs. Rescues every
     * six hours back from now, so 28 of them fall inside the week. The daily
     * jobs are all inside the week, as #2665 left them: three or four a day,
     * so that prune frees nothing here. Then what the PC added since: two new
     * rescues (one claimed, one still out), a completed one, a fresh daily
     * job and a claimed code rescue from months ago.
     */
    function heavyRescuerLedger(): PmdMissionDoc[] {
        const docs: PmdMissionDoc[] = [];
        for (let i = 0; i < 212; i++) docs.push(rescue(`player-rescue-${1000 + i}`, at(NOW - (i * 6 + 1) * HOUR)));
        for (let n = 0; n < 21; n++) docs.push(story(n));
        for (let d = 0; d < 23; d++) docs.push(daily(at(NOW - (d % 7) * 24 * HOUR).slice(0, 10), 10 + d));
        docs.push(
            rescue('player-rescue-2000', at(NOW - HOUR)),
            rescue('player-rescue-2001', at(NOW - 2 * HOUR), 'accepted'),
            rescue('player-rescue-2002', at(NOW - 3 * HOUR), 'completed'),
            daily('2026-12-16', 2, 'accepted'),
            rescue('player-rescue-code-ABCDEFGHJKLMNPQRSTUV', at(NOW - 90 * 24 * HOUR)),
        );
        return docs;
    }

    it("a ledger shaped like user 1962's fits the save after one read, with every story quest and open job kept", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(NOW));
        const ledger = heavyRescuerLedger();
        expect(ledger.length).toBe(261);
        expect(fitsTheSave(ledger)).toBe(false);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { save, db } = harness(ledger);

        const after = await save.getMissions();
        const ids = new Set(after.map(doc => doc.id));

        expect(fitsTheSave(after)).toBe(true);
        expect((db.collections.pmdMissions.rows as unknown as PmdMissionDoc[]).length).toBe(after.length);
        // Every story quest, and every job not yet claimed, is still there.
        for (let n = 0; n < 21; n++) expect(ids.has(`story-quest-${n}`)).toBe(true);
        for (const id of ['player-rescue-2001', 'player-rescue-2002', 'daily-2026-12-16-2']) expect(ids.has(id)).toBe(true);
        // The code rescue is the only thing refusing that code again: kept.
        expect(ids.has('player-rescue-code-ABCDEFGHJKLMNPQRSTUV')).toBe(true);
        // A week of claimed board rescues stays; the older ones went.
        const claimedRescues = after.filter(doc => doc.status === 'claimed' && /^player-rescue-\d+$/.test(doc.id));
        expect(claimedRescues.length).toBe(29);
        expect(claimedRescues.every(doc => Date.parse(doc.acceptedAt) >= NOW - 7 * 24 * HOUR)).toBe(true);
        // The week's claimed daily jobs are all kept (#2665's window).
        expect(after.filter(doc => doc.id.startsWith('daily-') && doc.status === 'claimed').length).toBe(23);
        // The age prune was enough: the safety net said nothing.
        expect(warn).not.toHaveBeenCalled();
    });

    it('the safety net drops the oldest claimed history when a week of it is still over the cap, and never a story quest', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(NOW));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ledger: PmdMissionDoc[] = [];
        // 250 claimed rescues inside the week: nothing is old enough to go.
        for (let i = 0; i < 250; i++) ledger.push(rescue(`player-rescue-${3000 + i}`, at(NOW - (i + 1) * 30 * 60 * 1000)));
        for (let n = 0; n < 21; n++) ledger.push(story(n));
        ledger.push(rescue('player-rescue-4000', at(NOW - 400 * HOUR), 'accepted'));
        ledger.push(rescue('player-rescue-code-ABCDEFGHJKLMNPQRSTUV', at(NOW - 90 * 24 * HOUR)));
        const { save } = harness(ledger);

        const after = await save.getMissions();
        const ids = new Set(after.map(doc => doc.id));

        expect(after.length).toBe(SAVE_LIMITS.missionsMax);
        expect(fitsTheSave(after)).toBe(true);
        for (let n = 0; n < 21; n++) expect(ids.has(`story-quest-${n}`)).toBe(true);
        expect(ids.has('player-rescue-4000')).toBe(true);
        // Board rescues go before the code rescue, oldest first.
        expect(ids.has('player-rescue-code-ABCDEFGHJKLMNPQRSTUV')).toBe(true);
        expect(ids.has('player-rescue-3249')).toBe(false);
        expect(ids.has('player-rescue-3000')).toBe(true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('over the save cap'), expect.any(Array));
    });
});
