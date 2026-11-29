/**
 * The picture a canvas holds right now, copied onto a 2D canvas of its own,
 * or null when it cannot be read (no 2D context here, a zero-size canvas, a
 * tainted or lost one).
 *
 * A WebGL canvas made without `preserveDrawingBuffer` (every 3D view's) can
 * only be read in the same task that drew it: once the frame is composited
 * its drawing buffer is cleared, and a later copy is black (measured in
 * Chromium, 2026-11-29). So the caller renders a frame first and copies at
 * once: `ThreeStage.snapshot` and `Camp3dScene.snapshot` do exactly that.
 *
 * `maxPixels` bounds the copy's size: it is shown dimmed under a loading
 * indicator for a second or two (`View3dHandoverService`), so a 4K canvas
 * need not be held at 4K.
 */
export function copyCanvasPicture(source: HTMLCanvasElement, maxPixels = 2_000_000): HTMLCanvasElement | null {
    const width = source.width;
    const height = source.height;
    if (!(width > 0 && height > 0)) return null;
    const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)));
    try {
        const copy = source.ownerDocument.createElement('canvas');
        copy.width = Math.max(1, Math.round(width * scale));
        copy.height = Math.max(1, Math.round(height * scale));
        const context = copy.getContext('2d');
        if (!context) return null;
        context.drawImage(source, 0, 0, copy.width, copy.height);
        return copy;
    } catch {
        return null;
    }
}

/**
 * `render` a frame onto `canvas`, then copy it in the same task
 * (`copyCanvasPicture` says why it must be): a 3D view's picture for a
 * Decorate swap to hold (`ThreeStage.snapshot`, `Camp3dScene.snapshot`).
 * Null when the render throws or the copy cannot be read.
 */
export function renderAndCopy(render: () => void, canvas: HTMLCanvasElement): HTMLCanvasElement | null {
    try {
        render();
    } catch {
        return null;
    }
    return copyCanvasPicture(canvas);
}
