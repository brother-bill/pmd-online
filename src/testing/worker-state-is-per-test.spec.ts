import { describe, expect, it, vi } from 'vitest';
import { AppEvents } from '../app/shared/events/event-types';
import { EventBus } from '../app/shared/events/event-bus';
import { gameplayRng, seedGameplayRng } from '../app/features/dungeon/lib/rng';
import { spriteLoadMeter } from '../app/features/dungeon/lib/dungeon-player/sprite-load-meter';
import { setVirtualButton, setVirtualPadEnabled, virtualGamepad } from '../app/shared/lib/input/virtual-pad';
import { prefersReducedMotion, setReducedMotionOverride, systemPrefersReducedMotion } from '../app/shared/lib/motion/reduced-motion';
import { evaluateGate, emptyGateSnapshot } from '../app/features/story/lib/progression/gate';
import type { Gate } from '../app/features/story/lib/progression/gate';
import { defineCampaign } from '../app/features/story/lib/campaign';
import {
    registerStoryCampaign,
    storyCampaigns,
    unregisterStoryCampaign,
} from '../app/features/story/lib/campaign-registry';
import { BUILT_IN_STORY_CAMPAIGNS } from '../app/features/story/lib/campaigns';
import {
    testApiChunkLoadsInFlight,
    trackTestApiChunkLoad,
} from '../app/features/dev-tools/services/test-api-chunk-loads';

/**
 * The guard for `worker-state.setup.ts`.
 *
 * Under `isolate: false` these are one object per WORKER, not per spec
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
        // Also reads the choice left by reduced-motion.spec.ts in the two-file probe.
        expect(prefersReducedMotion()).toBe(systemPrefersReducedMotion());
        seedGameplayRng(0x5eed);
        setReducedMotionOverride(!systemPrefersReducedMotion());
        expect(prefersReducedMotion()).toBe(!systemPrefersReducedMotion());
        EventBus.on(AppEvents.DUNGEON_CHANGED, () => seen.push('stale listener'));
        spriteLoadMeter.install(true);
        spriteLoadMeter.beginScope('DirtyScene');
        spriteLoadMeter.record('Pikachu', 'https://example.test/pikachu.png');
        localStorage.setItem('pmd:input-bindings', '{"left":"q"}');
        window.history.replaceState(null, '', '/wiki?title=0&debug#part');
        setVirtualPadEnabled(true);
        setVirtualButton(0, true);
        unregisterStoryCampaign('square');
        registerStoryCampaign(
            defineCampaign({
                id: 'stale-dlc',
                order: 100,
                nameKey: 'story.campaign.act1.name',
                beats: [{ id: 'stale-dlc.arrival', home: { kind: 'hub' } }],
            }),
        );
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(evaluateGate(ALIEN, emptyGateSnapshot())).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();

        // Every one took the write — otherwise the assertions below would
        // pass against a subject that was never dirty in the first place.
        expect(EventBus.listenerCount(AppEvents.DUNGEON_CHANGED)).toBe(1);
        expect(spriteLoadMeter.report()?.requests).toBe(1);
        expect(localStorage.getItem('pmd:input-bindings')).not.toBeNull();
        expect(window.location.search).toBe('?title=0&debug');
        expect(virtualGamepad()?.buttons[0].pressed).toBe(true);
        expect(storyCampaigns().map(c => c.id)).toEqual(['act1', 'act2', 'act2-epilogue', 'act3', 'act3-epilogue', 'act4', 'act4-epilogue', 'stale-dlc']);
        expect(vi.isMockFunction(console.error)).toBe(true);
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

    it('hands the next test the OS motion preference', () => {
        expect(prefersReducedMotion()).toBe(systemPrefersReducedMotion());
    });

    it('hands the next test an empty localStorage', () => {
        expect(localStorage.length).toBe(0);
    });

    it('hands the next test a bare page URL', () => {
        expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/');
    });

    it('hands the next test a disconnected touch pad', () => {
        expect(virtualGamepad()).toBeNull();
    });

    it('hands the next test exactly the shipped story campaigns', () => {
        expect(storyCampaigns()).toEqual([...BUILT_IN_STORY_CAMPAIGNS]);
    });

    it('hands the next test the real console.error, not a spy', () => {
        expect(vi.isMockFunction(console.error)).toBe(false);
    });
});

/**
 * The setup's other half: a test API chunk load a test starts ends inside
 * that test, so no module fetch of it is still pending when vitest ends the
 * file (`test-api-chunk-loads.ts`, run 43561426986). Started in one test and
 * never awaited there, as `AppComponent`'s constructor starts the real one.
 */
describe('a test API chunk load a test starts ends inside that test', () => {
    let landed = false;

    it('starts a load and does not wait for it', () => {
        void trackTestApiChunkLoad(new Promise(resolve => setTimeout(resolve, 20))).then(() => (landed = true));
        expect(testApiChunkLoadsInFlight()).toBe(1);
        expect(landed).toBe(false);
    });

    it('finds it landed before the next test starts', () => {
        expect(testApiChunkLoadsInFlight()).toBe(0);
        expect(landed).toBe(true);
    });
});
