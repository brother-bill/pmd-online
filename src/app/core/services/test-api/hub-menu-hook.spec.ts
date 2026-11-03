import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';

/**
 * `__pmdTestApi.hubMenu()`: what `e2e/helpers/hub-menu.ts` waits on before
 * its one Tab press. Tab toggles the menu, so `canOpen` has to be false the
 * moment the menu is up, and false wherever the component's own gate would
 * refuse the press.
 */

interface HubMenuHook {
    hubMenu(): { open: boolean; canOpen: boolean };
}

const testWindow = window as unknown as { __pmdTestApi?: HubMenuHook };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function install(state: { scene: string | null; dialogs?: boolean; allows?: boolean; open?: boolean }): HubMenuHook {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        installEventLogs: vi.fn().mockResolvedValue(undefined),
        scenes: { getCurrentScene: () => (state.scene ? { scene: { key: state.scene } } : undefined) },
        dialogs: { hasOpenDialogs: () => state.dialogs ?? false },
        hubMenu: { open: () => state.open ?? false, sceneAllows: () => state.allows ?? true },
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return api;
}

describe('__pmdTestApi.hubMenu', () => {
    it('can open on a town scene with nothing open and no veto', () => {
        expect(install({ scene: 'HubWorldScene' }).hubMenu()).toEqual({ open: false, canOpen: true });
    });

    it('cannot open once it is up: a second Tab would close it', () => {
        expect(install({ scene: 'HubWorldScene', open: true }).hubMenu()).toEqual({ open: true, canOpen: false });
    });

    it("cannot open over a dialog, under the scene's veto, on a scene without the menu, or with no scene", () => {
        expect(install({ scene: 'HubWorldScene', dialogs: true }).hubMenu().canOpen).toBe(false);
        expect(install({ scene: 'HubWorldScene', allows: false }).hubMenu().canOpen).toBe(false);
        expect(install({ scene: 'DungeonScene' }).hubMenu().canOpen).toBe(false);
        expect(install({ scene: null }).hubMenu().canOpen).toBe(false);
    });
});
