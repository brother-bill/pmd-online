import { afterEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import type { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { CLUB_CAST } from '../config/rhythm.config';
import { castSettledWithin } from './club-stage';
import { ClubScene } from './club.scene';

/**
 * The Stadium is ready, and the loading curtain lifts, only once its cast
 * has arrived (doc 66 §4). `BaseScene.create` lifts the curtain when
 * `onCreate` settles (`scene-loading-paths.spec.ts` holds that half), so
 * what is pinned here is when the club's `onCreate` settles: after the real
 * `buildCast` has asked for and placed every sheet, at once when a sheet
 * 404s, and after `BALANCE.stadiumCastWaitMs` when one never answers.
 *
 * Driven on a prototype stand-in, as the other club specs drive the scene:
 * `buildVisit` (the room, the walker, the keys) is stubbed to the real
 * `buildCast` alone, whose `spawn` asks a stub loader for each sheet. A
 * loader that settles `undefined` is what `PokemonLoaderService` does with
 * a sheet that 404s.
 */

/** Every body the club asks a sheet for, in `buildCast`'s order. */
const CAST_SIZE = 3 + CLUB_CAST.crowd.length + CLUB_CAST.barflies.length;

type Load = Promise<PokemonSpriteManager | undefined>;

interface Harness {
    clubVisitId: number;
    onCreate(): Promise<void>;
    buildCast(): Promise<void>;
}

function stage(loadPokemon: () => Load) {
    const report = vi.fn();
    const loader = { loadPokemon: vi.fn(loadPokemon) };
    const scene = Object.assign(Object.create(ClubScene.prototype) as object, {
        clubVisitId: 0,
        scene: { isActive: () => true },
        pokemonLoader: loader,
        crashReports: { reportRejection: () => report },
        dancers: [],
        danceTimers: [],
    }) as unknown as Harness;
    const buildVisit = vi.fn(() => scene.buildCast());
    Object.assign(scene, { buildVisit });
    return { scene, loader, report, buildVisit };
}

/** Tracks a promise's outcome without awaiting it. */
function watch(promise: Promise<void>) {
    const state: { settled: boolean; error?: unknown } = { settled: false };
    promise.then(
        () => { state.settled = true; },
        error => { state.settled = true; state.error = error; },
    );
    return state;
}

/**
 * Lets the cast's promise chain run with the clock held. Not `vi.waitFor`:
 * under fake timers it advances the clock on every check, which is the very
 * bound these tests measure.
 */
async function drain(): Promise<void> {
    for (let i = 0; i < 100; i++) await Promise.resolve();
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('ClubScene — the curtain waits for the cast', () => {
    it('settles its create only after every cast sheet has been answered', async () => {
        const answers: ((manager: PokemonSpriteManager | undefined) => void)[] = [];
        const { scene, loader, buildVisit } = stage(() => new Promise(resolve => answers.push(resolve)));
        const ready = watch(scene.onCreate());
        expect(buildVisit).toHaveBeenCalledTimes(1);
        expect(scene.clubVisitId).toBe(1);

        // Answer the sheets one at a time (the cast loads them in turn); the
        // scene is not ready while any is still out.
        for (let i = 0; i < CAST_SIZE; i++) {
            await vi.waitFor(() => expect(answers).toHaveLength(i + 1));
            expect(ready.settled).toBe(false);
            answers[i]!(undefined);
        }
        await vi.waitFor(() => expect(ready.settled).toBe(true));
        expect(ready.error).toBeUndefined();
        expect(loader.loadPokemon).toHaveBeenCalledTimes(CAST_SIZE);
    });

    it('is ready at once when every sheet 404s, without waiting out the bound', async () => {
        vi.useFakeTimers();
        const { scene, loader } = stage(() => Promise.resolve(undefined));
        const ready = watch(scene.onCreate());
        await drain();
        expect(ready.settled).toBe(true);
        expect(ready.error).toBeUndefined();
        expect(loader.loadPokemon).toHaveBeenCalledTimes(CAST_SIZE);
        // No timer was needed to get here.
        expect(vi.getTimerCount()).toBe(0);
    });

    it('is still ready after the bound when a sheet 404s and the next never answers', async () => {
        vi.useFakeTimers();
        let calls = 0;
        const { scene, loader } = stage(() => (++calls === 1 ? Promise.resolve(undefined) : new Promise<never>(() => undefined)));
        const ready = watch(scene.onCreate());
        // The 404'd star is skipped and the DJ's sheet is asked for: the cast
        // moved on, and then hangs.
        await drain();
        expect(loader.loadPokemon).toHaveBeenCalledTimes(2);
        expect(ready.settled).toBe(false);
        await vi.advanceTimersByTimeAsync(BALANCE.stadiumCastWaitMs - 1);
        expect(ready.settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(ready.settled).toBe(true);
        expect(ready.error).toBeUndefined();
    });

    it('is ready, and reports it, when building the cast throws', async () => {
        const { scene, report } = stage(() => Promise.resolve(undefined));
        const fault = new Error('nameplate');
        vi.spyOn(scene, 'buildCast').mockRejectedValue(fault);
        await expect(scene.onCreate()).resolves.toBeUndefined();
        expect(report).toHaveBeenCalledWith(fault);
    });

    it('publishes no arrival for a visit left while its cast was loading', async () => {
        let answer!: (manager: PokemonSpriteManager | undefined) => void;
        const { scene, loader } = stage(() => new Promise(resolve => { answer = resolve; }));
        const ready = scene.onCreate();
        await vi.waitFor(() => expect(loader.loadPokemon).toHaveBeenCalledTimes(1));
        // `onShutdown` moves the visit on; the late sheet then ends the cast.
        ++scene.clubVisitId;
        answer(undefined);
        await expect(ready).rejects.toBeInstanceOf(SceneLoadCancelled);
    });
});

describe('castSettledWithin', () => {
    it('answers true when the cast settles, either way, inside the bound', async () => {
        vi.useFakeTimers();
        await expect(castSettledWithin(Promise.resolve(), 100)).resolves.toBe(true);
        await expect(castSettledWithin(Promise.reject(new Error('x')), 100)).resolves.toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('answers false when the bound runs out first', async () => {
        vi.useFakeTimers();
        const result = castSettledWithin(new Promise(() => undefined), 100);
        await vi.advanceTimersByTimeAsync(100);
        await expect(result).resolves.toBe(false);
    });
});
