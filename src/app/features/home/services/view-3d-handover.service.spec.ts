import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneLoadingService, type LoadingCurtain } from '../../../core/services/scene/scene-loading.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { HOME_3D_WALK } from '../config/home-3d-walk.config';
import type { View3dFailure } from './view-3d-fallback';
import {
    VIEW_3D_HANDOVER_FRAMES,
    View3dHandoverService,
    reportNextFrame,
    type View3dHandoverHost,
} from './view-3d-handover.service';

/**
 * The Decorate swap's hold in 3D (owner playtest 2026-11-29: "its still
 * jarringly switching between 2d/3d view when entering/leaving decorate
 * mode"). What it must never do is let Phaser's 2D canvas show between the
 * outgoing 3D view and the incoming one, so every case reads the game
 * canvas's own visibility, the same thing `__pmdTestApi.view3dLayers`
 * reports in the browser.
 */

interface FakeGame {
    loop: { callback: (time: number, delta: number) => void };
    headlessStep: ReturnType<typeof vi.fn>;
    canvas: { style: { visibility: string } };
    events: { on: ReturnType<typeof vi.fn>; off: ReturnType<typeof vi.fn>; emit(renderer: unknown): void };
}

function fakeGame(): FakeGame {
    const listeners = new Set<(renderer: unknown) => void>();
    return {
        loop: { callback: vi.fn() },
        headlessStep: vi.fn(),
        canvas: { style: { visibility: '' } },
        events: {
            on: vi.fn((_event: string, fn: (renderer: unknown) => void) => listeners.add(fn)),
            off: vi.fn((_event: string, fn: (renderer: unknown) => void) => listeners.delete(fn)),
            emit: renderer => { for (const fn of [...listeners]) fn(renderer); },
        },
    };
}

/** A host whose first frame the test hands over itself. */
function host(open = true): View3dHandoverHost & { draw(): void; fail: ReturnType<typeof vi.fn<(reason: View3dFailure) => void>> } {
    let drawn!: () => void;
    const whenDrawn = new Promise<void>(resolve => { drawn = resolve; });
    return { isOpen: () => open, whenDrawn: () => whenDrawn, draw: () => drawn(), fail: vi.fn<(reason: View3dFailure) => void>() };
}

/**
 * A mounted 3D view's canvas as `registerView` reads it: laid out at `rect`
 * (jsdom lays nothing out), and readable through a 2D copy unless
 * `readable` is false (jsdom has no 2D context of its own). `redraw` logs
 * the draw the copy must follow in the same task.
 */
function viewCanvas(rect: { left: number; top: number; width: number; height: number } | null, readable = true): {
    canvas: HTMLCanvasElement; redraw: ReturnType<typeof vi.fn<() => void>>; drawImage: ReturnType<typeof vi.fn>;
} {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const box = rect ?? { left: 0, top: 0, width: 0, height: 0 };
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => box } as DOMRect);
    const drawImage = vi.fn();
    const redraw = vi.fn<() => void>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        (() => (readable ? { drawImage } : null)) as unknown as HTMLCanvasElement['getContext'],
    );
    return { canvas, redraw, drawImage };
}

