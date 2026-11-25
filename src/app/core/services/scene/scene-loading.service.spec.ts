import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { SceneLoadingService } from './scene-loading.service';
import { CONNECTION_HEALTH, browserConnectionHealth, fromMeasured, worseHealth, type ConnectionHealth } from './connection-health';
import { BALANCE } from '../../../shared/config/balance.config';

const LIMITS = BALANCE.sceneLoading;
const TITLE = { place: { key: 'story.loading.place.north' } };

describe('SceneLoadingService — the curtain over a scene handoff (doc 66)', () => {
    let loading: SceneLoadingService;
    let health: WritableSignal<ConnectionHealth>;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        health = signal<ConnectionHealth>('good');
        TestBed.configureTestingModule({ providers: [{ provide: CONNECTION_HEALTH, useValue: health }] });
        loading = TestBed.inject(SceneLoadingService);
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('is a plain cut to black and back under half a second: no status line', async () => {
        loading.begin('DistrictNorthScene', { title: TITLE });
        expect(loading.curtain()).toMatchObject({ target: 'DistrictNorthScene', title: TITLE, revealing: false });
        await vi.advanceTimersByTimeAsync(LIMITS.indicatorAfterMs - 1);
        expect(loading.status()).toBeNull();

        const arrived = loading.arrive('DistrictNorthScene');
        expect(loading.curtain()?.revealing).toBe(true);
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(await arrived).toBe(true);
        expect(loading.curtain()).toBeNull();
        expect(loading.log.at(-1)).toMatchObject({ target: 'DistrictNorthScene', outcome: 'arrived' });
    });

    it('says it is loading past half a second, then that the connection is slow', async () => {
        loading.begin('PlotScene', { title: TITLE });
        await vi.advanceTimersByTimeAsync(LIMITS.indicatorAfterMs);
        expect(loading.status()).toBe('loading');
        await vi.advanceTimersByTimeAsync(LIMITS.slowAfterMs - LIMITS.indicatorAfterMs);
        expect(loading.status()).toBe('slow');
    });

    it('takes the connection-health signal: slow says so at the indicator, offline at once', async () => {
        health.set('offline');
        loading.begin('PlotScene');
        expect(loading.status()).toBe('offline');
        health.set('slow');
        expect(loading.status()).toBeNull();
        await vi.advanceTimersByTimeAsync(LIMITS.indicatorAfterMs);
        expect(loading.status()).toBe('slow');
    });

    it('a build that throws offers Try again, which starts the scene again, and Main menu', async () => {
        const retry = vi.fn();
        const exit = vi.fn();
        loading.begin('ZoneScene', { title: TITLE, retry, exit });
        loading.fail('ZoneScene');
        expect(loading.status()).toBe('stalled');
        expect(loading.curtain()).toMatchObject({ stalled: true, canRetry: true, canExit: true });
        expect(loading.log.at(-1)?.outcome).toBe('stalled');

        loading.retry();
        expect(retry).toHaveBeenCalledOnce();
        // A fresh clock under the same title: the status line waits again.
        expect(loading.curtain()).toMatchObject({ target: 'ZoneScene', title: TITLE, stalled: false });
        expect(loading.status()).toBeNull();
        loading.fail('ZoneScene');

        loading.exit();
        expect(exit).toHaveBeenCalledOnce();
        expect(loading.curtain()).toBeNull();
    });

    it('the time limit ALWAYS brings the curtain up: a live scene keeps the screen (#1172 revert)', async () => {
        // The Colosseum resumed a bout inside its create and never settled it.
        loading.begin('ColosseumScene', { title: TITLE, holdMs: 900 });
        loading.markCreated('ColosseumScene');
        await vi.advanceTimersByTimeAsync(LIMITS.timeLimitMs);
        expect(loading.curtain()?.revealing).toBe(true);
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(loading.curtain()).toBeNull();
        expect(loading.log.at(-1)?.outcome).toBe('arrived');
    });

    it('the time limit takes away the curtain of a handoff that never landed', async () => {
        loading.begin('ClubScene', { retry: vi.fn() });
        await vi.advanceTimersByTimeAsync(LIMITS.timeLimitMs);
        expect(loading.curtain()).toBeNull();
        expect(loading.log.at(-1)?.outcome).toBe('cleared');
    });

    it('a scene that left before arriving takes only its own visit\'s curtain', () => {
        const first = loading.begin('PlotScene');
        loading.abandonVisit(first);
        expect(loading.curtain()).toBeNull();
        const second = loading.begin('PlotScene');
        loading.abandonVisit(first);
        expect(loading.curtain()?.visit).toBe(second);
    });

    it('a failed scene that does finish still lifts the curtain itself', async () => {
        loading.begin('ZoneScene', { retry: vi.fn() });
        loading.fail('ZoneScene');
        const arrived = loading.arrive('ZoneScene');
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(await arrived).toBe(true);
        expect(loading.curtain()).toBeNull();
    });

    it('a scene that failed to build offers Retry at once', () => {
        loading.begin('ClubScene', { retry: vi.fn() });
        loading.fail('ClubScene');
        expect(loading.status()).toBe('stalled');
    });

    it('ignores an arrival, a failure or a progress report for a scene the curtain is not down for', async () => {
        loading.begin('HubWorldScene');
        loading.fail('PlotScene');
        loading.reportFiles('PlotScene', { queued: 4 });
        expect(await loading.arrive('PlotScene')).toBe(false);
        expect(loading.curtain()).toMatchObject({ target: 'HubWorldScene', stalled: false, progress: null });
    });

    it('a later handoff takes the curtain from one still lifting', async () => {
        loading.begin('HubWorldScene');
        const first = loading.arrive('HubWorldScene');
        loading.begin('PlotScene', { title: TITLE });
        expect(await first).toBe(false);
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(loading.curtain()).toMatchObject({ target: 'PlotScene', revealing: false });
    });

    it('a second begin for the scene already loading keeps its clock and takes the new title', async () => {
        loading.begin('DungeonScene');
        await vi.advanceTimersByTimeAsync(LIMITS.indicatorAfterMs);
        const visit = loading.curtain()?.visit;
        loading.begin('DungeonScene', { title: TITLE, holdMs: 900 });
        expect(loading.curtain()).toMatchObject({ visit, title: TITLE, indicator: true });
    });

    it('a begin with retry: null takes back the Retry a curtain already held for the target', async () => {
        const retry = vi.fn();
        loading.begin('DungeonScene', { retry });
        expect(loading.curtain()?.canRetry).toBe(true);
        // A later begin with no retry leaves it…
        loading.begin('DungeonScene', { title: TITLE });
        expect(loading.curtain()?.canRetry).toBe(true);
        // …and null withdraws it, so a stall offers only the way out.
        loading.begin('DungeonScene', { retry: null });
        expect(loading.curtain()?.canRetry).toBe(false);
        loading.fail('DungeonScene');
        loading.retry();
        expect(retry).not.toHaveBeenCalled();
        // A fresh curtain with null is simply one without Retry.
        loading.clear();
        loading.begin('PlotScene', { retry: null });
        expect(loading.curtain()?.canRetry).toBe(false);
    });

    it('counts files across every loader batch of the visit', () => {
        loading.begin('PlotScene');
        loading.reportFiles('PlotScene', { queued: 2 });
        loading.reportFiles('PlotScene', { loaded: 1 });
        expect(loading.curtain()?.progress).toBe(0.5);
        loading.reportFiles('PlotScene', { queued: 2 });
        loading.reportFiles('PlotScene', { loaded: 2 });
        expect(loading.curtain()?.progress).toBe(0.75);
    });

    it('holds a title for its reading time, counting the load toward it', async () => {
        loading.begin('DungeonScene', { title: TITLE, holdMs: 900 });
        await vi.advanceTimersByTimeAsync(400);
        const show = vi.fn();
        const arrived = loading.arrive('DungeonScene', show);
        await vi.advanceTimersByTimeAsync(499);
        expect(show).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(show).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(await arrived).toBe(true);
    });

    it('a door fades the curtain on, and covered() waits for that fade', async () => {
        loading.begin('RestaurantScene', { title: TITLE, cover: true });
        expect(loading.curtain()?.coverMs).toBe(LIMITS.coverMs);
        const covered = vi.fn();
        void loading.covered().then(covered);
        await vi.advanceTimersByTimeAsync(LIMITS.coverMs - 1);
        expect(covered).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(covered).toHaveBeenCalledOnce();
    });

    it('whenCoverPainted() waits past the clock for the curtain to report black, within its grace', async () => {
        const visit = loading.begin('HomeRoomScene', { cover: true });
        const painted = vi.fn();
        void loading.whenCoverPainted(300).then(painted);
        await vi.advanceTimersByTimeAsync(LIMITS.coverMs + 50);
        expect(painted).not.toHaveBeenCalled();
        loading.coverPainted(visit);
        await vi.advanceTimersByTimeAsync(0);
        expect(painted).toHaveBeenCalledOnce();

        const late = vi.fn();
        loading.clear();
        loading.begin('PlotScene', { cover: true });
        void loading.whenCoverPainted(300).then(late);
        await vi.advanceTimersByTimeAsync(LIMITS.coverMs + 300);
        expect(late).toHaveBeenCalledOnce();
    });

    it('a road (no cover) is black at once, and covered() does not wait', async () => {
        loading.begin('PlotScene');
        expect(loading.curtain()?.coverMs).toBe(0);
        const covered = vi.fn();
        void loading.covered().then(covered);
        await vi.advanceTimersByTimeAsync(0);
        expect(covered).toHaveBeenCalledOnce();
    });

    it('covered() never strands a handoff: a curtain taken away releases it', async () => {
        loading.begin('RestaurantScene', { cover: true });
        const covered = vi.fn();
        void loading.covered().then(covered);
        loading.clear();
        await vi.advanceTimersByTimeAsync(0);
        expect(covered).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('an arrival under a held reveal keeps the curtain down until the 3D view reports its first frame', async () => {
        loading.begin('HomeRoomScene', { cover: true });
        let drawn!: () => void;
        loading.holdReveal('HomeRoomScene', new Promise<void>(resolve => { drawn = resolve; }), 10_000);
        const arrived = loading.arrive('HomeRoomScene');
        await vi.advanceTimersByTimeAsync(2_000);
        expect(loading.curtain()).toMatchObject({ target: 'HomeRoomScene', revealing: false });
        drawn();
        await vi.advanceTimersByTimeAsync(0);
        expect(loading.curtain()?.revealing).toBe(true);
        await vi.advanceTimersByTimeAsync(LIMITS.fadeInMs);
        expect(await arrived).toBe(true);
    });

    it('clear leaves no timer running', () => {
        loading.begin('PlotScene', { retry: vi.fn() });
        loading.clear();
        expect(loading.curtain()).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('browserConnectionHealth — the default health signal', () => {
    it('reads offline from navigator.onLine and slow from a 2g effective type', () => {
        const win = new EventTarget() as EventTarget & { navigator: { onLine: boolean; connection?: EventTarget & { effectiveType: string } } };
        const connection = Object.assign(new EventTarget(), { effectiveType: '4g' });
        win.navigator = { onLine: true, connection };
        const health = browserConnectionHealth(win as unknown as Window);
        expect(health()).toBe('good');
        connection.effectiveType = '2g';
        connection.dispatchEvent(new Event('change'));
        expect(health()).toBe('slow');
        win.navigator.onLine = false;
        win.dispatchEvent(new Event('offline'));
        expect(health()).toBe('offline');
    });
});

describe('the curtain reads the connection-health service', () => {
    it('maps the measured state, and the worse of measured and browser wins', () => {
        expect(fromMeasured('ok')).toBe('good');
        expect(fromMeasured('slow')).toBe('slow');
        expect(fromMeasured('unreachable')).toBe('offline');
        expect(worseHealth('good', 'slow')).toBe('slow');
        expect(worseHealth('offline', 'slow')).toBe('offline');
        expect(worseHealth('good', 'good')).toBe('good');
    });

    it('by default follows ngx-ui ConnectionHealthService', () => {
        const measured = signal<'ok' | 'slow' | 'unreachable'>('ok');
        TestBed.configureTestingModule({
            providers: [{ provide: ConnectionHealthService, useValue: { state: measured } }],
        });
        const health = TestBed.inject(CONNECTION_HEALTH);
        expect(health()).toBe('good');
        measured.set('slow');
        expect(health()).toBe('slow');
        measured.set('unreachable');
        expect(health()).toBe('offline');
    });
});
