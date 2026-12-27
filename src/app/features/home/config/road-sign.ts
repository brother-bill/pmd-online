/**
 * The road's sign picture: a 40² frame whose posts meet their painted shadow
 * on `feetRow` (read off the sheet: the art fills rows 0–30 and the shadow's
 * middle is 28), so that row, not the frame's empty bottom, stands on the
 * ground.
 */
export const PLOT_SIGN_ART = { image: 'objects/Sign.None.png', w: 40, h: 40, feetRow: 28 } as const;
