import { vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { PIT_ORDER_DAILY, type PitRunOrder } from '@singularity/pmd-contracts';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { pitFloorDef } from '../../../shared/config/pit-config';
import type { NoRunNumber } from '../../../shared/lib/registry/run-number';
import { AppEvents } from '../../../shared/events';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { DungeonScene } from './dungeon.scene';

/** Where the scene hands over to the list of who can be registered (doc 28 §3.1.17), and what a run without a number says. */
useRecruitReceipts(true);
afterEach(() => vi.useRealTimers());

/** A run that ended, up to its results on the screen, over the scene's real `RETURN_TO_HUB` handler. */
async function results(prepare: () => Promise<boolean>) {
    const db = fakeDatabaseService({ bag: [], roster: [] });
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
    const run = TestBed.inject(DungeonRunService);
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    run.startRun(DUNGEON_REGISTRY[0], 4321);
    store.setEndReason('escape');
    const order: string[] = [];
    const closed = new Subject<void>();
    const open = vi.fn((_component: unknown, _config: { data: ExpeditionResultsData }) => ({ closed }));
    const handlers = new Map<string, () => Promise<void>>();
    const scene = {
        run, dungeonTurnStore: store, saveService: TestBed.inject(SaveService), input: {},
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
        persistLeader: async () => {}, crashReports: { reportRejection: () => () => undefined },
        collectPartySummary: () => [], activeMissions: [], missionClientSprites: new Map(), db: { clearRunState: vi.fn() },
        syncService: { pushSnapshot: async () => {}, pushSuspendedRun: async () => true },
        cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), dialogService: { open },
        registerList: { prepare, offer: async () => { order.push('list'); } },
        changeScene: () => order.push('home'),
    } as unknown as DungeonScene;
    DungeonScene.prototype['setupEventHandlers'].call(scene);
    const home = handlers.get(AppEvents.RETURN_TO_HUB)!();
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
    return { order, home, data: () => open.mock.calls[0][1].data, close: () => { closed.next(); closed.complete(); } };
}

describe('the end of a run', () => {
    it('opens the list once the results are closed, then goes home; the button says it is next', async () => {
        const s = await results(async () => true);
        await vi.waitFor(() => expect(s.data().registerNext!()).toBe(true));
        expect(s.order).toEqual([]);
        s.close();
        await s.home;
        expect(s.order).toEqual(['list', 'home']);
    });

    it('goes straight home with nobody new to register', async () => {
        const s = await results(async () => false);
        s.close();
        await s.home;
        expect(s.data().registerNext!()).toBe(false);
        expect(s.order).toEqual(['home']);
    });

    it('does not hold the way home for a register that does not answer: the town opens it', async () => {
        const s = await results(() => new Promise(() => undefined));
        vi.useFakeTimers();
        s.close();
        await vi.advanceTimersByTimeAsync(BALANCE.registerListWaitMs);
        await s.home;
        expect(s.order).toEqual(['home']);
    });
});

describe('a number that came on the way says so', () => {
    const say = ({ signedIn = true, kind = 'expedition', id = 'tiny-woods' } = {}) => {
        const log: string[] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            auth: { isSignedIn: () => signedIn },
            run: { dungeon: () => ({ id }), isActive: () => true, capRunKind: () => kind },
            dungeonTurnStore: { addMessage: (key: string) => log.push(key) },
        }) as unknown as DungeonScene;
        scene['sayLateNumber']();
        return log;
    };

    it('on an expedition the register takes shinies from', () => {
        expect(say()).toEqual(['story.register.run.late-number']);
    });

    it('not to a guest, in the Pit, or where nothing can be registered', () => {
        expect(say({ signedIn: false })).toEqual([]);
        expect(say({ kind: 'pit' })).toEqual([]);
        expect(say({ id: 'secret-room' })).toEqual([]);
    });
});

