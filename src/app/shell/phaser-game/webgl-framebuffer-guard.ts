/**
 * A framebuffer Phaser could not build, caught instead of thrown
 * (PMD-ONLINE-2W, 2026-12-03, on 2026.12.02+8dbffa2: `Error: Framebuffer
 * status: Framebuffer Unsupported`, top frame `initialize.createResource`).
 *
 * The message is Phaser 4.2.1's own, from
 * `WebGLFramebufferWrapper.createResource`: every filter, render texture and
 * dynamic texture is drawn into an RGBA texture through a framebuffer, and
 * Phaser checks it with that texture attached and throws when it is not
 * complete. three.js never throws this (it logs), so the 3D post chain's
 * half-float probe (#2132) does not reach it; this is the 2D renderer.
 *
 * Two ways to get there:
 *
 * - **The context was lost.** WebGL answers `checkFramebufferStatus` on a
 *   lost context with exactly FRAMEBUFFER_UNSUPPORTED, and the
 *   `webglcontextlost` event that sets Phaser's own `contextLost` flag
 *   arrives AFTER the loss, so a scene that makes a render texture or a
 *   filter in between throws. So does Phaser's restore, when the context is
 *   lost again while it rebuilds every framebuffer. Phaser rebuilds every
 *   framebuffer it holds when the context comes back
 *   (`dispatchContextRestored`), so the fix is to let construction finish
 *   and leave the rest to that.
 * - **The GPU cannot draw into such a texture.** `probeWebGl` asks first
 *   (`webgl-support.ts`), and the player gets the render-failure page with
 *   "Play with simple graphics". One that slips past the probe is drawn
 *   without that one target: the draws into an incomplete framebuffer do
 *   nothing, where the throw stopped the game.
 *
 * No Phaser and no Angular here: the wrapper class's prototype is passed in.
 */
import { describeError } from './webgl-support';

/** What the guard heard: one framebuffer Phaser could not build. */
export interface FramebufferFailure {
    /** The context was lost when it failed: Phaser rebuilds it on restore, nothing about the GPU. */
    readonly contextLost: boolean;
    readonly error: string;
    /** The target's size in pixels, which is what a GPU limit would turn on. */
    readonly width: number;
    readonly height: number;
}

/** Phaser 4.2.1's throw (`WebGLFramebufferWrapper.createResource`). */
export function isFramebufferStatusError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : '';
    return message.startsWith('Framebuffer status: ');
}

type WebGlContext = WebGLRenderingContext | WebGL2RenderingContext;

/** The parts of a `WebGLFramebufferWrapper` the guard reads. */
interface FramebufferWrapperLike {
    renderer?: unknown;
    width?: number;
    height?: number;
}

type CreateResource = (this: FramebufferWrapperLike) => void;

/** The guard on one prototype, and the renderers it speaks for. */
interface PrototypeGuard {
    readonly original: CreateResource;
    readonly guarded: CreateResource;
    readonly renderers: Map<object, (failure: FramebufferFailure) => void>;
}

/**
 * One guard per wrapper prototype, kept beside the prototype it patches
 * rather than in a flag: a second game (or a spec's own stand-in class)
 * gets its own entry, and a renderer the guard was not asked about passes
 * straight through.
 */
const guards = new WeakMap<object, PrototypeGuard>();

function contextLostOf(renderer: object): boolean {
    try {
        const gl = (renderer as { gl?: WebGlContext | null }).gl;
        return gl ? gl.isContextLost() : true;
    } catch {
        // A context that cannot answer is as good as lost.
        return true;
    }
}

function guardFor(prototype: { createResource?: unknown }): PrototypeGuard | null {
    const existing = guards.get(prototype);
    if (existing) return existing;
    const original = prototype.createResource;
    if (typeof original !== 'function') return null;
    const renderers = new Map<object, (failure: FramebufferFailure) => void>();
    const guarded: CreateResource = function (this: FramebufferWrapperLike) {
        try {
            (original as CreateResource).call(this);
        } catch (error) {
            const renderer = this.renderer;
            const onFailed = typeof renderer === 'object' && renderer !== null ? renderers.get(renderer) : undefined;
            if (!onFailed || !isFramebufferStatusError(error)) throw error;
            onFailed({
                contextLost: contextLostOf(renderer as object),
                error: describeError(error),
                width: this.width ?? 0,
                height: this.height ?? 0,
            });
        }
    };
    const guard: PrototypeGuard = { original: original as CreateResource, guarded, renderers };
    prototype.createResource = guarded;
    guards.set(prototype, guard);
    return guard;
}

/**
 * Catch Phaser's framebuffer status throw for `renderer`'s framebuffers:
 * when one is created, resized, or rebuilt after a lost context.
 * `onFailed` hears each one and the call returns as if it had worked, so
 * the wrapper is constructed and kept in the renderer's list (which is
 * what lets Phaser's restore build it properly later). Any other throw,
 * and any other renderer's, passes through. Returns the undo; the
 * prototype gets its own method back once no renderer is guarded.
 * A missing prototype or method (Canvas, a spec's Phaser stub) is left alone.
 */
export function guardFramebuffers(
    wrapperPrototype: object | null | undefined,
    renderer: object | null | undefined,
    onFailed: (failure: FramebufferFailure) => void,
): () => void {
    if (!wrapperPrototype || !renderer) return () => undefined;
    const prototype = wrapperPrototype as { createResource?: unknown };
    const guard = guardFor(prototype);
    if (!guard) return () => undefined;
    guard.renderers.set(renderer, onFailed);
    return () => {
        if (guard.renderers.get(renderer) !== onFailed) return;
        guard.renderers.delete(renderer);
        if (guard.renderers.size > 0) return;
        if (prototype.createResource === guard.guarded) prototype.createResource = guard.original;
        guards.delete(prototype);
    };
}

/** Sentry keeps a tag value to 200 characters. */
const TAG_MAX = 200;

/**
 * The handled report for a framebuffer failure, or null when this one says
 * nothing new: once per game for a lost context (every framebuffer made
 * while it is lost fails the same way) and once per game for a live one
 * (one GPU, one answer).
 */
export function framebufferFailureReport(
    failure: FramebufferFailure,
    renderer: string | null,
    reported: Set<string>,
): { where: string; message: string; tags: Record<string, string> } | null {
    const dedupe = failure.contextLost ? 'context-lost' : 'live';
    if (reported.has(dedupe)) return null;
    reported.add(dedupe);
    return {
        where: 'framebuffer-failed',
        message: failure.contextLost
            ? 'A framebuffer failed while the WebGL context was lost'
            : 'A framebuffer would not build; drawing without it',
        tags: {
            context_lost: String(failure.contextLost),
            size: `${failure.width}x${failure.height}`,
            gpu_renderer: (renderer ?? 'unknown').slice(0, TAG_MAX),
            error: failure.error.slice(0, TAG_MAX),
        },
    };
}
