import { describe, expect, it, vi } from 'vitest';
import { Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Scenes } from '../../shared/enums/scenes';
import { BALANCE } from '../../shared/config/balance.config';
import { warmDungeonAtIdle } from './dungeon-warmup';
import { whenIdle } from './when-idle';
import type { IdleHost } from './when-idle';

/** An idle host whose callbacks a test runs by hand. */
function idleHost() {
    const idle: { run: () => void; timeout?: number }[] = [];
    const cancelled: number[] = [];
    const host: IdleHost = {
        requestIdleCallback: (run, options) => idle.push({ run, timeout: options?.timeout }) - 1,
        cancelIdleCallback: handle => void cancelled.push(handle),
        setTimeout: () => { throw new Error('no timer where idle callbacks exist'); },
        clearTimeout: () => undefined,
    };
    return { host, idle, cancelled };
}

function setup() {
    const key = signal<string | undefined>(undefined);
    const catalog = { prefetch: vi.fn(async () => undefined) };
    const { host, idle, cancelled } = idleHost();
    const cancel = warmDungeonAtIdle(() => key(), catalog, TestBed.inject(Injector), host);
    return { key, catalog, idle, cancelled, cancel };
}

describe('warmDungeonAtIdle', () => {
    it('waits until the player is past the front door, then warms the dungeon once, at idle', () => {
        const s = setup();
        TestBed.tick();
        s.key.set(Scenes.Title);
        TestBed.tick();
        s.key.set(Scenes.MainMenu);
        TestBed.tick();
        expect(s.idle).toEqual([]);
        // A new player's first scene past it is the quiz, then the beach,
        // then the tutorial: neither is a world scene, and both must warm.
        s.key.set(Scenes.PersonalityQuiz);
        TestBed.tick();
        expect(s.idle).toHaveLength(1);
        expect(s.idle[0].timeout).toBe(BALANCE.sceneLoading.prefetchIdleTimeoutMs);
        expect(s.catalog.prefetch).not.toHaveBeenCalled();
        s.idle[0].run();
        expect(s.catalog.prefetch).toHaveBeenCalledExactlyOnceWith(Scenes.Dungeon);
        // Later scenes ask for nothing more.
        s.key.set(Scenes.BeachIntro);
        TestBed.tick();
        s.key.set(Scenes.HubWorld);
        TestBed.tick();
        s.key.set(Scenes.Plot);
        TestBed.tick();
        expect(s.idle).toHaveLength(1);
    });

    it('a game host torn down before idle never warms', () => {
        const s = setup();
        s.key.set(Scenes.HubWorld);
        TestBed.tick();
        s.cancel();
        expect(s.cancelled).toEqual([0]);
        s.key.set(Scenes.Plot);
        TestBed.tick();
        expect(s.idle).toHaveLength(1);
    });
});

describe('whenIdle', () => {
    it('falls back to a timer where the browser has no requestIdleCallback (Safari)', () => {
        vi.useFakeTimers();
        try {
            const task = vi.fn();
            const host: IdleHost = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
            whenIdle(task, 4_000, host);
            vi.advanceTimersByTime(3_999);
            expect(task).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(task).toHaveBeenCalledOnce();

            const late = vi.fn();
            whenIdle(late, 4_000, host)();
            vi.advanceTimersByTime(4_000);
            expect(late).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});
