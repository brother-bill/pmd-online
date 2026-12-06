import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { waitForSceneRevealed } from './scene-reveal';

/**
 * What the square has on screen, read in one frame: the check that a page
 * which came back into a party (a reload's rejoin, a dropped link) shows the
 * whole square and not just its ground.
 *
 * Players reported exactly that on 2026-12-03 (Discord #chat): after the
 * "Rejoined party" banner the square showed only paths, grass and the river,
 * with no buildings, keepers, peers or their own sprite. Square v5's painting
 * is the ground alone; its buildings and trees are separate objects cut from
 * its atlas (`HubWorldScene.createSquareV5Objects`), and every Pokémon is a
 * sheet of its own. So "a bare map" is the painting standing while those are
 * missing, and each of them is counted here:
 *
 *  - `v5Objects`: display objects drawn from a square-v5 texture (the
 *    buildings, trees, lanterns and plants). Zero is legitimate only when v5
 *    itself was not on the CDN and the shipped square, whose painting has its
 *    buildings in it, stood in (`pickSquareLayout`), which is why the check
 *    compares against the same page before the reload rather than a constant.
 *  - `stations`: the station table (`hubStations`), keepers included.
 *  - `missing`: display objects on Phaser's `__MISSING` texture.
 *  - `walker`: the leader's sprite, its texture and the size of its frame.
 *  - `ghosts`: how many peers are drawn on the map (`worldGhosts`).
 *  - `loopFrame`: Phaser's frame counter, read twice by `expectSquareStaged`,
 *    because a loop that stopped leaves its last picture on the canvas.
 */
export interface SquareStaging {
    scene: string | null;
    stations: number | null;
    v5Objects: number;
    missing: number;
    walker: { texture: string | null; frameWidth: number } | null;
    ghosts: number;
    loopFrame: number | null;
}

export function readSquareStaging(page: Page): Promise<SquareStaging> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const stations = api.hubStations() as { stations?: unknown[] } | null;
        const walker = api.walkerBody() as { textureKey?: string; frame?: { w?: number } } | null;
        const loop = api.phaserLoop() as { frame: number } | null;
        return {
            scene: api.currentScene() as string | null,
            stations: stations?.stations?.length ?? null,
            v5Objects: (api.sceneTextures('square-v5') as string[]).length,
            missing: (api.sceneTextures('__MISSING') as string[]).length,
            walker: walker ? { texture: walker.textureKey ?? null, frameWidth: walker.frame?.w ?? 0 } : null,
            ghosts: (api.worldGhosts() as unknown[]).length,
            loopFrame: loop?.frame ?? null,
        };
    });
}

/** Is the walker drawn from a loaded sheet (not one of Phaser's `__` stand-ins), with a real frame? */
export function walkerOnSheet(staging: SquareStaging): boolean {
    const walker = staging.walker;
    return !!walker?.texture && !walker.texture.startsWith('__') && walker.frameWidth > 0;
}

/** The reading as counts and booleans only, for a results file that records nothing else. */
export function stagingCounts(staging: SquareStaging) {
    return {
        scene: staging.scene,
        stations: staging.stations,
        v5Objects: staging.v5Objects,
        missing: staging.missing,
        ghosts: staging.ghosts,
        walkerOnSheet: walkerOnSheet(staging),
    };
}

/**
 * The square is built, revealed and drawing everything it drew `before` (the
 * same page's reading from before it left, its peers' ghosts included), with
 * the walker on a real sheet, nothing on `__MISSING`, and the game loop still
 * stepping.
 */
export async function expectSquareStaged(
    page: Page,
    where: string,
    before: SquareStaging,
): Promise<SquareStaging> {
    await waitForSceneRevealed(page, where);
    // The keepers and ghosts join as their sheets arrive, after the reveal:
    // polled as state, for as long as a sprite file's own bound (20s) and a
    // margin.
    await expect
        .poll(async () => stagingCounts(await readSquareStaging(page)), {
            message: `${where}: the square is not staged as it was before`,
            timeout: 30_000,
        })
        .toEqual({
            scene: 'HubWorldScene',
            stations: before.stations,
            v5Objects: before.v5Objects,
            missing: 0,
            ghosts: before.ghosts,
            walkerOnSheet: true,
        });
    const first = await readSquareStaging(page);
    await expect
        .poll(async () => (await readSquareStaging(page)).loopFrame, { message: `${where}: the Phaser loop stopped` })
        .toBeGreaterThan(first.loopFrame ?? 0);
    return readSquareStaging(page);
}
