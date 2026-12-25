import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import type { FakeTileContainer } from '../../../../../testing/dungeon-tile-scene.fake';
import { breakWall } from '../wall-break/wall-break';
import { SimpleDungeonRenderer } from './simple-dungeon-renderer';
import { DungeonTileSelector } from './dungeon-tile-selector';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';

/**
 * `SimpleDungeonRenderer`: the full draw and the 3x3 retile a broken wall
 * asks for (`lib/wall-break`). The retile's contract is that it leaves the
 * renderer exactly where a full `renderTiles` of the mutated map would: same
 * DTEF index, section and variant in every cell, same data-manager entries,
 * same sprites in the same container order. Each case checks the retile
 * against that full render on a second renderer, not against hand-typed
 * frame numbers.
 */

const ATLAS = 'test-atlas';

/** A one-tile corridor through solid rock, with a pool south of it. */
const CORRIDOR = [
    '#########',
    '#########',
    '#.......#',
    '#########',
    '##~~#####',
    '#########',
    '#########',
];

function renderer(tiles: Tile[][]): { renderer: SimpleDungeonRenderer; container: FakeTileContainer } {
    const fake = fakeTileScene(ATLAS, dtefAtlasFrames());
    const r = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', ATLAS);
    // The renderer's own container is the first the scene hands out.
    const container = fake.containers[0];
    r.renderTiles(tiles);
    return { renderer: r, container };
}

/** What a container draws, in draw order. */
function drawn(container: FakeTileContainer): string[] {
    return container.list.map(o => `${o.kind}@${o.x},${o.y} ${o.frame} d${o.depth}${o.playing ? ` ${o.playing}` : ''}`);
}

/** Every cell's data-manager entry. */
function cells(r: SimpleDungeonRenderer, tiles: Tile[][]): unknown[] {
    const out: unknown[] = [];
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[0].length; y++) out.push({ x, y, ...r.getDataManager().getTileAt(x, y) });
    }
    return out;
}

/** The DTEF index the selector gives a cell of `tiles`. */
function indexAt(tiles: Tile[][], x: number, y: number): number {
    return new DungeonTileSelector().getTileIndexFromNeighbors(x, y, tiles);
}

const TILE = DungeonConfig.TILE.TILE_SIZE;

/** The sprite of `kind` drawn at cell (x, y). */
function drawnAt(container: FakeTileContainer, kind: 'image' | 'sprite', x: number, y: number) {
    return container.list.find(o => o.kind === kind && o.x === x * TILE && o.y === y * TILE);
}

const SECTIONS = ['wall', 'secondary', 'floor'];

describe('SimpleDungeonRenderer.retileAround', () => {
    it('breaking a corridor wall leaves the cell and its 8 neighbors as a full render of the mutated map draws them', () => {
        const tiles = tilesFromRows(CORRIDOR);
        const live = renderer(tiles);
        const before = drawn(live.container);
        const at = { x: 4, y: 3 };

        expect(breakWall(tiles, at)).toHaveLength(9);
        live.renderer.retileAround(at, tiles);

        const fresh = renderer(tiles);
        expect(drawn(live.container)).toEqual(drawn(fresh.container));
        expect(cells(live.renderer, tiles)).toEqual(cells(fresh.renderer, tiles));

        // ...and it is a real change, not two renders of the same map: the
        // broken cell went from rock to floor, and the corridor above it
        // grew a south opening.
        expect(drawn(live.container)).not.toEqual(before);
        for (let x = 3; x <= 5; x++) {
            for (let y = 2; y <= 4; y++) {
                const { type, variant } = live.renderer.getDataManager().getTileAt(x, y)!;
                expect(drawnAt(live.container, 'image', x, y)?.frame, `cell ${x},${y}`).toBe(
                    `tileset_${variant}_${SECTIONS[type]}_${indexAt(tiles, x, y)}`,
                );
            }
        }
        expect(live.renderer.getDataManager().getTileAt(4, 3)!.type).toBe(2);
    });

    it('destroys the replaced sprites, animations included, and keeps one sprite set per cell', () => {
        const tiles = tilesFromRows(CORRIDOR);
        const live = renderer(tiles);
        // (4, 2) is a plain horizontal corridor: floor index 4, animated in
        // this atlas. Once (4, 3) opens below it, it is not index 4 any more.
        const animated = drawnAt(live.container, 'sprite', 4, 2);
        expect(animated).toBeDefined();
        const old = [...live.container.list];

        breakWall(tiles, { x: 4, y: 3 });
        live.renderer.retileAround({ x: 4, y: 3 }, tiles);

        expect(animated!.destroyed).toBe(true);
        expect(drawnAt(live.container, 'sprite', 4, 2)).toBeUndefined();
        const replaced = old.filter(o => !live.container.list.includes(o));
        expect(replaced.length).toBeGreaterThanOrEqual(9);
        expect(replaced.every(o => o.destroyed && !o.parentContainer)).toBe(true);
        expect(live.container.list.every(o => !o.destroyed)).toBe(true);
        expect(live.container.list.filter(o => o.kind === 'image')).toHaveLength(tiles.length * tiles[0].length);
    });

    it('records breakability in the data manager by the wall-break rule', () => {
        const tiles = tilesFromRows([
            '#####',
            '#.U.#',
            '#.X.#',
            '#.#.#',
            '#####',
        ]);
        const dm = renderer(tiles).renderer.getDataManager();
        expect(dm.getTileAt(2, 3)!.breakable).toBe(true);
        expect(dm.getTileAt(2, 1)!.breakable).toBe(false); // unbreakable
        expect(dm.getTileAt(2, 2)!.breakable).toBe(false); // impassable
        expect(dm.getTileAt(0, 2)!.breakable).toBe(false); // border
        expect(dm.getTileAt(1, 1)!.breakable).toBe(false); // floor
    });

    it('updates breakability with the retile: a broken wall is not breakable again', () => {
        const tiles = tilesFromRows(CORRIDOR);
        const live = renderer(tiles);
        expect(live.renderer.getDataManager().getTileAt(4, 3)!.breakable).toBe(true);
        breakWall(tiles, { x: 4, y: 3 });
        live.renderer.retileAround({ x: 4, y: 3 }, tiles);
        expect(live.renderer.getDataManager().getTileAt(4, 3)!.breakable).toBe(false);
    });
});

describe('SimpleDungeonRenderer.drawnCells and layOver', () => {
    it('lists every drawn cell with its frame and whether it is open floor, and lays a picture over them all', () => {
        const tiles = tilesFromRows(CORRIDOR);
        const { renderer: r, container } = renderer(tiles);
        const listed = r.drawnCells();
        expect(listed).toHaveLength(tiles.length * tiles[0].length);
        expect(listed.filter(cell => cell.floor).map(({ x, y }) => `${x},${y}`)).toEqual(
            [1, 2, 3, 4, 5, 6, 7].map(x => `${x},2`),
        );
        expect(listed.find(cell => cell.x === 2 && cell.y === 2)!.frame).toBe(drawnAt(container, 'image', 2, 2)!.frame);
        const picture = { kind: 'image' } as unknown as Phaser.GameObjects.Image;
        r.layOver(picture);
        expect(container.list[container.list.length - 1]).toBe(picture);
    });
});
