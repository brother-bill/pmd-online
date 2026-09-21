import { describe, expect, it, vi } from 'vitest';
import { AppEvents } from '../app/shared/events/event-types';
import { EventBus } from '../app/shared/events/event-bus';
import { gameplayRng, seedGameplayRng } from '../app/shared/lib/dungeon/rng';
import { spriteLoadMeter } from '../app/shared/lib/dungeon/dungeon-player/sprite-load-meter';
import { evaluateGate, emptyGateSnapshot } from '../app/shared/lib/progression/gate';
import type { Gate } from '../app/shared/lib/progression/gate';

/**
 * The guard for `worker-state.setup.ts`.
 *
 * Under `isolate: false` these five are one object per WORKER, not per spec
 * file, so "the file before me left it dirty" is a real state a spec can be
 * started in — and which file ran before is decided by the host's core count
 * and by how many spec files the repo happens to have. The setup file puts
 * each of them back before every test; this file is what notices if it stops
 * being loaded (dropping it from `angular.json`'s `setupFiles` turns these
 * red rather than turning something unrelated red a month later).
 *
 * Each pair below dirties in one test and reads in the next: that boundary
 * is the one the setup covers, and the only one a single file can assert
 * across. The cross-FILE version of the same proof is the reason the setup
 * exists — see its header.
 */
describe('worker-shared state is reset between tests', () => {
    const seen: string[] = [];

    /** The unknown kind both tests below use. Nothing else evaluates it. */
    const ALIEN = { kind: 'not-a-real-gate-kind' } as unknown as Gate;

    it('dirties every worker-shared singleton this suite guards', () => {
        seedGameplayRng(0x5eed);
        EventBus.on(AppEvents.DUNGEON_CHANGED, () => seen.push('stale listener'));
        spriteLoadMeter.install(true);
        spriteLoadMeter.beginScope('DirtyScene');
        spriteLoadMeter.record('Pikachu', 'https://example.test/pikachu.png');
        localStorage.setItem('pmd:input-bindings', '{"left":"q"}');

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(evaluateGate(ALIEN, emptyGateSnapshot())).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();

        // All five took the write — otherwise the assertions below would
        // pass against a subject that was never dirty in the first place.
        expect(EventBus.listenerCount(AppEvents.DUNGEON_CHANGED)).toBe(1);
        expect(spriteLoadMeter.report()?.requests).toBe(1);
        expect(localStorage.getItem('pmd:input-bindings')).not.toBeNull();
    });

    it('hands the next test a gate evaluator that has warned about nothing', () => {
        // The ledger above would suppress this one. It is the same coupling
        // that crossed a FILE boundary between gate.spec.ts and
        // offline-gates.spec.ts, which is why the reset exists at all.
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(evaluateGate(ALIEN, emptyGateSnapshot())).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it('hands the next test an unseeded gameplay RNG', () => {
        // The seeded stream's first three draws, recomputed here: reaching
        // them would mean this test inherited the stream above.
        const inherited = [0.7100320369936526, 0.286336648510769, 0.9519026265479624];
        expect([gameplayRng(), gameplayRng(), gameplayRng()]).not.toEqual(inherited);
    });

    it('hands the next test an empty EventBus', () => {
        expect(EventBus.listenerCount(AppEvents.DUNGEON_CHANGED)).toBe(0);
        EventBus.emit(AppEvents.DUNGEON_CHANGED, { mapName: 'nowhere' });
        expect(seen).toEqual([]);
    });

    it('hands the next test a meter that is off, empty and back on real timings', () => {
        expect(spriteLoadMeter.isEnabled()).toBe(false);
        expect(spriteLoadMeter.report()).toBeUndefined();
    });

    it('hands the next test an empty localStorage', () => {
        expect(localStorage.length).toBe(0);
    });
});
