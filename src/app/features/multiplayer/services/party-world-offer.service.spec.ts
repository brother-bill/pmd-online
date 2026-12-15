import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import type { PartyWorld } from '../lib/party-world';
import { PartySessionService, type WorldMove } from './party-session.service';
import { PartyWorldOfferService } from './party-world-offer.service';
import { TableSessionService } from './table-session.service';
import { WorldDirectoryService } from './world-directory.service';

/**
 * The town's "Your party is in Chertan" (doc 50 §7a.2, #6464), over a
 * signal-backed stand-in for the session: each condition the service reads
 * is one signal the test sets, and the prompt is a fake `ask` the test
 * answers.
 */

const ZOSMA = { id: 'zosma', name: 'Zosma', population: 20, capacity: 50, open: true };
const CHERTAN = { id: 'chertan', name: 'Chertan', population: 10, capacity: 50, open: true };
const CHERTAN_FULL = { ...CHERTAN, population: 50, open: false };
const ALHENA = { id: 'alhena', name: 'Alhena', population: 3, capacity: 50, open: true };

interface FakeAsk {
    data: { title: string; body: string; confirmLabel?: string; cancelLabel?: string; defaultTo?: string };
    config: { disableClose?: boolean } | undefined;
    answer: (value: boolean) => void;
    closedBy: boolean | undefined;
}

function harness() {
    const location = signal('hub');
    const session = {
        inWorld: signal(true),
        worldState: signal<{ state: string }>({ state: 'in' }),
        worldId: signal<string | null>('zosma'),
        partyWorld: signal<PartyWorld | null>({ worldId: 'chertan', members: 2 }),
        shareCode: signal<string | null>('PARTY1'),
        worldMove: signal<WorldMove | null>(null),
        worldSelfId: signal<string | null>('w-me'),
        worldRoster: signal<readonly { id: string; away?: string }[]>([{ id: 'w-me' }]),
        localPresence: signal<{ location: string; inCutscene?: number }>({ location: 'hub' }),
        inTownRoom: () => location() === 'hub' || location() === 'north',
        moveWorld: vi.fn((world: string) => {
            session.worldMove.set({ to: world, state: 'moving' });
            return true;
        }),
    };
    const setLocation = (value: string): void => {
        location.set(value);
        session.localPresence.set({ ...session.localPresence(), location: value });
    };
    const busy = { run: signal(false), sparring: signal<object | null>(null), table: signal(false), kitchen: false };
    const directory = {
        worlds: [ZOSMA, CHERTAN, ALHENA] as WorldDirectory,
        stale: signal(false),
        load: vi.fn(() => Promise.resolve(directory.worlds)),
    };
    const consent = { allowed: true, allowedWithoutAsking: vi.fn(() => Promise.resolve(consent.allowed)) };
    const asks: FakeAsk[] = [];
    const dialogs = {
        ask: vi.fn((data: FakeAsk['data'], config?: FakeAsk['config']) => {
            let resolve!: (value: boolean) => void;
            const answer = new Promise<boolean>(r => (resolve = r));
            const entry: FakeAsk = {
                data,
                config,
                closedBy: undefined,
                answer: value => {
                    if (entry.closedBy !== undefined) return;
                    entry.closedBy = value;
                    resolve(value);
                },
            };
            asks.push(entry);
            return { ref: { close: (value?: boolean) => entry.answer(value === true) }, answer };
        }),
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: directory },
            { provide: OnlineConsentService, useValue: consent },
            { provide: DialogService, useValue: dialogs },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            {
                provide: DungeonRunService,
                useValue: { isActive: () => busy.run(), sparring: () => busy.sparring() },
            },
            { provide: TableSessionService, useValue: { isOpen: () => busy.table() } },
            {
                provide: RestaurantSessionService,
                useValue: {
                    get active() {
                        return busy.kitchen;
                    },
                },
            },
        ],
    });
    const service = TestBed.inject(PartyWorldOfferService);
    const notices = TestBed.inject(ScreenNoticeService);
    const scenes = TestBed.inject(SceneService);

    /** Let the effect see the signals, the settle delay pass and the checks resolve. */
    const settle = async (): Promise<void> => {
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(BALANCE.partyWorldOfferSettleMs);
        TestBed.tick();
    };
    return { service, session, setLocation, busy, directory, consent, asks, dialogs, notices, scenes, settle };
}

