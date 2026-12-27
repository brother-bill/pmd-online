/**
 * "Play with simple graphics" pressed after a game was already running (its
 * WebGL context lost for good, `webgl-context-watch.ts`): the Canvas game
 * starts from a fresh page, and this carries the choice over that one
 * reload. sessionStorage, so it is this tab's only, and read once, so the
 * reload after it tries WebGL again.
 */
export const SIMPLE_GRAPHICS_REQUEST_KEY = 'pmd-simple-graphics-once';

/** Ask the next page load in this tab to start on Canvas. Storage a browser refuses leaves a plain reload. */
export function requestSimpleGraphics(): void {
    try {
        sessionStorage.setItem(SIMPLE_GRAPHICS_REQUEST_KEY, '1');
    } catch {
        // The reload probes WebGL and shows the page again if it is still gone.
    }
}

/** Whether this load was asked to start on Canvas; asking spends it. */
export function takeSimpleGraphicsRequest(): boolean {
    try {
        const asked = sessionStorage.getItem(SIMPLE_GRAPHICS_REQUEST_KEY) === '1';
        sessionStorage.removeItem(SIMPLE_GRAPHICS_REQUEST_KEY);
        return asked;
    } catch {
        return false;
    }
}
