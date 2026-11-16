import { describe, expect, it, vi, type Mocked } from 'vitest';
import { TestApiHooks, type TestApiHookSink } from './test-api-hooks.service';
import type { TurnEngine } from '../../../features/dungeon/lib/turn-system/turn-engine';

/**
 * `TestApiHooks` is what the dungeon scene reports to while the test API
 * itself may not be loaded yet, or ever (audit PMD-06). Before a sink is
 * attached it remembers the live state and drops the per-particle notes;
 * attaching replays the state, and later reports go straight through.
 */

function sink(): Mocked<TestApiHookSink> {
    return {
        registerTurnEngine: vi.fn<TestApiHookSink['registerTurnEngine']>(),
        registerBossArenaAmbienceReader: vi.fn<TestApiHookSink['registerBossArenaAmbienceReader']>(),
        noteParticleResolved: vi.fn<TestApiHookSink['noteParticleResolved']>(),
    };
}

describe('TestApiHooks', () => {
    it('replays the live engine and boss reader to a sink attached mid-floor', () => {
        const hooks = new TestApiHooks();
        const engine = {} as TurnEngine;
        const reader = () => null;
        hooks.registerTurnEngine(engine);
        hooks.registerBossArenaAmbienceReader(reader);

        const api = sink();
        hooks.attach(api);
        expect(api.registerTurnEngine).toHaveBeenCalledExactlyOnceWith(engine);
        expect(api.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(reader);
    });

    it('replays nothing once the floor has ended', () => {
        const hooks = new TestApiHooks();
        hooks.registerTurnEngine({} as TurnEngine);
        hooks.registerTurnEngine(undefined);
        hooks.registerBossArenaAmbienceReader(() => null);
        hooks.registerBossArenaAmbienceReader(undefined);

        const api = sink();
        hooks.attach(api);
        expect(api.registerTurnEngine).not.toHaveBeenCalled();
        expect(api.registerBossArenaAmbienceReader).not.toHaveBeenCalled();
    });

    it('drops particle notes until attached, then forwards every report', () => {
        const hooks = new TestApiHooks();
        hooks.noteParticleResolved('Ember', ['fire'], false);
        expect(hooks.attached).toBe(false);

        const api = sink();
        hooks.attach(api);
        expect(hooks.attached).toBe(true);
        expect(api.noteParticleResolved).not.toHaveBeenCalled();

        const engine = {} as TurnEngine;
        hooks.registerTurnEngine(engine);
        hooks.noteParticleResolved('Ember', ['fire'], true);
        hooks.registerBossArenaAmbienceReader(undefined);
        expect(api.registerTurnEngine).toHaveBeenCalledExactlyOnceWith(engine);
        expect(api.noteParticleResolved).toHaveBeenCalledExactlyOnceWith('Ember', ['fire'], true);
        expect(api.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
    });

    it('attaching the same sink twice replays once', () => {
        const hooks = new TestApiHooks();
        hooks.registerTurnEngine({} as TurnEngine);
        const api = sink();
        hooks.attach(api);
        hooks.attach(api);
        expect(api.registerTurnEngine).toHaveBeenCalledTimes(1);
    });
});
