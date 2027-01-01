import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { SceneLedgerStageService } from '../../features/town/services/story-stage/scene-ledger-stage.service';
import { TestApiService } from './test-api.service';

/**
 * `__pmdTestApi.sceneReplay()`'s stage half: who stands on the live scene's
 * cutscene stage and whether anybody is still walking. An e2e test waits on
 * it for a job's client to arrive and leave (`job-beside-saved-run.spec.ts`).
 */

interface SceneReplayHook {
    sceneReplay(): { phase: string | null; parked: boolean; scene: string | null; actors: string[]; moving: boolean };
}

const testWindow = window as unknown as { __pmdTestApi?: SceneReplayHook };

afterEach(() => {
    delete testWindow.__pmdTestApi;
});

function read(scene: object) {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        installEventLogs: vi.fn().mockResolvedValue(undefined),
        injector: { get: (token: unknown) => (token === SceneLedgerStageService ? { status: () => null } : undefined) },
        storyDev: { replaying: () => false },
        scenes: { getCurrentScene: () => ({ scene: { key: 'HubWorldScene' }, ...scene }) },
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return api.sceneReplay();
}

const stage = (...frames: { species: string; moving: boolean }[]) => ({ actorFrames: () => frames });

describe('__pmdTestApi.sceneReplay', () => {
    it('has nobody on stage, and nobody moving, with no story on', () => {
        expect(read({})).toEqual({ phase: null, parked: false, scene: 'HubWorldScene', actors: [], moving: false });
    });

    it('is moving while any actor walks, and still once they all stand', () => {
        expect(read({ sceneStage: stage({ species: 'Azurill', moving: false }, { species: 'Marill', moving: true }) }))
            .toMatchObject({ actors: ['Azurill', 'Marill'], moving: true });
        expect(read({ sceneStage: stage({ species: 'Azurill', moving: false }) }))
            .toMatchObject({ actors: ['Azurill'], moving: false });
    });

    it("reads a dungeon's stage too", () => {
        expect(read({ cutsceneStage: stage({ species: 'Zapdos', moving: true }) }))
            .toMatchObject({ actors: ['Zapdos'], moving: true });
    });
});
