/**
 * Is the picture on the game's canvas black? Read off the GPU, because a
 * texture that was never uploaded, a lost one, or a draw the driver dropped
 * all end the same way, with no error and no event to hear.
 *
 * Call it inside Phaser's `POST_RENDER` (`PHASER_POST_RENDER`): the drawing
 * buffer is not preserved, so a later read sees nothing. Each read waits for
 * the GPU, so it takes three one-pixel-high lines, and callers ask rarely.
 */

/** The sum of a pixel's red, green and blue under which it counts as black: night is never this dark. */
export const BLACK_PIXEL_SUM = 12;

/** Where the three lines cross the picture, as shares of its height. */
const LINES = [0.3, 0.5, 0.7] as const;

interface ReadableRenderer {
    readonly gl?: WebGLRenderingContext | null;
}

/** True when every pixel read is black; null when it cannot be read (Canvas, a lost context). */
export function pictureIsBlack(renderer: object | null | undefined): boolean | null {
    const gl = (renderer as ReadableRenderer | null | undefined)?.gl;
    if (!gl) return null;
    try {
        if (gl.isContextLost()) return null;
        const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
        if (!width || !height) return null;
        const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const line = new Uint8Array(width * 4);
        try {
            return LINES.every(share => {
                gl.readPixels(0, Math.floor(height * share), width, 1, gl.RGBA, gl.UNSIGNED_BYTE, line);
                return lineIsBlack(line);
            });
        } finally {
            gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
        }
    } catch {
        return null;
    }
}

function lineIsBlack(line: Uint8Array): boolean {
    for (let i = 0; i < line.length; i += 4) {
        if (line[i] + line[i + 1] + line[i + 2] >= BLACK_PIXEL_SUM) return false;
    }
    return true;
}

/** The parts of a Phaser camera that decide whether it shows anything. */
export interface ShuttableCamera {
    readonly alpha: number;
    readonly visible?: boolean;
    readonly fadeEffect?: object;
}

/** How far down the camera's fade is, 0 to 1, and whether it is still moving. Phaser's types leave `alpha` out. */
export function cameraFade(camera: ShuttableCamera | null | undefined): { readonly alpha: number; readonly isRunning: boolean } {
    const fade = camera?.fadeEffect as { alpha?: number; isRunning?: boolean } | undefined;
    return { alpha: fade?.alpha ?? 0, isRunning: fade?.isRunning === true };
}

/** The camera itself shows nothing: at alpha 0, hidden, or under a fade that has ended fully down. */
export function cameraShut(camera: ShuttableCamera | null | undefined): boolean {
    if (!camera) return false;
    const fade = cameraFade(camera);
    return camera.alpha === 0 || camera.visible === false || (!fade.isRunning && fade.alpha >= 1);
}
