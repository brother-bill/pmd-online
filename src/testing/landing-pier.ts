/** The Landing's pier on `south.json`: the walkway off the beach and the arms across its end. */
export const LANDING_PIER = {
    walkway: { x: 453, y: 410, w: 54, h: 178 },
    arms: { x: 291, y: 588, w: 378, h: 42 },
} as const;

/** Is somebody whose sprite is at `at` on the boards (their feet are)? */
export function onLandingPier(at: { readonly x: number; readonly y: number }): boolean {
    const feetY = at.y + 8;
    return Object.values(LANDING_PIER).some(({ x, y, w, h }) => at.x >= x && at.x <= x + w && feetY >= y && feetY <= y + h);
}