describe('View3dHandoverService', () => {
    let game: FakeGame;
    let curtain: ReturnType<typeof signal<LoadingCurtain | null>>;
    let coverPainted: () => void;
    let whenCoverPainted: ReturnType<typeof vi.fn>;
    let service: View3dHandoverService;

    /** Let the settle frames and every promise behind them run. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 6; i++) await Promise.resolve();
    }

    beforeEach(() => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        game = fakeGame();
        curtain = signal<LoadingCurtain | null>(null);
        whenCoverPainted = vi.fn(() => new Promise<void>(resolve => { coverPainted = resolve; }));
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
                { provide: SceneLoadingService, useValue: { curtain, whenCoverPainted } },
                // The swap's effects settle in frames; here they settle at once.
                { provide: VIEW_3D_HANDOVER_FRAMES, useValue: () => Promise.resolve() },
            ],
        });
        service = TestBed.inject(View3dHandoverService);
    });

    afterEach(() => {
        service.cancel();
        setReducedMotionOverride(undefined);
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('holds the outgoing view\'s picture, Phaser\'s canvas hidden, until the incoming 3D view has drawn', async () => {
        const view = viewCanvas({ left: 10, top: 20, width: 300, height: 200 });
        service.registerView(view.canvas, view.redraw);
        const incoming = host();
        service.addHost(incoming);

        service.begin();
        expect(service.hold()).toMatchObject({ rect: { left: 10, top: 20, width: 300, height: 200 }, phase: 'holding' });
        // The picture is drawn once more and copied in the same task: a WebGL
        // canvas read after its frame was composited is black.
        const frame = service.hold()?.frame;
        expect(frame).toBeInstanceOf(HTMLCanvasElement);
        expect([frame?.width, frame?.height]).toEqual([300, 200]);
        expect(view.redraw).toHaveBeenCalledTimes(1);
        expect(view.drawImage).toHaveBeenCalledWith(view.canvas, 0, 0, 300, 200);
        expect(view.redraw.mock.invocationCallOrder[0]).toBeLessThan(view.drawImage.mock.invocationCallOrder[0]);
        expect(service.holding()).toBe(true);
        expect(game.canvas.style.visibility, 'no 2D frame while the picture is held').toBe('hidden');
        // The scene still steps (the editor and the walker live in it), with no renderer.
        game.loop.callback(0, 16);
        expect(game.headlessStep).toHaveBeenCalled();

        await settle();
        expect(service.holding(), 'still held: the incoming view has not drawn').toBe(true);

        incoming.draw();
        await settle();
        expect(service.hold()?.phase).toBe('lifting');
        expect(service.holding(), 'input is the new view\'s once it draws').toBe(false);
        // Phaser's canvas stays hidden: the incoming 3D view holds it now, and
        // the park shows it again only on a DRAWN 2D frame, which a 3D view prevents.
        expect(game.canvas.style.visibility).toBe('hidden');
        vi.advanceTimersByTime(HOME_3D_WALK.handoverLiftMs);
        expect(service.hold()).toBeNull();
    });

    it('cuts straight to the new view under reduced motion, nothing faded', async () => {
        setReducedMotionOverride(true);
        const incoming = host();
        service.addHost(incoming);
        service.begin();
        expect(service.hold()?.reducedMotion).toBe(true);
        incoming.draw();
        await settle();
        expect(service.hold()).toBeNull();
    });

    it('shows the loading indicator from the curtain\'s half second, and the slow line after', async () => {
        service.addHost(host());
        service.begin();
        expect(service.hold()?.indicator, 'a quick swap is a dim and nothing more').toBe(false);
        vi.advanceTimersByTime(BALANCE.sceneLoading.indicatorAfterMs);
        expect(service.hold()?.indicator).toBe(true);
        expect(service.hold()?.slow).toBe(false);
        vi.advanceTimersByTime(BALANCE.sceneLoading.slowAfterMs - BALANCE.sceneLoading.indicatorAfterMs);
        expect(service.hold()?.slow).toBe(true);
    });

    it('fails a view that never draws onto the 2D view and its fallback notice, never a frozen picture', async () => {
        const incoming = host();
        service.addHost(incoming);
        service.begin();
        await settle();
        vi.advanceTimersByTime(HOME_3D_WALK.handoverHoldMs);
        await settle();
        expect(incoming.fail).toHaveBeenCalledWith('timeout');
        expect(service.holding()).toBe(false);
    });

    it('lets go at once when no 3D surface is coming (the editor opened in 2D, or the incoming one closed)', async () => {
        service.addHost(host(false));
        service.begin();
        await settle();
        expect(service.holding()).toBe(false);
        expect(whenCoverPainted).not.toHaveBeenCalled();
    });

    it('over a scene handoff, holds until the loading curtain is black over everything', async () => {
        curtain.set({ revealing: false } as LoadingCurtain);
        service.begin();
        await settle();
        expect(whenCoverPainted).toHaveBeenCalled();
        expect(service.holding(), 'the 2D yard would show before the curtain is opaque').toBe(true);
        coverPainted();
        await settle();
        expect(service.holding()).toBe(false);
    });

    it('ignores key presses while held, and lets key-ups through so no key is left down', async () => {
        const incoming = host();
        service.addHost(incoming);
        const seen: string[] = [];
        const listen = (event: KeyboardEvent): void => { seen.push(`${event.type}:${event.key}`); };
        window.addEventListener('keydown', listen);
        window.addEventListener('keyup', listen);
        try {
            service.begin();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
            incoming.draw();
            await settle();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        } finally {
            window.removeEventListener('keydown', listen);
            window.removeEventListener('keyup', listen);
        }
        expect(seen).toEqual(['keyup:ArrowUp', 'keydown:ArrowDown']);
    });

    it('keeps one hold through a second begin, and its picture through a hold taken again while lifting', async () => {
        const view = viewCanvas(null);
        const unregister = service.registerView(view.canvas, view.redraw);
        const incoming = host();
        service.addHost(incoming);
        service.begin();
        const id = service.hold()?.id;
        const first = service.hold()?.frame;
        expect(first).toBeInstanceOf(HTMLCanvasElement);
        service.begin();
        expect(service.hold()?.id, 'a hold already up stays up').toBe(id);

        incoming.draw();
        await settle();
        expect(service.hold()?.phase).toBe('lifting');
        unregister();
        service.begin();
        expect(service.hold()?.phase).toBe('holding');
        expect(service.hold()?.frame, 'the picture held before, with no view left to read').toBe(first);
    });

    it('holds a plain black box under the indicator when the picture cannot be read', () => {
        const view = viewCanvas(null, false);
        service.registerView(view.canvas, view.redraw);
        service.begin();
        expect(service.hold()).toMatchObject({ frame: null, rect: null, phase: 'holding' });
    });

    it('cancel takes everything down and gives Phaser its loop back', () => {
        const own = game.loop.callback;
        service.begin();
        service.cancel();
        expect(service.hold()).toBeNull();
        expect(game.loop.callback).toBe(own);
        game.events.emit({});
        expect(game.canvas.style.visibility).toBe('');
    });
});

describe('reportNextFrame (a 3D view\'s first frame worth showing)', () => {
    it('reports once `ready` has settled and one more frame has been drawn after it', async () => {
        let frames = 0;
        let settle!: () => void;
        const ready = new Promise<void>(resolve => { settle = resolve; });
        const reportDrawn = vi.fn();
        const done = reportNextFrame({ reportDrawn }, ready, { frameCount: () => frames }, () => true);
        frames = 5;
        await new Promise(resolve => setTimeout(resolve, 40));
        expect(reportDrawn, 'frames drawn before `ready` do not count').not.toHaveBeenCalled();
        settle();
        await new Promise(resolve => setTimeout(resolve, 40));
        expect(reportDrawn, 'no frame drawn since `ready`').not.toHaveBeenCalled();
        frames = 6;
        await done;
        expect(reportDrawn).toHaveBeenCalledTimes(1);
    });

    it('never reports for a view that went first, and gives up waiting on a frame after `maxMs`', async () => {
        const gone = vi.fn();
        let live = true;
        const waiting = reportNextFrame({ reportDrawn: gone }, Promise.resolve(), { frameCount: () => 0 }, () => live);
        await new Promise(resolve => setTimeout(resolve, 40));
        live = false;
        await waiting;
        expect(gone).not.toHaveBeenCalled();

        const late = vi.fn();
        await reportNextFrame({ reportDrawn: late }, Promise.reject(new Error('art failed')), { frameCount: () => 0 }, () => true, 30);
        expect(late, 'a failed `ready` and no frame still report once the time is up').toHaveBeenCalledTimes(1);
    });
});
