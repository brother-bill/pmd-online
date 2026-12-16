import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { LANTERN_WALL, isLanternPending, type LanternWallResponse, type StoryLantern } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK, type GameClock } from '../../../core/services/clock/game-clock';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { LANTERN_ACT4_BEAT, LANTERN_WALL_BEAT } from '../config/lantern-townsfolk.config';
import { LanternWallService } from './lantern-wall.service';
import { StoryStateService } from './story-state.service';

/**
 * The lantern wall's client half (doc 92 §7) over the REAL story state and a
 * profile in memory: writing is local first and once a game day, the queue
 * sends only a pending lantern after a landed save push, and the wall's read
 * is public, kept until the day rolls and never an error.
 */

interface Harness {
    service: LanternWallService;
    story: StoryStateService;
    pushed: SavePushedEvents;
    profile: () => PmdProfile;
    fetch: ReturnType<typeof vi.fn>;
    signedIn: ReturnType<typeof signal<boolean>>;
    clock: { now: Date; day: string };
    devActive: ReturnType<typeof signal<boolean>>;
}

function wallBody(overrides: Partial<LanternWallResponse> = {}): LanternWallResponse {
    return {
        dayKey: '2026-12-16',
        lanterns: [{ word: 'warm-kitchen' }, { word: 'a-word-from-the-future' }, { word: 'blank' }],
        lit: 214,
        nextRollAt: new Date(Date.now() + 3_600_000).toISOString(),
        ...overrides,
    };
}

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function setup(opts: { online?: boolean } = {}): Harness {
    let profile = { id: 'main' } as PmdProfile;
    const save = {
        getProfile: async () => profile,
        getRoster: async () => [],
        mutateProfile: async <T>(mutator: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T }): Promise<T> => {
            const { patch, result } = mutator(profile);
            profile = { ...profile, ...patch };
            return result;
        },
    };
    const clock = { now: new Date('2026-12-16T12:00:00.000Z'), day: '2026-12-16' };
    const gameClock: GameClock = {
        now: () => clock.now,
        gameDay: () => clock.day,
        trusted: () => true,
        ensureSynced: async () => true,
        deviceOffsetMs: () => 0,
    };
    const signedIn = signal(true);
    const version = signal(1);
    const devActive = signal(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: { record: async () => undefined, snapshot: async () => ({}) } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: GAME_CLOCK, useValue: gameClock },
            { provide: ONLINE_FEATURES, useValue: opts.online ?? true },
            { provide: StoryDevStateService, useValue: { active: devActive } },
            {
                provide: PmdAuthService,
                useValue: {
                    isSignedIn: signedIn,
                    get accountVersion() {
                        return version();
                    },
                    renewSession: async () => false,
                },
            },
        ],
    });
    const service = TestBed.inject(LanternWallService);
    service.start();
    return {
        service,
        story: TestBed.inject(StoryStateService),
        pushed: TestBed.inject(SavePushedEvents),
        profile: () => profile,
        fetch,
        signedIn,
        clock,
        devActive,
    };
}

const storedLantern = (h: Harness): StoryLantern | undefined =>
    (h.profile().story as { lantern?: StoryLantern } | undefined)?.lantern;

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('LanternWallService: writing (doc 92 §2.4, §7)', () => {
    it('keeps the lantern in the save, pending, with the game day it was written', async () => {
        const h = setup();
        expect(await h.service.write('blue-step')).toBe('written');
        const lantern = storedLantern(h)!;
        expect(lantern).toEqual({ word: 'blue-step', writtenAt: '2026-12-16T12:00:00.000Z', dayKey: '2026-12-16' });
        expect(isLanternPending(lantern)).toBe(true);
        expect(await h.service.own()).toEqual(lantern);
        // Local first: the write itself never touched the network.
        expect(h.fetch).not.toHaveBeenCalled();
    });

    it('writes once a game day: a second write that day changes nothing, the next day replaces it', async () => {
        const h = setup();
        await h.service.write('blue-step');
        expect(await h.service.canWriteToday()).toBe(false);
        expect(await h.service.write('the-sea')).toBe('once-a-day');
        expect(storedLantern(h)!.word).toBe('blue-step');

        h.clock.day = '2026-12-17';
        h.clock.now = new Date('2026-12-17T12:00:00.000Z');
        expect(await h.service.canWriteToday()).toBe(true);
        expect(await h.service.write('the-sea')).toBe('written');
        expect(storedLantern(h)).toMatchObject({ word: 'the-sea', dayKey: '2026-12-17' });
    });

    it('two quick writes in one day write one lantern', async () => {
        const h = setup();
        const outcomes = await Promise.all([h.service.write('dusk'), h.service.write('dream')]);
        expect(outcomes.sort()).toEqual(['once-a-day', 'written']);
    });

    it('refuses a word that is not on the list, writing nothing', async () => {
        const h = setup();
        expect(await h.service.write('free text' as never)).toBe('refused');
        expect(storedLantern(h)).toBeUndefined();
    });

    it('leaves every other story field alone', async () => {
        const h = setup();
        await h.story.markBeat(LANTERN_WALL_BEAT);
        await h.service.write('acorn');
        expect(await h.story.hasBeat(LANTERN_WALL_BEAT)).toBe(true);
    });
});

