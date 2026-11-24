import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';

/**
 * `__pmdTestApi.setHomeHouse(id)`: what `scripts/capture-home-3d-surfaces.cjs
 * --styles` uses to stand a dome or a hut on the plot (#4727). It writes
 * `pmdHome.house`, re-reads it through `HomeTerrainService.load()` so the
 * next plot entry stands it, and answers with what the service now holds.
 * An id that is not a house is refused before anything is written.
 */

interface HomeHouseHook {
    setHomeHouse(id: string): Promise<string>;
}

const testWindow = window as unknown as { __pmdTestApi?: HomeHouseHook };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function install() {
    let house = 'house';
    const save = { updateHome: vi.fn(async (patch: { house?: string }) => ({ id: 'main', ...patch })) };
    const terrains = {
        load: vi.fn(async () => {
            const last = save.updateHome.mock.calls.at(-1)?.[0];
            if (last?.house) house = last.house;
            return 'forest';
        }),
        house: () => house,
    };
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, { installEventLogs: vi.fn().mockResolvedValue(undefined), save, terrains });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return { api, save, terrains };
}

describe('__pmdTestApi.setHomeHouse', () => {
    it('writes the house, re-reads the save and answers with what now stands picked', async () => {
        const { api, save, terrains } = install();
        await expect(api.setHomeHouse('dome')).resolves.toBe('dome');
        expect(save.updateHome).toHaveBeenCalledWith({ house: 'dome' });
        expect(terrains.load).toHaveBeenCalledTimes(1);
        await expect(api.setHomeHouse('hut')).resolves.toBe('hut');
    });

    it('refuses an id that is not a house, writing nothing', async () => {
        const { api, save, terrains } = install();
        await expect(api.setHomeHouse('castle')).rejects.toThrow(/castle is not a house/);
        expect(save.updateHome).not.toHaveBeenCalled();
        expect(terrains.load).not.toHaveBeenCalled();
    });
});
