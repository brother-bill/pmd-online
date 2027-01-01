/**
 * Can this browser draw the game with WebGL? Asked before the `Phaser.Game`
 * is built, and answered again by the game's own creation (launch day,
 * 2026-12-02).
 *
 * Two Sentry issues were players who never saw the game:
 *
 * - PMD-ONLINE-1M, `Error: WebGL unsupported` (Chrome Mobile on Android 10):
 *   Phaser's own feature test got a context, then the renderer's real
 *   `getContext('webgl', …)` came back null or already lost, and the throw
 *   left the boot splash up with the slow-connection notice under it.
 * - PMD-ONLINE-1D, `SecurityError: The operation is insecure` from
 *   `texImage2D` (Firefox on Windows): the browser refused to let a picture
 *   be read into a texture, which is what a fingerprinting protection such
 *   as `privacy.resistFingerprinting` does, or a tainted source. It fired
 *   inside Phaser's first texture uploads, from an image's `onload`.
 *
 * So the component asks `probeWebGl` first, catches what `new Phaser.Game`
 * still throws (`renderFailureReason`), and guards the renderer's texture
 * uploads (`guardTextureUploads`). Each failure becomes the same
 * `RenderFailure`: the render-failure page and ONE handled report with the
 * GPU facts (`renderFailureReport`).
 *
 * No Phaser and no Angular here, so all of it is a plain spec.
 */
import { webglRendererName } from '../../shared/lib/rendering/software-renderer';

/** `no-webgl`: no context, or a lost one. `blocked`: a context, but the browser refuses to upload pictures to it. */
export type RenderFailureReason = 'no-webgl' | 'blocked';

/**
 * Where it was found: the probe, `new Phaser.Game`, a texture upload once the
 * game existed, a framebuffer Phaser could not build while it was still
 * booting (`webgl-framebuffer-guard.ts`), a running game whose context was
 * lost and did not come back (`webgl-context-watch.ts`), or one that draws
 * only black (`black-picture-watch.ts`).
 */
export type RenderFailureStage = 'probe' | 'create' | 'texture' | 'framebuffer' | 'lost' | 'black';

export interface RenderFailure {
    readonly reason: RenderFailureReason;
    readonly stage: RenderFailureStage;
    /** The error's name and message, when one was thrown. */
    readonly error?: string;
}

/**
 * The context attributes Phaser's `WebGLRenderer` asks for under this game's
 * config (`pixelArt` turns `antialiasGL` off; the rest are Phaser's defaults).
 * The probe asks for the same, so a context the renderer would be refused is
 * refused here too. `failIfMajorPerformanceCaveat` stays false: a software
 * rasterizer is slow, not missing, and `graphics-advice.ts` speaks to that.
 */
export const PHASER_CONTEXT_ATTRIBUTES: Readonly<WebGLContextAttributes> = {
    alpha: false,
    desynchronized: false,
    depth: true,
    antialias: false,
    premultipliedAlpha: true,
    stencil: true,
    failIfMajorPerformanceCaveat: false,
    powerPreference: 'default',
    preserveDrawingBuffer: false,
};

/** The one Sentry issue every render failure groups under. */
export const RENDER_FAILURE_WHERE = 'render-failure';

/** A DOMException (or anything shaped like one) named SecurityError. */
export function isSecurityError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'SecurityError';
}

/**
 * What a throw from `new Phaser.Game` means for the player, or null when it
 * is not a graphics failure (that one is rethrown, a bug like any other).
 * The two messages are Phaser 4.2.1's: `WebGLRenderer.init` and
 * `CreateRenderer` with an explicit WEBGL type.
 */
export function renderFailureReason(error: unknown): RenderFailureReason | null {
    if (isSecurityError(error)) return 'blocked';
    const message = error instanceof Error ? error.message : '';
    if (message === 'WebGL unsupported' || message.startsWith('Cannot create WebGL context')) return 'no-webgl';
    return null;
}

/**
 * Build the game, or say why the browser would not let it be built. Phaser
 * makes its renderer inside the `Phaser.Game` constructor once the DOM is
 * ready (it is, from a component's `ngOnInit`), so a context the probe got
 * and the renderer did not lands here. Anything else is rethrown.
 */
export function createGameOrFailure<G>(create: () => G): { game: G } | { failure: RenderFailure } {
    try {
        return { game: create() };
    } catch (error) {
        const reason = renderFailureReason(error);
        if (!reason) throw error;
        return { failure: { reason, stage: 'create', error: describeError(error) } };
    }
}

/** `Name: message`, short enough for a tag. */
export function describeError(error: unknown): string {
    if (error instanceof Error || (typeof error === 'object' && error !== null && 'message' in error)) {
        const { name, message } = error as { name?: unknown; message?: unknown };
        return `${typeof name === 'string' ? name : 'Error'}: ${String(message)}`;
    }
    return String(error);
}

