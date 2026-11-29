import { DestroyRef, Injectable, InjectionToken, computed, inject, signal, untracked } from '@angular/core';

import { SceneLoadingService } from '../../../core/services/scene/scene-loading.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { renderAndCopy } from '../../../shared/lib/rendering/canvas-snapshot';
import { PhaserLoopPark, type SimulableGame } from '../../../shared/lib/rendering/phaser-park';
import { HOME_3D_WALK } from '../config/home-3d-walk.config';
import type { View3dFailure } from './view-3d-fallback';

/**
 * A 3D view on screen, as the handover reads it: the picture it is drawing,
 * rendered and copied in the same task (`renderAndCopy`), and where its
 * canvas stands in client px. The room's and the camp's views register their
 * canvas while they are mounted (`registerView`).
 */
interface View3dHandoverView {
    snapshot(): HTMLCanvasElement | null;
    rect(): View3dHoldRect | null;
}

/** Where the held picture is drawn, client px. */
export interface View3dHoldRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/**
 * A surface a 3D view can come up in (`FullViewHost`): the room's walk mode,
 * the docked editor's view, the camp's walk mode. `fail` takes it down onto
 * 2D with the one fallback notice (`Home3dWalkService.fail`), for a view that
 * never drew within the hold's limit.
 */
export interface View3dHandoverHost {
    isOpen(): boolean;
    whenDrawn(): Promise<void>;
    fail(reason: View3dFailure): void;
}

/**
 * What `View3dHandoverComponent` draws while a hold is up:
 *
 *  - `frame`: the outgoing view's last picture, or null when it could not be
 *    read (then the box is plain black under the indicator).
 *  - `rect`: where that view's canvas stood, client px; null with no view.
 *  - `phase`: `holding` (input is ignored, the picture is dimmed) or
 *    `lifting` (the incoming view is drawing under it; the picture fades
 *    off, and is gone at once under reduced motion).
 *  - `indicator` / `slow`: the loading curtain's own beats
 *    (`BALANCE.sceneLoading.indicatorAfterMs`, `slowAfterMs`), so a quick
 *    swap is a dim and nothing more.
 */
export interface View3dHold {
    readonly id: number;
    readonly frame: HTMLCanvasElement | null;
    readonly rect: View3dHoldRect | null;
    readonly phase: 'holding' | 'lifting';
    readonly indicator: boolean;
    readonly slow: boolean;
    readonly reducedMotion: boolean;
}

/** Wait `count` animation frames. A token so a spec can step them itself. */
export const VIEW_3D_HANDOVER_FRAMES = new InjectionToken<(count: number) => Promise<void>>('VIEW_3D_HANDOVER_FRAMES', {
    providedIn: 'root',
    factory: () => afterFrames,
});

/**
 * One 3D view handing the picture to another without the 2D view showing in
 * between (owner playtest 2026-11-29, live 2026.11.29+1c3040c: "its still
 * jarringly switching between 2d/3d view when entering/leaving decorate
 * mode. If I am in 3d, it doesn't need to load 2d sprites while 3d loads in,
 * just have a loading stae").
 *
 * Decorate in 3D is a swap of views, never a change of view: walk mode goes
 * down as the docked editor's view comes up, and the other way round on
 * Done. Each view hands Phaser its canvas back as it goes
 * (`PhaserLoopPark.wake`), and the next one takes it only once its chunk,
 * its build and its first frame are done, so Phaser drew the 2D room or
 * yard in between. `begin` closes that gap:
 *
 *  1. The outgoing view's picture is rendered and copied now, while it is
 *     still mounted (`View3dHandoverView.snapshot`), and drawn where its
 *     canvas stood, dimmed, with the game's loading indicator.
 *  2. A `simulate` hold of its own keeps Phaser headless behind a hidden
 *     canvas for the whole swap: the scene still steps (the editor and the
 *     walker live in it), but no 2D frame is drawn, so none can show.
 *  3. Input is ignored (keys at the window, pointers by the layer, the
 *     scene's walker by `holding`), as under the loading curtain's cover.
 *  4. A couple of frames later the incoming surface is known
 *     (`View3dHandoverHost.isOpen`), and the hold lasts until it reports its
 *     first drawn frame (`FullViewHost.whenDrawn`). A surface that closes
 *     instead (a lost context, a chunk that failed) releases it at once onto
 *     the 2D view and its fallback notice. One that has not drawn within
 *     `HOME_3D_WALK.handoverHoldMs` is failed the same way (the slow
 *     device's case), so the picture is never frozen for good. With no 3D
 *     surface coming (the editor opened in 2D), the hold goes at once; with
 *     the loading curtain coming down over a scene handoff (the yard's
 *     Decorate and its way back), it lasts until the curtain is opaque.
 *
 * The callers are the swaps' own seams, never a guess: walk mode closing
 * because the editor opened (`Home3dWalkService`, `Camp3dWalkService`) and
 * the docked view closing because the editor closed (`HomeEditorComponent`).
 * A press of "2D view", J or Escape back to the 2D editor is the player
 * choosing 2D, and is never held.
 */
