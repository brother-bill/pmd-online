import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { MyGuildResponse } from '@singularity/pmd-contracts';
import { makeDb } from '../../../../../testing/fake-save-db';
import { servePmdApi, type PmdApiAnswer } from '../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { readCollects, recordCollect } from '../../../../core/services/grant/guild-night-rules';
import { SAVE_SLOT_POINTER_KEY } from '../../../../core/services/save-slots/save-slot-pointer';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { GuildNightCollectService } from './guild-night-collect.service';
import { GuildRollService } from './guild-roll.service';

/**
 * Guild night's reward handed to one save, once (doc 107 §7), against a small
 * api-time that keeps the first key it is sent, as the real one does. The
 * save, the guild calls and the wire are the real ones.
 *
 * Every player here has left their Guild: a reward needs none.
 */

const ME = 7;
const OTHER = 8;
const POKE = 10_000;

interface Reward { id: number; userId: number; poke: number; key: string | null }

/** api-time, for every page of a test. */
function makeServer(...rewards: Omit<Reward, 'key'>[]) {
    const rows: Reward[] = rewards.map(reward => ({ ...reward, key: null }));
    /** What becomes of the next collect calls, first to last; done and answered when there is none. */
    const fate: ('answer-lost' | 'never-arrives' | PmdApiAnswer | (() => void))[] = [];
    const sent: { id: number; collectKey: string }[] = [];
    const respond = (request: HttpRequest<unknown>, userId: number): PmdApiAnswer | 'offline' => {
        if (request.method === 'GET' && request.url === '/api/pmd/guilds/mine') {
            const ready = rows.find(row => row.userId === userId && row.key === null);
            const mine: MyGuildResponse = {
                membership: null, invites: [], applications: [], rejoinAvailableAt: null,
                nightReward: { poke: POKE, state: 'earned', ready: ready ? { id: ready.id, poke: ready.poke } : null },
            };
            return { body: mine };
        }
        const id = Number(/^\/api\/pmd\/guilds\/night-reward\/(\d+)\/collect$/.exec(request.url)?.[1]);
        if (request.method !== 'POST' || !id) throw new Error(`unexpected ${request.method} ${request.url}`);
        const { collectKey } = request.body as { collectKey: string };
        // Stored before it is sent, whatever happens to the answer.
        expect([...readCollects(1), ...readCollects(2)].map(entry => entry.collectKey)).toContain(collectKey);
        sent.push({ id, collectKey });
        const next = fate.shift();
        if (next === 'never-arrives') return 'offline';
        if (typeof next === 'object') return next;
        const row = rows.find(candidate => candidate.id === id && candidate.userId === userId);
        if (!row) return { status: 404, body: { statusCode: 404, message: 'reward-gone' } };
        row.key ??= collectKey;
        if (next === 'answer-lost') return 'offline';
        next?.();
        return { body: { collectedHere: row.key === collectKey, poke: row.poke } };
    };
    return { fate, sent, respond, rows };
}

/** One page load: `db` is the save it opens, `slot` the slot it plays. */
function open(server: ReturnType<typeof makeServer>, db = makeDb(), slot: 1 | 2 = 1, userId = ME) {
    localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, 2] }));
    const session = { userId, version: 1, settled: true };
    const sync = { markDirty: vi.fn(), settled: async () => session.settled };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            SaveService,
            { provide: DatabaseService, useValue: db.service },
            { provide: SyncService, useValue: sync },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            {
                provide: PmdAuthService,
                useValue: {
                    isSignedIn: () => true,
                    user: () => ({ id: session.userId }),
                    get accountVersion() { return session.version; },
                    renewSession: async () => false,
                },
            },
        ],
    });
    const guilds = TestBed.inject(GuildRollService);
    const collector = TestBed.inject(GuildNightCollectService);
    const save = TestBed.inject(SaveService);
    const http = TestBed.inject(HttpTestingController);
    return {
        db, session, sync, guilds,
        /** Enter the square: the guild is read, then what is ready is collected. */
        collect: () => servePmdApi(http, guilds.loadMine().then(() => collector.collect()), request => server.respond(request, session.userId)),
        twice: () => servePmdApi(http, guilds.loadMine().then(() => Promise.all([collector.collect(), collector.collect()])),
            request => server.respond(request, session.userId)),
        money: async () => (await save.getProfile()).money,
        switchAccount: (id: number) => {
            session.userId = id;
            session.version++;
        },
    };
}

