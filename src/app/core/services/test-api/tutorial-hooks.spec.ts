import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';

/** The tutorial half of `window.__pmdTestApi` that `tutorial-rescue.spec.ts` arranges with. */
interface TutorialHooks {
    arrangeTutorialChildFound(): Promise<void>;
}

const testWindow = window as unknown as { __pmdTestApi?: TutorialHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

describe('__pmdTestApi.arrangeTutorialChildFound', () => {
    it('writes the found flag, then grants the tent, as the floor and its settlement do', async () => {
        const order: string[] = [];
        const save = { setStoryFlag: vi.fn(async (flag: string) => { order.push(`flag ${flag}`); }) };
        const homeDeeds = { grantTutorialPlot: vi.fn(async () => { order.push('grant'); }) };
        const service = Object.create(TestApiService.prototype) as TestApiService;
        Object.assign(service, { save, homeDeeds, installEventLogs: vi.fn().mockResolvedValue(undefined) });
        service.install();
        const api = testWindow.__pmdTestApi;
        if (!api) throw new Error('Test API was not installed');

        await api.arrangeTutorialChildFound();

        expect(order).toEqual(['flag tutorial-child-found', 'grant']);
    });
});
