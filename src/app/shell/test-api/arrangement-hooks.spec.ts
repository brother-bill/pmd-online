import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';

/** The arrangement hooks e2e specs seed a journey's start with, instead of playing to it. */
interface ArrangementHooks {
    arrangeTutorialChildFound(): Promise<void>;
    placeWalker(x: number, y: number): boolean;
    restaurantTutorialSeconds(seconds: number): boolean;
    reenterScene(): Promise<boolean>;
    arrange<T>(work: () => Promise<T>): Promise<T>;
    depositMoney(amount: number): Promise<boolean>;
    plotYardWalkable(cells: readonly { x: number; y: number }[]): boolean[] | null;
}

const testWindow = window as unknown as { __pmdTestApi?: ArrangementHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function install(fields: Record<string, unknown>): ArrangementHooks {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, { installEventLogs: vi.fn().mockResolvedValue(undefined), ...fields });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return api;
}

/** A scene service whose live scene is `scene`. */
const scenesOn = (scene: unknown) => ({ getCurrentScene: () => scene });

describe('__pmdTestApi.arrangeTutorialChildFound', () => {
    it('writes the found flag, then grants the tent, as the floor and its settlement do', async () => {
        const order: string[] = [];
        const save = { setStoryFlag: vi.fn(async (flag: string) => { order.push(`flag ${flag}`); }) };
        const homeDeeds = { grantTutorialPlot: vi.fn(async () => { order.push('grant'); }) };
        const api = install({ save, homeDeeds });

        await api.arrangeTutorialChildFound();

        expect(order).toEqual(['flag tutorial-child-found', 'grant']);
    });
});

describe('__pmdTestApi.placeWalker', () => {
    it('resets the live walker body onto the point', () => {
        const reset = vi.fn();
        const api = install({ scenes: scenesOn({ player: { sprite: { body: { reset } } } }) });
        expect(api.placeWalker(210, 980)).toBe(true);
        expect(reset).toHaveBeenCalledWith(210, 980);
    });

    it('is false on a scene with no walker body', () => {
        expect(install({ scenes: scenesOn({ player: { sprite: { body: null } } }) }).placeWalker(1, 2)).toBe(false);
        expect(install({ scenes: scenesOn(undefined) }).placeWalker(1, 2)).toBe(false);
    });
});

describe('__pmdTestApi.restaurantTutorialSeconds', () => {
    it("hands the length to the café, and is false outside it", () => {
        const debugTutorialLength = vi.fn(() => true);
        expect(install({ scenes: scenesOn({ debugTutorialLength }) }).restaurantTutorialSeconds(40)).toBe(true);
        expect(debugTutorialLength).toHaveBeenCalledWith(40);
        expect(install({ scenes: scenesOn({}) }).restaurantTutorialSeconds(40)).toBe(false);
    });
});

describe('__pmdTestApi.arrange', () => {
    it("runs the writes with Phaser's loop asleep, wakes it after, and answers what they return", async () => {
        const order: string[] = [];
        const loop = { sleep: vi.fn(() => order.push('sleep')), wake: vi.fn(() => order.push('wake')) };
        const api = install({ scenes: scenesOn({ game: { loop } }) });
        expect(await api.arrange(async () => { order.push('write'); return 7; })).toBe(7);
        expect(order).toEqual(['sleep', 'write', 'wake']);
    });

    it('wakes the loop when a write fails, and runs with no scene at all', async () => {
        const loop = { sleep: vi.fn(), wake: vi.fn() };
        const api = install({ scenes: scenesOn({ game: { loop } }) });
        await expect(api.arrange(async () => { throw new Error('write refused'); })).rejects.toThrow('write refused');
        expect(loop.wake).toHaveBeenCalledTimes(1);
        expect(await install({ scenes: scenesOn(undefined) }).arrange(async () => 'done')).toBe('done');
    });
});

describe('__pmdTestApi.reenterScene', () => {
    it('rebuilds the live scene from the save, and is false with none', async () => {
        const rebuildDebugScene = vi.fn(async () => undefined);
        expect(await install({ scenes: scenesOn({ rebuildDebugScene }) }).reenterScene()).toBe(true);
        expect(rebuildDebugScene).toHaveBeenCalledTimes(1);
        expect(await install({ scenes: scenesOn(undefined) }).reenterScene()).toBe(false);
    });
});

describe('__pmdTestApi.depositMoney', () => {
    it("is the bank's own Deposit, and answers its verdict", async () => {
        const save = { depositMoney: vi.fn(async (amount: number) => amount <= 500) };
        const api = install({ save });
        expect(await api.depositMoney(500)).toBe(true);
        expect(await api.depositMoney(900)).toBe(false);
        expect(save.depositMoney.mock.calls).toEqual([[500], [900]]);
    });
});

describe('__pmdTestApi.plotYardWalkable', () => {
    it("asks the live plot about the cells, and is null off the plot", () => {
        const debugYardWalkable = vi.fn(() => [true, false]);
        const cells = [{ x: -1, y: 4 }, { x: 0, y: 5 }];
        expect(install({ scenes: scenesOn({ debugYardWalkable }) }).plotYardWalkable(cells)).toEqual([true, false]);
        expect(debugYardWalkable).toHaveBeenCalledWith(cells);
        expect(install({ scenes: scenesOn({}) }).plotYardWalkable(cells)).toBeNull();
        expect(install({ scenes: scenesOn({ debugYardWalkable: () => null }) }).plotYardWalkable(cells)).toBeNull();
    });
});
