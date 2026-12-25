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
import { contextLostOf, guardWrapperResources } from './webgl-wrapper-guard';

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

/** The parts of a `WebGLFramebufferWrapper` the guard reads. */
interface FramebufferWrapperLike {
    width?: number;
    height?: number;
}

/**
 * Catch Phaser's framebuffer status throw for `renderer`'s framebuffers:
 * when one is created, resized, or rebuilt after a lost context.
 * `onFailed` hears each one and the call returns as if it had worked, so
 * the wrapper is constructed and kept in the renderer's list (which is
 * what lets Phaser's restore build it properly later). Any other throw,
 * and any other renderer's, passes through (`guardWrapperResources`, which
 * also has the undo).
 */
export function guardFramebuffers(
    wrapperPrototype: object | null | undefined,
    renderer: object | null | undefined,
    onFailed: (failure: FramebufferFailure) => void,
): () => void {
    return guardWrapperResources<FramebufferWrapperLike>(wrapperPrototype, renderer, {
        failed: (wrapper, error) => {
            if (!renderer || !isFramebufferStatusError(error)) return false;
            onFailed({
                contextLost: contextLostOf(renderer),
                error: describeError(error),
                width: wrapper.width ?? 0,
                height: wrapper.height ?? 0,
            });
            return true;
        },
    });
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