describe('GuildNightCollectService', () => {
    it('adds a reward that is ready, marks the save changed and reads the guild again', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(server);
        const before = await page.money();
        expect(await page.collect()).toBe(POKE);
        expect(await page.money()).toBe(before + POKE);
        expect(page.sync.markDirty).toHaveBeenCalledOnce();
        expect(page.guilds.mine()!.nightReward!.ready).toBeNull();
        expect(readCollects(1)).toEqual([]);
        expect(await page.collect()).toBe(0);
        expect(server.sent).toHaveLength(1);
    });

    it('collects every one that is ready, the oldest first', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE }, { id: 9, userId: ME, poke: 500 });
        const page = open(server);
        const before = await page.money();
        expect(await page.collect()).toBe(POKE + 500);
        expect(server.sent.map(call => call.id)).toEqual([5, 9]);
        expect(await page.money()).toBe(before + POKE + 500);
    });

    it('asks for nothing with nothing ready, from an older server, or before the save has settled', async () => {
        const none = makeServer();
        expect(await open(none).collect()).toBe(0);
        const old = makeServer({ id: 5, userId: ME, poke: POKE });
        const answer = old.respond;
        old.respond = (request, userId) => {
            const { nightReward: _, ...body } = (answer(request, userId) as { body: MyGuildResponse }).body;
            return { body };
        };
        expect(await open(old).collect()).toBe(0);
        const early = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(early);
        page.session.settled = false;
        expect(await page.collect()).toBe(0);
        expect([...none.sent, ...old.sent, ...early.sent]).toEqual([]);
        page.session.settled = true;
        expect(await page.collect()).toBe(POKE);
    });

    it.each(['answer-lost', 'never-arrives'] as const)('adds it once when the first try ends as %s, on a retry or after a reload', async first => {
        for (const reload of [false, true]) {
            const server = makeServer({ id: 5, userId: ME, poke: POKE });
            server.fate.push(first);
            let page = open(server);
            const before = await page.money();
            expect(await page.collect()).toBe(0);
            expect(await page.money()).toBe(before);
            if (reload) page = open(server, page.db);
            expect(await page.collect()).toBe(POKE);
            expect(await page.collect()).toBe(0);
            expect(await page.money()).toBe(before + POKE);
            expect(new Set(server.sent.map(call => call.collectKey)).size).toBe(1);
        }
    });

    it('keeps the key through a refusal that says nothing about the reward', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        server.fate.push('answer-lost', { status: 429, body: { message: 'rate-limited' } }, { status: 503 }, { body: { odd: true } });
        const page = open(server);
        for (let i = 0; i < 4; i++) expect(await page.collect()).toBe(0);
        expect(await page.collect()).toBe(POKE);
    });

    it('adds nothing when the page died after the save was written', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(server);
        await page.collect();
        const paid = await page.money();
        // The key as it was before the page could clear it.
        const key = server.rows[0].key!;
        recordCollect(5, ME, 1);
        const [entry] = readCollects(1);
        server.rows[0].key = entry.collectKey;
        expect(key).not.toBe(entry.collectKey);
        const next = open(server, page.db);
        expect(await next.collect()).toBe(0);
        expect(await next.money()).toBe(paid);
        expect(readCollects(1)).toEqual([]);
    });

    it('adds it once for two passes at once, and for a second tab on the same save', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(server);
        const before = await page.money();
        expect((await page.twice()).sort((a, b) => a - b)).toEqual([0, POKE]);
        expect(server.sent).toHaveLength(1);

        // Both tabs asked under the slot's one key; this one is answered last.
        const other = makeServer({ id: 6, userId: ME, poke: POKE });
        const tab = open(other, page.db);
        const flag = 'guild.night.6';
        other.fate.push(() => {
            const row = page.db.collections.pmdProfile.rows.get('main')!;
            page.db.collections.pmdProfile.rows.set('main', {
                ...row, money: (row['money'] as number) + POKE, storyFlags: { ...(row['storyFlags'] as object), [flag]: true },
            });
        });
        expect(await tab.collect()).toBe(0);
        expect(await tab.money()).toBe(before + POKE * 2);
    });

    it('belongs to the save slot that took it: the other slot is told so and adds nothing', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        // Slot 2 asked and never got through; then slot 1 took it, and lost the answer.
        server.fate.push('never-arrives', 'answer-lost');
        const second = open(server, makeDb(), 2);
        const secondBefore = await second.money();
        expect(await second.collect()).toBe(0);
        const first = open(server, makeDb(), 1);
        const firstBefore = await first.money();
        expect(await first.collect()).toBe(0);

        const secondAgain = open(server, second.db, 2);
        expect(await secondAgain.collect()).toBe(0);
        expect(await secondAgain.money()).toBe(secondBefore);
        expect(readCollects(2)).toEqual([]);
        const firstAgain = open(server, first.db, 1);
        expect(await firstAgain.collect()).toBe(POKE);
        expect(await firstAgain.money()).toBe(firstBefore + POKE);
    });

    it('keeps to its own slot after another tab has switched to the other', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        server.fate.push('answer-lost');
        const page = open(server);
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
        await page.collect();
        expect(readCollects(1)).toHaveLength(1);
        expect(readCollects(2)).toEqual([]);
    });

    it("adds nothing to the next account's save, and gives it to its own when that comes back", async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(server);
        server.fate.push(() => page.switchAccount(OTHER));
        const before = await page.money();
        expect(await page.collect()).toBe(0);
        expect(await page.money()).toBe(before);
        // The other account neither asks for it nor drops the key.
        expect(await page.collect()).toBe(0);
        expect(server.sent).toHaveLength(1);
        expect(readCollects(1)).toHaveLength(1);
        page.switchAccount(ME);
        expect(await page.collect()).toBe(POKE);
        expect(await page.money()).toBe(before + POKE);
    });

    it('adds nothing to a save that was restored while the answer was out', async () => {
        const server = makeServer({ id: 5, userId: ME, poke: POKE });
        const page = open(server);
        server.fate.push(() => void TestBed.inject(DatabaseService).replaceSave(async () => undefined));
        const before = await page.money();
        expect(await page.collect()).toBe(0);
        expect(await page.money()).toBe(before);
        expect(await page.collect()).toBe(POKE);
        expect(await page.money()).toBe(before + POKE);
    });

    it('forgets a reward the server no longer has', async () => {
        const server = makeServer();
        recordCollect(5, ME, 1);
        const page = open(server);
        expect(await page.collect()).toBe(0);
        expect(readCollects(1)).toEqual([]);
    });
});
