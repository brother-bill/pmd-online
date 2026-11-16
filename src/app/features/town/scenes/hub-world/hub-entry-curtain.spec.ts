import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HubWorldScene } from './hub-world.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../../../../core/services/scene/connection-health';
import { BALANCE } from '../../../../shared/config/balance.config';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';

/**
 * Back from a run, the square opens nothing under its loading curtain.
 *
 * zosma-party's "A leaves the run and reappears in the square" (CI run
 * 40824308230) timed out on "the walker never got its input back": the
 * square's entry flow can end in the expedition board, which is
 * `disableClose`, and nothing held it back until the square was even on
 * screen. The flow now waits for the curtain over the square to lift
 * (`SceneLoadingService.whenClear`); the walker's input is the player's
 * from that moment until the board asks its question.
 */
describe('HubWorldScene entry flow — after the loading curtain', () => {
    let loading: SceneLoadingService;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.configureTestingModule({ providers: [{ provide: CONNECTION_HEALTH, useValue: signal('good') }] });
        loading = TestBed.inject(SceneLoadingService);
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    /** The square with only what its entry flow reads before its first step. */
    function square() {
        const hub = Object.create(HubWorldScene.prototype) as HubWorldScene;
        const firstStep = vi.fn(async () => {
            // Stop the flow here: what matters is when it got this far.
            Object.assign(hub, { scene: { key: Scenes.HubWorld, isActive: () => false } });
        });
        Object.assign(hub, {
            sceneLoading: loading,
            crashReports: fakeCrashReports(),
            mapPreview: { active: () => false },
            hubVisitId: 1,
            arrivalFollow: null,
            run: { isActive: () => false },
            scene: { key: Scenes.HubWorld, isActive: () => true },
            homeDeeds: { healGrantedPlot: firstStep },
            events: { emit: () => {} },
        });
        const run = () => (hub as unknown as { performHubEntryFlow(): Promise<void> }).performHubEntryFlow();
        return { run, firstStep };
    }

    it('back from a run: nothing opens until the curtain over the square has lifted', async () => {
        loading.begin(Scenes.HubWorld, { title: { place: { key: 'story.loading.place.hub' } }, holdMs: 600 });
        const { run, firstStep } = square();
        const flow = run();
        await vi.advanceTimersByTimeAsync(0);
        expect(firstStep).not.toHaveBeenCalled();

        const arrived = loading.arrive(Scenes.HubWorld);
        await vi.advanceTimersByTimeAsync(600 + BALANCE.sceneLoading.fadeInMs);
        await arrived;
        await flow;
        expect(firstStep).toHaveBeenCalledOnce();
        expect(loading.curtain()).toBeNull();
    });

    it('a square whose curtain never lifts on its own still runs its entry at the time limit', async () => {
        loading.begin(Scenes.HubWorld);
        loading.markCreated(Scenes.HubWorld);
        const { run, firstStep } = square();
        const flow = run();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs + BALANCE.sceneLoading.fadeInMs);
        await flow;
        expect(firstStep).toHaveBeenCalledOnce();
        expect(loading.curtain()).toBeNull();
    });

    it('with no curtain down (a reset standing in the square), the flow starts in the same tick', () => {
        const { run, firstStep } = square();
        void run();
        expect(firstStep).toHaveBeenCalledOnce();
    });

    it('a curtain over another scene does not hold the square', () => {
        loading.begin(Scenes.Dungeon);
        const { run, firstStep } = square();
        void run();
        expect(firstStep).toHaveBeenCalledOnce();
    });
});