describe('a run with no number says so at its start', () => {
    const say = ({ signedIn = true, numberKey = null as string | null, why = 'no-answer' as NoRunNumber | null, kind = 'expedition', id = 'tiny-woods' } = {}) => {
        const log: string[] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            auth: { isSignedIn: () => signedIn },
            run: {
                dungeon: () => ({ id }), numberKey: () => numberKey, noNumberWhy: () => why,
                isActive: () => true, capRunKind: () => kind,
            },
            dungeonTurnStore: { addMessage: (key: string) => log.push(key), floorNumber: () => 1 },
            arrivalBanner: null as { key: string } | null,
        }) as unknown as DungeonScene;
        scene['sayNoRunNumber']();
        overField = scene['arrivalBanner']?.key ?? null;
        return log;
    };
    /** What the last one holds for the field as the first floor is announced. */
    let overField: string | null = null;

    it('the Guild was out of reach, or the host has no account', () => {
        expect(say()).toEqual(['story.register.run.no-number']);
        expect(say({ why: 'signed-out' })).toEqual(['story.register.run.host-signed-out']);
        expect(overField).toBeNull();
    });

    it('the Pit says it of its prizes', () => {
        expect(say({ kind: 'pit' })).toEqual(['story.register.run.pit-no-number']);
        expect(say({ kind: 'pit', why: 'signed-out' })).toEqual(['story.register.run.pit-host-signed-out']);
    });

    it.each(['expedition', 'pit'])('the day\'s runs are used up: the log and the field say so, on a run of the %s', kind => {
        expect(say({ kind, why: 'day-cap' })).toEqual(['story.register.run.day-limit']);
        expect(overField).toBe('story.register.run.day-limit');
    });

    it.each(['refused', null] as const)('it never blames the connection for another reason, or one nobody told it (%s)', why => {
        expect(say({ why })).toEqual([]);
        expect(say({ kind: 'pit', why })).toEqual([]);
        expect(overField).toBeNull();
    });

    it('and says nothing where there is nothing to say', () => {
        expect(say({ numberKey: crypto.randomUUID() })).toEqual([]);
        expect(say({ signedIn: false })).toEqual([]);
        expect(say({ signedIn: false, why: 'day-cap' })).toEqual([]);
        expect(say({ kind: 'raid' })).toEqual([]);
        expect(say({ kind: 'pit', numberKey: crypto.randomUUID() })).toEqual([]);
        expect(say({ kind: 'pit', signedIn: false })).toEqual([]);
        expect(say({ id: 'nowhere-the-register-knows' })).toEqual([]);
    });
});

describe('a Pit run says at its start which legendary can be registered', () => {
    const NUMBER = crypto.randomUUID();
    const TODAY: PitRunOrder = { pitDay: '2026-12-29', pitRule: PIT_ORDER_DAILY };
    const say = ({ signedIn = true, numberKey = NUMBER as string | null, kind = 'pit', floor = 1, order = TODAY } = {}) => {
        const log: [string, object][] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            auth: { isSignedIn: () => signedIn },
            run: { isActive: () => true, capRunKind: () => kind, numberKey: () => numberKey, pitOrder: () => order },
            dungeonTurnStore: { floorNumber: () => floor, addMessage: (key: string, params: object) => log.push([key, params]) },
        }) as unknown as DungeonScene;
        scene['sayPitRegisters']();
        return log;
    };
    const named = (floor: number, order: PitRunOrder) =>
        [['story.register.run.pit-registers', { interval: 100, name: pitFloorDef(floor, order).boss.species, floor }]];

    it('names the one on floor 100, in the order the run is on', () => {
        expect(say()).toEqual(named(100, TODAY));
        expect(say({ order: {} })).toEqual(named(100, {}));
        expect(named(100, TODAY)).not.toEqual(named(100, {}));
    });

    it('a teammate who joins further down hears the next from there, their own floor included', () => {
        expect(say({ floor: 100 })).toEqual(named(100, TODAY));
        expect(say({ floor: 101 })).toEqual(named(200, TODAY));
    });

    it('says nothing on a run that can register nothing, nor outside the Pit', () => {
        expect(say({ signedIn: false })).toEqual([]);
        expect(say({ numberKey: null })).toEqual([]);
        for (const kind of ['expedition', 'raid', 'seeded', 'dojo']) expect(say({ kind })).toEqual([]);
    });

    describe('with the switch off', () => {
        useRecruitReceipts(false);
        it('says nothing', () => expect(say()).toEqual([]));
    });
});
