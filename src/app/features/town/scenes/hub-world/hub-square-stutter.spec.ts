import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene, type SquareStutterOutcome } from './hub-world.scene';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import type { SquareStutterPlan } from '../../../story/lib/square-stutter';

/**
 * The square's repeat stutter on the scene (doc 70 §3 A3-0a, §14 item 3):
 * armed at most once a square visit, cancelled on leaving, skipped (never
 * queued) when a scene, a dialog or captured UI is up as it falls due, and
 * never played once A3-2a has written `act3.offer`. The window and the roll
 * are `square-stutter.spec.ts`'s, the look `square-stutter-look.spec.ts`'s.
 *
 * Private methods are driven through `HubWorldScene.prototype[...].call`,
 * as `hub-festival-push.spec.ts` does: a real HubWorldScene needs a Phaser
 * game.
 */

interface Options {
    plan?: SquareStutterPlan | null;
    /** What the story says when the stutter falls due (A3-2a may have played since). */
    stillActive?: boolean;
    reducedMotion?: boolean;
}

function makeScene(options: Options = {}) {
    let now = 0;
    const pending: { at: number; fn: () => void; removed: boolean }[] = [];
    const tints: { destroyed: boolean }[] = [];
    const director = {
        squareStutterForVisit: vi.fn(async (_random?: () => number) => (options.plan === undefined ? { delayMs: 10_000 } : options.plan)),
        squareStutterActive: vi.fn(async () => options.stillActive ?? true),
    };
    const shake = vi.fn();
    const crashReports = fakeCrashReports();
    const state = {
        hubVisitId: 1,
        dialogBusy: false,
        cutsceneActive: false,
        departing: false,
        uiCaptured: false,
        menuOpen: false,
        dialogOpen: false,
    };
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        scene: { isActive: () => true },
        storyDirector: director,
        crashReports,
        effectiveReducedMotion: () => options.reducedMotion ?? false,
        cameras: {
            main: {
                width: 1920,
                height: 1080,
                zoom: 3,
                shake,
                shakeEffect: { isRunning: false, progress: 0, _offsetX: 0, _offsetY: 0 },
                scene: { events: { on: vi.fn(), once: vi.fn(), off: vi.fn() } },
                on: vi.fn(),
                once: vi.fn(),
                off: vi.fn(),
            },
        },
        add: {
            rectangle: () => {
                const tint = { destroyed: false };
                tints.push(tint);
                const obj: Record<string, unknown> = {
                    setScrollFactor: () => obj,
                    setDepth: () => obj,
                    setAlpha: () => obj,
                    destroy: () => void (tint.destroyed = true),
                };
                return obj;
            },
        },
        tweens: { killTweensOf: vi.fn() },
        time: {
            delayedCall: vi.fn((ms: number, fn: () => void) => {
                const event = { at: now + ms, fn, removed: false };
                pending.push(event);
                return { remove: () => void (event.removed = true) };
            }),
        },
        isUiCaptured: () => state.uiCaptured,
        hubMenu: { open: () => state.menuOpen },
        dialogService: { hasOpenDialogs: () => state.dialogOpen },
    }) as HubWorldScene;
    // The blockers and the visit id read live from `state`.
    for (const key of ['hubVisitId', 'dialogBusy', 'cutsceneActive', 'departing'] as const) {
        Object.defineProperty(scene, key, { get: () => state[key], set: (value: never) => (state[key] = value), configurable: true });
    }
    const call = <T>(name: string, ...args: unknown[]): T =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => T>)[name].call(scene, ...args);
    const advance = async (ms: number) => {
        const until = now + ms;
        for (;;) {
            const due = pending.filter(e => !e.removed && e.at <= until).sort((a, b) => a.at - b.at)[0];
            if (!due) break;
            due.removed = true;
            now = due.at;
            due.fn();
            // Let the fire's story read settle before the next event.
            for (let i = 0; i < 5; i++) await Promise.resolve();
        }
        now = until;
        for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    const outcome = (): SquareStutterOutcome | undefined => scene.squareStutterReport()?.outcome;
    const liveTints = () => tints.filter(t => !t.destroyed).length;
    return { scene, state, director, call, advance, outcome, liveTints, tints, shake, pending, crashReports };
}

