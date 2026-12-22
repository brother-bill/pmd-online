import type { DatabaseService } from '../../../../core/services/database/database.service';
import { DistrictScene } from './district.scene';
import { worldTextRasterOf } from '../../../../shared/lib/canvas-text/canvas-text';
import { vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
import { afterEach, describe, expect, it } from 'vitest';
import NORTH from '../../../../../../public/maps/north.json';
import SOUTH from '../../../../../../public/maps/south.json';
import SQUARE from '../../../../../../public/maps/square.json';
import {
    animLayerPlacement,
    nearestWithin,
    PROMPT_LIFT_PX,
    promptPosition,
    readDistrictMap,
    type TiledMapJson,
} from '../../../../core/scenes/district-kit/district-map';
import { belowTextureKey, mountDistrictMap, type DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import { CAMPS, TERRAINS } from '../../../../shared/config/terrain-registry';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';
import { committedZoneMaps, terrainMapJson, zoneMapJson } from '../../../../../testing/home-zone-maps';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import { PIER_DECK, SOUTH_DESCRIPTOR, SOUTH_STATIONS, pierPlankFrame } from './landing-stations';
import { HUB_DESCRIPTOR, SQUARE_ROADS } from '../hub-world/square-stations';
import {
    ACTOR_TIE_BREAK,
    DISTRICT_DEPTHS,
    SHADOW_DEPTH_GAP,
    WALKER_FEET_DY,
    districtActorDepth,
    districtPropDepth,
    monDepth,
    sortMonByFeet,
    installDistrictViewportFit,
} from '../../../../core/scenes/district-kit/district-plumbing';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import {
    SWAP_BODY_PX,
    keeperSwapTargets,
    pushingIntoKeeper,
    resolveKeeperSwap,
} from './keeper-swap';
import { Scenes } from '../../../../shared/enums/scenes';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * One district scene reads a real map (doc 32 §1/§6, H1).
 *
 * `DistrictScene.onCreate` does exactly one thing with the map: it calls
 * `mountDistrictMap`, which reads the Tiled JSON, draws it, builds the
 * colliders, bounds the world and resolves the spawn and the exit rects. So
 * that call IS the subject here, driven against `public/maps/north.json` —
 * the Guild Grounds, 912×696px, 173 obstacle rects, 21 stations, 3 exits —
 * and a scene double, through the district's OWN descriptor (H2 shipped it in
 * `guild-grounds-stations.ts`, free of Phaser for exactly this reason).
 *
 * These map tests do not construct `DistrictScene`: its Phaser base class
 * injects six services (save, music, presence, dialogs, the sprite loader…),
 * and standing one up under jsdom would drag the whole scene graph plus
 * trystero into the worker to assert on numbers that come from this function.
 * Same reasoning `hub-station-reach.spec.ts` gives for scanning the hub's
 * station table instead of importing the scene.
 *
 * The scene double is local rather than `phaser-scene.fake`: that one is
 * shaped for the sprite/animation stack (atlases, the loader, `add.sprite`),
 * and the map layer touches a different slice — `add.image`,
 * `add.rectangle`/`circle`, the static group and the physics world.
 */

interface FakeBody {
    circleRadius: number | null;
    setCircle(radius: number): void;
}

interface FakeShape {
    kind: 'rect' | 'circle' | 'image';
    x: number;
    y: number;
    w?: number;
    h?: number;
    r?: number;
    texture?: string;
    /** The frame `add.image` actually resolved — what this object DRAWS. */
    frame?: FakeFrame;
    depth: number;
    originX?: number;
    originY?: number;
    /** True once `physics.add.existing(obj, true)` made it a static body. */
    isStatic: boolean;
    body?: FakeBody;
    setOrigin(x: number, y: number): FakeShape;
    setDepth(depth: number): FakeShape;
}

/**
 * Phaser's texture frames, faithful in the one respect the Landing's
 * re-entry bug turned on (`phaser/src/textures/Texture.js`):
 *
 * - `add()` moves `firstFrame` off `'__BASE'` the FIRST time a custom frame
 *   lands on a texture, and never moves it again;
 * - `get(undefined)` — which is what `add.image(x, y, key)` with no frame
 *   resolves through — returns `frames[firstFrame]`, not the base frame.
 *
 * A texture outlives the scene that loaded it, so the second visit to a map
 * draws over whatever frames the first visit cut. That is the whole bug, and
 * it cannot be seen in a single-visit test.
 */
interface FakeFrame {
    name: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

interface FakeTexture {
    key: string;
    firstFrame: string;
    has(name: string): boolean;
    add(name: string, source: number, x: number, y: number, w: number, h: number): void;
    get(name?: string): FakeFrame;
}

interface FakeTextures {
    /** `TextureManager.addImage`: one source, plus a `__BASE` frame over it. */
    addImage(key: string, w: number, h: number): FakeTexture;
    exists(key: string): boolean;
    /** Phaser hands back the `__MISSING` texture for a key it does not hold. */
    get(key: string): FakeTexture;
}

function fakeTexture(key: string, w: number, h: number): FakeTexture {
    const frames = new Map<string, FakeFrame>();
    const texture: FakeTexture = {
        key,
        firstFrame: '__BASE',
        has: name => frames.has(name),
        add(name, _source, x, y, width, height) {
            if (frames.has(name)) return;
            frames.set(name, { name, x, y, w: width, h: height });
            if (texture.firstFrame === '__BASE' && name !== '__BASE') {
                texture.firstFrame = name;
            }
        },
        get: name => frames.get(name || texture.firstFrame) ?? frames.get(texture.firstFrame)!,
    };
    texture.add('__BASE', 0, 0, 0, w, h);
    return texture;
}

function fakeTextures(): FakeTextures {
    const byKey = new Map<string, FakeTexture>();
    const missing = fakeTexture('__MISSING', 32, 32);
    return {
        addImage(key, w, h) {
            const texture = fakeTexture(key, w, h);
            byKey.set(key, texture);
            return texture;
        },
        exists: key => byKey.has(key),
        get: key => byKey.get(key) ?? missing,
    };
}

interface FakeScene {
    scene: unknown;
    /** The scene's own emitter: mounted ground surfaces clear on its `shutdown`. */
    readonly events: TestEventEmitter;
    /** Everything `add.*` handed out, in order. */
    readonly shapes: FakeShape[];
    /** Members of the static group the mount built. */
    readonly grouped: FakeShape[];
    /** Tile layers created through the tilemap path (the plot shape). */
    readonly tileLayers: string[];
    /** The world bounds the mount set. */
    bounds: { x: number; y: number; w: number; h: number } | null;
    /** The game-wide texture manager — it OUTLIVES this scene's visits. */
    readonly textures: FakeTextures;
    /**
     * What Phaser's `cleanupScene()` does to the display list on the way out.
     * The scene instance is reused (`remove: false`), so a second `create`
     * runs on the same object with an empty display list and warm caches.
     */
    shutdown(): void;
}

function fakeScene(opts: { tileset?: boolean; textures?: FakeTextures } = {}): FakeScene {
    const shapes: FakeShape[] = [];
    const grouped: FakeShape[] = [];
    const tileLayers: string[] = [];
    const textures = opts.textures ?? fakeTextures();
    const state = { bounds: null as FakeScene['bounds'] };

    const shape = (partial: Omit<FakeShape, 'setOrigin' | 'setDepth' | 'isStatic'>): FakeShape => {
        const object: FakeShape = {
            ...partial,
            isStatic: false,
            setOrigin(x, y) {
                object.originX = x;
                object.originY = y;
                return object;
            },
            setDepth(depth) {
                object.depth = depth;
                return object;
            },
        };
        shapes.push(object);
        return object;
    };

    const events = new TestEventEmitter();
    const scene = {
        events,
        get shapes() {
            return shapes;
        },
        get grouped() {
            return grouped;
        },
        get tileLayers() {
            return tileLayers;
        },
        get bounds() {
            return state.bounds;
        },
        textures,
        shutdown() {
            events.emit('shutdown');
            shapes.length = 0;
            grouped.length = 0;
            tileLayers.length = 0;
        },
        add: {
            image: (x: number, y: number, texture: string, frame?: string) =>
                shape({
                    kind: 'image',
                    x,
                    y,
                    texture,
                    // Resolved the way Phaser resolves it, including the
                    // frameless case — which is the one that broke.
                    frame: textures.exists(texture)
                        ? textures.get(texture).get(frame)
                        : undefined,
                    depth: 0,
                }),
            rectangle: (x: number, y: number, w: number, h: number) =>
                shape({ kind: 'rect', x, y, w, h, depth: 0 }),
            circle: (x: number, y: number, r: number) =>
                shape({ kind: 'circle', x, y, r, depth: 0 }),
            graphics: () => ({
                setAlpha: () => ({
                    lineStyle: () => {},
                    strokeRect: () => {},
                    strokeEllipse: () => {},
                }),
            }),
        },
        make: {
            tilemap: () => ({
                addTilesetImage: (name: string) => (opts.tileset ? { name } : null),
                createLayer: (name: string) => {
                    tileLayers.push(name);
                    const layer = {
                        name,
                        depth: 0,
                        vertexRoundMode: 'safeAuto',
                        setVertexRoundMode(mode: string) {
                            layer.vertexRoundMode = mode;
                            return layer;
                        },
                        setDepth(depth: number) {
                            layer.depth = depth;
                            return layer;
                        },
                    };
                    return layer;
                },
            }),
        },
        physics: {
            add: {
                staticGroup: () => ({
                    add: (object: FakeShape) => {
                        grouped.push(object);
                    },
                }),
                existing: (object: FakeShape) => {
                    object.isStatic = true;
                    object.body = {
                        circleRadius: null,
                        setCircle(radius: number) {
                            this.circleRadius = radius;
                        },
                    };
                    return object;
                },
            },
            world: {
                setBounds: (x: number, y: number, w: number, h: number) => {
                    state.bounds = { x, y, w, h };
                },
            },
        },
    };
    return scene as unknown as FakeScene;
}

const north = NORTH as unknown as TiledMapJson;

/** A tile map of the shape no outdoor map ships any more: 4×3 cells of 16px. */
const TILE_MAP = {
    width: 4,
    height: 3,
    tilewidth: 16,
    tileheight: 16,
    layers: ['Below Player', 'World (Collide)', 'Above Player'].map(name => ({
        name,
        type: 'tilelayer',
    })),
} as unknown as TiledMapJson;

const TILE_DESCRIPTOR: DistrictDescriptor = {
    key: 'TileMapProbe',
    mapJson: 'maps/tile-probe.json',
    tileset: { name: 'probe', textureKey: 'probe-tiles' },
    zoom: 3,
    bgm: '',
    presence: 'hub',
    spawnDefault: { x: 8, y: 8 },
    exits: {},
};

/**
 * Every outdoor map, as the camera sees it (#1887).
 *
 * The square was the one map drawn as tiles (2,596 quads of its painting) and
 * the one at zoom 4. Under a zoomed camera on a device-pixel canvas the tile
 * edges fell between device pixels and showed as white hairlines, and the
 * extra zoom made it look blurrier and closer than the rest of town. Both are
 * held here: every outdoor map is ONE painting at 1:1. Town and camps
 * share zoom 3; native-resolution friend-area zones keep their zone zoom of 4.
 */
const TOWN_MAPS: readonly (readonly [string, DistrictDescriptor, unknown])[] = [
    ['square', HUB_DESCRIPTOR, SQUARE],
    ['north', NORTH_DESCRIPTOR, NORTH],
    ['south', SOUTH_DESCRIPTOR, SOUTH],
    ...CAMPS.map(terrain => [`camp ${terrain.id}`, terrain.descriptor, terrainMapJson(terrain.id)] as const),
];

const ZONE_MAPS = committedZoneMaps().map(slug => [
    `zone ${slug}`, zoneDescriptor(ZONE_REGISTRY.find(row => row.slug === slug)!), zoneMapJson(slug),
] as const);
const OUTDOOR_MAPS = [...TOWN_MAPS, ...ZONE_MAPS];

describe('outdoor paintings preserve town and zone zooms (#1887)', () => {
    it.each(OUTDOOR_MAPS)('%s mounts its painting and no tile layers', (_name, descriptor, json) => {
        expect(json, `${descriptor.mapJson} is not imported here`).toBeDefined();
        const textures = fakeTextures();
        const map = readDistrictMap(json as TiledMapJson);
        textures.addImage(belowTextureKey(descriptor), map.widthPx, map.heightPx);
        const scene = fakeScene({ textures });
        const mounted = mountDistrictMap(scene as never, descriptor, json as TiledMapJson);

        expect(descriptor.tileset).toBeUndefined();
        expect(map.tileLayers).toEqual([]);
        expect(scene.tileLayers).toEqual([]);
        expect(mounted.art.tileLayers).toEqual([]);
        expect(mounted.art.below).toBeDefined();
        expect(mounted.art.below).toMatchObject({ x: 0, y: 0, texture: belowTextureKey(descriptor) });
        // The painting's own frame, at its real size: drawn 1:1, never resampled.
        expect((mounted.art.below as unknown as FakeShape).frame).toMatchObject({
            name: '__BASE',
            w: map.widthPx,
            h: map.heightPx,
        });
    });

    it('town maps and camps share zoom 3, while friend-area zones use zoom 4', () => {
        const zooms = [...new Set(TOWN_MAPS.map(([, descriptor]) => descriptor.zoom))];
        expect(zooms, 'outdoor maps disagree on the camera zoom').toHaveLength(1);
        // An integer zoom puts every texel on a whole number of CSS px.
        expect(Number.isInteger(zooms[0])).toBe(true);
        expect(zooms).toEqual([3]);
        expect(TOWN_MAPS.length).toBe(3 + TERRAINS.length);
        for (const [, descriptor] of ZONE_MAPS) expect(descriptor.zoom).toBe(4);
    });
});

describe('a district scene reads its map (doc 32 §2)', () => {
    it.each([
        ['north', NORTH_DESCRIPTOR, NORTH],
        ['south', SOUTH_DESCRIPTOR, SOUTH],
        ['square', HUB_DESCRIPTOR, SQUARE],
    ] as const)('%s: the descriptor loads the below-player image its map declares', (name, descriptor, json) => {
        const map = readDistrictMap(json as unknown as TiledMapJson);
        expect(descriptor.mapJson).toBe(`maps/${name}.json`);
        // Every outdoor map, the square included since #1887, must load the
        // exact art version declared by its committed map.
        expect(descriptor.image).toBe(map.belowImage);
    });

    it('the Guild Grounds mounts its painting, colliders, exits and stations', () => {
        const scene = fakeScene();
        const mounted = mountDistrictMap(scene as never, NORTH_DESCRIPTOR, north);

        // The painting IS the map: one image, at the origin, under everything.
        const images = scene.shapes.filter(shape => shape.kind === 'image');
        expect(images).toHaveLength(1);
        expect(images[0].texture).toBe(`${Scenes.DistrictNorth}-below`);
        expect([images[0].x, images[0].y, images[0].originX, images[0].originY]).toEqual([
            0, 0, 0, 0,
        ]);
        expect(images[0].depth).toBe(DISTRICT_DEPTHS.below);
        expect(mounted.art.below).toBe(images[0]);
        expect(mounted.art.tileLayers).toEqual([]);

        // 114×87 cells at the 8px authoring grid — read in WORLD px, never
        // multiplied by a tile size (doc 32 §2).
        expect([mounted.data.widthPx, mounted.data.heightPx]).toEqual([912, 696]);
        expect([mounted.data.tileWidth, mounted.data.tileHeight]).toEqual([8, 8]);
        expect(scene.bounds).toEqual({ x: 0, y: 0, w: 912, h: 696 });

        // 173 obstacle rects, every one of them a static body in the group.
        expect(mounted.data.colliders).toHaveLength(173);
        expect(mounted.data.colliders.filter(c => c.kind === 'rect')).toHaveLength(173);
        expect(scene.grouped).toHaveLength(173);
        expect(scene.grouped.every(shape => shape.isStatic)).toBe(true);
        // Arcade rectangles are centre-anchored; Tiled rects are top-left.
        const first = mounted.data.colliders[0];
        expect(first).toEqual({ kind: 'rect', x: 0, y: 0, w: 112, h: 64 });
        expect([scene.grouped[0].x, scene.grouped[0].y]).toEqual([56, 32]);

        // 3 exits and 28 points: PMDO's 13, eight moved stations, the casino,
        // the Stadium's own added marker and its door (`stadium-door`, the
        // arrival point leaving the club lands on), Spinda's Café's two
        // (`restaurant`, `restaurant-door` — doc 45 §5.1; doc 48's 3D door
        // went with the 3D café, doc 45 §18), and the Colosseum's two
        // (`colosseum`, `colosseum-gate` — doc 64 §1.2).
        expect([...mounted.data.exits.keys()].sort()).toEqual([
            'north_exit',
            'post_office_entrance',
            'west_exit',
        ]);
        expect(mounted.data.stations).toHaveLength(28);
        // …with the repeated name (the picnic ground's two stump tables) kept
        // in the LIST and collapsed in the by-name view, which is what makes
        // 28 points and 27 anchors both correct. The scene stages the stump
        // tables from the list.
        expect(mounted.data.stations.filter(s => s.name === 'stump_table')).toHaveLength(2);
        expect(mounted.data.anchors.size).toBe(27);
        expect(mounted.data.anchors.get('mission_board')).toEqual({ x: 108, y: 556 });

        // The one wired exit is the carved south opening, which the map has
        // NO rect for — the carve clears a band, it does not author a
        // trigger — so the descriptor's fallback rect is what stands.
        expect([...mounted.exits.keys()]).toEqual(['hub']);
        expect(mounted.exits.get('hub')).toEqual({ x: 112, y: 680, w: 96, h: 16 });

        // NPCs and decorations come along for H2 to stage.
        expect(mounted.data.npcs).toHaveLength(29);
        expect(mounted.data.decorations).toHaveLength(48);
        expect(mounted.data.npcs[0]).toMatchObject({
            name: 'Shop_Owner',
            props: { species: 'kecleon' },
        });
    });

    it('arrival picks the paired spawn point, and falls back to the descriptor', () => {
        const scene = fakeScene();
        // Walking in off the square's north road: `spawns.hub` names the
        // carved south opening's marker, and the marker's own coordinates
        // win over the default.
        const fromHub = mountDistrictMap(scene as never, NORTH_DESCRIPTOR, north, {
            from: 'hub',
        });
        expect(fromHub.spawn).toEqual({ x: 160, y: 672 });
        expect(fromHub.facing).toBe('up');

        // An arrival with no paired marker (and a map with no point named
        // 'spawn') keeps the descriptor's own spawn.
        const cold = mountDistrictMap(fakeScene() as never, NORTH_DESCRIPTOR, north);
        expect(cold.spawn).toEqual(NORTH_DESCRIPTOR.spawnDefault);
        expect(cold.facing).toBe('down');
    });

    it('leaving the quiz tent puts the player back at its door', () => {
        // The bug this row is here for: a room that hands back with
        // `{ from: <its scene key> }` and no row in `spawns` resolves to
        // `spawnDefault` — the carved south opening at the bottom of the map
        // — so retaking the quiz at the tent walked the player the whole
        // district again.
        const from = Scenes.PersonalityQuiz;
        const mounted = mountDistrictMap(fakeScene() as never, NORTH_DESCRIPTOR, north, { from });
        const door = mounted.data.anchors.get('quiz')!;

        expect(mounted.spawn).not.toEqual(NORTH_DESCRIPTOR.spawnDefault);
        expect(mounted.spawn).toEqual(NORTH_DESCRIPTOR.spawnFallbacks![from]);
        // Out of the door and on the near side of it: within the one walk-up
        // radius, so the prompt is still offered, and SOUTH of the keeper, so
        // the player is looking away from the door they came out of.
        expect(Math.hypot(mounted.spawn.x - door.x, mounted.spawn.y - door.y)).toBeLessThan(
            BALANCE.walkUpPromptRadiusPx,
        );
        expect(mounted.spawn.y).toBeGreaterThan(door.y);
        expect(mounted.facing).toBe('down');
        // Named as well as placed. The map's "Stations" layer is PMDO's
        // interactables — where a keeper STANDS — and ships no point for the
        // ground beside the tent, so the fallback row is what stands today;
        // the name is there for a re-cut that does ship it, which would take
        // over without this table changing.
        expect(NORTH_DESCRIPTOR.spawns![from]).toBeTruthy();
        expect(mounted.data.anchors.has(NORTH_DESCRIPTOR.spawns![from])).toBe(false);
    });

    it('leaving the stadium lands on its door marker, facing away, outside its prompt', () => {
        // The 2026-09-23 soft-lock. `spawns[Club]` named `stadium-door` and
        // the map had no such point, so the arrival fell to a fallback 32px
        // from the post — inside the walk-up radius, where the press that
        // left the room re-opened the door. The point is on the map now, the
        // fallback row is gone, and the landing is out of the prompt's reach.
        const from = Scenes.Club;
        const mounted = mountDistrictMap(fakeScene() as never, NORTH_DESCRIPTOR, north, { from });
        const door = mounted.data.anchors.get('stadium')!;

        expect(mounted.data.anchors.get(NORTH_DESCRIPTOR.spawns![from])).toEqual(mounted.spawn);
        expect(NORTH_DESCRIPTOR.spawnFallbacks?.[from]).toBeUndefined();
        expect(Math.hypot(mounted.spawn.x - door.x, mounted.spawn.y - door.y)).toBeGreaterThanOrEqual(
            BALANCE.walkUpPromptRadiusPx,
        );
        expect(mounted.spawn.y).toBeGreaterThan(door.y);
        expect(mounted.facing).toBe('down');
    });

    it.each([
        ['plot', 'right', { x: 20, y: 306 }],
        ['north', 'down', { x: 506, y: 96 }],
        ['south', 'up', { x: 524, y: 656 }],
    ] as const)('returning from %s lands on its hub road facing %s', (from, facing, spawn) => {
        const mounted = mountDistrictMap(
            fakeScene() as never,
            HUB_DESCRIPTOR,
            SQUARE as unknown as TiledMapJson,
            { from },
        );
        expect(mounted.spawn).toEqual(spawn);
        expect(mounted.facing).toBe(facing);
    });

    it.each([
        ['north', NORTH_DESCRIPTOR, NORTH, 'hub', 'up', 'down'],
        ['south', SOUTH_DESCRIPTOR, SOUTH, 'north_exit', 'down', 'up'],
    ] as const)('%s road joins opposite edges in both directions', (road, descriptor, json, back, outward, homeward) => {
        const exit = HUB_DESCRIPTOR.exits[road];
        const returnExit = descriptor.exits[back];
        expect(exit.to).toBe(descriptor.key);
        expect(exit.intent).toBe(outward);
        expect(returnExit.to).toBe(Scenes.HubWorld);
        expect(returnExit.spawnOnArrival).toBe(road);
        expect(returnExit.intent).toBe(homeward);
        const mounted = mountDistrictMap(fakeScene() as never, descriptor, json as unknown as TiledMapJson, {
            from: exit.spawnOnArrival,
        });
        expect(mounted.facing).toBe(outward);
        const rect = mounted.exits.get(back)!;
        // Both arrivals overlap their paired edge's vertical band and can
        // continue inward without satisfying the return exit's intent.
        expect(mounted.spawn.x).toBeGreaterThan(rect.x);
        expect(mounted.spawn.x).toBeLessThan(rect.x + rect.w);
        if (outward === 'up') {
            expect(rect.y + rect.h).toBe(mounted.data.heightPx);
            expect(mounted.spawn.y).toBeLessThan(rect.y);
        } else {
            expect(rect.y).toBe(0);
            expect(mounted.spawn.y).toBeGreaterThan(rect.y);
        }
    });

    it('the tile-layer shape still draws through its tileset, in layer order, snapped', () => {
        // The other map shape H1 has to keep working: tile layers over an
        // image-as-tileset. The west road and then the square were the last
        // of these in production (W5a, #1887), so a map of that shape is
        // stated here rather than borrowed from a shipped one.
        const scene = fakeScene({ tileset: true });
        const mounted = mountDistrictMap(scene as never, TILE_DESCRIPTOR, TILE_MAP);

        expect(scene.tileLayers).toEqual(['Below Player', 'World (Collide)', 'Above Player']);
        const layers = mounted.art.tileLayers as unknown as { name: string; depth: number; vertexRoundMode: string }[];
        expect(layers.map(layer => layer.name)).toEqual(scene.tileLayers);
        // #1887's seam: Phaser 4 rounds a tile's corners only under a
        // translate-only matrix, and a zoomed camera is never that. Every
        // layer a tile map draws snaps its corners regardless.
        expect(layers.every(layer => layer.vertexRoundMode === 'full')).toBe(true);
        // The same bands a painted map's two images take.
        expect(layers.map(layer => layer.depth)).toEqual([
            DISTRICT_DEPTHS.below,
            DISTRICT_DEPTHS.below,
            DISTRICT_DEPTHS.above,
        ]);
        expect(mounted.art.below).toBeUndefined();
        expect(mounted.art.above).toBeUndefined();
        expect(scene.shapes.filter(shape => shape.kind === 'image')).toHaveLength(0);
        expect([mounted.data.widthPx, mounted.data.heightPx]).toEqual([64, 48]);
        expect(mounted.spawn).toEqual(TILE_DESCRIPTOR.spawnDefault);
    });

    it('the Landing carries its animated sea band, and H3 draws it', () => {
        // `animLayers` is a map property (Tiled has no list type), so it is a
        // stringified JSON array. H1 parses and exposes it; H3 mounts it.
        const map = readDistrictMap(SOUTH as unknown as TiledMapJson);
        expect(map.animLayers).toHaveLength(1);
        expect(map.animLayers[0]).toMatchObject({
            name: 'Water',
            sheet: 'BeachWaves',
            frames: 10,
            image: 'feature/district/beach-waves.png',
        });
        expect(map.animLayers[0].region).toEqual({ x: 0, y: 432, w: 504, h: 144 });
        // …and the map itself is the district shape at 24px, 21×24 cells.
        expect([map.widthPx, map.heightPx, map.tileWidth]).toEqual([504, 576, 24]);
        expect(map.belowImage).toBe('feature/district/south.png');
        expect(map.colliders).toHaveLength(49);
        expect(map.stations).toHaveLength(13);

        // The sea's ten 504×144 frames fill the sheet exactly, and land on
        // the band they replace rather than beside it.
        const placement = animLayerPlacement(map.animLayers[0]);
        expect(placement.warnings).toEqual([]);
        expect(placement).toMatchObject({ x: 0, y: 432, frameWidth: 504, frameHeight: 144 });
    });

    it('the Landing mounts its painting, colliders and the way home', () => {
        const scene = fakeScene();
        const mounted = mountDistrictMap(
            scene as never,
            SOUTH_DESCRIPTOR,
            SOUTH as unknown as TiledMapJson,
            { from: 'hub' },
        );

        const images = scene.shapes.filter(shape => shape.kind === 'image');
        expect(images).toHaveLength(1);
        expect(images[0].texture).toBe(`${Scenes.DistrictSouth}-below`);
        expect(scene.bounds).toEqual({ x: 0, y: 0, w: 504, h: 576 });
        expect(scene.grouped).toHaveLength(49);

        // Down the square's south road → the top of the beach path, which is
        // PMDO's own `entrance_north` marker and not the descriptor default.
        expect(mounted.spawn).toEqual({ x: 252, y: 12 });
        expect(mounted.facing).toBe('down');
        expect(
            mountDistrictMap(fakeScene() as never, SOUTH_DESCRIPTOR, SOUTH as unknown as TiledMapJson)
                .spawn,
        ).toEqual(SOUTH_DESCRIPTOR.spawnDefault);

        // One wired exit, off the map's OWN rect — narrowed in `south.json`
        // to the 56px gap the tree band leaves, because a full-width band at
        // the top edge would send a player home from anywhere along it.
        expect([...mounted.exits.keys()]).toEqual(['north_exit']);
        expect(mounted.exits.get('north_exit')).toEqual({ x: 224, y: 0, w: 56, h: 16 });
        expect(SOUTH_DESCRIPTOR.exits['north_exit']).toMatchObject({
            to: Scenes.HubWorld,
            spawnOnArrival: 'south',
            intent: 'up',
        });

        // The map's own set dressing, for the scene to stage.
        expect(mounted.data.npcs).toHaveLength(9);
        expect(mounted.data.decorations).toHaveLength(19);
        // Every station's anchor is a point the map actually ships.
        for (const station of SOUTH_STATIONS) {
            expect(mounted.data.anchors.has(station.anchor), station.key).toBe(true);
        }
    });

    it('the square lands at the mouth of the road it came down (doc 32 §6 H4)', () => {
        // The square's map ships no "Stations" layer at ALL, so every one of
        // its arrivals resolves through `spawnFallbacks` — without which all
        // three roads home would drop the player on the one `spawnDefault` in
        // the middle of the square instead of where they walked in.
        expect(HUB_DESCRIPTOR.stationsOnMap).toBe(false);
        // Every road's `from` is paired both ways: an anchor name for a map
        // that one day ships one, and the point that stands in until it does.
        for (const road of SQUARE_ROADS) {
            expect(HUB_DESCRIPTOR.spawns?.[road.name]).toBe(road.returnSpawnAnchor);
            expect(HUB_DESCRIPTOR.spawnFallbacks?.[road.name]).toEqual(road.returnSpawn);
            expect(HUB_DESCRIPTOR.exits[road.name]).toBe(road.exit);
        }

        // Driven over a real map with no matching anchor, which is the
        // square's own situation: `square.json` ships no "Stations" layer at
        // all, so every road home resolves through `spawnFallbacks`.
        const square = SQUARE as unknown as TiledMapJson;
        expect(
            mountDistrictMap(fakeScene() as never, HUB_DESCRIPTOR, square, {
                from: 'south',
            }).spawn,
        ).toEqual(HUB_DESCRIPTOR.spawnFallbacks!['south']);
        // An arrival with neither an anchor nor a fallback (home from a
        // dungeon) still lands on the descriptor's own default.
        expect(
            mountDistrictMap(fakeScene() as never, HUB_DESCRIPTOR, square, {
                from: 'dungeon',
            }).spawn,
        ).toEqual(HUB_DESCRIPTOR.spawnDefault);
    });

    it('the walk-up rule is nearest-within-radius, and one radius for all maps', () => {
        const stations = [
            { key: 'far', x: 200, y: 0 },
            { key: 'near', x: 40, y: 0 },
            { key: 'nearer', x: 20, y: 0 },
        ];
        expect(nearestWithin(0, 0, BALANCE.walkUpPromptRadiusPx, stations)?.key).toBe('nearer');
        // Outside the radius nothing is offered — the prompt hides rather than
        // naming the least distant thing on the map.
        expect(nearestWithin(1000, 1000, BALANCE.walkUpPromptRadiusPx, stations)).toBeNull();
        // The square used 56 and the west road 48; doc 32 §6 H1 made it one
        // knob, and `hub-station-reach.spec.ts` measures against the same one.
        expect(BALANCE.walkUpPromptRadiusPx).toBe(56);
    });

    it('hangs a tall prop\'s label as high as the prop asks', () => {
        expect(promptPosition({ x: 100, y: 200, labelLiftPx: 44 }, { x: 0, y: 0 })).toEqual({ x: 100, y: 156 });
    });

    it('draws ONE label, over the thing it names', () => {
        const player = { x: 100, y: 400 };
        const persian = { x: 240, y: 300 };
        // In reach: the name belongs to the counter, not to the player's head.
        // The square used to draw both at once and they overlapped — walking
        // up to Persian printed "Persian Bank" twice.
        expect(promptPosition(persian, player)).toEqual({
            x: persian.x,
            y: persian.y - PROMPT_LIFT_PX.target,
        });
        // Naming no place on the map — the plot's "stand up", its interior
        // verbs, a yard stool — keeps the label on the walker it is about.
        expect(promptPosition(null, player)).toEqual({
            x: player.x,
            y: player.y - PROMPT_LIFT_PX.player,
        });
        // Where the station names used to hang, so the one surviving label
        // lands where players already read it from.
        expect(PROMPT_LIFT_PX.target).toBe(30);
    });
});

/**
 * A map is still painted on the SECOND visit (owner, 2026-09-21).
 *
 * "In the hub world, south room The Landing where we can fish: if I enter the
 * room, leave, then re-enter the room, most of the room becomes black (nothing
 * renders other than flowers and Pokémon)."
 *
 * The scene instance is reused (`remove: false`) and so is the texture, so the
 * second visit is a different code path from the first: no loader round trip,
 * and a painting that the first visit has already CUT A FRAME OUT OF. Phaser
 * moves a texture's `firstFrame` off `'__BASE'` the moment that happens, and
 * `add.image(0, 0, key)` with no frame follows `firstFrame` — so the Landing's
 * 504×720 map was drawn as the 56×8 plank strip `createPierDeck` had borrowed
 * from it. Everything with a texture of its own (the sea) or an explicit frame
 * (the deck boards, the flower beds, every Pokémon) was unaffected, which is
 * what made it read as "the background is just black".
 *
 * Both halves of the guard are asserted below: the cut leaves `firstFrame`
 * alone (`addPaintingFrame`), and the map draw names its frame (`BASE_FRAME`).
 */
describe('a painted map survives re-entry', () => {
    const PAINTINGS = [
        // The Landing: cuts a plank out of its own painting, and is the map
        // that went black.
        {
            name: 'the Landing',
            descriptor: SOUTH_DESCRIPTOR,
            json: SOUTH,
            from: 'hub',
            cut: true,
        },
        // The Guild Grounds: same plumbing, same round trip, but nothing ever
        // cuts a frame out of `north.png` — which is why it survives today and
        // the Landing did not.
        {
            name: 'the Guild Grounds',
            descriptor: NORTH_DESCRIPTOR,
            json: NORTH,
            from: 'hub',
            cut: false,
        },
    ];

    it.each(PAINTINGS)('$name draws its whole painting on both visits', entry => {
        const key = `${entry.descriptor.key}-below`;
        // The painting IS the map (doc 32 §2), so the loaded texture is the
        // map's own size — the Landing 504×576, the Guild Grounds 912×696.
        const { widthPx: width, heightPx: height } = readDistrictMap(
            entry.json as unknown as TiledMapJson,
        );
        const textures = fakeTextures();
        textures.addImage(key, width, height);
        // ONE scene instance for both visits, and one texture manager: that is
        // what `remove: false` plus a warm cache actually leaves behind.
        const scene = fakeScene({ textures });
        const json = entry.json as unknown as TiledMapJson;
        const painting = () => scene.shapes.find(shape => shape.texture === key);

        // ── visit 1 ──
        mountDistrictMap(scene as never, entry.descriptor, json, { from: entry.from });
        expect(painting()?.frame).toMatchObject({ x: 0, y: 0, w: width, h: height });
        // …and the tail of `onDistrictCreate`, which is where the Landing
        // borrows its planks — after the painting is on screen, which is why
        // the first visit always looked right.
        if (entry.cut) {
            addPaintingFrame(textures.get(key) as never, pierPlankFrame(key), PIER_DECK.slice);
            expect(textures.get(key).has(pierPlankFrame(key))).toBe(true);
        }
        // Cutting a slice out of a painting must not redefine the painting.
        expect(textures.get(key).firstFrame).toBe('__BASE');

        // ── leave: the display list goes, the texture stays ──
        scene.shutdown();
        expect(painting()).toBeUndefined();

        // ── visit 2: no loader round trip — `queueDistrictAssets` skips a
        // texture that already `exists`, so this is the whole difference ──
        expect(textures.exists(key)).toBe(true);
        mountDistrictMap(scene as never, entry.descriptor, json, { from: entry.from });

        const second = painting();
        expect(second).toBeDefined();
        expect(second!.texture).not.toBe('__MISSING');
        expect(second!.frame).toMatchObject({ x: 0, y: 0, w: width, h: height });
        expect(second!.depth).toBe(DISTRICT_DEPTHS.below);
    });

    it('a slice cut WITHOUT the helper still cannot blank the map', () => {
        // The other half of the guard, on its own. `mountDistrictMap` names
        // the frame it draws, so even a raw `texture.add` — which is how this
        // bug was written, and what a future map may reach for — leaves the
        // painting whole.
        const key = `${SOUTH_DESCRIPTOR.key}-below`;
        const textures = fakeTextures();
        const painting = textures.addImage(key, 504, 576);
        painting.add('a-raw-cut', 0, 224, 432, 56, 8);
        expect(painting.firstFrame).toBe('a-raw-cut'); // Phaser's own behaviour

        const scene = fakeScene({ textures });
        mountDistrictMap(scene as never, SOUTH_DESCRIPTOR, SOUTH as unknown as TiledMapJson);

        expect(scene.shapes.find(shape => shape.texture === key)?.frame).toMatchObject({
            name: '__BASE',
            w: 504,
            h: 576,
        });
    });

    it('a cut frame is still cut, and is still the slice it names', () => {
        // The deck boards are drawn from the frame BY NAME, so pinning
        // `firstFrame` back must not cost the pier its planks.
        const key = `${SOUTH_DESCRIPTOR.key}-below`;
        const textures = fakeTextures();
        const texture = textures.get(key);
        expect(texture.key).toBe('__MISSING'); // Phaser's own unloaded answer

        const painting = textures.addImage(key, 504, 576);
        addPaintingFrame(painting as never, pierPlankFrame(key), PIER_DECK.slice);
        // Twice, the way a re-entry calls it: the second cut is a no-op.
        addPaintingFrame(painting as never, pierPlankFrame(key), PIER_DECK.slice);

        expect(painting.get(pierPlankFrame(key))).toMatchObject(PIER_DECK.slice);
        expect(painting.get()).toMatchObject({ name: '__BASE', w: 504, h: 576 });
    });
});

/**
 * Who draws in front of whom on an outdoor map (W8).
 *
 * The bug these lock down, in the owner's words (2026-09-20): "im standing in
 * front of a pokemon but my sprite appears underneath it, when it should only
 * do that when i move behind the pokemon sprite."
 *
 * Every Pokémon that was not the local player drew at a FLAT depth — station
 * keepers and the map's own townsfolk at 40/39, a teammate's ghost at 40 —
 * while the leader was y-sorted into the scenery band at 25. A flat depth
 * cannot answer "in front of" at all: it gives the same answer from the north
 * as from the south, and 40 > 25 made that answer "behind" every time.
 *
 * So the rule under test is ONE rule for every body on the map, and what
 * matters about it is an ordering, not a number: further down the screen
 * draws in front.
 */

/** The map with the most rows decides whether the band is wide enough. */
const TALLEST_MAP_PX = Math.max(
    SQUARE.height * SQUARE.tileheight,
    NORTH.height * NORTH.tileheight,
    SOUTH.height * SOUTH.tileheight,
);

/** A sprite double: the two properties `sortMonByFeet` reads and writes. */
function fakeMon(y: number, depth: number = DISTRICT_DEPTHS.player) {
    return {
        y,
        depth: depth as number,
        setDepth(next: number) {
            this.depth = next;
            return this;
        },
    };
}

describe('the outdoor y-sort — one band for everything with feet', () => {
    it('draws the body further down the map in front', () => {
        expect(districtActorDepth(316)).toBeGreaterThan(districtActorDepth(300));
    });

    it('puts the leader in front of a keeper they are standing south of', () => {
        // The reported bug, as an assertion. A whole tile of separation, so
        // no tie-break is doing the work.
        const keeper = monDepth(fakeMon(300));
        expect(monDepth(fakeMon(316)), 'standing south of the keeper').toBeGreaterThan(keeper);
        expect(monDepth(fakeMon(284)), 'standing north of the keeper').toBeLessThan(keeper);
    });

    it('sorts two Pokémon by their y alone, whatever their frame size is', () => {
        // The offset to a Pokémon's feet is a shared constant, not each
        // sprite's own displayHeight: PMD gives Idle and Walk their own
        // FrameHeight, so a measured offset would make a walking peer pop a
        // row forward and back as its animation changed. A constant cancels.
        expect(monDepth(fakeMon(200))).toBe(districtActorDepth(200 + WALKER_FEET_DY));
        expect(monDepth(fakeMon(201))).toBeGreaterThan(monDepth(fakeMon(200)));
    });

    it('settles a body level with a prop in the body’s favour', () => {
        const feet = 400;
        expect(districtActorDepth(feet)).toBeGreaterThan(districtPropDepth(feet));
        // …and by much less than half a row, so it decides ties and never an
        // ordering: a prop one row below still draws in front.
        expect(ACTOR_TIE_BREAK).toBeLessThan(0.005);
        expect(districtPropDepth(feet + 16)).toBeGreaterThan(districtActorDepth(feet));
    });

    it('keeps a whole map of rows inside the band', () => {
        // If the deepest row reached the band above, a Pokémon at the bottom
        // of the map would outrank the cliff art that exists to cover it.
        const deepest = districtActorDepth(TALLEST_MAP_PX + WALKER_FEET_DY);
        expect(districtPropDepth(0)).toBeGreaterThan(DISTRICT_DEPTHS.prop);
        expect(deepest).toBeLessThan(DISTRICT_DEPTHS.above);
        expect(deepest).toBeLessThan(DISTRICT_DEPTHS.stationLabel);
    });

    it('never leaves a body on PMDAnimationDriver’s own depth', () => {
        // `initSprites` builds every Pokémon at 10, and that IS the bug: a
        // staged body must move off it whatever else changes.
        const mon = fakeMon(300);
        expect(mon.depth).toBe(DISTRICT_DEPTHS.player);
        sortMonByFeet(mon);
        expect(mon.depth).not.toBe(DISTRICT_DEPTHS.player);
        expect(mon.depth).toBeGreaterThan(DISTRICT_DEPTHS.prop);
    });

    it('carries a shadow with its own body', () => {
        const mon = fakeMon(300);
        const shadow = fakeMon(300, 9);
        const depth = sortMonByFeet(mon, shadow);
        expect(mon.depth).toBe(depth);
        expect(shadow.depth).toBe(depth - SHADOW_DEPTH_GAP);
        // Under its own body and still above the prop band — a shadow sorted
        // away from the Pokémon casting it is a Pokémon standing on someone
        // else's feet.
        expect(shadow.depth).toBeGreaterThan(DISTRICT_DEPTHS.prop);
    });

    it('does not re-set a depth that has not changed', () => {
        // Phaser queues a scene-wide display list sort on every setDepth,
        // even one writing the value it already held, and this runs per ghost
        // per frame.
        const mon = fakeMon(300);
        const shadow = fakeMon(300, 9);
        sortMonByFeet(mon, shadow);
        let writes = 0;
        mon.setDepth = function (next: number) {
            writes++;
            this.depth = next;
            return this;
        };
        shadow.setDepth = mon.setDepth;
        sortMonByFeet(mon, shadow);
        expect(writes).toBe(0);
        mon.y += 16;
        sortMonByFeet(mon, shadow);
        expect(writes).toBe(2);
    });
});

/**
 * Trading places with a station keeper (owner 2026-09-20: "You should be able
 * to switch spots with a kecleon shopkeeper").
 *
 * `keeper-swap.ts` carries the whole decision and none of Phaser, for the
 * reason this file's header gives about `DistrictScene` itself — so the rules
 * are driven here with plain numbers: when a walk counts as walking INTO
 * somebody, which keeper wins when two share a stall, and the invariant that
 * the two never end up on one spot.
 */
describe('a walk into a keeper trades places (owner 2026-09-20)', () => {
    /** A keeper one body north of a walker at the origin of these tests. */
    const WALKER = { x: 100, y: 100 };
    const NORTH = { key: 'party', point: { x: 100, y: 88 } };

    it('swaps two distinct positions and nothing else', () => {
        const swap = keeperSwapTargets(WALKER, NORTH.point, NORTH.key);
        expect(swap).not.toBeNull();
        expect(swap!.walkerTo).toEqual(NORTH.point);
        expect(swap!.keeperTo).toEqual(WALKER);
        // The hub's answer to the dungeon's one-entity-per-tile rule: the two
        // destinations are the two origins, so applying both leaves one
        // occupant on each — there is no state in which they share a spot.
        expect(swap!.walkerTo).not.toEqual(swap!.keeperTo);
        // …and neither result aliases an input, or applying the first would
        // rewrite the second's source.
        expect(swap!.walkerTo).not.toBe(NORTH.point);
        expect(swap!.keeperTo).not.toBe(WALKER);
    });

    it('refuses a pair already standing on one spot', () => {
        // A coincident pair has no swap to make and no direction to make it
        // in; producing one would read as a body absorbing another.
        expect(keeperSwapTargets(WALKER, { ...WALKER })).toBeNull();
    });

    it('fires on a walk INTO a keeper and not on one brushing past', () => {
        const minDot = BALANCE.keeperSwapMinDot;
        // Straight at them.
        expect(pushingIntoKeeper(WALKER, { x: 0, y: -160 }, NORTH.point, minDot)).toBe(true);
        // Past them, along the wall they are standing against.
        expect(pushingIntoKeeper(WALKER, { x: 160, y: 0 }, NORTH.point, minDot)).toBe(false);
        // Away from them.
        expect(pushingIntoKeeper(WALKER, { x: 0, y: 160 }, NORTH.point, minDot)).toBe(false);
        // Standing still is not walking into anybody.
        expect(pushingIntoKeeper(WALKER, { x: 0, y: 0 }, NORTH.point, minDot)).toBe(false);
    });

    it('reads a half-tilted stick the same as a held arrow key', () => {
        // Hub movement is analog (touch and pad go through `padVector`), so
        // the test has to be a heading and never a speed — a quarter-tilt
        // walk into a keeper is still a walk into them.
        const minDot = BALANCE.keeperSwapMinDot;
        for (const speed of [160, 240, 40, 4]) {
            expect(
                pushingIntoKeeper(WALKER, { x: 0, y: -speed }, NORTH.point, minDot),
                `speed ${speed}`,
            ).toBe(true);
        }
        // A diagonal that still points mostly at them counts; one that has
        // turned into "past them" does not.
        expect(pushingIntoKeeper(WALKER, { x: -60, y: -160 }, NORTH.point, minDot)).toBe(true);
        expect(pushingIntoKeeper(WALKER, { x: -160, y: -60 }, NORTH.point, minDot)).toBe(false);
    });

    it('needs contact, not proximity', () => {
        const minDot = BALANCE.keeperSwapMinDot;
        const push = { x: 0, y: -160 };
        // Within the walk-up radius but a body and a half away: the prompt is
        // showing, the swap is not.
        const far = [{ key: 'party', point: { x: 100, y: 100 - SWAP_BODY_PX - 2 } }];
        expect(resolveKeeperSwap(WALKER, push, far, minDot)).toBeNull();
        const touching = [{ key: 'party', point: { x: 100, y: 100 - SWAP_BODY_PX + 2 } }];
        expect(resolveKeeperSwap(WALKER, push, touching, minDot)?.key).toBe('party');
    });

    it('picks the nearer of two keepers sharing one stall', () => {
        // The square's north-west stall stands two 24px apart, and "whichever
        // was declared first" is not an answer a player can predict from
        // where they are standing — the walk-up prompt already picks the
        // nearest, so this does too.
        const brothers = [
            { key: 'tmshop', point: { x: 106, y: 92 } },
            { key: 'shop', point: { x: 96, y: 92 } },
        ];
        expect(resolveKeeperSwap({ x: 98, y: 100 }, { x: 0, y: -160 }, brothers, 0.6)?.key)
            .toBe('shop');
        expect(resolveKeeperSwap({ x: 104, y: 100 }, { x: 0, y: -160 }, brothers, 0.6)?.key)
            .toBe('tmshop');
    });

    it('offers nothing when the map has no swappable keeper on it', () => {
        expect(resolveKeeperSwap(WALKER, { x: 0, y: -160 }, [], 0.6)).toBeNull();
    });
});


describe('DistrictScene adopts visit-owned support facts', () => {
    it('passes the exact mounted map through its real adoption method, without re-reading authoring', () => {
        const scene = Object.create(DistrictScene.prototype) as DistrictScene;
        const read = vi.fn();
        Object.assign(scene, { anchorStations: vi.fn(), onMapRead: read });
        const data = readDistrictMap(NORTH as TiledMapJson);
        const supports = Object.freeze([{ x: 0, y: 0, w: 24, h: 24, style: 'wood-deck' as const, sheet: 'Floor_Home_House.None' as const }]);
        data.activeGroundSurfaces = supports;
        Reflect.get(DistrictScene.prototype, 'adoptMap').call(scene, { data, art: {}, obstacles: {}, exits: new Map(), spawn: { x: 0, y: 0 } });
        expect(Reflect.get(scene, 'map')).toBe(data);
        expect(read).toHaveBeenCalledWith(data);
        expect(Reflect.get(scene, 'map').activeGroundSurfaces).toBe(supports);
    });
});


describe('South viewport fit owns the base world zoom (#2257)', () => {
    function rig(width = 1920) {
        const listeners = new Set<() => void>();
        const camera = { width, zoom: 3, setZoom: vi.fn((zoom: number) => { camera.zoom = zoom; }) };
        const scene = { cameras: { main: camera }, scale: {
            on: vi.fn((_event: string, fn: () => void) => listeners.add(fn)),
            off: vi.fn((_event: string, fn: () => void) => listeners.delete(fn)),
        } };
        return { scene, camera, listeners, resize: () => { for (const fn of listeners) fn(); } };
    }

    it('fits real South native width at desktop and portrait while retaining the authored minimum', () => {
        const r = rig();
        const changed = vi.fn();
        const release = installDistrictViewportFit(r.scene as never, 3, 504, changed);
        expect(r.camera.zoom).toBe(4);
        expect(changed).toHaveBeenLastCalledWith(4);
        r.camera.width = 2338;
        r.resize();
        expect(r.camera.zoom).toBe(5);
        r.camera.width = 1080;
        r.resize();
        expect(r.camera.zoom).toBe(3);
        release();
    });

    it('retains story zoom relative to the base, avoids frame-driven updates, and retires visits', () => {
        const r = rig();
        const changed = vi.fn();
        const release = installDistrictViewportFit(r.scene as never, 3, 504, changed);
        r.camera.zoom = 6; // a story camera at 1.5 × its fitted base
        r.camera.width = 2338;
        r.resize();
        expect(r.camera.zoom).toBe(7.5);
        expect(changed).toHaveBeenCalledTimes(2);
        r.resize();
        expect(changed).toHaveBeenCalledTimes(2);
        release(); release();
        r.camera.width = 1920;
        r.resize();
        expect(r.camera.zoom).toBe(7.5);
        expect(r.listeners.size).toBe(0);
        r.camera.zoom = 3;
        const second = installDistrictViewportFit(r.scene as never, 3, 504, changed);
        expect(r.camera.zoom).toBe(4);
        second();
    });

    it('the actual district text method uses the fitted base even during a story zoom', () => {
        let destroyed: (() => void) | undefined;
        const label = { text: 'Whiscash Pond', active: true, style: {}, setText: vi.fn(),
            setScale: vi.fn().mockReturnThis(), once: (_event: string, fn: () => void) => { destroyed = fn; } };
        const labels = new Set();
        const scene = { descriptor: SOUTH_DESCRIPTOR, baseWorldZoom: 5, districtLabels: labels,
            cameras: { main: { zoom: 7.5 } }, add: { text: () => label } };
        const result = Reflect.get(DistrictScene.prototype, 'addDistrictText').call(scene, 0, 0, label.text, 8);
        expect(worldTextRasterOf(result)?.resolution).toBe(3); // base 5; story 7.5 would be 4
        expect(labels.has(label)).toBe(true);
        destroyed!();
        expect(labels.size).toBe(0);
    });

    it('opts in only the Landing; all other descriptors retain their authored policy', () => {
        expect(SOUTH_DESCRIPTOR.fitViewportWidth).toBe(true);
        expect(HUB_DESCRIPTOR.fitViewportWidth).toBeUndefined();
        expect(NORTH_DESCRIPTOR.fitViewportWidth).toBeUndefined();
    });
});

// Exercise the real inherited host, not just the Phaser-free talk selector.
import { InteractableRegistry } from '../../../../core/scenes/district-kit/district-interactables';
import { SQUARE_TOWNSFOLK, townsfolkInteractable } from '../hub-world/square-pois';
import { makeDb } from '../../../../../testing/fake-save-db';
import { SaveService } from '../../../../core/services/save/save.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { signal } from '@angular/core';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

class AnthonyDistrictProbe extends DistrictScene {
    playTalk(key: string): Promise<boolean> { return this.interactWith(key); }
}

async function anthonyScene(legacy?: string) {
    const { service: rawDb, collections } = makeDb();
        const db: DatabaseService = rawDb;
    const save: SaveService = Object.assign(Object.create(SaveService.prototype),
        { db, profileWrites: Promise.resolve() });
    const revision = signal(0);
    const story: StoryStateService = Object.assign(Object.create(StoryStateService.prototype),
        { save, _revision: revision, revision: revision.asReadonly(), speciesName: () => 'Snubbull' });
    if (legacy) await story.setChoice('awakening-anthony', legacy);
    const registry = new InteractableRegistry();
    const row = SQUARE_TOWNSFOLK.find(row => row.id === 'anthony-hater')!;
    const def = townsfolkInteractable(row);
    const driver = { setIdle: vi.fn() };
    const body = { sprite: { x: row.x, y: row.y, active: true }, driver, facing: row.facing };
    registry.add(def, body);
    const say = vi.fn(async (_lines: (string | StoryLine)[]): Promise<StoryTextResult> => ({}));
    let active = true;
    const accountSession = signal(0);
    const auth: PmdAuthService = Object.assign(Object.create(PmdAuthService.prototype),
        { authIntent: 0, authIntentEpoch: signal(0), accountSession });
    const scene: AnthonyDistrictProbe = Object.assign(Object.create(AnthonyDistrictProbe.prototype), {
        debugVisit: 1, interactionDb: db, interactionAuth: auth, storyState: story, interactables: registry,
        player: { sprite: { x: row.x - 20, y: row.y } },
        scene: { isActive: () => active }, dialogBusy: false, cutsceneActive: false,
        isUiCaptured: () => false, interactableClock: { gameDay: () => '2026-10-14' },
        sayStory: say, storyText: (key: string) => key,
    });
    return { scene, say, db, save, story, collections, registry, def, body, driver,
        changeAccount: () => accountSession.update(value => value + 1),
        leave: () => { active = false; }, reenter: () => {
            active = true; Reflect.set(scene, 'debugVisit', scene.debugLifecycleVisit + 1);
            Reflect.set(scene, 'dialogBusy', false); Reflect.set(scene, 'interactableOwner', undefined);
        } };
}

describe('the real District NPC choice host', () => {
    it('offers actual no/yes options, one legacy greeting this visit and exact branch replies', async () => {
        const h = await anthonyScene('yes');
        h.say.mockImplementation(async lines => {
            const line = lines[0];
            return typeof line !== 'string' && line.choice ? { [line.choice.id]: 'yes' } : {};
        });
        await h.scene.playTalk(h.def.key);
        const lines = h.say.mock.calls.flatMap(([lines]) => lines) as StoryLine[];
        expect(lines.map(line => line.text)).toEqual([
            'story.square.townsfolk.anthony-hater.legacy',
            'story.square.townsfolk.anthony-hater.1',
            'story.square.townsfolk.anthony-hater.reply.yes',
        ]);
        expect(lines[1].choice?.options.map(option => option.key)).toEqual(['no', 'yes']);
        expect(lines.every(line => line.speaker?.dexNo === 209)).toBe(true);
        expect(await h.story.getChoice('square-anthony-name')).toBe('yes');
        expect(await h.story.getChoice('awakening-anthony')).toBe('yes');
        await h.scene.playTalk(h.def.key); await h.scene.playTalk(h.def.key);
        await h.scene.playTalk(h.def.key);
        expect(h.say.mock.calls.filter(([lines]) => (lines[0] as StoryLine).text.endsWith('.legacy'))).toHaveLength(1);
    });

    it('ignores a held old question and its finally after reentry into the same scene object', async () => {
        const h = await anthonyScene();
        let finishOld!: (answer: StoryTextResult) => void;
        let finishNew!: (answer: StoryTextResult) => void;
        h.say.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
        const old = h.scene.playTalk(h.def.key);
        await vi.waitFor(() => expect(h.say).toHaveBeenCalledTimes(1));
        h.leave(); h.reenter(); h.registry.clear(); h.registry.add(h.def, h.body);
        h.say.mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
        const next = h.scene.playTalk(h.def.key);
        await vi.waitFor(() => expect(h.say).toHaveBeenCalledTimes(2));
        finishOld({ 'square-anthony-name': 'yes' }); await old;
        expect(await h.story.getChoice('square-anthony-name')).toBeNull();
        expect(Reflect.get(h.scene, 'dialogBusy')).toBe(true);
        expect(h.driver.setIdle).toHaveBeenCalledTimes(2);
        finishNew({ 'square-anthony-name': 'no' }); await next;
        expect(await h.story.getChoice('square-anthony-name')).toBe('no');
        expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
    });

    it('rejects queued old persistence through the actual replacement barrier', async () => {
        const h = await anthonyScene();
        let resolveQuestion!: (answer: StoryTextResult) => void;
        h.say.mockImplementationOnce(() => new Promise(resolve => { resolveQuestion = resolve; }));
        const talking = h.scene.playTalk(h.def.key);
        await vi.waitFor(() => expect(h.say).toHaveBeenCalledTimes(1));
        let release!: () => void; let entered!: () => void;
        const started = new Promise<void>(resolve => { entered = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const blocker = h.db.withSaveMutation(h.db.saveGeneration, () => true, async () => { entered(); await held; });
        await started;
        const mutation = vi.spyOn(h.db, 'withSaveMutation');
        resolveQuestion({ 'square-anthony-name': 'yes' });
        await vi.waitFor(() => expect(mutation).toHaveBeenCalled());
        const replacement = h.db.replaceSave(async () => { h.collections.pmdProfile.rows.clear(); });
        release(); await blocker; await replacement; await talking;
        expect(await h.story.getChoice('square-anthony-name')).toBeNull();
        expect(h.say).toHaveBeenCalledTimes(1);
        expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
    });

    it('keeps replacement behind an already-started actual profile persistence', async () => {
        const h = await anthonyScene();
        h.say.mockResolvedValue({ 'square-anthony-name': 'yes' });
        let release!: () => void; let entered!: () => void;
        const started = new Promise<void>(resolve => { entered = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const upsert = h.collections.pmdProfile.upsert.bind(h.collections.pmdProfile);
        vi.spyOn(h.collections.pmdProfile, 'upsert').mockImplementation(async row => { entered(); await held; return upsert(row); });
        const talking = h.scene.playTalk(h.def.key); await started;
        const replace = vi.fn(async () => { h.collections.pmdProfile.rows.clear(); });
        const replacement = h.db.replaceSave(replace);
        expect(replace).not.toHaveBeenCalled();
        release(); await talking; await replacement;
        expect(replace).toHaveBeenCalledTimes(1);
        expect(await h.story.getChoice('square-anthony-name')).toBeNull();
        expect(h.say).toHaveBeenCalledTimes(1);
    });
});

it('retires the old account before its answer reaches the real queued profile mutator', async () => {
    const h = await anthonyScene();
    await h.save.getProfile();
    let release!: () => void; let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const upsert = h.collections.pmdProfile.upsert.bind(h.collections.pmdProfile);
    vi.spyOn(h.collections.pmdProfile, 'upsert').mockImplementation(async row => {
        entered(); await held; return upsert(row);
    });
    const blocker = h.save.updateProfile({ money: 42 }); await started;
    h.say.mockResolvedValue({ 'square-anthony-name': 'yes' });
    const record = vi.spyOn(h.story, 'setChoiceOwned');
    const talking = h.scene.playTalk(h.def.key);
    await vi.waitFor(() => expect(record).toHaveBeenCalled());
    h.changeAccount(); release(); await blocker; await talking;
    expect(await h.story.getChoice('square-anthony-name')).toBeNull();
    expect(h.say).toHaveBeenCalledTimes(1);
    expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
});

it('speaks AKHTOOP after real state revision refreshes the same authored NPC contract', async () => {
    const h = await anthonyScene();
    h.say.mockResolvedValue({ 'square-anthony-name': 'yes' });
    const record = h.story.setChoiceOwned.bind(h.story);
    vi.spyOn(h.story, 'setChoiceOwned').mockImplementation(async (...args) => {
        const recorded = await record(...args);
        expect(h.story.revision()).toBe(1);
        const row = SQUARE_TOWNSFOLK.find(row => row.id === 'anthony-hater')!;
        // This is the actual adapter used by HubWorldScene.refreshTownsfolkLines.
        h.registry.add(townsfolkInteractable(row), h.body);
        return recorded;
    });
    await h.scene.playTalk(h.def.key);
    expect(await h.story.getChoice('square-anthony-name')).toBe('yes');
    expect(h.say.mock.calls.map(([lines]) => (lines[0] as StoryLine).text)).toEqual([
        'story.square.townsfolk.anthony-hater.1', 'story.square.townsfolk.anthony-hater.reply.yes',
    ]);
    expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
});

it('does not open a legacy greeting or question after the captured NPC body retires', async () => {
    const h = await anthonyScene();
    let finish!: (choice: string | null) => void;
    const read = vi.spyOn(h.story, 'getChoice').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const talking = h.scene.playTalk(h.def.key);
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    h.body.sprite.active = false; finish('yes'); await talking;
    expect(h.say).not.toHaveBeenCalled();
    expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
});

it('does not record for a replacement body or turn the retired body back', async () => {
    const h = await anthonyScene();
    let finish!: (result: StoryTextResult) => void;
    h.say.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const talking = h.scene.playTalk(h.def.key);
    await vi.waitFor(() => expect(h.say).toHaveBeenCalled());
    h.registry.add(h.def, { ...h.body, sprite: { ...h.body.sprite } });
    finish({ 'square-anthony-name': 'yes' }); await talking;
    expect(await h.story.getChoice('square-anthony-name')).toBeNull();
    expect(h.driver.setIdle).toHaveBeenCalledTimes(1);
    expect(Reflect.get(h.scene, 'dialogBusy')).toBe(false);
});

// ─── admission hooks: between the mount and everything the map stages ───
import { DistrictLighting, DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import type { MountedDistrictMap } from '../../../../core/scenes/district-kit/district-descriptor';

/**
 * `DistrictScene.onCreate` over the real Guild Grounds mount, recording the
 * order of every step the hooks sit between. The walker's constructor is a
 * sentinel that stops the run once it is reached.
 */
function stagingHarness(hooks: {
    ready?: (mounted: MountedDistrictMap) => boolean;
    unavailable?: (isCurrent: () => boolean) => Promise<void>;
    missingMap?: boolean;
    /** Leave the painting out of the texture cache (a CDN miss, an unpublished map). */
    paintingMissing?: boolean;
    /** Stage this descriptor over this map instead of the Guild Grounds. */
    district?: { descriptor: DistrictDescriptor; json: unknown };
} = {}) {
    const steps: string[] = [];
    const fixture = fakeScene();
    Object.assign(Reflect.get(fixture, 'physics'), { disableUpdate: vi.fn() });
    vi.spyOn(DistrictLighting, 'create').mockReturnValue({
        mount: () => steps.push('lighting'),
        destroy: vi.fn(),
    } as unknown as DistrictLighting);
    const camera = {
        width: 1920, height: 1080, zoom: 1,
        setAlpha: vi.fn(), fadeIn: vi.fn(), setBackgroundColor: vi.fn(), setZoom: vi.fn((zoom: number) => { camera.zoom = zoom; }),
    };
    const resizeListeners = new Set<() => void>();
    const descriptor = { ...(hooks.district?.descriptor ?? NORTH_DESCRIPTOR), ambience: {} } as DistrictDescriptor;
    const json = hooks.district?.json ?? north;
    // The painting loaded, as it does when the CDN has it.
    if (descriptor.image && !hooks.paintingMissing) fixture.textures.addImage(belowTextureKey(descriptor), 640, 480);
    const crashReports = { captureDegradation: vi.fn(), reportRejection: () => () => {}, captureException: vi.fn() };
    const scene: DistrictScene = Object.assign(Object.create(DistrictScene.prototype), fixture, {
        descriptor,
        lightingVisit: new DistrictLightingVisit(),
        interactionDb: { saveGeneration: 0, getTutorialSkipSettlement: async () => null },
        interactionAuth: { accountVersion: 0, isSignedIn: () => false },
        events: new TestEventEmitter(),
        scene: { isActive: () => true },
        cameras: { main: camera },
        scale: {
            on: (_event: string, fn: () => void) => resizeListeners.add(fn),
            off: (_event: string, fn: () => void) => resizeListeners.delete(fn),
        },
        cache: { tilemap: { get: () => (hooks.missingMap ? undefined : { data: json }) } },
        stationPoints: new Map(), stationNpcs: new Map(), stationSitters: new Map(), swappableKeepers: new Set(),
        districtLabels: new Set(),
        clearInteractables: vi.fn(),
        hubMenu: { setSceneGate: () => () => {} },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        musicService: { play: vi.fn() },
        placeSound: { placeMusic: () => null },
        crashReports,
        ensureGroundSurfaceAssets: vi.fn(async () => {}),
        adoptMap: (mounted: MountedDistrictMap) => {
            steps.push('adopt');
            Object.assign(scene, { map: mounted.data, spawnPoint: mounted.spawn, worldArt: mounted.art });
        },
        mountDistrictAmbience: () => steps.push('ambience'),
        save: { getTownLook: async () => { steps.push('leader'); return { leader: undefined, look: undefined }; } },
        onLeaderResolved: vi.fn(),
        injectableService: { createInjectableClass: () => { steps.push('walker'); throw new Error('walker-created'); } },
    });
    if (hooks.ready) {
        const ready = hooks.ready;
        Object.assign(scene, { districtMapReady: (mounted: MountedDistrictMap) => {
            steps.push('ready');
            return ready(mounted);
        } });
    }
    if (hooks.unavailable) {
        const unavailable = hooks.unavailable;
        Object.assign(scene, { onDistrictUnavailable: async (isCurrent: () => boolean) => {
            steps.push('unavailable');
            await unavailable(isCurrent);
        } });
    }
    const create = async () => {
        try {
            await DistrictScene.prototype.onCreate.call(scene, { from: 'hub' });
        } catch (error) {
            if (!(error instanceof Error) || error.message !== 'walker-created') throw error;
        }
    };
    const resize = (width: number) => {
        camera.width = width;
        for (const fn of resizeListeners) fn();
    };
    return { scene, fixture, steps, camera, create, resizeListeners, resize, crashReports };
}

describe('DistrictScene admits a mounted map before staging it', () => {
    afterEach(() => vi.restoreAllMocks());

    it('asks after the mount and before adoption, lighting, ambience and the walker', async () => {
        let seen: MountedDistrictMap | undefined;
        const h = stagingHarness({ ready: mounted => { seen = mounted; return true; } });
        await h.create();
        expect(h.steps).toEqual(['ready', 'adopt', 'lighting', 'ambience', 'leader', 'walker']);
        // The mount had already happened: the painting is drawn and the
        // colliders built from the real Guild Grounds JSON.
        expect(seen?.data.widthPx).toBe(912);
        expect(h.fixture.bounds).toEqual({ x: 0, y: 0, w: 912, h: 696 });
        expect(h.fixture.grouped.length).toBeGreaterThan(0);
    });

    it('a refused map stops staging and hands the visit to the unavailable hook', async () => {
        let current: (() => boolean) | undefined;
        const h = stagingHarness({ ready: () => false, unavailable: async isCurrent => { current = isCurrent; } });
        await h.create();
        expect(h.steps).toEqual(['ready', 'unavailable']);
        expect(current?.()).toBe(true);
        expect(h.camera.fadeIn).not.toHaveBeenCalled();
        expect(h.camera.setAlpha).not.toHaveBeenCalledWith(1);
    });

    it('a missing map JSON reaches the unavailable hook too, before any mount', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const h = stagingHarness({ missingMap: true, ready: () => true, unavailable: async () => {} });
        await h.create();
        expect(h.steps).toEqual(['unavailable']);
        expect(h.fixture.shapes).toEqual([]);
    });

    it('the defaults keep today’s path: every map is admitted, and the fallback is a no-op', async () => {
        const h = stagingHarness();
        await h.create();
        expect(h.steps).toEqual(['adopt', 'lighting', 'ambience', 'leader', 'walker']);
        const missing = stagingHarness({ missingMap: true });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(missing.create()).resolves.toBeUndefined();
        expect(missing.steps).toEqual([]);
    });

    it('a painting that did not load degrades visibly: the stand-in, a line in words, a degradation report', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const h = stagingHarness({ paintingMissing: true });
        const fills: number[][] = [];
        const graphics = {
            depth: -1,
            setDepth: (depth: number) => { graphics.depth = depth; return graphics; },
            fillStyle: () => {}, lineStyle: () => {}, strokeRect: () => {}, strokeCircle: () => {}, fillCircle: () => {},
            fillRect: (...args: number[]) => fills.push(args),
        };
        Reflect.set(Reflect.get(h.fixture, 'add'), 'graphics', () => graphics);
        const label = { once: () => label, setOrigin: vi.fn(() => label), setDepth: vi.fn(() => label) };
        const lines: string[] = [];
        const hide = vi.fn();
        Object.assign(h.scene, {
            adoptMap: (mounted: MountedDistrictMap) => {
                h.steps.push('adopt');
                if (mounted.art.below) Object.assign(mounted.art.below, { setVisible: hide });
                Object.assign(h.scene, { map: mounted.data, spawnPoint: mounted.spawn, worldArt: mounted.art });
            },
            storyText: (key: string) => key,
            addDistrictText: (_x: number, _y: number, text: string) => { lines.push(text); return label; },
        });
        await h.create();
        // Staging goes on: the map is walkable without its painting.
        expect(h.steps).toEqual(['adopt', 'lighting', 'ambience', 'leader', 'walker']);
        // The whole map gets the ground (912x696, the real Guild Grounds), under everything.
        expect(fills[0]).toEqual([0, 0, 912, 696]);
        expect(fills.length).toBeGreaterThan(1);
        expect(graphics.depth).toBe(0);
        // Phaser's missing-texture square is hidden, not left in the corner.
        expect(hide).toHaveBeenCalledWith(false);
        expect(lines).toEqual(['story.district.paintingMissing']);
        expect(h.crashReports.captureDegradation).toHaveBeenCalledWith(
            'district/painting-missing',
            expect.stringContaining(NORTH_DESCRIPTOR.image!),
            expect.objectContaining({ 'district.image': NORTH_DESCRIPTOR.image }),
        );
    });

    it('a painting that loaded draws no stand-in and reports nothing', async () => {
        const h = stagingHarness();
        await h.create();
        expect(h.crashReports.captureDegradation).not.toHaveBeenCalled();
    });
});

describe('a South resize refits the camera and leaves the walker where it stood', () => {
    afterEach(() => vi.restoreAllMocks());

    /**
     * Took over from `landing-round-trip.spec.ts`, which resized the browser
     * three times and compared `playerPos` before and after. The scene's only
     * resize handler is the one `onCreate` installs for a width-fitted map,
     * so this drives THAT closure, over the real South mount, with a walker
     * standing at the top of the beach path.
     */
    it('every viewport the browser probe used, and back', async () => {
        const h = stagingHarness({ district: { descriptor: SOUTH_DESCRIPTOR, json: SOUTH } });
        await h.create();
        expect(h.steps).toEqual(['adopt', 'lighting', 'ambience', 'leader', 'walker']);
        expect(h.resizeListeners.size).toBe(1);
        expect(h.camera.zoom).toBe(4); // a 1920-wide camera over the 504px painting

        const sprite = { x: 252, y: 12, setPosition: vi.fn() };
        const body = { reset: vi.fn(), setVelocity: vi.fn() };
        Object.assign(h.scene, { player: { sprite, body } });
        // Desktop FIT keeps the camera at 1920; a touch device's game width
        // follows the viewport (2338 for either phone orientation).
        for (const [width, zoom] of [[1920, 4], [2338, 5], [2338, 5], [1920, 4]] as const) {
            h.resize(width);
            expect(h.camera.zoom).toBe(zoom);
            expect(Reflect.get(h.scene, 'baseWorldZoom')).toBe(zoom);
            expect({ x: sprite.x, y: sprite.y }).toEqual({ x: 252, y: 12 });
        }
        expect(sprite.setPosition).not.toHaveBeenCalled();
        expect(body.reset).not.toHaveBeenCalled();
        expect(body.setVelocity).not.toHaveBeenCalled();
    });
});

describe("a story's cast, for a renderer other than Phaser (ticket #3303, B3D-12)", () => {
    it("is the stage's actors while a story holds it, and nobody without one", () => {
        const scene = Object.create(DistrictScene.prototype) as DistrictScene;
        const frames = Reflect.get(DistrictScene.prototype, 'stageActorFrames') as () => unknown[];
        expect(frames.call(scene)).toEqual([]);
        const cast = [{ id: '1', species: 'Pikachu', variant: {}, x: 4, y: 8, dir: 'down', moving: false, alpha: 1 }];
        Object.assign(scene, { sceneStage: { actorFrames: () => cast } });
        expect(frames.call(scene)).toBe(cast);
    });
});