type WebGlContext = WebGLRenderingContext | WebGL2RenderingContext;

function context(
    doc: Document,
    kind: 'webgl' | 'webgl2',
    attributes?: WebGLContextAttributes,
): { gl: WebGlContext | null; error?: unknown } {
    try {
        const canvas = doc.createElement('canvas');
        const gl =
            kind === 'webgl2'
                ? canvas.getContext('webgl2', attributes)
                : (canvas.getContext('webgl', attributes) ??
                  (canvas.getContext('experimental-webgl', attributes) as WebGLRenderingContext | null));
        return { gl };
    } catch (error) {
        return { gl: null, error };
    }
}

/** Hand the context back now rather than at garbage collection: a browser caps how many are live. */
function release(gl: WebGlContext | null): void {
    try {
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
        // Nothing to give back.
    }
}

/**
 * The first texture Phaser uploads, in miniature: a 1x1 canvas into
 * `texImage2D`. A browser that refuses to let a page read its pictures
 * throws SecurityError here, as it would on the game's first texture.
 */
function uploadProbe(doc: Document, gl: WebGlContext): void {
    const source = doc.createElement('canvas');
    source.width = 1;
    source.height = 1;
    source.getContext('2d')?.fillRect(0, 0, 1, 1);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } finally {
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.deleteTexture(texture);
    }
}

/**
 * The names Phaser 4.2.1 gives `checkFramebufferStatus`'s answers in its
 * throw (`WebGLFramebufferWrapper`'s `errors` table), so the probe's error
 * reads the same as the one PMD-ONLINE-2W caught on a live game.
 */
const FRAMEBUFFER_STATUS_NAMES: Readonly<Record<number, string>> = {
    36054: 'Incomplete Attachment',
    36055: 'Missing Attachment',
    36057: 'Incomplete Dimensions',
    36061: 'Framebuffer Unsupported',
};

/** `Framebuffer status: <name>`, Phaser's own message for a status that is not complete. */
export function framebufferStatusMessage(status: number): string {
    return `Framebuffer status: ${FRAMEBUFFER_STATUS_NAMES[status] ?? String(status)}`;
}

/** The size of the probe's render target: small, and not a power of two, as most of Phaser's are not. */
const RENDER_TARGET_PROBE_PX = 15;

/**
 * Can this GPU draw into a texture? Phaser draws every filter, render texture
 * and dynamic texture into an RGBA texture through a framebuffer, and checks
 * that framebuffer with the color texture attached and nothing else
 * (`WebGLFramebufferWrapper.createResource`), throwing when it is not
 * complete. This is that check in miniature, with Phaser's texture
 * parameters. Null when the framebuffer is complete; otherwise Phaser's
 * message for it. Everything it made is unbound and deleted.
 */
function renderTargetProbe(gl: WebGlContext): string | null {
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const size = RENDER_TARGET_PROBE_PX;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        return status === gl.FRAMEBUFFER_COMPLETE ? null : framebufferStatusMessage(status);
    } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.deleteFramebuffer(framebuffer);
        gl.deleteTexture(texture);
    }
}

/**
 * Null when the game can be built on WebGL; otherwise why not. A context
 * that comes back lost counts as none, as it does for Phaser. A throw from
 * the upload that is not a SecurityError is left to the game, which will
 * meet it (or not) for real.
 *
 * A GPU that will not draw into a texture (PMD-ONLINE-2W, `Framebuffer
 * status: Framebuffer Unsupported`) counts as no WebGL too: Phaser would
 * throw on its first filter or render texture, so the player gets the page
 * and its "Play with simple graphics" instead. Only on a live context: a
 * framebuffer on a LOST one is always "unsupported" (the WebGL spec's answer
 * for a lost context), and a context lost during the probe says nothing
 * about the one the game will get.
 */
export function probeWebGl(doc: Document): RenderFailure | null {
    const { gl, error } = context(doc, 'webgl', PHASER_CONTEXT_ATTRIBUTES);
    if (!gl || gl.isContextLost()) {
        release(gl);
        return { reason: 'no-webgl', stage: 'probe', ...(error === undefined ? {} : { error: describeError(error) }) };
    }
    try {
        uploadProbe(doc, gl);
        const framebuffer = renderTargetProbe(gl);
        return framebuffer && !gl.isContextLost() ? { reason: 'no-webgl', stage: 'probe', error: framebuffer } : null;
    } catch (thrown) {
        return isSecurityError(thrown) ? { reason: 'blocked', stage: 'probe', error: describeError(thrown) } : null;
    } finally {
        release(gl);
    }
}