describe('LanternWallService: the queue (doc 92 §7)', () => {
    async function pushLanded(h: Harness): Promise<void> {
        h.pushed.emit();
        await h.service.flush();
    }

    it('sends a pending lantern after a landed save push, once, and stamps it sent', async () => {
        const h = setup();
        await h.service.write('blue-step');
        h.fetch.mockResolvedValue(
            jsonResponse(200, { lantern: { word: 'blue-step', writtenAt: '2026-12-16T12:00:00.000Z', saveSlot: 1 } }),
        );
        await pushLanded(h);
        expect(h.fetch).toHaveBeenCalledTimes(1);
        const [url, init] = h.fetch.mock.calls[0] as [string, RequestInit];
        expect(url).toMatch(/\/pmd\/lanterns\/mine$/);
        expect(init.method).toBe('PUT');
        expect(JSON.parse(String(init.body))).toEqual({ word: 'blue-step', writtenAt: '2026-12-16T12:00:00.000Z', saveSlot: 1 });
        expect(isLanternPending(storedLantern(h)!)).toBe(false);

        // Nothing pending: the next landed push sends nothing.
        await pushLanded(h);
        expect(h.fetch).toHaveBeenCalledTimes(1);
    });

    it('a newer lantern stored from another device is answered, and this save keeps its own', async () => {
        const h = setup();
        await h.service.write('blue-step');
        h.fetch.mockResolvedValue(
            jsonResponse(200, { lantern: { word: 'dream', writtenAt: '2026-12-16T13:00:00.000Z', saveSlot: 2 } }),
        );
        await pushLanded(h);
        expect(storedLantern(h)).toMatchObject({ word: 'blue-step' });
        expect(isLanternPending(storedLantern(h)!)).toBe(false);
    });

    it.each([
        ['a 500', () => jsonResponse(500, {})],
        ['a 429', () => jsonResponse(429, {})],
        ['a 401 the session could not renew', () => jsonResponse(401, {})],
        ['a 200 that is not the shape', () => jsonResponse(200, { nope: true })],
    ])('%s leaves it pending for the next landed push', async (_name, answer) => {
        const h = setup();
        await h.service.write('blue-step');
        h.fetch.mockResolvedValue(answer());
        await pushLanded(h);
        expect(isLanternPending(storedLantern(h)!)).toBe(true);
    });

    it('no answer leaves it pending, and never rejects', async () => {
        const h = setup();
        await h.service.write('blue-step');
        h.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
        await expect(pushLanded(h)).resolves.toBeUndefined();
        expect(isLanternPending(storedLantern(h)!)).toBe(true);
    });

    it('a 400 (a word this server retired) clears the pending mark and keeps the lantern', async () => {
        const h = setup();
        await h.service.write('blue-step');
        h.fetch.mockResolvedValue(jsonResponse(400, { message: 'lanterns.word-retired' }));
        await pushLanded(h);
        expect(storedLantern(h)).toMatchObject({ word: 'blue-step' });
        expect(isLanternPending(storedLantern(h)!)).toBe(false);
    });

    it('sends nothing signed out (a guest), in a build with no server, or from the story browser', async () => {
        for (const block of ['guest', 'offline-build', 'dev-slot'] as const) {
            TestBed.resetTestingModule();
            const h = setup({ online: block !== 'offline-build' });
            if (block === 'guest') h.signedIn.set(false);
            if (block === 'dev-slot') h.devActive.set(true);
            await h.service.write('blue-step');
            await pushLanded(h);
            expect(h.fetch, block).not.toHaveBeenCalled();
            expect(isLanternPending(storedLantern(h)!), block).toBe(true);
        }
    });

    it('a lantern rewritten while its send was in flight stays pending', async () => {
        const h = setup();
        await h.service.write('blue-step');
        let answer!: (response: Response) => void;
        h.fetch.mockReturnValue(new Promise<Response>(resolve => (answer = resolve)));
        h.pushed.emit();
        await vi.waitFor(() => expect(h.fetch).toHaveBeenCalled());
        h.clock.day = '2026-12-17';
        h.clock.now = new Date('2026-12-17T09:00:00.000Z');
        await h.service.write('the-sea');
        answer(jsonResponse(200, { lantern: { word: 'blue-step', writtenAt: '2026-12-16T12:00:00.000Z', saveSlot: 1 } }));
        await h.service.flush();
        expect(storedLantern(h)).toMatchObject({ word: 'the-sea' });
        expect(isLanternPending(storedLantern(h)!)).toBe(true);
    });
});

