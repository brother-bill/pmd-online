import type { Scene } from 'phaser';
import { Tile, TerrainType } from '../app/shared/lib/floor-generator';

/**
 * A Phaser `Scene` test double for the dungeon tile renderer
 * (`SimpleDungeonRenderer` + `DungeonTileset`): `add.container`,
 * `add.image`, `add.sprite`, an atlas in the texture registry and the
 * animation registry. Not a second `vi.mock('phaser', …)` (that is
 * `phaser.mock.ts`); a plain object shaped like the slice of `Scene` the
 * tileset touches.
 *
 * The container is real where the renderer depends on it: a child's
 * `destroy()` takes it out of its container's list, as Phaser's
 * `Container.onChildDestroyed` does, and `addAt` / `getIndex` act on that
 * list. So a spec can compare the draw order of two renders.
 */

export interface FakeTileObject {
    kind: 'image' | 'sprite';
    x: number;
    y: number;
    texture: string;
    /** The atlas frame (`add.image`'s 4th argument); a sprite starts on none. */
    frame: string;
    depth: number;
    scale: number;
    destroyed: boolean;
    /** The animation key a sprite was told to play. */
    playing?: string;
    parentContainer?: FakeTileContainer;
    setOrigin(): FakeTileObject;
    setScale(scale: number): FakeTileObject;
    setDepth(depth: number): FakeTileObject;
    play(key: string): FakeTileObject;
    destroy(): void;
}

export interface FakeTileContainer {
    x: number;
    y: number;
    readonly list: FakeTileObject[];
    destroyed: boolean;
    add(child: FakeTileObject | FakeTileObject[]): FakeTileContainer;
    addAt(child: FakeTileObject | FakeTileObject[], index?: number): FakeTileContainer;
    getIndex(child: FakeTileObject): number;
    setPosition(x: number, y: number): FakeTileContainer;
    destroy(): void;
}

export interface FakeTileScene {
    scene: Scene;
    /** Every container `add.container` handed out, in order. */
    readonly containers: FakeTileContainer[];
    /** Animation keys currently registered. */
    readonly anims: Set<string>;
}

function makeObject(kind: FakeTileObject['kind'], x: number, y: number, texture: string, frame = ''): FakeTileObject {
    const object: FakeTileObject = {
        kind,
        x,
        y,
        texture,
        frame,
        depth: 0,
        scale: 1,
        destroyed: false,
        setOrigin: () => object,
        setScale(scale) {
            object.scale = scale;
            return object;
        },
        setDepth(depth) {
            object.depth = depth;
            return object;
        },
        play(key) {
            object.playing = key;
            return object;
        },
        destroy() {
            object.destroyed = true;
            const parent = object.parentContainer;
            if (parent) {
                const index = parent.list.indexOf(object);
                if (index >= 0) parent.list.splice(index, 1);
                object.parentContainer = undefined;
            }
        },
    };
    return object;
}

function makeContainer(x = 0, y = 0): FakeTileContainer {
    const list: FakeTileObject[] = [];
    const adopt = (children: FakeTileObject[]) => {
        for (const child of children) {
            // Phaser's containers are exclusive: a child has one parent.
            child.parentContainer?.list.splice(child.parentContainer.list.indexOf(child), 1);
            child.parentContainer = container;
        }
    };
    const container: FakeTileContainer = {
        x,
        y,
        list,
        destroyed: false,
        add(child) {
            const children = Array.isArray(child) ? child : [child];
            adopt(children);
            list.push(...children);
            return container;
        },
        addAt(child, index = 0) {
            const children = Array.isArray(child) ? child : [child];
            adopt(children);
            list.splice(index, 0, ...children);
            return container;
        },
        getIndex: child => list.indexOf(child),
        setPosition(nx, ny) {
            container.x = nx;
            container.y = ny;
            return container;
        },
        destroy() {
            container.destroyed = true;
            for (const child of [...list]) child.destroy();
        },
    };
    return container;
}

/**
 * Build the double with one atlas, `atlasKey`, holding `frameNames` (the
 * DTEF names the tileset parses: `tileset_<variant>_<section>_<index>` for a
 * base tile, `tileset_<variant>_frame<n>_<seq>.<duration>_<section>_<index>`
 * for an animation frame).
 */
export function fakeTileScene(atlasKey: string, frameNames: readonly string[]): FakeTileScene {
    const containers: FakeTileContainer[] = [];
    const anims = new Set<string>();
    const scene = {
        add: {
            container(x?: number, y?: number) {
                const container = makeContainer(x, y);
                containers.push(container);
                return container;
            },
            image: (x: number, y: number, texture: string, frame?: string) => makeObject('image', x, y, texture, frame),
            sprite: (x: number, y: number, texture: string, frame?: string) => makeObject('sprite', x, y, texture, frame),
        },
        textures: {
            exists: (key: string) => key === atlasKey,
            get: (key: string) => ({ getFrameNames: () => (key === atlasKey ? [...frameNames] : []) }),
        },
        anims: {
            exists: (key: string) => anims.has(key),
            create(config: { key: string }) {
                anims.add(config.key);
                return config;
            },
            remove: (key: string) => anims.delete(key),
        },
    };
    return { scene: scene as unknown as Scene, containers, anims };
}

/**
 * A DTEF atlas's frame names: variants `0` and `1` of every index (0-47) of
 * the three sections, so the data manager's position-seeded variant pick
 * has a real choice to make, plus a two-frame animation on `animated`
 * (`<variant>_<section>_<index>`, default the plain horizontal corridor,
 * floor index 4) so a retile has animation sprites to rebuild.
 */
export function dtefAtlasFrames(animated: readonly string[] = ['0_floor_4', '1_floor_4']): string[] {
    const frames: string[] = [];
    for (const section of ['wall', 'secondary', 'floor']) {
        for (let index = 0; index < 48; index++) {
            frames.push(`tileset_0_${section}_${index}`, `tileset_1_${section}_${index}`);
        }
    }
    for (const core of animated) {
        const [variant, section, index] = core.split('_');
        frames.push(
            `tileset_${variant}_frame0_0.10_${section}_${index}`,
            `tileset_${variant}_frame1_1.10_${section}_${index}`,
        );
    }
    return frames;
}

/**
 * A generator `Tile[][]` (x-major, as the generator builds it) from rows
 * drawn top to bottom: `#` wall, `.` floor (a hallway), `r` room floor
 * (room 0), `~` secondary, `U` an `f_unbreakable` wall, `X` an
 * `f_impassable_wall` wall.
 */
export function tilesFromRows(rows: readonly string[]): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < rows[0].length; x++) {
        tiles[x] = [];
        for (let y = 0; y < rows.length; y++) {
            const tile = new Tile();
            const ch = rows[y][x];
            const flags = tile.terrain_flags;
            if (ch === '.' || ch === 'r') flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            else if (ch === '~') flags.terrain_type = TerrainType.TERRAIN_SECONDARY;
            else flags.terrain_type = TerrainType.TERRAIN_WALL;
            flags.f_unbreakable = ch === 'U';
            flags.f_impassable_wall = ch === 'X';
            tile.room_index = ch === 'r' ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}