describe('the square\'s repeat stutter on the hub (doc 70 §3 A3-0a, §14 item 3)', () => {
    it('arms once a visit, rolled from a presentation stream, and plays when it falls due', async () => {
        const hub = makeScene();
        await hub.call('armSquareStutter');
        await hub.call('armSquareStutter');
        expect(hub.director.squareStutterForVisit).toHaveBeenCalledTimes(1);
        expect(hub.director.squareStutterForVisit).toHaveBeenCalledWith(Math.random);
        expect(hub.pending).toHaveLength(1);
        expect(hub.outcome()).toBe('armed');

        await hub.advance(10_000);
        expect(hub.outcome()).toBe('playing');
        expect(hub.liveTints()).toBeGreaterThan(0);
        expect(hub.shake).toHaveBeenCalledTimes(1);
        await hub.advance(5_000);
        expect(hub.outcome()).toBe('played');
        expect(hub.liveTints()).toBe(0);
        // Nothing else is armed for the rest of the visit.
        await hub.advance(120_000);
        expect(hub.tints.length).toBeGreaterThan(0);
        expect(hub.pending.filter(e => !e.removed)).toHaveLength(0);
        expect(hub.crashReports.reported).toEqual([]);
    });

    it('a new visit rolls again', async () => {
        const hub = makeScene({ plan: null });
        await hub.call('armSquareStutter');
        expect(hub.outcome()).toBe('none');
        hub.state.hubVisitId = 2;
        await hub.call('armSquareStutter');
        expect(hub.director.squareStutterForVisit).toHaveBeenCalledTimes(2);
        expect(hub.scene.squareStutterReport()).toEqual({ visit: 2, outcome: 'none' });
    });

    it('arms nothing outside the window (the roll says none)', async () => {
        const hub = makeScene({ plan: null });
        await hub.call('armSquareStutter');
        expect(hub.pending).toHaveLength(0);
        await hub.advance(120_000);
        expect(hub.tints).toHaveLength(0);
    });

    it.each([
        ['a cutscene', 'cutsceneActive'],
        ['a story dialog', 'dialogBusy'],
        ['an open dialog', 'dialogOpen'],
        ['captured UI', 'uiCaptured'],
        ['the hub menu', 'menuOpen'],
    ] as const)('is skipped for the visit, not queued, when %s is up as it falls due', async (_label, blocker) => {
        const hub = makeScene();
        await hub.call('armSquareStutter');
        hub.state[blocker] = true;
        await hub.advance(10_000);
        expect(hub.outcome()).toBe('skipped');
        hub.state[blocker] = false;
        await hub.advance(120_000);
        expect(hub.tints).toHaveLength(0);
        expect(hub.director.squareStutterActive).not.toHaveBeenCalled();
    });

    it('never plays once A3-2a has written act3.offer since the roll', async () => {
        const hub = makeScene({ stillActive: false });
        await hub.call('armSquareStutter');
        await hub.advance(10_000);
        expect(hub.director.squareStutterActive).toHaveBeenCalledTimes(1);
        expect(hub.outcome()).toBe('over');
        expect(hub.tints).toHaveLength(0);
    });

    it('stops mid-flicker when a scene comes up', async () => {
        const hub = makeScene();
        await hub.call('armSquareStutter');
        await hub.advance(10_000);
        expect(hub.outcome()).toBe('playing');
        hub.state.cutsceneActive = true;
        await hub.advance(300);
        expect(hub.outcome()).toBe('interrupted');
        expect(hub.liveTints()).toBe(0);
    });

    it('is cancelled on leaving the square: the armed timer and a playing grade both go', async () => {
        const armed = makeScene();
        await armed.call('armSquareStutter');
        armed.call('cancelSquareStutter');
        expect(armed.outcome()).toBe('cancelled');
        await armed.advance(120_000);
        expect(armed.tints).toHaveLength(0);

        const playing = makeScene();
        await playing.call('armSquareStutter');
        await playing.advance(10_000);
        expect(playing.liveTints()).toBeGreaterThan(0);
        playing.call('cancelSquareStutter');
        await playing.advance(0);
        expect(playing.liveTints()).toBe(0);
        expect(playing.outcome()).toBe('cancelled');
    });

    it('a timer from a visit that has ended does nothing', async () => {
        const hub = makeScene();
        await hub.call('armSquareStutter');
        hub.state.hubVisitId = 2;
        await hub.advance(10_000);
        expect(hub.tints).toHaveLength(0);
        expect(hub.director.squareStutterActive).not.toHaveBeenCalled();
    });

    it('under reduced motion holds one dusk grade, with no rumble', async () => {
        const hub = makeScene({ reducedMotion: true });
        await hub.call('armSquareStutter');
        await hub.advance(10_000);
        expect(hub.outcome()).toBe('playing');
        expect(hub.shake).not.toHaveBeenCalled();
        await hub.advance(5_000);
        expect(hub.outcome()).toBe('played');
        expect(hub.crashReports.reported).toEqual([]);
    });
});
