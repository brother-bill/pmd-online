import { InjectionToken } from '@angular/core';

import type { FigurePicture, FigureSnapshotRequest } from '../../../shared/lib/pokemon-sprite/figure-snapshot';
import type { Direction8 } from '../../../shared/types/grid';

/**
 * A picture of a Pokémon in what it wears, drawn by the running game, for a
 * surface that has no Phaser scene of its own (parent #7316: the wardrobe
 * dialog, one picture per facing).
 *
 * Only Phaser draws accessories (`snapshotFigurePicture`), and a dialog under
 * `shared/` cannot reach a scene. So it injects `FIGURE_SNAPSHOT`, and the
 * shell (`provideFigureSnapshot()` in `app.config.ts`) says what it really
 * is: `snapshotFigurePicture` on the game's running scene. Without that
 * provider the token resolves `null` for every request, which is what a spec
 * or a tool with no game wants, and what a caller already handles by showing
 * the portrait (`loadSpeciesPortraitUrl`).
 */

/** What to draw, facing a given way: the request `snapshotFigurePicture` takes, its facing required. */
export type FigureSnapshotFacingRequest = FigureSnapshotRequest & { facing: Direction8 };

/**
 * Resolve to a PNG of the figure and where it lies (`FigurePicture`), or
 * `null` when the game cannot draw one (no game, no running scene, a
 * headless renderer, a sheet that did not load). Never rejects.
 */
export type FigureSnapshot = (request: FigureSnapshotFacingRequest) => Promise<FigurePicture | null>;

const NO_FIGURE: FigureSnapshot = () => Promise.resolve(null);

export const FIGURE_SNAPSHOT = new InjectionToken<FigureSnapshot>('FIGURE_SNAPSHOT', {
    providedIn: 'root',
    factory: () => NO_FIGURE,
});
