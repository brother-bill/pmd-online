import { describe, expect, it } from 'vitest';
import NORTH from '../../../../../public/maps/north.json';
import SOUTH from '../../../../../public/maps/south.json';
import PLOT from '../../../../../public/maps/plot.json';
import { readDistrictMap, nearestWithin, type TiledMapJson } from './district-map';
import { mountDistrictMap, type DistrictDescriptor } from './district-descriptor';
import { DISTRICT_DEPTHS } from './district-plumbing';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * One district scene reads a real map (doc 32 §1/§6, H1).
 *
 * `DistrictScene.onCreate` does exactly one thing with the map: it calls
 * `mountDistrictMap`, which reads the Tiled JSON, draws it, builds the
 * colliders, bounds the world and resolves the spawn and the exit rects. So
 * that call IS the subject here, driven against `public/maps/north.json` —
 * the Guild Grounds, 912×696px, 174 obstacle rects, 13 stations, 3 exits —
 * and a scene double.
 *
 * Not the `DistrictScene` class itself: it is a Phaser scene whose base class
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
    depth: number;
    originX?: number;
    originY?: number;
    /** True once `physics.add.existing(obj, true)` made it a static body. */
    isStatic: boolean;
    body?: FakeBody;
    setOrigin(x: number, y: number): FakeShape;
    setDepth(depth: number): FakeShape;
}

interface FakeScene {
    scene: unknown;
    /** Everything `add.*` handed out, in order. */
    readonly shapes: FakeShape[];
    /** Members of the static group the mount built. */
    readonly grouped: FakeShape[];
    /** Tile layers created through the tilemap path (the plot shape). */
    readonly tileLayers: string[];
    /** The world bounds the mount set. */
    bounds: { x: number; y: number; w: number; h: number } | null;
}

function fakeScene(opts: { tileset?: boolean } = {}): FakeScene {
    const shapes: FakeShape[] = [];
    const grouped: FakeShape[] = [];
    const tileLayers: string[] = [];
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

    const scene = {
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
        add: {
            image: (x: number, y: number, texture: string) =>
                shape({ kind: 'image', x, y, texture, depth: 0 }),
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
                    return {};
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

/**
 * What H2 will declare for the Guild Grounds, minus the parts that are its
 * call: only `west_exit` is wired here, so the spec proves descriptor→map
 * wiring without pre-empting which roads H2 opens.
 */
const NORTH_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.DistrictNorth,
    mapJson: 'maps/north.json',
    image: 'feature/district/north.png',
    // Doc 32 §2: the Guild Grounds is 2× the plot's area, so districts run at
    // integer zoom 3 rather than the square's 4.
    zoom: 3,
    bgm: 'explorers_of_sky/1-14-treasure-town',
    presence: 'north',
    spawnDefault: { x: 456, y: 348 },
    spawns: { hub: 'entrance_west' },
    exits: {
        west_exit: { to: Scenes.HubWorld, spawnOnArrival: 'north', intent: 'left' },
    },
};

const north = NORTH as unknown as TiledMapJson;

describe('a district scene reads its map (doc 32 §2)', () => {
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

        // 114×87 cells at the 8px authoring grid — read in WORLD px, never
        // multiplied by a tile size (doc 32 §2).
        expect([mounted.data.widthPx, mounted.data.heightPx]).toEqual([912, 696]);
        expect([mounted.data.tileWidth, mounted.data.tileHeight]).toEqual([8, 8]);
        expect(scene.bounds).toEqual({ x: 0, y: 0, w: 912, h: 696 });

        // 174 obstacle rects, every one of them a static body in the group.
        expect(mounted.data.colliders).toHaveLength(174);
        expect(mounted.data.colliders.filter(c => c.kind === 'rect')).toHaveLength(174);
        expect(scene.grouped).toHaveLength(174);
        expect(scene.grouped.every(shape => shape.isStatic)).toBe(true);
        // Arcade rectangles are centre-anchored; Tiled rects are top-left.
        const first = mounted.data.colliders[0];
        expect(first).toEqual({ kind: 'rect', x: 0, y: 0, w: 112, h: 64 });
        expect([scene.grouped[0].x, scene.grouped[0].y]).toEqual([56, 32]);

        // 3 exits and 13 stations on the map…
        expect([...mounted.data.exits.keys()].sort()).toEqual([
            'north_exit',
            'post_office_entrance',
            'west_exit',
        ]);
        expect(mounted.data.stations).toHaveLength(13);
        // …with the repeated name (the plaza's two stump tables) kept in the
        // LIST and collapsed in the by-name view, which is what makes 13
        // points and 12 anchors both correct. H2 stages from the list.
        expect(mounted.data.stations.filter(s => s.name === 'stump_table')).toHaveLength(2);
        expect(mounted.data.anchors.size).toBe(12);
        expect(mounted.data.anchors.get('mission_board')).toEqual({ x: 108, y: 556 });

        // The descriptor's one wired exit resolves to the MAP's rect.
        expect([...mounted.exits.keys()]).toEqual(['west_exit']);
        expect(mounted.exits.get('west_exit')).toEqual({ x: 0, y: 0, w: 4, h: 768 });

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
        // marker, and the marker's own coordinates win over the default.
        const fromHub = mountDistrictMap(scene as never, NORTH_DESCRIPTOR, north, {
            from: 'hub',
        });
        expect(fromHub.spawn).toEqual({ x: 12, y: 576 });

        // An arrival with no paired marker (and a map with no point named
        // 'spawn') keeps the descriptor's own spawn.
        const cold = mountDistrictMap(fakeScene() as never, NORTH_DESCRIPTOR, north);
        expect(cold.spawn).toEqual(NORTH_DESCRIPTOR.spawnDefault);
    });

    it('the plot shape still draws through its tileset, in layer order', () => {
        // The other map shape H1 has to keep working: tile layers over an
        // image-as-tileset, which is what the west road has shipped as.
        const descriptor: DistrictDescriptor = {
            key: Scenes.Plot,
            mapJson: 'maps/plot.json',
            tileset: { name: 'pokemon-square-base', textureKey: 'tiles' },
            zoom: 4,
            bgm: 'blue_rescue_team/1-10-rescue-team-base',
            presence: 'plot',
            spawnDefault: { x: 600, y: 248 },
            exits: { hub: { to: Scenes.HubWorld, spawnOnArrival: 'plot', intent: 'right' } },
        };
        const scene = fakeScene({ tileset: true });
        const mounted = mountDistrictMap(
            scene as never,
            descriptor,
            PLOT as unknown as TiledMapJson,
        );

        expect(scene.tileLayers).toEqual(['Below Player', 'Above Player']);
        expect(scene.shapes.filter(shape => shape.kind === 'image')).toHaveLength(0);
        expect([mounted.data.widthPx, mounted.data.heightPx]).toEqual([640, 480]);
        // The plot's own numbers, unchanged by the rebase.
        expect(mounted.spawn).toEqual({ x: 600, y: 248 });
        expect(mounted.exits.get('hub')).toEqual({ x: 628, y: 208, w: 12, h: 64 });
        expect(mounted.data.colliders).toHaveLength(14);
        expect(mounted.data.anchors.get('door')).toEqual({ x: 136, y: 344 });
    });

    it('the Landing carries its animated sea band for H3 to draw', () => {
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
});