/** What a page can learn about its graphics, gathered only once something failed. */
export interface GpuFacts {
    /** A WebGL 1 context with Phaser's attributes: `yes`, `no`, `lost` or `threw`. */
    readonly webgl: string;
    readonly webgl2: string;
    /** WebGL refuses with `failIfMajorPerformanceCaveat`: the browser means to draw on the CPU (a blocklisted GPU). */
    readonly majorPerformanceCaveat: string;
    readonly renderer: string | null;
    readonly vendor: string | null;
}

function availability(found: { gl: WebGlContext | null; error?: unknown }): string {
    if (found.error !== undefined) return 'threw';
    if (!found.gl) return 'no';
    return found.gl.isContextLost() ? 'lost' : 'yes';
}

function vendorName(gl: WebGlContext | null): string | null {
    if (!gl) return null;
    try {
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        const name: unknown = gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR);
        return typeof name === 'string' && name ? name : null;
    } catch {
        return null;
    }
}

export function gpuFacts(doc: Document): GpuFacts {
    const webgl = context(doc, 'webgl', PHASER_CONTEXT_ATTRIBUTES);
    const webgl2 = context(doc, 'webgl2');
    const strict = context(doc, 'webgl', { ...PHASER_CONTEXT_ATTRIBUTES, failIfMajorPerformanceCaveat: true });
    // The chip's name from whichever context the browser gave.
    const named = [webgl.gl, webgl2.gl].find(gl => gl && !gl.isContextLost()) ?? null;
    const facts: GpuFacts = {
        webgl: availability(webgl),
        webgl2: availability(webgl2),
        majorPerformanceCaveat: webgl.gl && !strict.gl ? 'yes' : webgl.gl ? 'no' : 'unknown',
        renderer: webglRendererName(named),
        vendor: vendorName(named),
    };
    for (const found of [webgl, webgl2, strict]) release(found.gl);
    return facts;
}

/** Sentry keeps a tag value to 200 characters. */
const TAG_MAX = 200;
const tag = (value: string) => (value.length > TAG_MAX ? value.slice(0, TAG_MAX) : value);

/** The one handled report a render failure sends: `captureDegradation(where, message, tags)`. */
export function renderFailureReport(
    failure: RenderFailure,
    facts: GpuFacts,
): { where: string; message: string; tags: Record<string, string> } {
    const tags: Record<string, string> = {
        reason: failure.reason,
        stage: failure.stage,
        webgl: facts.webgl,
        webgl2: facts.webgl2,
        major_performance_caveat: facts.majorPerformanceCaveat,
        gpu_renderer: tag(facts.renderer ?? 'unknown'),
        gpu_vendor: tag(facts.vendor ?? 'unknown'),
    };
    if (failure.error) tags['error'] = tag(failure.error);
    const message =
        failure.reason === 'blocked'
            ? 'Game could not start: the browser blocked WebGL texture uploads'
            : failure.stage === 'lost'
              ? 'Game stopped drawing: its WebGL context was lost and did not come back'
              : failure.stage === 'black'
                ? 'Game draws only black, and building its graphics again did not help'
              : 'Game could not start: WebGL is unavailable';
    return { where: RENDER_FAILURE_WHERE, message, tags };
}

/** The renderer method every texture upload goes through (Phaser 4.2.1's `WebGLRenderer.createTexture2D`). */
type CreateTexture2D = (
    mipLevel: number,
    minFilter: number,
    magFilter: number,
    wrapT: number,
    wrapS: number,
    format: number,
    pixels: unknown,
    width?: number,
    height?: number,
    pma?: boolean,
    forceSize?: boolean,
    flipY?: boolean,
) => unknown;

/**
 * Catch the browser's SecurityError on a texture upload instead of letting
 * it escape from an image's `onload` as an unhandled crash (PMD-ONLINE-1D).
 * `onBlocked` hears each one; the upload is then retried with no pixels, an
 * empty texture of the same size, so whatever asked for it gets a texture
 * rather than half a wrapper. Any other throw passes through untouched.
 * Returns the undo. A renderer without the method (Canvas) is left alone.
 */
export function guardTextureUploads(
    renderer: object | null | undefined,
    onBlocked: (error: unknown) => void,
): () => void {
    const target = renderer as { createTexture2D?: CreateTexture2D } | null | undefined;
    const original = target?.createTexture2D;
    if (!target || typeof original !== 'function') return () => undefined;
    const guarded: CreateTexture2D = function (this: unknown, ...args) {
        try {
            return original.apply(this, args);
        } catch (error) {
            if (!isSecurityError(error)) throw error;
            onBlocked(error);
            const [mip, min, mag, wrapT, wrapS, format, pixels, width, height, pma, , flipY] = args;
            const size = pixels as { width?: number; height?: number } | null | undefined;
            return original.call(
                this,
                mip,
                min,
                mag,
                wrapT,
                wrapS,
                format,
                null,
                width ?? size?.width ?? 1,
                height ?? size?.height ?? 1,
                pma,
                true,
                flipY,
            );
        }
    };
    target.createTexture2D = guarded;
    return () => {
        if (target.createTexture2D === guarded) target.createTexture2D = original;
    };
}

