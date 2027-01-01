import { webglRendererName } from './software-renderer';

/** What a WebGL context said about itself while it could still be asked. */
export interface GpuLimits {
    readonly name: string | null;
    readonly textureMax: number;
    readonly renderbufferMax: number;
    readonly textureUnits: number;
    /** `highp` floats in a fragment shader: some phones have none. */
    readonly highp: boolean;
}

/** Each renderer's answer, kept because a lost context answers nothing. */
const known = new WeakMap<object, GpuLimits>();

/**
 * This renderer's GPU and its limits. Ask once while the context is healthy
 * (the game host does, as the game is made), and the answer is still there
 * for a report after the context is gone. Null on the Canvas renderer, or
 * when the first ask comes too late.
 */
export function gpuLimits(renderer: object | null | undefined): GpuLimits | null {
    if (!renderer) return null;
    const held = known.get(renderer);
    if (held) return held;
    const gl = (renderer as { gl?: WebGLRenderingContext | null }).gl;
    try {
        if (!gl || gl.isContextLost()) return null;
        const limits: GpuLimits = {
            name: webglRendererName(gl),
            textureMax: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
            renderbufferMax: Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
            textureUnits: Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)),
            highp: (gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ?? 0) > 0,
        };
        known.set(renderer, limits);
        return limits;
    } catch {
        return null;
    }
}
