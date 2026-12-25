/**
 * A texture or a shader program Phaser could not build because the context
 * was going away, caught instead of thrown (Sentry, 2026-12-25):
 *
 * - **PMD-ONLINE-H1** (iOS 17): Phaser 4.2.1's
 *   `WebGLTextureWrapper.createResource` asks `isContextLost()`, then writes
 *   `__SPECTOR_Metadata` onto what `createTexture()` gave it. WebGL gives
 *   null once the context is lost, which can happen between the two calls.
 * - **PMD-ONLINE-3M** (Android): `Vertex Shader failed:` with an empty log
 *   out of `dispatchContextRestored`. The context was lost AGAIN while
 *   Phaser was rebuilding after the last loss, and every status read on a
 *   lost context says "failed". The throw ended the restore half done.
 *
 * Phaser rebuilds every wrapper it lists on the next restore, so, as for
 * framebuffers (`webgl-framebuffer-guard.ts`), construction is let finish
 * and the rest is left to that. Until then a texture is null, which draws
 * nothing, and a program reads "still compiling", which every Phaser caller
 * skips a draw for. A context that never comes back is
 * `webgl-context-watch.ts`'s.
 */
import { describeError, isShaderBuildError, type ShaderFailure } from './webgl-support';
import { contextLostOf, guardWrapperResources } from './webgl-wrapper-guard';

/** What the guard heard: one texture Phaser could not build. */
export interface TextureFailure {
    /** False when the browser gave no texture before it admitted the loss. */
    readonly contextLost: boolean;
    readonly error: string;
    readonly width: number;
    readonly height: number;
}

/**
 * Every wrapper a guard let finish with nothing built, until its
 * `createResource` works. Marks the wrapper itself, so it speaks for no
 * other game.
 */
const unbuilt = new WeakSet<object>();

/** Whether this renderer still lists a texture or program that was never built (or rebuilt). */
export function hasUnbuiltResources(renderer: object | null | undefined): boolean {
    const lists = renderer as { glTextureWrappers?: object[]; glProgramWrappers?: object[] } | null | undefined;
    const waiting = (wrapper: object) => unbuilt.has(wrapper);
    return !!lists?.glTextureWrappers?.some(waiting) || !!lists?.glProgramWrappers?.some(waiting);
}

/** The parts of a `WebGLTextureWrapper` the guard touches. */
interface TextureWrapperLike {
    webGLTexture: unknown;
    __SPECTOR_Metadata?: unknown;
    width?: number;
    height?: number;
}

/** The write onto a null texture; every engine's message names the property. */
function isMissingTextureError(error: unknown): boolean {
    return error instanceof TypeError && error.message.includes('__SPECTOR_Metadata');
}

/**
 * Phaser names every texture right after making it (`TextureSource.init`,
 * `Text.updateText`), through a setter that writes onto the GL texture and
 * so throws on null, whether the guard or Phaser's own lost-context return
 * left it null. While it is null the name is only kept, and
 * `createResource` puts it on the texture it builds.
 */
function keepNameWhileMissing(wrapper: TextureWrapperLike): void {
    if (wrapper.webGLTexture !== null) {
        Reflect.deleteProperty(wrapper, 'spectorMetadata');
        return;
    }
    Object.defineProperty(wrapper, 'spectorMetadata', {
        configurable: true,
        enumerable: true,
        get: () => wrapper.__SPECTOR_Metadata,
        set: (value: unknown) => {
            wrapper.__SPECTOR_Metadata = value;
        },
    });
}

/**
 * Let `renderer`'s textures be constructed, and rebuilt, on a context that
 * is lost or gives no texture. `onFailed` hears each. Any other throw on a
 * live context passes through, the browser's SecurityError among them
 * (`guardTextureUploads` answers that one). Returns the undo.
 */
export function guardTextures(
    wrapperPrototype: object | null | undefined,
    renderer: object | null | undefined,
    onFailed: (failure: TextureFailure) => void,
): () => void {
    return guardWrapperResources<TextureWrapperLike>(wrapperPrototype, renderer, {
        failed: (wrapper, error) => {
            const contextLost = !renderer || contextLostOf(renderer);
            if (!contextLost && !isMissingTextureError(error)) return false;
            // On a restore this is still the lost context's texture.
            wrapper.webGLTexture = null;
            unbuilt.add(wrapper);
            keepNameWhileMissing(wrapper);
            onFailed({
                contextLost,
                error: describeError(error),
                width: wrapper.width ?? 0,
                height: wrapper.height ?? 0,
            });
            return true;
        },
        built: wrapper => {
            unbuilt.delete(wrapper);
            keepNameWhileMissing(wrapper);
        },
    });
}

/** The parts of a `WebGLProgramWrapper` the guard touches. */
interface ProgramWrapperLike {
    compiling?: boolean;
    vertexSource?: string;
    checkParallelCompile?: () => void;
}

/** The factory's key for this program, which it writes into the source (`ShaderProgramFactory.createShaderProgram`). */
function programName(wrapper: ProgramWrapperLike): string {
    return /#define SHADER_NAME (\S+?)__VERTEX/.exec(wrapper.vertexSource ?? '')?.[1] ?? 'unknown';
}

/**
 * Let `renderer`'s shader programs be constructed on a lost context, and
 * its restore run to the end whatever a program does in it: one that built
 * before and will not now is the context's trouble, even where the browser
 * does not say "lost" yet. `onFailed` hears each. A program that fails when
 * first made on a live context still throws, to `guardShaderPrograms`,
 * which never tries it again. Returns the undo.
 */
export function guardPrograms(
    wrapperPrototype: object | null | undefined,
    renderer: object | null | undefined,
    onFailed: (failure: ShaderFailure) => void,
): () => void {
    return guardWrapperResources<ProgramWrapperLike>(wrapperPrototype, renderer, {
        failed: (wrapper, error) => {
            const contextLost = !renderer || contextLostOf(renderer);
            const listed = (renderer as { glProgramWrappers?: object[] } | null | undefined)?.glProgramWrappers;
            const rebuilding = listed?.includes(wrapper) ?? false;
            if (!contextLost && !(rebuilding && isShaderBuildError(error))) return false;
            unbuilt.add(wrapper);
            // "Still compiling": its draws are skipped. The poll is taken off
            // because a lost context answers it "done", which throws again.
            wrapper.compiling = true;
            wrapper.checkParallelCompile = () => undefined;
            onFailed({ program: programName(wrapper), contextLost, error: describeError(error) });
            return true;
        },
        built: wrapper => {
            unbuilt.delete(wrapper);
            Reflect.deleteProperty(wrapper, 'checkParallelCompile');
        },
    });
}

/** Sentry keeps a tag value to 200 characters. */
const TAG_MAX = 200;

/** The handled report for a texture failure, once per game: every texture made in the same gap fails the same way. */
export function textureFailureReport(
    failure: TextureFailure,
    reported: Set<string>,
): { where: string; message: string; tags: Record<string, string> } | null {
    if (reported.has('texture')) return null;
    reported.add('texture');
    return {
        where: 'texture-failed',
        message: 'A texture could not be made while the WebGL context was lost',
        tags: {
            context_lost: String(failure.contextLost),
            size: `${failure.width}x${failure.height}`,
            error: failure.error.slice(0, TAG_MAX),
        },
    };
}