@Injectable({ providedIn: 'root' })
export class View3dHandoverService {
    private readonly scenes = inject(SceneService);
    private readonly loading = inject(SceneLoadingService);
    private readonly frames = inject(VIEW_3D_HANDOVER_FRAMES);
    private readonly park = new PhaserLoopPark();
    private readonly state = signal<View3dHold | null>(null);
    private readonly hosts: View3dHandoverHost[] = [];
    private readonly views: View3dHandoverView[] = [];
    private timers: ReturnType<typeof setTimeout>[] = [];
    private counter = 0;
    private unblockKeys: (() => void) | null = null;

    /** The hold on screen, for the layer and the test probe; null with none. */
    readonly hold = this.state.asReadonly();
    /** A hold is up and input is ignored (the lift lets input through: the new view is drawing). */
    readonly holding = computed(() => this.state()?.phase === 'holding');

    constructor() {
        inject(DestroyRef).onDestroy(() => this.cancel());
    }

    /** A surface a 3D view comes up in; registered once by the service that owns it. */
    addHost(host: View3dHandoverHost): void {
        if (!this.hosts.includes(host)) this.hosts.push(host);
    }

    /**
     * A mounted 3D view: its canvas (where the held picture is drawn) and a
     * `redraw` of its scene as it stands. A WebGL canvas can only be read in
     * the task that drew it, so the picture is redrawn and copied together,
     * on demand (`renderAndCopy`). The returned call takes it back.
     */
    registerView(canvas: HTMLCanvasElement, redraw: () => void): () => void {
        const view: View3dHandoverView = { snapshot: () => renderAndCopy(redraw, canvas), rect: () => canvasClientRect(canvas) };
        this.views.push(view);
        return () => {
            const at = this.views.indexOf(view);
            if (at >= 0) this.views.splice(at, 1);
        };
    }

    /**
     * The 3D view on screen is about to be replaced by another: hold its
     * picture until the next one has drawn. Call it BEFORE the outgoing view
     * goes (its picture is read now). A hold already up stays up; one that
     * is lifting is held again with its picture.
     */
    begin(): void {
        const current = untracked(this.state);
        if (current?.phase === 'holding') return;
        this.clearTimers();
        const view = this.views[this.views.length - 1];
        const frame = view?.snapshot() ?? current?.frame ?? null;
        const rect = view?.rect() ?? current?.rect ?? null;
        this.park.wake();
        this.park.simulate(this.game(), { hideCanvas: true });
        const id = ++this.counter;
        this.state.set({ id, frame, rect, phase: 'holding', indicator: false, slow: false, reducedMotion: prefersReducedMotion() });
        this.blockKeys();
        const limits = BALANCE.sceneLoading;
        this.at(limits.indicatorAfterMs, () => this.patch(id, { indicator: true }));
        this.at(limits.slowAfterMs, () => this.patch(id, { slow: true }));
        void this.watch(id);
    }

    /**
     * Resolves once the 3D surface coming up now (or a frame or two from
     * now) has drawn its first frame or closed, or at once with none coming.
     * The yard's Decorate holds its arrival's curtain on it
     * (`PlotScene.decorateIfWalkedIn`): the docked editor's camp, never the
     * 2D yard pane, is what the curtain lifts onto.
     */
    async whenIncomingDrawn(): Promise<void> {
        await this.frames(HANDOVER_SETTLE_FRAMES);
        await this.incoming()?.whenDrawn();
    }

    /** Take everything down at once, nothing faded (a reset, the service's end). */
    cancel(): void {
        this.clearTimers();
        this.unblockKeys?.();
        this.unblockKeys = null;
        this.park.wake();
        this.state.set(null);
    }