describe('LanternWallService: the wall (doc 92 §5.1, §7)', () => {
    it("reads the day's sample, drops a word this build does not know, and keeps it until the roll", async () => {
        const h = setup();
        h.fetch.mockResolvedValue(jsonResponse(200, wallBody()));
        const wall = await h.service.wall();
        expect(wall?.lanterns).toEqual([{ word: 'warm-kitchen' }, { word: 'blank' }]);
        expect(wall?.lit).toBe(214);
        expect(h.service.cachedWall()).toEqual(wall);
        await h.service.wall();
        expect(h.fetch).toHaveBeenCalledTimes(1);
        const [url, init] = h.fetch.mock.calls[0] as [string, RequestInit];
        expect(url).toMatch(/\/pmd\/lanterns$/);
        expect(init.method ?? 'GET').toBe('GET');
    });

    it('a guest reads it too', async () => {
        const h = setup();
        h.signedIn.set(false);
        h.fetch.mockResolvedValue(jsonResponse(200, wallBody()));
        expect((await h.service.wall())?.lanterns.length).toBe(2);
    });

    it('reads again once the sample has rolled', async () => {
        const h = setup();
        h.fetch.mockResolvedValue(jsonResponse(200, wallBody({ nextRollAt: new Date(Date.now() - 1).toISOString() })));
        await h.service.wall();
        expect(h.service.cachedWall()).toBeNull();
        await h.service.wall();
        expect(h.fetch).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['no answer', (f: ReturnType<typeof vi.fn>) => f.mockRejectedValue(new TypeError('offline'))],
        ['a 503', (f: ReturnType<typeof vi.fn>) => f.mockResolvedValue(jsonResponse(503, {}))],
        ['a body that is not the wall', (f: ReturnType<typeof vi.fn>) => f.mockResolvedValue(jsonResponse(200, { lanterns: 'x' }))],
        [
            'more lanterns than the sample holds',
            (f: ReturnType<typeof vi.fn>) =>
                f.mockResolvedValue(
                    jsonResponse(200, wallBody({ lanterns: Array.from({ length: LANTERN_WALL.sampleSize + 1 }, () => ({ word: 'dusk' })) })),
                ),
        ],
    ])('%s is null, not an error, and is not kept', async (_name, arrange) => {
        const h = setup();
        arrange(h.fetch);
        await expect(h.service.wall()).resolves.toBeNull();
        expect(h.service.cachedWall()).toBeNull();
    });

    it('a build with no server never asks', async () => {
        const h = setup({ online: false });
        expect(await h.service.wall()).toBeNull();
        expect(h.fetch).not.toHaveBeenCalled();
    });
});

describe('LanternWallService: the town set and the wall standing (doc 92 §2.1, §4)', () => {
    it('stands from the first festival on, with the set of the latest festival seen', async () => {
        const h = setup();
        expect(await h.service.wallStands()).toBe(false);
        expect(await h.service.townsfolk()).toEqual([]);

        await h.story.markBeat(LANTERN_WALL_BEAT);
        expect(await h.service.wallStands()).toBe(true);
        expect((await h.service.townsfolk()).map(row => row.owner)).toContain('jirachi');

        await h.story.markBeat(LANTERN_ACT4_BEAT);
        const act4 = (await h.service.townsfolk()).map(row => row.owner);
        expect(act4).not.toContain('jirachi');
        expect(act4).toContain('partner-jirachi');
    });
});
