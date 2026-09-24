/**
 * How many DEVICE pixels the lake's canvas covers (F3D-7).
 *
 * `devicePixelContentBoxSize` is the exact answer where it is right, and the
 * only one that lands the pixel-snapped billboard (D7) on whole device
 * pixels. It is not always right: inside the pond's CDK pane — CSS `zoom`,
 * screen space — Chromium under a mobile DPR reported 304x278 for a canvas
 * painting 318x292 CSS px at DPR 3 (955x877 device px), i.e. zoomed CSS
 * pixels rather than device ones, and the lake drew a 203x185 buffer
 * stretched over it. At 1080p it came back 35 px short on each axis.
 *
 * So the painted rect times the DPR is the reference, and the observer's
 * integers are taken only when they agree with it to within `TOLERANCE`.
 * The rect includes the pane's zoom and, for the 140 ms of the dialog's
 * pop-in only, its scale; the tab mounts after that has settled.
 */

export interface DeviceSize {
    readonly width: number;
    readonly height: number;
}

/** A mismatch past this share of the reference means the observer is not in device px. */
const TOLERANCE = 0.02;

function agrees(reported: number, reference: number): boolean {
    return Math.abs(reported - reference) <= Math.max(1, reference * TOLERANCE);
}

export function lakeCanvasDevicePixels(
    paintedCss: { readonly width: number; readonly height: number },
    devicePixelRatio: number,
    reported?: { readonly inlineSize: number; readonly blockSize: number },
): DeviceSize {
    const width = paintedCss.width * devicePixelRatio;
    const height = paintedCss.height * devicePixelRatio;
    if (reported && agrees(reported.inlineSize, width) && agrees(reported.blockSize, height)) {
        return { width: reported.inlineSize, height: reported.blockSize };
    }
    return { width: Math.round(width), height: Math.round(height) };
}
