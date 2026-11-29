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
    });

    it('holds the outgoing view\'s picture, Phaser\'s canvas hidden, until the incoming 3D view has drawn', async () => {
        const picture = document.createElement('canvas');
        service.registerView({ snapshot: () => picture, rect: () => ({ left: 10, top: 20, width: 300, height: 200 }) });
        const incoming = host();
        service.addHost(incoming);

        service.begin();
        expect(service.hold()).toMatchObject({ frame: picture, rect: { left: 10, top: 20, width: 300, height: 200 }, phase: 'holding' });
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
        const first = document.createElement('canvas');
        const unregister = service.registerView({ snapshot: () => first, rect: () => null });
        const incoming = host();
        service.addHost(incoming);
        service.begin();
        const id = service.hold()?.id;
        service.begin();
        expect(service.hold()?.id, 'a hold already up stays up').toBe(id);

        incoming.draw();
        await settle();
        expect(service.hold()?.phase).toBe('lifting');
        unregister();
        service.begin();
        expect(service.hold()).toMatchObject({ phase: 'holding', frame: first });
    });

    it('holds a plain black box under the indicator when the picture cannot be read', () => {
        service.registerView({ snapshot: () => null, rect: () => null });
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