/**
 * A shader program the GPU would not build (PMD-ONLINE-27, Firefox on
 * Linux: `Vertex Shader failed:` with an empty log, from Phaser's
 * `ShaderProgramFactory.createShaderProgram`).
 */
export interface ShaderFailure {
    /** Phaser's program key: the base shader, its additions and features. */
    readonly program: string;
    /** The context was lost when it failed: Phaser restores it and rebuilds, nothing about our shaders. */
    readonly contextLost: boolean;
    readonly error: string;
}

/** Phaser 4.2.1's three compile and link messages (`WebGLProgramWrapper._completeProgram`). */
export function isShaderBuildError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : '';
    return /^(Vertex |Fragment |Link )Shader failed:/.test(message);
}

/**
 * What the factory hands back in place of a program that would not build:
 * a program that is still compiling. Every Phaser caller already reads that
 * as "not ready, skip this draw" (`ProgramManager.getCurrentProgramSuite`
 * returns null, and each render node draws nothing that frame), which is
 * the one way to draw without the effect rather than throw from inside the
 * frame step. A throw there stops Phaser's loop for good, since
 * `RequestAnimationFrame.step` asks for the next frame after the callback.
 */
const NOT_BUILT = Object.freeze({ compiling: true, checkParallelCompile: () => undefined });

type GetShaderProgram = (base: { name?: string }, additions?: unknown[], features?: string[]) => unknown;

/**
 * Catch a shader program the GPU would not build. `onFailed` hears each
 * one; the draws that needed it are skipped. A program that failed on a
 * live context is never tried again in this game (a driver that cannot
 * compile it now will not on the next frame, and retrying would recompile
 * every frame); one that failed on a lost context is tried again, since
 * Phaser rebuilds everything when the context comes back. Any other throw
 * passes through. Returns the undo; a renderer without the factory
 * (Canvas) is left alone.
 */
export function guardShaderPrograms(
    renderer: object | null | undefined,
    onFailed: (failure: ShaderFailure) => void,
): () => void {
    const target = renderer as
        | {
              gl?: WebGlContext | null;
              shaderProgramFactory?: { getShaderProgram?: GetShaderProgram; getKey?: GetShaderProgram };
          }
        | null
        | undefined;
    const factory = target?.shaderProgramFactory;
    const original = factory?.getShaderProgram;
    if (!factory || typeof original !== 'function') return () => undefined;
    const failed = new Set<string>();
    const keyOf = (args: Parameters<GetShaderProgram>): string => {
        try {
            const key = factory.getKey?.(...args);
            if (typeof key === 'string') return key;
        } catch {
            // The base name below.
        }
        return args[0]?.name ?? 'unknown';
    };
    const guarded: GetShaderProgram = function (this: unknown, ...args) {
        const key = keyOf(args);
        if (failed.has(key)) return NOT_BUILT;
        try {
            return original.apply(this, args);
        } catch (error) {
            if (!isShaderBuildError(error)) throw error;
            let contextLost = true;
            try {
                contextLost = target?.gl?.isContextLost() ?? true;
            } catch {
                // A context that cannot answer is as good as lost.
            }
            if (!contextLost) failed.add(key);
            onFailed({ program: key, contextLost, error: describeError(error) });
            return NOT_BUILT;
        }
    };
    factory.getShaderProgram = guarded;
    return () => {
        if (factory.getShaderProgram === guarded) factory.getShaderProgram = original;
    };
}

/**
 * The handled report for a shader failure, or null when this one says
 * nothing new: once per program on a live context, and once per game for
 * a lost one (a lost context fails every program the next frame asks for).
 */
export function shaderFailureReport(
    failure: ShaderFailure,
    renderer: string | null,
    reported: Set<string>,
): { where: string; message: string; tags: Record<string, string> } | null {
    const dedupe = failure.contextLost ? '(context lost)' : failure.program;
    if (reported.has(dedupe)) return null;
    reported.add(dedupe);
    return {
        where: 'shader-build-failed',
        message: failure.contextLost
            ? 'A shader program failed while the WebGL context was lost'
            : 'A shader program would not build; drawing without it',
        tags: {
            program: tag(failure.program),
            context_lost: String(failure.contextLost),
            gpu_renderer: tag(renderer ?? 'unknown'),
            error: tag(failure.error),
        },
    };
}
