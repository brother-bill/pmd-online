import { Injectable, inject, type Provider } from '@angular/core';
import type Phaser from 'phaser';

import {
    FIGURE_SNAPSHOT,
    type FigureSnapshotFacingRequest,
} from '../../core/services/figure-snapshot/figure-snapshot';
import { snapshotFigurePicture, type FigurePicture } from '../../shared/lib/pokemon-sprite/figure-snapshot';
import { PokemonLoaderService } from '../../shared/lib/pokemon-sprite/pokemon-loader.service';

/**
 * The real side of `FIGURE_SNAPSHOT` (parent #7316): `snapshotFigurePicture`
 * on the running game's top running scene, with the loader every scene
 * injects (`PokemonLoaderService` is a root singleton, so it is the scenes' own and
 * its cache is the one a town ghost already holds the sheet in).
 *
 * The game host (`PhaserGameComponent`) hands its `Phaser.Game` over once
 * `startGame` has built it and takes it back on teardown, so a request
 * between games, or after one stopped, resolves `null`.
 */

/** Draws a figure on a scene: `snapshotFigurePicture`, or a spec's stand-in. */
export type FigureDraw = (
    scene: Phaser.Scene,
    loader: PokemonLoaderService,
    request: FigureSnapshotFacingRequest,
) => Promise<FigurePicture | null>;

/** What of a `Phaser.Game` this reads. */
export type FigureSnapshotGame = Pick<Phaser.Game, 'renderer'> & {
    scene: Pick<Phaser.Game['scene'], 'getScenes'>;
};

/**
 * Draw `request` on `game`'s top running scene, or resolve `null`: no game
 * (none built yet, or the host let it go on teardown), a headless one (Phaser
 * builds no renderer for it, so there is nothing to draw a texture with), no
 * running scene (a game between scenes, or one whose scenes were shut down),
 * or a draw that failed (`snapshotFigurePicture` already answers null for a scene
 * that closed while the sheet loaded). Never rejects.
 */
export async function snapshotOnGame(
    game: FigureSnapshotGame | null,
    loader: PokemonLoaderService,
    request: FigureSnapshotFacingRequest,
    draw: FigureDraw = snapshotFigurePicture,
): Promise<FigurePicture | null> {
    if (!game || !game.renderer) return null;
    // Running only (`Systems.isActive`), the top of the stack first.
    const scene = game.scene.getScenes(true, true)[0];
    if (!scene) return null;
    try {
        return await draw(scene, loader, request);
    } catch {
        return null;
    }
}

/** Holds the running game for `FIGURE_SNAPSHOT`; the game host attaches it. */
@Injectable({ providedIn: 'root' })
export class FigureSnapshotHost {
    private readonly loader = inject(PokemonLoaderService);
    private game: FigureSnapshotGame | null = null;

    /** The game `startGame` built. Returns how to let it go (teardown). */
    attach(game: FigureSnapshotGame): () => void {
        this.game = game;
        return () => {
            if (this.game === game) this.game = null;
        };
    }

    snapshot(request: FigureSnapshotFacingRequest): Promise<FigurePicture | null> {
        return snapshotOnGame(this.game, this.loader, request);
    }
}

/** The figure pictures come from the running game (`FIGURE_SNAPSHOT`). Provided once, in `app.config.ts`. */
export function provideFigureSnapshot(): Provider {
    return {
        provide: FIGURE_SNAPSHOT,
        useFactory: () => {
            const host = inject(FigureSnapshotHost);
            return (request: FigureSnapshotFacingRequest) => host.snapshot(request);
        },
    };
}