describe('PartyWorldOfferService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('asks once when every condition holds, with Stay focused and ESC / B closing as Stay', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        expect(h.directory.load).toHaveBeenCalledTimes(1);
        expect(h.asks).toHaveLength(1);
        const [ask] = h.asks;
        expect(ask.data.title).toBe('story.zosma.party-world.title {"world":"Chertan","here":"Zosma"}');
        expect(ask.data.body).toContain('story.zosma.party-world.body');
        expect(ask.data.confirmLabel).toContain('story.zosma.party-world.move');
        expect(ask.data.cancelLabel).toContain('story.zosma.party-world.stay');
        expect(ask.data.defaultTo).toBe('cancel');
        expect(ask.config?.disableClose).toBe(false);
    });

    it('waits the settle delay before checking the directory', async () => {
        const h = harness();
        h.service.start();
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(BALANCE.partyWorldOfferSettleMs - 1);
        expect(h.directory.load).not.toHaveBeenCalled();
        // The party's world changes while settling: the count starts again.
        h.session.partyWorld.set({ worldId: 'alhena', members: 2 });
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(BALANCE.partyWorldOfferSettleMs - 1);
        expect(h.directory.load).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(h.asks).toHaveLength(1);
        expect(h.asks[0].data.title).toContain('Alhena');
    });

    it('Move calls moveWorld for the party world', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.asks[0].answer(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.moveWorld).toHaveBeenCalledWith('chertan');
    });

    it('a move refused as full says so in a screen notice, in the Zosma row\'s words', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.asks[0].answer(true);
        await vi.advanceTimersByTimeAsync(0);
        TestBed.tick();
        expect(h.notices.current()).toBeNull();
        h.session.worldMove.set({ to: 'chertan', state: 'full' });
        TestBed.tick();
        expect(h.notices.current()?.text).toBe('story.zosma.row.move-full {"world":"Chertan","here":"Zosma"}');
        expect(h.notices.current()?.dismissLabel).toBe('story.zosma.party-world.dismiss');
    });

    it('a move that could not even open says it failed', async () => {
        const h = harness();
        h.session.moveWorld.mockImplementation((world: string) => {
            h.session.worldMove.set({ to: world, state: 'failed' });
            return false;
        });
        h.service.start();
        await h.settle();
        h.asks[0].answer(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.notices.current()?.text).toContain('story.zosma.row.move-failed');
    });

    it('a move that lands says nothing', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.asks[0].answer(true);
        await vi.advanceTimersByTimeAsync(0);
        TestBed.tick();
        h.session.worldMove.set(null);
        h.session.worldId.set('chertan');
        TestBed.tick();
        expect(h.notices.current()).toBeNull();
    });

    it('Stay suppresses the same pair for the session', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.asks[0].answer(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.moveWorld).not.toHaveBeenCalled();
        // Leave town and come back: the question lapses and stands again.
        h.setLocation('plot');
        await h.settle();
        h.setLocation('hub');
        await h.settle();
        expect(h.asks).toHaveLength(1);
    });

    it('asks again for a new party, and for another target world', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.asks[0].answer(false);
        await vi.advanceTimersByTimeAsync(0);
        h.session.shareCode.set('PARTY2');
        await h.settle();
        expect(h.asks).toHaveLength(2);
        h.asks[1].answer(false);
        await vi.advanceTimersByTimeAsync(0);
        h.session.partyWorld.set({ worldId: 'alhena', members: 3 });
        await h.settle();
        expect(h.asks).toHaveLength(3);
        expect(h.asks[2].data.title).toContain('Alhena');
    });

    describe('never asks', () => {
        const cases: [string, (h: ReturnType<typeof harness>) => void][] = [
            ['on a run', h => h.busy.run.set(true)],
            ['in a spar', h => h.busy.sparring.set({})],
            ['at a table', h => h.busy.table.set(true)],
            ['on a kitchen shift', h => (h.busy.kitchen = true)],
            ['in a cutscene', h => h.session.localPresence.set({ location: 'hub', inCutscene: 1 })],
            ['away in a dungeon', h => h.session.worldRoster.set([{ id: 'w-me', away: 'tiny-woods' }])],
            ['with the scene in a dungeon', h => h.setLocation('dungeon')],
            ['on a plot', h => h.setLocation('plot')],
            ['outside a world', h => {
                h.session.inWorld.set(false);
                h.session.worldState.set({ state: 'off' });
                h.session.worldId.set(null);
            }],
            ['while the world is still connecting', h => h.session.worldState.set({ state: 'connecting' })],
            ['outside a party', h => h.session.shareCode.set(null)],
            ['when the party has no world', h => h.session.partyWorld.set(null)],
            ['when the party is in our world', h => h.session.partyWorld.set({ worldId: 'zosma', members: 3 })],
            ['while a move is under way', h => h.session.worldMove.set({ to: 'alhena', state: 'moving' })],
            ['when the target is full per the directory', h => (h.directory.worlds = [ZOSMA, CHERTAN_FULL])],
            ['when the target is closed', h => (h.directory.worlds = [ZOSMA, { ...CHERTAN, open: false }])],
            ['when the directory does not list the target', h => (h.directory.worlds = [ZOSMA])],
            ['when the directory failed', h => h.directory.load.mockResolvedValue(null as unknown as WorldDirectory)],
            ['on a stale directory', h => h.directory.stale.set(true)],
            ['when the online-play gate would have to ask', h => (h.consent.allowed = false)],
        ];
        for (const [name, arrange] of cases) {
            it(name, async () => {
                const h = harness();
                arrange(h);
                h.service.start();
                await h.settle();
                await vi.advanceTimersByTimeAsync(BALANCE.partyWorldOfferSettleMs * 3);
                expect(h.asks).toHaveLength(0);
            });
        }
    });

    it('a target that was full is checked again the next time the player is back in town', async () => {
        const h = harness();
        h.directory.worlds = [ZOSMA, CHERTAN_FULL];
        h.service.start();
        await h.settle();
        expect(h.asks).toHaveLength(0);
        // The same question, standing on: not checked again.
        await vi.advanceTimersByTimeAsync(BALANCE.partyWorldOfferSettleMs * 3);
        expect(h.directory.load).toHaveBeenCalledTimes(1);
        h.directory.worlds = [ZOSMA, CHERTAN];
        h.busy.run.set(true);
        await h.settle();
        h.busy.run.set(false);
        await h.settle();
        expect(h.directory.load).toHaveBeenCalledTimes(2);
        expect(h.asks).toHaveLength(1);
    });

    it('a scene handoff answers the open prompt Stay', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.scenes.setCurrentScene(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.asks[0].closedBy).toBe(false);
        expect(h.session.moveWorld).not.toHaveBeenCalled();
    });

    it('takes the prompt away when the question stops standing, and does not move after a late Move', async () => {
        const h = harness();
        h.service.start();
        await h.settle();
        h.busy.run.set(true);
        TestBed.tick();
        expect(h.asks[0].closedBy).toBe(false);
        expect(h.session.moveWorld).not.toHaveBeenCalled();
    });

    it('a busy spell that starts while the directory answers holds the prompt back', async () => {
        const h = harness();
        let answer!: (worlds: WorldDirectory) => void;
        h.directory.load.mockImplementation(() => new Promise<WorldDirectory>(resolve => (answer = resolve)));
        h.service.start();
        await h.settle();
        expect(h.directory.load).toHaveBeenCalledTimes(1);
        h.busy.table.set(true);
        TestBed.tick();
        answer([ZOSMA, CHERTAN]);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.asks).toHaveLength(0);
    });

    it('start is idempotent', async () => {
        const h = harness();
        h.service.start();
        h.service.start();
        await h.settle();
        expect(h.asks).toHaveLength(1);
    });
});