    private async watch(id: number): Promise<void> {
        // The effects that close one surface and open the next run in the
        // same change detection as the caller, or the one after it.
        await this.frames(HANDOVER_SETTLE_FRAMES);
        if (!this.live(id)) return;
        const incoming = this.incoming();
        if (incoming) {
            const drawn = await withinMs(incoming.whenDrawn(), HOME_3D_WALK.handoverHoldMs);
            if (!this.live(id)) return;
            // The slow device's way out: the 2D view and its notice, never a frozen picture.
            if (!drawn) incoming.fail('timeout');
        } else {
            const curtain = this.loading.curtain();
            if (curtain && !curtain.revealing) await this.loading.whenCoverPainted();
            if (!this.live(id)) return;
        }
        this.release(id);
    }

    private release(id: number): void {
        const current = untracked(this.state);
        if (current?.id !== id) return;
        this.clearTimers();
        this.unblockKeys?.();
        this.unblockKeys = null;
        // Phaser's canvas comes back on its first DRAWN frame, and only if no
        // 3D view holds it: the incoming one already does.
        this.park.wake();
        if (current.reducedMotion) {
            this.state.set(null);
            return;
        }
        this.state.set({ ...current, phase: 'lifting' });
        this.at(HOME_3D_WALK.handoverLiftMs, () => {
            if (untracked(this.state)?.id === id) this.state.set(null);
        });
    }

    private incoming(): View3dHandoverHost | undefined {
        return this.hosts.find(host => untracked(() => host.isOpen()));
    }

    private live(id: number): boolean {
        const current = untracked(this.state);
        return current?.id === id && current.phase === 'holding';
    }

    private patch(id: number, change: Partial<Pick<View3dHold, 'indicator' | 'slow'>>): void {
        const current = untracked(this.state);
        if (current?.id === id && current.phase === 'holding') this.state.set({ ...current, ...change });
    }

    private at(ms: number, run: () => void): void {
        this.timers.push(setTimeout(run, Math.max(0, ms)));
    }

    private clearTimers(): void {
        for (const timer of this.timers.splice(0)) clearTimeout(timer);
    }

    private game(): SimulableGame | null {
        return (this.scenes.getCurrentScene()?.game as SimulableGame | undefined) ?? null;
    }

    /**
     * Keys go nowhere while the picture is held: a capture listener on the
     * window runs before Phaser's (window, bubble) and every app listener.
     * Key-ups pass, so a key let go during the hold is not left down in
     * Phaser's `Key.isDown` (`scope-phaser-keyboard.ts` says why).
     */
    private blockKeys(): void {
        if (this.unblockKeys || typeof window === 'undefined') return;
        const block = (event: KeyboardEvent): void => {
            event.stopImmediatePropagation();
        };
        window.addEventListener('keydown', block, true);
        this.unblockKeys = () => window.removeEventListener('keydown', block, true);
    }
}

/** A 3D view's canvas box in client px (`View3dHandoverView.rect`), or null before it is laid out. */
function canvasClientRect(canvas: HTMLCanvasElement): View3dHoldRect | null {
    const rect = canvas.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
}

/** Frames the swap's effects take to close one surface and open the next. */
export const HANDOVER_SETTLE_FRAMES = 2;

/**
 * A 3D view's first frame worth showing: once `ready` has settled, one more
 * frame drawn (`view.frameCount` moved on), or `maxMs` gone without one. Then
 * `host.reportDrawn()` (`FullViewHost`), which the door's curtain and a
 * Decorate swap's held picture wait for, unless `live` says the view went
 * first. The room's view and the camp's both report through it; it lives
 * here, in the main chunk, rather than in either view's lazy chunk.
 */
export async function reportNextFrame(
    host: { reportDrawn(): void },
    ready: Promise<unknown>,
    view: { frameCount(): number },
    live: () => boolean,
    maxMs = Infinity,
): Promise<void> {
    await ready.then(() => undefined, () => undefined);
    const from = view.frameCount();
    const started = performance.now();
    while (view.frameCount() <= from && performance.now() - started < maxMs) {
        if (!live()) return;
        await afterFrames(1);
    }
    if (live()) host.reportDrawn();
}

/** True when `promise` settled within `ms`, false when the time ran out first. */
export function withinMs(promise: Promise<unknown>, ms: number): Promise<boolean> {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), Math.max(0, ms));
        void promise.then(() => undefined, () => undefined).then(() => {
            clearTimeout(timer);
            resolve(true);
        });
    });
}

function afterFrames(count: number): Promise<void> {
    return new Promise(resolve => {
        const step = (left: number): void => {
            if (left <= 0) {
                resolve();
                return;
            }
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => step(left - 1));
            else setTimeout(() => step(left - 1), 16);
        };
        step(count);
    });
}
