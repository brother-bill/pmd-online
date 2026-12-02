import { BALANCE } from '../../../shared/config/balance.config';
import { BossFloor, type BossFloorHost } from './boss-floor';

/**
 * The guardian's golden chest is awaited by the victory cutscene
 * (`boss-cutscene.ts`, `ctx.placeGoldenChest`), so its late load must be
 * bounded and must settle on a failure (docs/ios-compat-audit.md, F2).
 */

interface QueuedFile {
    key: string;
    xhrSettings: { timeout?: number };
}

function hostWithFailingLoader() {
    const listeners = new Map<string, () => void>();
    const list = new Set<QueuedFile>();
    const timeouts: (number | undefined)[] = [];
    const stage = {
        textures: { exists: () => false },
        load: {
            list,
            image: (key: string) => {
                list.add({ key, xhrSettings: { timeout: 0 } });
            },
            once: (event: string, handler: () => void) => {
                listeners.set(event, handler);
            },
            start: () => {
                for (const file of list) timeouts.push(file.xhrSettings.timeout);
                list.clear();
                // The request failed (or ran out its bound): an error, then COMPLETE.
                queueMicrotask(() => {
                    listeners.get('loaderror')?.();
                    listeners.get('complete')?.();
                });
            },
        },
    };
    const host = {
        stage,
        assetService: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
    } as unknown as BossFloorHost;
    return { host, timeouts };
}

describe('BossFloor golden chest', () => {
    it('bounds the chest request and goes on without a chest that never loaded', async () => {
        const { host, timeouts } = hostWithFailingLoader();
        const floor = new BossFloor(host) as unknown as {
            placeGoldenChest(pos: { x: number; y: number }): Promise<unknown>;
        };

        await expect(floor.placeGoldenChest({ x: 3, y: 4 })).resolves.toBeNull();
        expect(timeouts).toEqual([BALANCE.sceneLoading.fileTimeoutMs]);
    });
});
