import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SceneLoadingService, STOPPED_LOOP_CARD } from '../../core/services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../../core/services/scene/connection-health';
import { BALANCE } from '../../shared/config/balance.config';
import { raiseStoppedLoopCard } from './stopped-loop-card';

/** The frozen picture with nothing to press (PMD-ONLINE-CP): a loop that stops over a scene already up. */
describe('raiseStoppedLoopCard', () => {
    let loading: SceneLoadingService;
    let covered: WritableSignal<boolean>;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.configureTestingModule({ providers: [{ provide: CONNECTION_HEALTH, useValue: signal('good') }] });
        loading = TestBed.inject(SceneLoadingService);
        covered = signal(false);
        TestBed.runInInjectionContext(() => raiseStoppedLoopCard(loading, covered));
        TestBed.tick();
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const stopLoop = () => {
        loading.loopStopped();
        TestBed.tick();
    };
    const STOPPED = { target: STOPPED_LOOP_CARD, stalled: true, canReload: true };

    it('puts the stopped card up over a scene that was already on screen', () => {
        expect(loading.curtain()).toBeNull();
        stopLoop();
        expect(loading.curtain()).toMatchObject(STOPPED);
        expect(loading.status()).toBe('stopped');
    });

    it('leaves a card already down to say it itself', () => {
        loading.begin('DungeonScene');
        stopLoop();
        expect(loading.curtain()).toMatchObject({ target: 'DungeonScene', canReload: true });
    });

    it('comes up once a card that was lifting has gone', async () => {
        loading.begin('HubWorldScene');
        const arrived = loading.arrive('HubWorldScene');
        stopLoop();
        expect(loading.curtain()).toMatchObject({ target: 'HubWorldScene', revealing: true });
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.fadeInMs);
        await arrived;
        TestBed.tick();
        expect(loading.curtain()).toMatchObject(STOPPED);
    });

    it('waits for an open dialog, then comes up', () => {
        covered.set(true);
        stopLoop();
        expect(loading.curtain()).toBeNull();
        covered.set(false);
        TestBed.tick();
        expect(loading.curtain()).toMatchObject(STOPPED);
    });

    it('goes when the loop steps again, and not before', async () => {
        stopLoop();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
        expect(loading.curtain()).toMatchObject(STOPPED);
        loading.loopResumed();
        TestBed.tick();
        expect(loading.curtain()).toBeNull();
    });
});
