import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import type { SceneWalker } from './live-walker';

/**
 * `__pmdTestApi.playerPos()` and `walkerInput()` between two visits of one
 * district scene: Phaser flips the current scene at `init`, the scene still
 * holds the walker its last shutdown destroyed, and the new one is built
 * later in `onCreate`. `requirePlayerPos` / `waitForPlayerControl`
 * (`libs/pmd-shared/pmd-capture`) take the first answer that is not null, so the dead
 * walker has to read as no walker. The café's door-to-door e2e landed "at
 * (160,672)" in the 2026-11-07 nightly on exactly that read.
 */

interface WalkerHooks {
    playerPos(): { x: number; y: number } | null;
    walkerInput(): { inputLocked: boolean } | null;
}

const testWindow = window as unknown as { __pmdTestApi?: WalkerHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function install(player: SceneWalker | undefined): WalkerHooks {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        installEventLogs: vi.fn().mockResolvedValue(undefined),
        scenes: { getCurrentScene: () => ({ scene: { key: 'DistrictNorthScene' }, player }) },
        dialogs: { hasOpenDialogs: () => false },
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return api;
}

describe('the walker hooks between two visits', () => {
    it("read this visit's walker", () => {
        const api = install({ inputLocked: false, sprite: { x: 800.4, y: 179.6, isDestroyed: false } });
        expect(api.playerPos()).toEqual({ x: 800, y: 180 });
        expect(api.walkerInput()?.inputLocked).toBe(false);
    });

    it("read the last visit's destroyed walker as no walker", () => {
        const api = install({ inputLocked: false, sprite: { x: 160, y: 672, isDestroyed: true } });
        expect(api.playerPos()).toBeNull();
        expect(api.walkerInput()).toBeNull();
    });

    it('read no walker before one is built', () => {
        const api = install(undefined);
        expect(api.playerPos()).toBeNull();
        expect(api.walkerInput()).toBeNull();
    });
});
