import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { cardLight, cardLightOf } from '../../../../shared/lib/three/card-lighting';
import { actorLight } from '../../../../shared/lib/three/pmd-actor-light';
import { isCraftingTable } from '../../../../shared/config/crafting-table-piece';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { isOutlineMesh } from '../../../../shared/lib/three/object-outline';
import type { Home3dDressing, Home3dLights } from '../home/home-3d-scene';
import {
    BODY,
    IN_THE_WAY,
    PackRoomFloor,
    STEPPED_OVER,
    packRoomWall,
    type FloorPoint,
    type PackRoomAction,
    type PackRoomPart,
} from './pack-room';
import { floorLevel } from './floor-level';
import { HOME_WALL_THICK, boundsOf, nearestRoom, roomAt, stretches, type HomePlan, type HomeSide, type HomeStretch } from './home-plan';
import { bulkOf } from './pack-room-bulk';
import { emissionReader, givesLight, lightKind, type LightKind } from './pack-room-bulb';
import { cutAway, doorwayFrame, doorwayOf } from './pack-room-doorway';
import { isShell } from './pack-room-decor';
import { RoomLightGrid, sunThrough, type RoomWindow } from './pack-room-light';
import { lightPack, lightSunny, packBackdrop, tonePack } from './pack-room-look';
import { SunShafts, sunAt, type SunNow } from './pack-room-sun';
import { MOST_BODIES, MOST_SUNS, SUN_GLSL, SUN_LIT_GLSL, SunMap } from './pack-room-sun-map';
import { packLayout, type DecorMark, type LoadedRoom } from './pack-room-pieces';
import type { YardBox, YardPlot, YardScenery } from './pack-yard-plot';
import { isLightSwitch, partKind, partMotion, seatKind, SeatTop, type PartMotion, type SeatKind, type SeatSpot } from './pack-room-parts';
import type { HomeThing } from './pack-room-residents';

/** The pack is built in real meters, where the game's Pokémon look like toys: twice their size (owner 2026-12-20). */
export const ACTOR_SCALE = 2;
/** How thick the lines round a chosen wall are, meters. */
const BAR = 0.03;
/** How finely the furniture's surfaces are read, for the walk and the light. */
const SAMPLE = 0.07;
/** What a window shows of outside: the files have nothing behind the glass. */
const OUTSIDE = { day: 0xbfe3f5, dusk: 0xf2a877, night: 0x1b2647 } as const;
/** How far from a pane tells which side of it is in, and how far in the sky's light is taken to come from, meters. */
const INSIDE = 0.6;
const SKY_IN = 0.45;
/** How much of a lamp's light a body beside it takes, how quickly it has all of it, and the least light one is ever seen in. */
const BODY_LAMP = { most: 0.42, soon: 1.2, least: 0.2 } as const;
/** The brightest a surface is in the sun, under the bloom's threshold; out of it, in a room without windows. */
const BRIGHTEST = { sun: 0.93, plain: 0.88 } as const;
/** The pack paints its whites pure white: a little under, so a lit white wall still shows its shape. */
const ALBEDO = 0.9;
/** What a lit bulb shows of itself, and how much of its light the room takes, by day and by night. */
const GLOW = { day: 0.8, night: 1.1 } as const;
const LAMPLIGHT = { day: 0.35, night: 1 } as const;
/** A lamp's strength; a neon sign's or a string of lights' is spread along it. */
const POWER: Readonly<Record<LightKind, number>> = { lamp: 0.75, sign: 0.35, string: 0.25 };
/** One bulb's worth of a long light, meters. */
const BULB_SPAN = 0.7;
/** How long a part takes to open, seconds, and how long a loose lid stays up. */
const OPENING = 0.45;
const LID_UP = 1.1;
/** How wide the hole is that a followed Pokémon is seen through a wall by, meters where it stands, and how fast it opens. */
const PEEK = 2;
const PEEK_EASE = 9;
/** What is left to be seen of a wall in the middle of the hole. */
const VEIL = 0.08;
/** The walls inside the hole are laid over everything else that blends. */
const VEIL_ORDER = 900;
/** How a surface takes the hole: not at all, cut out by it, drawn thin inside it, or thinned where it is. */
type Peek = 'none' | 'cut' | 'veil' | 'thin';
/** No one room's: a material's shapes that are drawn together, whatever room they are in. */
const WHOLE = -1;
/** How coarsely what is filled is kept, to tell whether one piece is inside another. */
const FILLED = 0.08;
/** Two uses this close along the pointer are the same thing pointed at: a cushion on its sofa. */
const THROUGH = 0.9;

const WALL = /(^|_)Wall_\d+$/;
const FLOOR = /(^|_)Floor(_?\d+)*$/;

/** How near the floor must come to a seat for whoever lives here to use it, and how high up they still open a door, meters. */
const SEAT_REACH = 0.8;
const DOOR_HIGH = 1.4;

/** Something on show to use. */
export interface PackUse {
    readonly room: number;
    readonly box: THREE.Box3;
    /** What the pointer rings: the part itself, or the whole piece. */
    ringed(): THREE.Object3D;
    action(): PackRoomAction;
    /** Use it. A seat answers where the body goes. */
    act(at: FloorPoint): SeatSpot | null;
    readonly seat: SeatKind | null;
}

/** One mesh of the files, kept to be pointed at after its shape went into the merged room. */
interface Solid {
    readonly mesh: THREE.Mesh;
    readonly box: THREE.Box3;
    readonly piece: string;
    /** The arranged piece it belongs to, or '' for the room itself. */
    readonly id: string;
    readonly shell: boolean;
    readonly wall: boolean;
    readonly material: THREE.Material;
    readonly use: PackUse | null;
    /** Of the walls, or on one: it opens for a Pokémon behind it. */
    readonly hides: boolean;
    /** On a part that moves: its shape is told from the part's own hinge. */
    readonly moves?: boolean;
}

/** A mesh's shape in the set's own space, and points all over it. */
interface Baked {
    readonly shape: THREE.BufferGeometry;
    readonly points: Float32Array;
}

interface Mover {
    readonly id: string;
    /** The part's own name, to know it again in a rebuilt room. */
    readonly name: string;
    readonly group: THREE.Group;
    readonly motion: PartMotion;
    open: boolean;
    /** Held open for a moment by whoever lives here: no one is told, and no other set takes it over (`keep`). */
    ajar: boolean;
    /** 0 shut to 1 open. */
    at: number;
    /** How long a loose lid has been up. */
    held: number;
}

interface Fixture {
    readonly id: string;
    readonly name: string;
    readonly mesh: THREE.Mesh;
    readonly material: THREE.MeshStandardMaterial;
    readonly bulbs: number[];
    readonly room: number;
    readonly wall: boolean;
    /** Its share of the glow: a cinema's screen as bright as a bulb would drown the room. */
    readonly dim: number;
    on: boolean;
}

/** Where a piece's shape lies in a room's merged one. */
interface Range {
    readonly id: string;
    readonly geometry: THREE.BufferGeometry;
    readonly start: number;
    readonly count: number;
}

/** Something a ray meets, the set's own space. */
export interface PackHit {
    readonly id: string;
    /** The room itself: a wall, a window or the floor. */
    readonly shell: boolean;
    /** A wall itself, not a window in it. */
    readonly wall: boolean;
    readonly point: THREE.Vector3;
    /** Toward where the ray came from. */
    readonly normal: THREE.Vector3;
}

/** Higher than any window sill: what is level up there on the room itself is a wall's top or a window's frame. */
const SILL = 1.4;

/** What a door or a lamp is known by, in any arrangement of its room. */
const switchKey = ({ id, name }: { readonly id: string; readonly name: string }): string => `${id}/${name}`;

/** Is a hit the top of a wall or of a window's frame, where nothing stands? */
export function isLedge({ shell, normal, point }: PackHit): boolean {
    return shell && normal.y > 0.7 && point.y > SILL;
}

const covers = ({ minX, maxX, minZ, maxZ }: YardBox, x: number, z: number): boolean => x > minX && x < maxX && z > minZ && z < maxZ;

/** Several room files standing side by side: the still furniture merged to a few draws a room, and what moves apart from it. */
export class PackSet implements Home3dDressing {
    readonly group = new THREE.Group();
    readonly actorScale = ACTOR_SCALE;
    readonly bodyClearance = BODY - 0.05;
    readonly width: number;
    readonly depth: number;
    readonly backdrop = new THREE.Color();
    readonly floor: PackRoomFloor;
    /** How high a body stands over the floor, by its id: on a seat or a bed. */
    readonly raised = new Map<string, number>();
    /** Which way a body on a seat with a back looks off it. */
    readonly seated = new Map<string, { readonly x: number; readonly z: number }>();
    /** What the pointer is on, ringed; and the piece chosen to be moved or bought, ringed too. */
    ringed: THREE.Object3D | null = null;
    marked: THREE.Object3D | readonly THREE.Object3D[] | null = null;
    /** Of what is in hand, the one piece that is ringed: what could not go further. */
    stuck: ReadonlySet<string> | null = null;
    /** What is drawn over the room for whoever arranges it. Its owner frees it. */
    tools: THREE.Object3D | null = null;
    /** Drawn over the room too, its owner's to free: the prices. */
    tags: THREE.Object3D | null = null;
    /** And the names of the other players. */
    names: THREE.Object3D | null = null;
    /** Hears of every door, drawer and lamp used here, by its key. */
    switched: ((key: string, on: boolean) => void) | null = null;
    /** Hears of a Crafting Table used here. */
    crafting: (() => void) | null = null;
    /** The rings' color, or null for the game's own. */
    outlineColor: string | null = null;
    /** Wide enough to tell what is chosen across a full room. */
    readonly outlinePx = 5;
    /** What stands round a yard, its owner's to free. */
    private around: YardScenery | null = null;
    /** Ground nothing can be put on: what stands there is not this set's own. */
    private readonly taken: readonly YardBox[];
    /** What stands there of the camp's own, which a piece may reach into. */
    private readonly stands: NonNullable<YardPlot['stands']>;
    private readonly grid: RoomLightGrid;
    /** The plan it is built to, where it is a home. */
    readonly home: HomePlan | null;
    private readonly bounds: ReturnType<typeof boundsOf> | null;
    private readonly plotW: number;
    private readonly plotD: number;
    private readonly slabs: THREE.Mesh[] = [];
    private readonly solids: Solid[] = [];
    private readonly movers: Mover[] = [];
    /** The doors and drawers of the furniture. */
    private readonly cupboards: { readonly mover: Mover; readonly use: PackUse }[] = [];
    private homely: readonly HomeThing[] | null = null;
    private readonly fixtures: Fixture[] = [];
    private readonly ranges: Range[] = [];
    /** Which cells each piece's surfaces pass through. */
    private readonly filled = new Map<string, Set<number>>();
    private readonly lifted = new Set<string>();
    private inHand: THREE.Group | null = null;
    private readonly geometries = new Set<THREE.BufferGeometry>();
    private readonly materials = new Set<THREE.Material>();
    private readonly pane: THREE.MeshBasicMaterial;
    private readonly outdoors: boolean;
    /** The panes with the sky behind them, by the window each is of. */
    private readonly panes = new Map<string, { box: THREE.Box3; readonly glass: THREE.BufferGeometry[] }>();
    /** The number of each such window's sky in the grid. */
    private readonly skies: number[] = [];
    private readonly sunMap: SunMap;
    private readonly shafts: SunShafts;
    private readonly windows: readonly { readonly window: RoomWindow; readonly glass: readonly THREE.BufferGeometry[] }[];
    /** Toward the light the windows let in, for the room's own key. */
    private readonly sunward = new THREE.Vector3(0, 1, 0);
    /** What fills in from the open front, in a room lit by its windows. */
    private readonly front = new THREE.DirectionalLight(0xffffff, 0);
    /** Who was drawn since the last frame, at their feet. */
    private readonly bodies: THREE.Vector4[] = [];
    private bodyCount = 0;
    /** The light the scene's own lamps put on a body, whatever the hour. */
    private readonly bodyLight = new THREE.Color(1, 1, 1);
    private readonly bodyCard = cardLightOf();
    private sun: SunNow = sunAt({ nightStrength: 0, duskMix: 0 });
    private sunHour = '';
    private night = 0;
    private readonly lightMap: THREE.Data3DTexture;
    private readonly fromMap: THREE.Data3DTexture;
    private readonly uniforms: Readonly<Record<'uLampLight' | 'uLampFrom' | 'uLampMin' | 'uLampSize' | 'uLampLevel' | 'uShade', THREE.IUniform>>;
    /** Whom to keep in sight through walls, world space, and how far the hole is open, 0 to 1; and the side of the wall it opens that they are on, a plane. */
    // A new Vector4 has w 1, which is a hole in the middle of every room until it has eased shut.
    private readonly peek = { uPeek: { value: new THREE.Vector4(0, 0, 0, 0) }, uPeekWall: { value: new THREE.Vector4() } };
    private readonly sight = new THREE.Raycaster();
    /** Each wall surface's twin, that draws it thin inside the hole. */
    private readonly veils: { readonly mesh: THREE.Mesh; readonly of: THREE.Material }[] = [];
    private readonly scratch: [number, number, number, number] = [0, 0, 0, 0];
    private readonly offset = new THREE.Vector3();

    private readonly surface = new Map<string, Float32Array[]>();
    /** Every mesh's shape where it stands, for the next arrangement to take over. */
    private readonly baked = new Map<string, Baked>();

    /** Given the set as it was before a change, only what changed is worked out. `plain` is the preset's `plainLight`. */
    constructor(parts: readonly LoadedRoom[], private before: PackSet | null = null, private readonly plain = false) {
        this.group.name = 'pack-room';
        const layout = packLayout(parts.map(({ part }) => part));
        this.width = layout.width;
        this.depth = layout.depth;
        this.plotW = layout.plotW;
        this.plotD = layout.plotD;
        this.outdoors = !!parts[0].part.yard;
        this.home = parts[0].part.home ?? null;
        this.bounds = this.home ? boundsOf(this.home) : null;
        this.grid = new RoomLightGrid({
            min: { x: -this.width / 2 - 0.3, y: -0.15, z: -this.depth / 2 - 0.3 },
            max: { x: this.width / 2 + 0.3, y: 4.2, z: this.depth / 2 + 0.3 },
        });
        const light = this.grid;
        const map = (): THREE.Data3DTexture => {
            const texture = new THREE.Data3DTexture(new Uint16Array(light.light.length), light.cols, light.layers, light.rows);
            texture.type = THREE.HalfFloatType;
            texture.minFilter = texture.magFilter = THREE.LinearFilter;
            return texture;
        };
        this.lightMap = map();
        this.fromMap = map();
        const { CELL } = RoomLightGrid;
        this.uniforms = {
            uLampLight: { value: this.lightMap },
            uLampFrom: { value: this.fromMap },
            uLampMin: { value: new THREE.Vector3() },
            uLampSize: { value: new THREE.Vector3(light.cols, light.layers, light.rows).multiplyScalar(CELL) },
            uLampLevel: { value: 1 },
            uShade: { value: BRIGHTEST.plain },
        };
        this.pane = new THREE.MeshBasicMaterial({ name: 'pack-room-outside' });
        this.takePane(this.pane, 'cut');
        const cell = PackRoomFloor.CELL;
        const across = Math.round(this.width / cell);
        const stood = new Uint8Array(across * Math.round(this.depth / cell));
        const spot = (x: number, z: number): number => {
            const col = Math.floor((x + this.width / 2) / cell);
            const row = Math.floor((z + this.depth / 2) / cell);
            return col < 0 || row < 0 || col >= across || row * across + col >= stood.length ? -1 : row * across + col;
        };
        const lit: { box: THREE.Box3; geometry: THREE.BufferGeometry; fixture: Fixture; color: THREE.Color; power: number }[] = [];
        for (const { part, root } of parts) {
            this.add(root, part, layout.at(part), (x, y, z) => {
                const i = spot(x, z);
                if (i >= 0) stood[i] = 1;
            }, lit);
        }
        this.taken = parts[0].part.yard?.taken ?? [];
        this.stands = parts[0].part.yard?.stands ?? { bodies: [], beds: [] };
        for (const box of [...this.taken, ...this.stands.bodies, ...this.stands.beds]) this.block(box, (x, z) => {
            const i = spot(x, z);
            if (i >= 0) stood[i] = 1;
        });
        light.shade(before?.grid);
        // The lamps last: each is worked out round everything that stands.
        for (const { box, geometry, fixture, color, power } of lit) {
            for (const at of bulbsAlong(geometry, box)) {
                fixture.bulbs.push(light.add({ ...at.point, color: [color.r, color.g, color.b], power: power * at.share }));
            }
        }
        this.windows = this.skyWindows();
        for (const { window } of this.windows) {
            const [dx, dz] = window.axis === 'x' ? [window.inward * SKY_IN, 0] : [0, window.inward * SKY_IN];
            this.skies.push(light.add({ x: window.x + dx, y: window.y, z: window.z + dz, color: [1, 1, 1], power: 1 }));
        }
        this.sunMap = new SunMap(new THREE.Box3(new THREE.Vector3(-this.width / 2, -0.1, -this.depth / 2), new THREE.Vector3(this.width / 2, 4, this.depth / 2)));
        this.shafts = new SunShafts(this.sunMap.uniforms);
        this.group.add(this.shafts.mesh);
        if (this.windows.length) {
            // The key comes over the walls the windows are in, which would keep all of it out.
            for (const mesh of this.slabs) if ((mesh.material as THREE.Material).userData['veil']) mesh.castShadow = false;
            this.front.name = 'pack-room-front';
            this.group.add(this.front, this.front.target);
        }
        this.turnSun();
        this.floor = new PackRoomFloor(-this.width / 2, -this.depth / 2, this.width, this.depth, (x, z) => stood[spot(x, z)] === 1 || !this.isIndoors(x, z), BODY, !!parts[0].part.keeper);
        this.relight();
        this.before = null;
    }

    /** The windows with a room on one side and nothing on the other. */
    private skyWindows(): { readonly window: RoomWindow; readonly glass: readonly THREE.BufferGeometry[] }[] {
        return [...this.panes.values()].flatMap(({ box, glass }) => {
            const middle = box.getCenter(new THREE.Vector3());
            const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
            const axis = half.x < half.z ? 'x' : 'z';
            const inside = (way: number): boolean => (axis === 'x' ? this.isIndoors(middle.x + way, middle.z) : this.isIndoors(middle.x, middle.z + way));
            // A room out of a file has its windows in its outer walls, its middle where the set's is.
            const [after, before] = this.home ? [inside(INSIDE), inside(-INSIDE)] : [middle[axis] < 0, middle[axis] >= 0];
            if (after === before) return [];
            const inward = after ? 1 : -1;
            const window: RoomWindow = { x: middle.x, y: middle.y, z: middle.z, axis, inward, wide: axis === 'x' ? half.z : half.x, high: half.y, toward: sunThrough(axis, inward, this.sun.slant) };
            return [{ window, glass }];
        });
    }

    /** Such ground is not walked over either. */
    private block({ minX, maxX, minZ, maxZ }: YardBox, stands: (x: number, z: number) => void): void {
        for (let x = minX + SAMPLE / 2; x < maxX; x += SAMPLE) {
            for (let z = minZ + SAMPLE / 2; z < maxZ; z += SAMPLE) stands(x, z);
        }
    }

    /** Is the ground here not to be built on? */
    isTaken(x: number, z: number): boolean {
        return this.taken.some(box => covers(box, x, z));
    }

    /** Is it inside the house or the shop? */
    isInside(x: number, z: number): boolean {
        return this.stands.bodies.some(box => covers(box, x, z));
    }

    /** The middles of the garden's beds. */
    get bedSpots(): readonly { readonly x: number; readonly z: number }[] {
        return this.stands.beds.map(({ minX, maxX, minZ, maxZ }) => ({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }));
    }

    /** Stand the camp round the yard. */
    surround(around: YardScenery | null): void {
        this.around = around;
        if (around) this.group.add(around.group);
    }

    /** Move the set to where the scene has its room. Everything here is asked in the set's own space. */
    stand(x: number, z: number): void {
        this.offset.set(x, 0, z);
        this.group.position.copy(this.offset);
        this.group.updateMatrixWorld(true);
        this.uniforms.uLampMin.value.set(this.grid.min.x + x, this.grid.min.y, this.grid.min.z + z);
        this.sunMap.stand(this.offset);
    }

    /** The hour, on what the windows look out at and on how much the lamps add. */
    setHour(frame: LightingFrame): void {
        const { nightStrength: night, duskMix } = frame;
        this.night = night;
        packBackdrop(frame, this.outdoors, this.backdrop);
        this.pane.color.set(OUTSIDE.day).lerp(new THREE.Color(OUTSIDE.dusk), duskMix).lerp(new THREE.Color(OUTSIDE.night), night);
        const dark = Math.max(night, duskMix * 0.7);
        this.uniforms.uLampLevel.value = LAMPLIGHT.day + (LAMPLIGHT.night - LAMPLIGHT.day) * dark;
        this.glow = GLOW.day + (GLOW.night - GLOW.day) * night;
        this.showGlow();
        // Laid again only when the hour has moved enough to see: the whole grid is.
        const hour = `${Math.round(night * 24)} ${Math.round(duskMix * 24)} ${(frame.tint >> 19) & 31} ${(frame.tint >> 3) & 31}`;
        if (!this.skies.length || hour === this.sunHour) return;
        this.sunHour = hour;
        this.sun = sunAt(frame);
        this.turnSun();
        this.relight();
    }

    /** Let the sun in the way it stands now. */
    private turnSun(): void {
        if (!this.windows.length) return;
        const windows = this.windows.map(({ window, glass }) => ({ window: { ...window, toward: sunThrough(window.axis, window.inward, this.sun.slant) }, glass }));
        this.sunMap.aim(windows);
        this.grid.addSun(windows.map(({ window }) => window));
        this.shafts.aim(windows.map(({ window }) => ({ window, way: this.sunMap.wayOf(window), open: this.grid.openShare(window) })));
        this.shafts.show(this.sun);
        this.sunward.set(0, 0, 0);
        for (const { window } of windows) this.sunward.add(new THREE.Vector3(...window.toward));
        this.sunward.normalize();
        this.uniforms.uShade.value = this.sun.shade;
    }

    light(lights: Home3dLights): void {
        if (this.windows.length) lightSunny(lights, this.front, this.sun, this.sunward);
        else lightPack(lights, this.outdoors ? 0 : this.night);
        // What that puts on a Pokémon, seen from over the front corner: `tintAt` answers for the rest.
        const { unshadowed, shadowed } = cardLight(this.windows.length ? [lights.fill, lights.key, this.front] : [lights.fill, lights.key], this.offset, BODY_NORMAL, BODY_SEEN, this.bodyCard);
        actorLight(this.bodyLight.copy(unshadowed).add(shadowed), HOME_3D.actorLight, this.bodyLight);
    }

    tone(renderer: THREE.WebGLRenderer): void {
        tonePack(renderer);
        // Where the preset draws no shadows the sun's own are asked for once a pixel, not five times, and its beam is a plain one.
        const fine = renderer.shadowMap.enabled;
        this.shafts.ready(fine);
        this.sunMap.stands(this.bodies.slice(0, this.bodyCount));
        this.bodyCount = 0;
        this.sunMap.step(renderer, () => this.slabs.filter(mesh => mesh.userData['stops'] && this.shown(mesh)), this.group, fine, this.plain);
    }

    /** One frame of whatever is opening or shutting. */
    step(dt: number, atOnce: boolean): void {
        if (!atOnce) this.shafts.step(dt);
        for (const mover of this.movers) {
            const { motion, group } = mover;
            if (motion.back && mover.open && mover.at === 1 && (mover.held += dt) > LID_UP) mover.open = false;
            const goal = mover.open || mover.ajar ? 1 : 0;
            if (mover.at === goal) continue;
            mover.at = atOnce ? goal : THREE.MathUtils.clamp(mover.at + (Math.sign(goal - mover.at) * dt) / OPENING, 0, 1);
            this.sunMap.stale = true;
            const amount = motion.amount * THREE.MathUtils.smoothstep(mover.at, 0, 1);
            if (motion.kind === 'slide') group.position[motion.axis] = (group.userData['shut'] as THREE.Vector3)[motion.axis] + amount;
            else group.rotation[motion.axis] = amount;
        }
    }

    /**
     * Keep a body at a place of the set in sight through the walls, or no one:
     * a round hole eases open while a wall is between it and the lens, and
     * shut again. Furniture and the floor are never opened.
     */
    keepInSight(at: { readonly x: number; readonly y: number; readonly z: number } | null, lens: THREE.Vector3, dt: number, atOnce: boolean): void {
        const { value } = this.peek.uPeek;
        const wall = at && [0.35, 1.3].map(high => this.wallBefore(new THREE.Vector3(at.x, at.y + high, at.z).add(this.offset), lens)).find(Boolean);
        const hidden = !!wall;
        const ease = atOnce || value.w < 0.02 ? 1 : 1 - Math.exp(-PEEK_EASE * dt);
        if (wall) this.peek.uPeekWall.value.lerp(wall, ease);
        if (at) value.set(at.x + this.offset.x, at.y + 0.7, at.z + this.offset.z, value.w);
        const goal = hidden ? 1 : 0;
        value.w = atOnce || Math.abs(goal - value.w) < 0.004 ? goal : value.w + (goal - value.w) * (1 - Math.exp(-PEEK_EASE * dt));
        for (const { mesh, of } of this.veils) {
            mesh.visible = value.w > 0;
            // A lamp's twin glows as the lamp does.
            const [twin, own] = [mesh.material, of] as THREE.MeshStandardMaterial[];
            if (own.isMeshStandardMaterial) twin.emissiveIntensity = own.emissiveIntensity;
        }
    }

    /** Is a wall between a place of the set and the lens? */
    walled(at: THREE.Vector3, lens: THREE.Vector3): boolean {
        return this.wallBefore(at.clone().add(this.offset), lens) !== null;
    }

    /** The nearest wall between a body and the lens: the plane of its near side, which faces the body. */
    private wallBefore(at: THREE.Vector3, lens: THREE.Vector3): THREE.Vector4 | null {
        const way = lens.clone().sub(at);
        const far = way.length();
        this.sight.set(at, way.divideScalar(far));
        this.sight.far = far;
        const local = this.sight.ray.clone();
        local.origin.sub(this.offset);
        let nearest: THREE.Intersection | null = null;
        for (const { hides, mesh, box, id } of this.solids) {
            if (!hides || this.lifted.has(id) || !local.intersectsBox(box)) continue;
            const [hit] = this.sight.intersectObject(mesh, false);
            if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
        }
        if (!nearest) return null;
        // Walls run along the room's own lines, whatever stands out of them.
        const face = nearest.face?.normal.clone().transformDirection(nearest.object.matrixWorld) ?? way;
        const alongX = Math.abs(face.x) > Math.abs(face.z);
        const side = alongX ? -Math.sign(way.x) : -Math.sign(way.z);
        return new THREE.Vector4(alongX ? side : 0, 0, alongX ? 0 : side, side * (alongX ? nearest.point.x : nearest.point.z));
    }

    /** What a ray from the lens (world space) points at that can be used, and where it meets the set. */
    pointedAt(ray: THREE.Raycaster): { use: PackUse; at: FloorPoint } | null {
        const hits: { distance: number; solid: Solid; point: THREE.Vector3 }[] = [];
        const local = ray.ray.clone();
        local.origin.sub(this.offset);
        for (const solid of this.solids) {
            if (this.lifted.has(solid.id) || !local.intersectsBox(solid.box)) continue;
            const [hit] = ray.intersectObject(solid.mesh, false);
            if (hit) hits.push({ distance: hit.distance, solid, point: hit.point });
        }
        hits.sort((a, b) => a.distance - b.distance);
        const found = hits.find(hit => hit.solid.use && hit.distance < hits[0].distance + THROUGH);
        return found?.solid.use ? { use: found.solid.use, at: { x: found.point.x - this.offset.x, z: found.point.z - this.offset.z } } : null;
    }

    /** What a body standing at `from` and facing (`x`, `z`) has in reach, or null. */
    inReach(from: FloorPoint, facing: FloorPoint, reach: number): PackUse | null {
        const at = new THREE.Vector3();
        let best: PackUse | null = null;
        let least = Number.POSITIVE_INFINITY;
        const room = this.roomAt(from);
        for (const use of new Set(this.solids.flatMap(({ use }) => use ?? []))) {
            if (use.room !== room || use.box.min.y > 2) continue;
            use.box.clampPoint(at.set(from.x, 0.7, from.z), at);
            const far = Math.hypot(at.x - from.x, at.z - from.z);
            if (far > reach) continue;
            const ahead = far > 1e-3 ? ((at.x - from.x) * facing.x + (at.z - from.z) * facing.z) / far : 1;
            const score = far + Math.abs(at.y - 0.7) * 0.5 - ahead * 0.6;
            if (score < least) [best, least] = [use, score];
        }
        return best;
    }

    /**
     * What a body's own colors are multiplied by where it stands, world
     * space: the hour's light, more and warmer by a lamp, more again in the
     * sun, and never so little that it cannot be made out.
     */
    tintAt(x: number, y: number, z: number, out: THREE.Color): THREE.Color {
        const [r, g, b, sunny] = this.grid.onBody(x - this.offset.x, y, z - this.offset.z, this.scratch);
        const level = this.uniforms.uLampLevel.value as number;
        const lamp = (value: number): number => BODY_LAMP.most * (1 - Math.exp(-value * level * BODY_LAMP.soon));
        if (!this.windows.length) return out.setRGB(1 + 0.7 * lamp(r), 1 + 0.7 * lamp(g), 1 + 0.7 * lamp(b));
        if (this.bodyCount < MOST_BODIES) (this.bodies[this.bodyCount++] ??= new THREE.Vector4()).set(x, y, z, 0);
        const { body, bodySun } = this.sun;
        out.setRGB(body.r + lamp(r) + bodySun.r * sunny, body.g + lamp(g) + bodySun.g * sunny, body.b + lamp(b) + bodySun.b * sunny);
        const bright = 0.2126 * out.r + 0.7152 * out.g + 0.0722 * out.b;
        if (bright < BODY_LAMP.least) out.multiplyScalar(BODY_LAMP.least / bright);
        // The scene's lights are on it as well, and its colors are multiplied as they are painted, not as light.
        const share = (want: number, has: number): number => (want / Math.max(0.05, has)) ** (1 / 2.2);
        return out.setRGB(share(out.r, this.bodyLight.r), share(out.g, this.bodyLight.g), share(out.b, this.bodyLight.b));
    }

    /** What an arranged piece does, or null: the most useful of its parts. */
    useOf(id: string): PackUse | null {
        return this.solids.find(solid => solid.id === id && solid.use)?.use ?? null;
    }

    /** The seat a piece is, or null. */
    seatOf(id: string): PackUse | null {
        return this.solids.find(solid => solid.id === id && solid.use?.seat)?.use ?? null;
    }

    /** The piece a use is of. */
    pieceOf(use: PackUse): string | null {
        return this.solids.find(solid => solid.use === use)?.id ?? null;
    }

    /** What whoever lives here can use from the floor: seats and beds, and the doors and drawers of the furniture. Never a lamp or a tap. */
    things(): readonly HomeThing[] {
        return (this.homely ??= [...this.seatsToUse(), ...this.doorsToOpen()]);
    }

    private seatsToUse(): HomeThing[] {
        const seen = new Set<PackUse>();
        return this.solids.flatMap(({ id, use }): HomeThing[] => {
            if (!id || !use?.seat || seen.has(use) || /toilet/i.test(id)) return [];
            seen.add(use);
            const at = use.box.getCenter(new THREE.Vector3());
            const from = this.floor.nearest(at.x, at.z);
            // A doll's chair on a shelf is a chair by its name too.
            if (!from || use.box.min.y > 0.4 || !this.isBeside(from, use.box, SEAT_REACH)) return [];
            return [{ id, at: { x: at.x, z: at.z }, from, seat: use.seat }];
        });
    }

    private doorsToOpen(): HomeThing[] {
        return this.cupboards.flatMap(({ mover, use: { box } }): HomeThing[] => {
            if (box.min.y > DOOR_HIGH) return [];
            const at = box.getCenter(new THREE.Vector3());
            const whole = this.boxOf(mover.id).getCenter(new THREE.Vector3());
            const [wide, deep] = [box.max.x - box.min.x, box.max.z - box.min.z];
            const { kind, axis } = mover.motion;
            // It looks the way its drawer comes out, or its door is thin.
            const out = kind === 'slide' ? axis : wide < deep ? 'x' : 'z';
            if (out === 'y') return [];
            const front = { x: 0, z: 0, [out]: Math.sign(at[out] - whole[out]) || 1 };
            // Clear of the door's own swing.
            const off = 0.45 + Math.min(0.7, out === 'x' ? deep : wide);
            const want = { x: at.x + front.x * off, z: at.z + front.z * off };
            const from = this.floor.nearest(want.x, want.z);
            if (!from || Math.hypot(from.x - want.x, from.z - want.z) > 0.35 || this.roomAt(from) !== this.roomAt(whole)) return [];
            return [{ id: mover.id, at: { x: at.x, z: at.z }, from, seat: null, ajar: on => { mover.ajar = on && !mover.open; } }];
        });
    }

    private isBeside({ x, z }: FloorPoint, box: THREE.Box3, reach: number): boolean {
        const near = box.clampPoint(new THREE.Vector3(x, box.min.y, z), new THREE.Vector3());
        return Math.hypot(near.x - x, near.z - z) <= reach;
    }

    /** The middle of each way between the home's rooms. */
    doorways(): readonly FloorPoint[] {
        const { home, bounds } = this;
        if (!home || !bounds) return [];
        return stretches(home).flatMap(({ way, side, from, to, line }) => {
            if (way.kind !== 'door' && way.kind !== 'arch') return [];
            const along = (from + to) / 2 + way.at;
            const [x, z] = side === 'left' ? [line, along] : [along, line];
            return [{ x: x - this.width / 2 - bounds.x, z: z - this.depth / 2 - bounds.z }];
        });
    }

    /** What a ray (world space) meets, nearest first, whatever is in hand left out. */
    struck(ray: THREE.Raycaster): PackHit[] {
        const hits: (PackHit & { readonly distance: number })[] = [];
        const local = ray.ray.clone();
        local.origin.sub(this.offset);
        for (const solid of this.solids) {
            if (this.lifted.has(solid.id) || !local.intersectsBox(solid.box)) continue;
            const [hit] = ray.intersectObject(solid.mesh, false);
            if (!hit?.face) continue;
            const normal = hit.face.normal.clone().transformDirection(solid.mesh.matrixWorld);
            if (normal.dot(ray.ray.direction) > 0) normal.negate();
            hits.push({ id: solid.id, shell: solid.shell, wall: solid.wall, point: hit.point.clone().sub(this.offset), normal, distance: hit.distance });
        }
        return hits.sort((a, b) => a.distance - b.distance);
    }

    /** How much of a piece and of the floor round it is out of sight from `eye` (the set's space), 0 to 1; more than `most` is not counted on. */
    hiddenFrom(eye: THREE.Vector3, id: string, box: THREE.Box3, most = 1): number {
        const middle = box.getCenter(new THREE.Vector3());
        const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        const room = this.homeRoomAt(middle.x, middle.z);
        const looks: [x: number, y: number, z: number, weight: number][] = [
            [middle.x, middle.y, middle.z, 2],
            // Four corners of the eight, no two on one edge.
            ...[[1, 1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, 1]].map(([x, y, z]): [number, number, number, number] => [middle.x + half.x * 0.8 * x, middle.y + half.y * 0.8 * y, middle.z + half.z * 0.8 * z, 1]),
            // The room about it counts for less: a wall across half the picture is no look at it either.
            ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]): [number, number, number, number] => [middle.x + (half.x + 0.8) * x, 0.4, middle.z + (half.z + 0.8) * z, 0.75]).filter(([x, , z]) => this.homeRoomAt(x, z) === room),
        ];
        const all = looks.reduce((sum, [, , , weight]) => sum + weight, 0);
        let hidden = 0;
        for (const [x, y, z, weight] of looks) {
            if (hidden / all > most) break;
            if (this.between(eye, new THREE.Vector3(x, y, z), id)) hidden += weight;
        }
        return hidden / all;
    }

    /** Does anything but `id` stand between two places of the set's space? */
    private between(from: THREE.Vector3, to: THREE.Vector3, id: string): boolean {
        const way = to.clone().sub(from);
        const far = way.length() - 0.1;
        const local = new THREE.Ray(from, way.normalize());
        this.sight.set(from.clone().add(this.offset), local.direction);
        this.sight.far = far;
        const met = new THREE.Vector3();
        return this.solids.some(solid => {
            if (solid.id === id || this.lifted.has(solid.id)) return false;
            // The floor and what lies on it hide nothing from above.
            if (solid.box.max.y < Math.min(from.y, to.y)) return false;
            if (!solid.box.containsPoint(from) && (!local.intersectBox(solid.box, met) || met.distanceTo(from) > far)) return false;
            return this.sight.intersectObject(solid.mesh, false).length > 0;
        });
    }

    /** The highest thing to stand on under a point of the set's space. */
    under(x: number, y: number, z: number): PackHit | null {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z).add(this.offset), new THREE.Vector3(0, -1, 0));
        return this.struck(ray).find(hit => hit.normal.y > 0.7 && !isLedge(hit)) ?? null;
    }

    /** How high the floor is underfoot: on a carpet or a step, over the boards. */
    underfoot(x: number, z: number): number {
        const under = this.under(x, STEPPED_OVER, z)?.point.y ?? 0;
        return Math.max(0, under);
    }

    /** Is there wall, or a window in it, behind a point `off` from it? */
    hasWall(at: THREE.Vector3, normal: THREE.Vector3, off: number): boolean {
        const from = at.clone().addScaledVector(normal, 0.2).add(this.offset);
        const ray = new THREE.Raycaster(from, normal.clone().negate(), 0, off + 0.6);
        return this.struck(ray).some(({ shell, normal: { y } }) => shell && Math.abs(y) < 0.7);
    }

    /** Where the walls' faces are, and the open sides' edges, round a point: a piece stays inside. In a home, its room's. */
    inside(x = 0, z = 0): { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number } {
        const [left, back] = [-this.width / 2, -this.depth / 2];
        if (this.home) {
            const [px, pz] = this.onPlan(x, z);
            const room = nearestRoom(this.home, px, pz);
            const to = [room.x - px + x, room.z - pz + z];
            return { minX: to[0] + HOME_WALL_THICK, maxX: to[0] + room.w, minZ: to[1] + HOME_WALL_THICK, maxZ: to[1] + room.d };
        }
        let [minX, minZ] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
        for (const { shell, box } of this.solids) {
            if (!shell || box.max.y < 1.5) continue;
            if (box.min.x < left + 0.3 && box.max.x < left + 0.8) minX = Math.min(minX, box.max.x);
            if (box.min.z < back + 0.3 && box.max.z < back + 0.8) minZ = Math.min(minZ, box.max.z);
        }
        return { minX: Math.max(left, Number.isFinite(minX) ? minX : left), maxX: -left, minZ: Math.max(back, Number.isFinite(minZ) ? minZ : back), maxZ: -back };
    }

    /** A point of the set on its home's plan. */
    private onPlan(x: number, z: number): [number, number] {
        const { bounds } = this;
        return bounds ? [x + this.width / 2 + bounds.x, z + this.depth / 2 + bounds.z] : [x, z];
    }

    /** Is there a room's floor here? A home of several rooms may have ground outside them. */
    isIndoors(x: number, z: number): boolean {
        return !this.home || roomAt(this.home, ...this.onPlan(x, z)) !== null;
    }

    /** The home's room a point is in, or the nearest. */
    homeRoomAt(x: number, z: number): number | null {
        return this.home && nearestRoom(this.home, ...this.onPlan(x, z)).id;
    }

    /** The face of a home's wall that a hit is on: its stretch, and the room and side it is seen from. */
    wallFaceAt({ point, normal }: Pick<PackHit, 'point' | 'normal'>): { readonly key: string; readonly room: number; readonly side: HomeSide } | null {
        if (!this.home) return null;
        const [x, z] = this.onPlan(point.x, point.z);
        const level = Math.abs(normal.x) > Math.abs(normal.z);
        const [across, along] = level ? [x, z] : [z, x];
        const off = ({ line, from, to }: HomeStretch): number => Math.abs(across - line - HOME_WALL_THICK / 2) + Math.max(0, from - along, along - to) * 2;
        const near = stretches(this.home).filter(({ side }) => (side === 'left') === level);
        if (!near.length) return null;
        const met = near.reduce((best, each) => (off(each) < off(best) ? each : best));
        if (off(met) > 0.6) return null;
        const far = (level ? normal.x : normal.z) < 0;
        return far && met.beyond ? { key: met.key, room: met.beyond.id, side: level ? 'right' : 'front' } : { key: met.key, room: met.room.id, side: met.side };
    }

    /** One stretch of wall whole, for the ring to go round. */
    wallShape(key: string): THREE.Object3D | null {
        const met = this.home && stretches(this.home).find(stretch => stretch.key === key);
        if (!met || !this.bounds) return null;
        const name = `pack-room-wall-${key}`;
        const known = this.group.getObjectByName(name);
        if (known) return known;
        const { side, from, to, line } = met;
        const [along, across] = [(from + to) / 2, line + HOME_WALL_THICK / 2];
        const [w, d] = side === 'left' ? [HOME_WALL_THICK, to - from] : [to - from, HOME_WALL_THICK];
        // Its edges alone: what the wall looks like stays to be seen, and so does the next room through an open one.
        const size = [w, 3.6, d] as const;
        const bars = [0, 1, 2].flatMap(axis => [-1, 1].flatMap(one => [-1, 1].map(two => {
            const [b, c] = [0, 1, 2].filter(other => other !== axis);
            const bar = new THREE.BoxGeometry(...size.map((long, i) => (i === axis ? long + BAR : BAR)) as [number, number, number]);
            const at = [0, 0, 0];
            at[b] = (one * size[b]) / 2;
            at[c] = (two * size[c]) / 2;
            return bar.translate(at[0], at[1], at[2]);
        })));
        const geometry = mergeGeometries(bars);
        for (const bar of bars) bar.dispose();
        const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name;
        mesh.position.set((side === 'left' ? across : along) - this.bounds.x - this.width / 2, 1.8, (side === 'left' ? along : across) - this.bounds.z - this.depth / 2);
        this.geometries.add(geometry);
        this.materials.add(material);
        this.group.add(mesh);
        return mesh;
    }

    /** The middles of the cells some pieces fill, the set's space. */
    cellsOf(ids: ReadonlySet<string>): THREE.Vector3[] {
        return [...ids].flatMap(id => [...(this.filled.get(id) ?? [])].map(cellMiddle));
    }

    /** Ring an arranged piece whole. */
    shapeOf(id: string): THREE.Object3D | null {
        const solid = this.solids.find(each => each.id === id && !each.moves) ?? this.solids.find(each => each.id === id);
        return solid && !solid.moves ? this.pieceShape(solid.piece) : null;
    }

    /** Where an arranged piece is, the set's space. */
    boxOf(id: string): THREE.Box3 {
        return this.solids.filter(solid => solid.id === id && !solid.moves).reduce((all, { box }) => all.union(box), new THREE.Box3());
    }

    /** Take pieces out of the room and into a group of their own, to move about until the room is built again. */
    lift(ids: ReadonlySet<string>): THREE.Group {
        const group = new THREE.Group();
        group.name = 'pack-room-in-hand';
        group.matrixAutoUpdate = false;
        this.sunMap.stale = true;
        for (const id of ids) this.lifted.add(id);
        for (const { id, geometry, start, count } of this.ranges) {
            if (!ids.has(id)) continue;
            const position = geometry.getAttribute('position');
            // Triangles with no size are not drawn.
            for (let i = start; i < start + count; i++) position.setXYZ(i, 0, 0, 0);
            position.needsUpdate = true;
        }
        for (const mover of this.movers) if (ids.has(mover.id)) mover.group.visible = false;
        for (const fixture of this.fixtures) if (ids.has(fixture.id)) fixture.mesh.visible = false;
        for (const solid of this.solids) {
            if (!ids.has(solid.id)) continue;
            // A shape of its own: the ring writes into it, and the next arrangement takes the room's shapes over.
            const shape = sharing(solid.mesh.geometry);
            const mesh = new THREE.Mesh(shape, solid.material);
            if (solid.moves) mesh.applyMatrix4(new THREE.Matrix4().makeTranslation(-this.offset.x, 0, -this.offset.z).multiply(solid.mesh.matrixWorld));
            mesh.castShadow = !solid.material.transparent;
            mesh.receiveShadow = true;
            mesh.userData['piece'] = solid.id;
            group.add(mesh);
            this.geometries.add(shape);
        }
        if (this.inHand) this.group.remove(this.inHand);
        this.inHand = group;
        this.group.add(group);
        this.ringed = null;
        this.marked = group;
        return group;
    }

    /** Leave this set's doors open and lamps off as the one before it had them. */
    keep(before: PackSet): void {
        const key = switchKey;
        const open = new Set(before.movers.filter(mover => mover.open && !mover.motion.back).map(key));
        for (const mover of this.movers) {
            if (!open.has(key(mover))) continue;
            mover.open = true;
            mover.at = 0.999;
        }
        const off = new Set(before.fixtures.filter(fixture => !fixture.on).map(key));
        for (const fixture of this.fixtures) if (off.has(key(fixture))) fixture.on = false;
        if (off.size) this.relight();
    }

    /** Doors and lamps as someone else left them, by their keys; what is not here is left out. */
    setSwitches(states: ReadonlyMap<string, boolean>): void {
        for (const mover of this.movers) {
            const open = states.get(switchKey(mover));
            if (open === undefined || open === mover.open) continue;
            mover.open = open;
            mover.held = 0;
        }
        let lit = false;
        for (const fixture of this.fixtures) {
            const on = states.get(switchKey(fixture));
            if (on === undefined || on === fixture.on) continue;
            fixture.on = on;
            lit = true;
        }
        if (lit) this.relight();
    }

    outlined(): readonly THREE.Object3D[] {
        const meshes: THREE.Object3D[] = [];
        // Glass is left out: its ring would show through it and fill the pane.
        for (const ringed of [this.marked, this.ringed].flat()) {
            ringed?.traverse(object => {
                const mesh = object as THREE.Mesh;
                if (this.stuck && mesh.userData['piece'] !== undefined && !this.stuck.has(mesh.userData['piece'] as string)) return;
                if (mesh.isMesh && mesh.visible && !isOutlineMesh(mesh) && !(mesh.material as THREE.Material).transparent) meshes.push(mesh);
            });
        }
        return meshes;
    }

    hiddenFromAo(): THREE.Object3D[] {
        // The beam is air: the pass took it for a wall and drew its corners dark.
        return [this.shafts.mesh, ...this.slabs.filter(mesh => (mesh.material as THREE.Material).transparent), ...this.veils.map(({ mesh }) => mesh), ...(this.around?.far ?? [])];
    }

    afterOutput(): readonly THREE.Object3D[] {
        return [this.tools, this.tags, this.names].filter(each => each !== null);
    }

    showNames(names: THREE.Object3D | null): void {
        if (this.names === names) return;
        if (this.names?.parent === this.group) this.group.remove(this.names);
        this.names = names;
        if (names) this.group.add(names);
    }

    showTags(tags: THREE.Object3D | null): void {
        if (this.tags === tags) return;
        if (this.tags?.parent === this.group) this.group.remove(this.tags);
        this.tags = tags;
        if (tags) this.group.add(tags);
    }

    /** Draw something over the room, or nothing. */
    showTools(tools: THREE.Object3D | null): void {
        if (this.tools === tools) return;
        if (this.tools?.parent === this.group) this.group.remove(this.tools);
        this.tools = tools;
        if (tools) this.group.add(tools);
    }

    dispose(): void {
        // The pictures are the files' own, for the next arrangement to use.
        for (const geometry of this.geometries) geometry.dispose();
        for (const material of this.materials) material.dispose();
        this.lightMap.dispose();
        this.fromMap.dispose();
        this.pane.dispose();
        this.shafts.dispose();
        this.sunMap.dispose();
    }

    /** Is a mesh drawn? One on a part goes with it. */
    private shown(mesh: THREE.Mesh): boolean {
        return mesh.visible && (mesh.parent === this.group || !!mesh.parent?.visible);
    }

    private glow: number = GLOW.day;

    private roomAt({ x, z }: FloorPoint): number {
        if (this.home) return nearestRoom(this.home, ...this.onPlan(x, z)).id;
        return Math.floor((z + this.depth / 2) / this.plotD) * 100 + Math.floor((x + this.width / 2) / this.plotW);
    }

    private showGlow(): void {
        for (const { material, on, dim } of this.fixtures) material.emissiveIntensity = on ? this.glow * dim : 0;
    }

    /** Lay the light of the lamps that are on. */
    private relight(): void {
        const levels: (number | [number, number, number])[] = [];
        for (const { bulbs, on } of this.fixtures) for (const bulb of bulbs) levels[bulb] = on ? 1 : 0;
        // The lamps are turned down by day (`uLampLevel`); the sun is not.
        const { color, patch, sky } = this.sun;
        const share = sky / (this.uniforms.uLampLevel.value as number);
        for (const each of this.skies) levels[each] = [color.r * share, color.g * share, color.b * share];
        (this.sunMap.uniforms.uSunColor.value as THREE.Color).copy(color).multiplyScalar(patch);
        this.grid.mix(levels);
        const { light, from, open, sunny } = this.grid;
        for (let i = 0; i < open.length; i++) {
            light[i * 4 + 3] = open[i];
            from[i * 4 + 3] = sunny[i];
        }
        for (const [texture, values] of [[this.lightMap, light], [this.fromMap, from]] as const) {
            const data = texture.image.data as unknown as Uint16Array;
            for (let i = 0; i < values.length; i++) data[i] = values[i] === 0 ? 0 : THREE.DataUtils.toHalfFloat(values[i]);
            texture.needsUpdate = true;
        }
        this.showGlow();
    }

    private switchLights(fixtures: readonly Fixture[]): void {
        const on = !fixtures.some(fixture => fixture.on);
        for (const fixture of fixtures) fixture.on = on;
        this.relight();
        for (const fixture of fixtures) this.switched?.(switchKey(fixture), on);
    }

    private add(
        root: THREE.Object3D,
        part: PackRoomPart,
        at: FloorPoint,
        stands: (x: number, y: number, z: number) => void,
        lit: { box: THREE.Box3; geometry: THREE.BufferGeometry; fixture: Fixture; color: THREE.Color; power: number }[],
    ): void {
        root.updateMatrixWorld(true);
        const meshes: { mesh: THREE.Mesh; node: THREE.Object3D; box: THREE.Box3 }[] = [];
        const nodeBoxes = new Map<THREE.Object3D, THREE.Box3>();
        root.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry.computeBoundingBox();
            const node = nodeOf(mesh);
            const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
            meshes.push({ mesh, node, box });
            nodeBoxes.set(node, (nodeBoxes.get(node) ?? new THREE.Box3()).union(box));
        });
        const floorY = floorLevel(meshes.filter(({ node }) => FLOOR.test(node.name)).map(({ mesh }) => mesh)) ?? 0;
        const place = new THREE.Matrix4().makeTranslation(at.x, -floorY, at.z);
        const shift = new THREE.Vector3(at.x, -floorY, at.z);
        const placed = (box: THREE.Box3): THREE.Box3 => box.clone().translate(shift);
        const top = root;
        const pieceBoxes = new Map<string, THREE.Box3>();
        for (const { node, box } of meshes) {
            const piece = pieceOf(node, top).uuid;
            pieceBoxes.set(piece, (pieceBoxes.get(piece) ?? new THREE.Box3()).union(placed(box)));
        }
        const glowing = new Set(meshes.filter(({ mesh }) => givesLight(materialOf(mesh))).map(({ node }) => pieceOf(node, top).uuid));

        // The walls' surfaces are apart from the rest, for only they open for a Pokémon behind them.
        const dressings = Array.from({ length: 4 }, () => new Map<THREE.Material, THREE.Material>());
        const dressed = (source: THREE.Material, onWall: boolean, dense = false): THREE.Material => {
            const known = dressings[(onWall ? 1 : 0) + (this.plain && dense ? 2 : 0)];
            let material = known.get(source);
            if (!material) known.set(source, material = this.dress(source, onWall, dense));
            return material;
        };
        // One draw a material and a room: a room out of sight then costs nothing. The walls, and what is seen through, stay whole.
        const still = new Map<THREE.Material, Map<number, { shape: THREE.BufferGeometry; id: string }[]>>();
        const moverOf = new Map<THREE.Object3D, { mover: Mover; use: PackUse; shapes: Map<THREE.Material, THREE.BufferGeometry[]> }>();
        const uses = new Map<string, PackUse>();
        const keepStill = (material: THREE.Material, shape: THREE.BufferGeometry, id: string, room = WHOLE): void => {
            const rooms = still.get(material) ?? new Map<number, { shape: THREE.BufferGeometry; id: string }[]>();
            const shapes = rooms.get(room) ?? [];
            shapes.push({ shape, id });
            still.set(material, rooms.set(room, shapes));
        };
        const roomFixtures: Fixture[] = [];
        const paint = emissionReader();

        const doorways = (part.doors ?? []).map(name => {
            const frames = meshes.filter(({ node }) => pieceOf(node, top).name === name);
            const hole = placed(frames.reduce((all, { box }) => all.union(box), new THREE.Box3()));
            const wall = meshes.find(({ node, box }) => WALL.test(node.name) && placed(box).intersectsBox(hole));
            const frame = frames.find(({ mesh }) => !/glass/i.test(materialOf(mesh).name));
            if (!wall || !frame) throw new Error(`Room_${part.file}: no wall round ${name}`);
            const uv = frame.mesh.geometry.getAttribute('uv');
            return { hole: doorwayOf(hole, placed(wall.box)), source: materialOf(frame.mesh), paint: { u: uv.getX(0), v: uv.getY(0) } };
        });
        const cutOut = new Set(part.doors ?? []);

        for (const { mesh, node, box } of meshes) {
            if (cutOut.has(pieceOf(node, top).name)) continue;
            const source = materialOf(mesh);
            const piece = pieceOf(node, top);
            const mark = piece.userData['decor'] as DecorMark | undefined;
            const id = mark?.id ?? '';
            const whole = pieceBoxes.get(piece.uuid)!;
            const room = this.home ? this.roomAt({ x: (whole.min.x + whole.max.x) / 2, z: (whole.min.z + whole.max.z) / 2 }) : part.row * 100 + part.col;
            const shell = !mark && isShell(piece.name);
            const wall = shell && WALL.test(piece.name);
            const world = place.clone().multiply(mesh.matrixWorld);
            const { shape, points } = this.bake(mesh.geometry, world, () => {
                let whole = plainGeometry(mesh.geometry, world);
                if (!WALL.test(node.name)) return whole;
                for (const { hole } of doorways) {
                    // Past the wall's faces and the floor, so nothing of it is left as thin as paper.
                    const cut = hole.clone().expandByVector(new THREE.Vector3(0.001, 0.001, 0.001));
                    cut.min.y -= 0.5;
                    if (cut.intersectsBox(placed(box))) whole = cutAway(whole, cut);
                }
                return whole;
            });
            const at = placed(box);
            const isFloor = FLOOR.test(node.name);
            const isWall = !isFloor && packRoomWall(node.name, box);

            if (givesLight(source)) {
                const material = this.dress(source, isWall) as THREE.MeshStandardMaterial;
                const lamp = this.show(shape, material, `lamp-${node.name}`);
                lamp.castShadow = lamp.userData['stops'] = false;
                this.fill(id, points);
                const fixture: Fixture = { id, name: node.name, mesh: lamp, material, bulbs: [], room, wall: /wall|neon|sign|light|letter|note|decor/i.test(node.name), dim: glowShare(at), on: true };
                this.fixtures.push(fixture);
                roomFixtures.push(fixture);
                lit.push({ box: at, geometry: shape, fixture, color: paint(source as THREE.MeshStandardMaterial, shape), power: POWER[lightKind(node.name)] });
                const use = this.lampUse(piece.uuid, fixture, room, pieceBoxes.get(piece.uuid)!, uses);
                this.solids.push({ mesh: standIn(shape, this.group), box: at, piece: piece.uuid, id, shell, wall, material, use, hides: isWall });
                continue;
            }

            let material = dressed(source, isWall, isDense(shape, at));
            // A window looks outside, unless its wall is shared with the room beyond.
            const between = (part.col > 0 && box.max.x < 0 && box.max.x - box.min.x < box.max.z - box.min.z) || (part.row > 0 && box.max.z < 0 && box.max.z - box.min.z < box.max.x - box.min.x);
            if (/glass/i.test(material.name) && /window/i.test(node.name) && !between) {
                material = this.pane;
                const pane = this.panes.get(piece.uuid) ?? { box: new THREE.Box3(), glass: [] };
                pane.box.union(at);
                pane.glass.push(shape.clone());
                this.panes.set(piece.uuid, pane);
            }

            if (!isFloor) this.fill(id, points);
            if (!isFloor && !glowing.has(piece.uuid) && !material.transparent) {
                const small = Math.max(at.max.x - at.min.x, at.max.y - at.min.y, at.max.z - at.min.z) < STEPPED_OVER;
                each(points, (x, y, z) => {
                    if (!small || isWall) this.grid.block(x, y, z);
                    if (!small && y > IN_THE_WAY.from && y < IN_THE_WAY.to) stands(x, y, z);
                });
            } else if (glowing.has(piece.uuid)) {
                each(points, (x, y, z) => {
                    if (y > IN_THE_WAY.from && y < IN_THE_WAY.to) stands(x, y, z);
                });
            }

            const moving = movingNode(node, top);
            let entry = moving ? moverOf.get(moving) : undefined;
            if (moving && !entry) {
                // Told before the piece was turned: the pack's parts lie square to their room.
                const squared = mark?.turn ? new THREE.Matrix4().makeTranslation(mark.x, 0, mark.z)
                    .multiply(new THREE.Matrix4().makeRotationY(-mark.turn)).multiply(new THREE.Matrix4().makeTranslation(-mark.x, 0, -mark.z)) : null;
                const boxed = (of: THREE.Object3D): THREE.Box3 => {
                    if (!squared) return nodeBoxes.get(of)!;
                    const all = new THREE.Box3();
                    for (const own of meshes) {
                        if (own.node === of) all.union(own.mesh.geometry.boundingBox!.clone().applyMatrix4(squared.clone().multiply(own.mesh.matrixWorld)));
                    }
                    return all;
                };
                const pivot = moving.getWorldPosition(new THREE.Vector3());
                if (squared) pivot.applyMatrix4(squared);
                const kind = partKind(moving.name)!;
                const motion = partMotion(kind, boxed(moving), pivot, moving.parent && nodeBoxes.has(moving.parent) ? boxed(moving.parent) : null);
                if (motion) {
                    const turned = new THREE.Group();
                    turned.position.copy(shift);
                    if (mark && squared) {
                        turned.rotation.y = mark.turn;
                        turned.position.add(new THREE.Vector3(mark.x, 0, mark.z)).sub(new THREE.Vector3(mark.x, 0, mark.z).applyAxisAngle(UP, mark.turn));
                    }
                    this.group.add(turned);
                    const group = new THREE.Group();
                    group.name = `pack-room-${moving.name}`;
                    group.position.copy(pivot);
                    group.userData['shut'] = group.position.clone();
                    turned.add(group);
                    turned.updateMatrixWorld(true);
                    const mover: Mover = { id, name: moving.name, group, motion, open: false, ajar: false, at: 0, held: 0 };
                    this.movers.push(mover);
                    entry = { mover, use: this.moverUse(mover, kind === 'knob' || kind === 'handle', room, placed(nodeBoxes.get(moving)!)), shapes: new Map() };
                    moverOf.set(moving, entry);
                    if (id && (kind === 'door' || kind === 'drawer')) this.cupboards.push({ mover, use: entry.use });
                }
            }
            if (entry) {
                const { group } = entry.mover;
                const own = shape.clone().applyMatrix4(group.matrixWorld.clone().invert());
                const shapes = entry.shapes.get(material) ?? [];
                shapes.push(own);
                entry.shapes.set(material, shapes);
                // Its box takes in the part shut and open, so an open door can be pointed at too.
                this.solids.push({ mesh: standIn(own, group), box: at.clone().expandByScalar(Math.max(...at.getSize(new THREE.Vector3()).toArray())), piece: piece.uuid, id, shell, wall, material, use: entry.use, hides: isWall, moves: true });
            } else {
                keepStill(material, shape, id, isWall || material.transparent ? WHOLE : room);
                const seat = isFloor || isWall ? null : seatKind(piece.name);
                const use = isLightSwitch(node.name) ? this.switchUse(piece.uuid, roomFixtures, room, at, uses)
                    : glowing.has(piece.uuid) ? uses.get(piece.uuid) ?? null
                        : seat ? this.seatUse(piece.uuid, seat, room, pieceBoxes.get(piece.uuid)!, uses)
                            : isCraftingTable(piece.name) ? this.craftUse(piece.uuid, room, pieceBoxes.get(piece.uuid)!, uses) : null;
                this.solids.push({ mesh: standIn(shape, this.group), box: at, piece: piece.uuid, id, shell, wall, material, use, hides: isWall });
            }
        }
        for (const { hole, source, paint } of doorways) {
            const material = dressed(source, true);
            for (const shape of doorwayFrame(hole, paint)) {
                alongSurface(shape, SAMPLE, (x, y, z) => {
                    this.grid.block(x, y, z);
                    if (y > IN_THE_WAY.from && y < IN_THE_WAY.to) stands(x, y, z);
                });
                keepStill(material, shape, '');
            }
        }
        // A lamp's foot may come before its bulb in the file: hand it the use its bulb made.
        this.solids.forEach((solid, i) => {
            if (!solid.use && uses.has(solid.piece)) this.solids[i] = { ...solid, use: uses.get(solid.piece)! };
        });
        for (const { mover, shapes } of moverOf.values()) for (const [material, geometries] of shapes) this.show(merge(geometries), material, 'part', mover.group);
        for (const [material, rooms] of still) for (const shapes of rooms.values()) {
            const counts = shapes.map(({ shape }) => shape.getAttribute('position').count);
            const { geometry } = this.show(merge(shapes.map(({ shape }) => shape)), material, `${part.file}-${material.name}`);
            let start = 0;
            shapes.forEach(({ id }, i) => {
                if (id) this.ranges.push({ id, geometry, start, count: counts[i] });
                start += counts[i];
            });
        }
    }

    private fill(id: string, points: Float32Array): void {
        let cells = this.filled.get(id);
        if (!cells) this.filled.set(id, cells = new Set());
        const into = cells;
        each(points, (x, y, z) => into.add(cellOf(x, y, z)));
        this.surface.set(id, [...(this.surface.get(id) ?? []), points]);
    }

    /** Points all over one piece, the set's space: finer than its cells. */
    pointsOf(id: string): THREE.Vector3[] {
        const found: THREE.Vector3[] = [];
        for (const points of this.surface.get(id) ?? []) each(points, (x, y, z) => found.push(new THREE.Vector3(x, y, z)));
        return found;
    }

    private bake(geometry: THREE.BufferGeometry, world: THREE.Matrix4, make: () => THREE.BufferGeometry): Baked {
        const key = `${geometry.uuid} ${world.elements.map(value => value.toFixed(5)).join(' ')}`;
        let baked = this.baked.get(key) ?? this.before?.baked.get(key);
        if (!baked) {
            const shape = make();
            const points: number[] = [];
            alongSurface(shape, SAMPLE, (x, y, z) => points.push(x, y, z));
            baked = { shape, points: Float32Array.from(points) };
        }
        this.baked.set(key, baked);
        return baked;
    }

    private show(geometry: THREE.BufferGeometry, material: THREE.Material, name: string, parent: THREE.Object3D = this.group): THREE.Mesh {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `pack-room-${name}`;
        mesh.castShadow = !material.transparent && material !== this.pane;
        // The walls too keep the sun out, though the room's key goes over them.
        mesh.userData['stops'] = mesh.castShadow;
        mesh.receiveShadow = true;
        parent.add(mesh);
        this.geometries.add(geometry);
        this.slabs.push(mesh);
        const twin = material.userData['veil'] as THREE.Material | undefined;
        if (twin) {
            const veil = new THREE.Mesh(geometry, twin);
            veil.name = `${mesh.name}-veil`;
            veil.receiveShadow = true;
            veil.visible = false;
            veil.renderOrder = VEIL_ORDER + 1;
            // Its nearest side alone: a wall is thick, and the unlit faces inside it would be laid over its front.
            const depth = new THREE.Mesh(geometry, material.userData['veilDepth'] as THREE.Material);
            depth.name = `${mesh.name}-veil-depth`;
            depth.visible = false;
            depth.renderOrder = VEIL_ORDER;
            mesh.add(depth, veil);
            this.veils.push({ mesh: veil, of: material }, { mesh: depth, of: material });
        }
        return mesh;
    }

    private moverUse(mover: Mover, turns: boolean, room: number, box: THREE.Box3): PackUse {
        return {
            room, box, seat: null,
            ringed: () => mover.group,
            action: () => (turns ? 'turn' : mover.open || mover.ajar ? 'close' : 'open'),
            act: () => {
                const only = mover.ajar && !mover.open;
                mover.ajar = false;
                // A resident's door pushed to is as it was for everyone.
                if (only) return null;
                mover.open = !mover.open;
                mover.held = 0;
                this.switched?.(switchKey(mover), mover.open);
                return null;
            },
        };
    }

    private lampUse(piece: string, fixture: Fixture, room: number, box: THREE.Box3, uses: Map<string, PackUse>): PackUse {
        const known = uses.get(piece);
        if (known) return known;
        const use: PackUse = {
            room, box, seat: null,
            ringed: () => this.pieceShape(piece),
            action: () => (fixture.on ? 'lightOff' : 'lightOn'),
            act: () => {
                this.switchLights([fixture]);
                return null;
            },
        };
        uses.set(piece, use);
        return use;
    }

    /** The switch by the door: every light on the room's walls. */
    private switchUse(piece: string, fixtures: readonly Fixture[], room: number, box: THREE.Box3, uses: Map<string, PackUse>): PackUse {
        const onWalls = (): Fixture[] => fixtures.filter(fixture => fixture.wall && fixture.room === room);
        const use: PackUse = {
            room, box, seat: null,
            ringed: () => this.pieceShape(piece),
            action: () => (onWalls().some(fixture => fixture.on) ? 'lightOff' : 'lightOn'),
            act: () => {
                this.switchLights(onWalls());
                return null;
            },
        };
        uses.set(piece, use);
        return use;
    }

    private seatUse(piece: string, seat: SeatKind, room: number, box: THREE.Box3, uses: Map<string, PackUse>): PackUse {
        const known = uses.get(piece);
        if (known) return known;
        let top: SeatTop | null = null;
        const use: PackUse = {
            room, box, seat,
            ringed: () => this.pieceShape(piece),
            action: () => seat,
            act: at => {
                top ??= this.seatTop(piece, box);
                return top.spot(seat, at);
            },
        };
        uses.set(piece, use);
        return use;
    }

    private craftUse(piece: string, room: number, box: THREE.Box3, uses: Map<string, PackUse>): PackUse {
        const known = uses.get(piece);
        if (known) return known;
        const use: PackUse = {
            room, box, seat: null,
            ringed: () => this.pieceShape(piece),
            action: () => 'craft',
            act: () => {
                this.crafting?.();
                return null;
            },
        };
        uses.set(piece, use);
        return use;
    }

    private seatTop(piece: string, box: THREE.Box3): SeatTop {
        // A bed under a canopy or another bed is lain in at its own height; a loft bed's is up there.
        const read = (most: number): SeatTop => {
            const top = new SeatTop(box);
            for (const solid of this.solids) if (solid.piece === piece && !solid.moves) alongSurface(solid.mesh.geometry, SeatTop.CELL * 0.8, (x, y, z) => top.add(x, y, z, most));
            return top;
        };
        return read(box.min.y > 0.6 ? box.min.y + 0.8 : 1);
    }

    /** A whole piece as one mesh that draws nothing itself, for the ring to go round. */
    private pieceShape(piece: string): THREE.Object3D {
        const name = `pack-room-shape-${piece}`;
        const known = this.group.getObjectByName(name);
        if (known) return known;
        const solids = this.solids.filter(solid => solid.piece === piece && !solid.moves);
        const whole = merge(solids.map(solid => solid.mesh.geometry.clone()));
        // A plan with raised lines lies on a Crafting Table.
        const geometry = solids[0]?.use?.action() === 'craft' ? bulkOf(whole) : whole;
        const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name;
        this.geometries.add(geometry);
        this.materials.add(material);
        this.group.add(mesh);
        return mesh;
    }

    /** The file's material as the stage draws it: glass as a plain clear pane, since a refracting one draws the room twice. */
    private dress(source: THREE.Material, onWall: boolean, dense = false): THREE.Material {
        let material = source;
        const glass = /glass/i.test(source.name);
        const atVertices = this.plain && dense && !glass;
        if (glass) {
            const from = source as THREE.MeshStandardMaterial;
            material = new THREE.MeshStandardMaterial({ name: from.name, color: from.color, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.2 });
        } else {
            // A copy: the file's own is there for the next arrangement.
            material = source.clone();
            (material as THREE.MeshStandardMaterial).color.multiplyScalar(ALBEDO);
        }
        this.materials.add(material);
        if (onWall && !glass) this.twin(material, twin => this.takeLamplight(twin, 'veil', atVertices));
        return this.takeLamplight(material, onWall ? (glass ? 'thin' : 'cut') : 'none', atVertices);
    }

    private takePane(material: THREE.Material, peek: Peek): void {
        material.onBeforeCompile = shader => this.takePeek(shader, peek);
        material.customProgramCacheKey = () => `pack-room-outside-${peek}`;
        if (peek === 'cut') this.twin(material, twin => this.takePane(twin, 'veil'));
    }

    /** What draws a wall's surface thin inside the hole, where the surface itself is cut out. */
    private twin(material: THREE.Material, ready: (twin: THREE.Material) => void): void {
        const twin = material.clone();
        twin.transparent = true;
        twin.depthWrite = false;
        ready(twin);
        const depth = material.clone();
        depth.transparent = true;
        depth.colorWrite = false;
        ready(depth);
        material.userData['veil'] = twin;
        material.userData['veilDepth'] = depth;
        this.materials.add(twin).add(depth);
    }

    /**
     * Open a wall where it is between the lens and `uPeek`: a circle on
     * screen that is clear in the middle and whole again at its rim. The wall
     * itself is cut out all through it, and its twin draws what is left of
     * it there, blended, so nothing is dotted or flickers.
     */
    private takePeek(shader: THREE.WebGLProgramParametersWithUniforms, peek: Peek): void {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLampAt;')
            .replace('#include <project_vertex>', `#include <project_vertex>\n${LAMP_AT}`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLampAt;`);
        if (peek === 'none') return;
        Object.assign(shader.uniforms, this.peek);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
uniform vec4 uPeek;
uniform vec4 uPeekWall;
float peekClear() {
    vec3 way = uPeek.xyz - cameraPosition;
    float far = length(way);
    vec3 to = vLampAt - cameraPosition;
    float along = dot(to, way) / far;
    if (along <= 0.0) return 0.0;
    float off = length(to - way / far * along) / (${PEEK.toFixed(2)} * along / far);
    // Only what is on the lens's side of the wall in the way: never the wall behind the Pokémon, or one beside it.
    float over = dot(uPeekWall.xyz, vLampAt) - uPeekWall.w;
    return uPeek.w * (1.0 - smoothstep(0.04, 0.2, over)) * (1.0 - smoothstep(0.45, 1.0, off));
}`)
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float peekOpen = uPeek.w > 0.0 ? peekClear() : 0.0;
${peek === 'cut' ? 'if (peekOpen > 0.003) discard;' : peek === 'veil' ? 'if (peekOpen <= 0.003) discard;' : ''}`);
        if (peek === 'cut') return;
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
gl_FragColor.a *= 1.0 - peekOpen * ${(1 - VEIL).toFixed(2)};`);
    }

    /**
     * Light a surface by the grid too: what reaches the cell just off it, more
     * on the side it comes from. `atVertices` works all the light out there
     * and leaves the highlights out: for shapes with a vertex every few
     * pixels, where a software rasteriser draws (`plainLight`). It shades
     * what is hidden too, and this shader over a furnished shop was most of
     * two seconds a frame.
     */
    private takeLamplight(material: THREE.Material, peek: Peek, atVertices: boolean): THREE.Material {
        material.onBeforeCompile = shader => {
            this.takePeek(shader, peek);
            Object.assign(shader.uniforms, this.uniforms, this.sunMap.uniforms);
            if (atVertices) {
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', `#include <common>\n${lampGlsl(true)}${LIT_VERTEX_PARS}`)
                    .replace(LAMP_AT, `${LAMP_AT}\n${LIT_VERTEX}`);
                for (const part of ['lights_physical_fragment', 'lights_fragment_begin', 'lights_fragment_maps']) shader.fragmentShader = shader.fragmentShader.replace(`#include <${part}>`, '');
            }
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
uniform float uShade;
${atVertices ? `uniform vec3 uSunColor;\n${LIT_VARYINGS}` : lampGlsl(this.plain)}`)
                .replace('#include <lights_fragment_end>', `${atVertices ? '' : '#include <lights_fragment_end>'}
{
${atVertices ? LIT_FROM_VERTICES : LIT_HERE}${LIT_FRAGMENT}
}`);
        };
        material.customProgramCacheKey = () => `pack-room-lamplight-${peek}${atVertices ? '-vertex' : this.plain ? '-plain' : ''}`;
        return material;
    }
}

/** Where a surface is in the world, for its light and the hole in a wall. */
const LAMP_AT = 'vLampAt = (modelMatrix * vec4(transformed, 1.0)).xyz;';

/**
 * For the materials: what the grid and the sun put on a place of the world
 * that faces some way. `plain`, the sun is the grid's own, 15 cm coarse
 * (`RoomLightGrid.sunny`, laid in `uLampFrom`'s fourth): asking its picture
 * is half of a software rasteriser's frame.
 */
const lampGlsl = (plain: boolean): string => /* glsl */ `
uniform highp sampler3D uLampLight;
uniform highp sampler3D uLampFrom;
uniform vec3 uLampMin;
uniform vec3 uLampSize;
uniform float uLampLevel;
${plain ? `uniform vec3 uSunToward[${MOST_SUNS}];\nuniform int uSunCount;\nuniform vec3 uSunColor;` : `${SUN_GLSL}${SUN_LIT_GLSL}`}
// The lamps' light, and in the fourth how open it is round there; and the sun's share.
vec4 lampOn(vec3 at, vec3 facing, out float sun) {
    vec3 cell = (at + facing * 0.16 - uLampMin) / uLampSize;
    vec4 from = texture(uLampFrom, cell);
    vec4 light = texture(uLampLight, cell);
${plain ? `    sun = 0.0;
    for (int i = 0; i < ${MOST_SUNS}; i++) {
        if (i >= uSunCount) break;
        sun = max(sun, smoothstep(0.0, 0.45, dot(facing, uSunToward[i])));
    }
    sun *= from.a;` : '    sun = uSunCount > 0 ? min(1.0, sunIn(at, facing)) : 0.0;'}
    // Never none: a cell half filled by a chair would blacken the wall it stands at.
    return vec4(light.rgb * max(0.0, 0.4 + 0.75 * dot(from.xyz, facing)) * uLampLevel, clamp((light.a - 0.12) / 0.5, 0.3, 1.0));
}`;

const LIT_HERE = /* glsl */ `
    vec3 lampNormal = inverseTransformDirection(normal, viewMatrix);
    float sun;
    vec4 lamp = lampOn(vLampAt, lampNormal, sun);`;

const LIT_VARYINGS = /* glsl */ `
varying vec4 vLampOn;
varying vec4 vKeyOn;
varying vec3 vFillOn;`;

/** The lights as three.js hands them to a fragment: `lights_pars_begin` has them for that stage alone. */
const LIT_VERTEX_PARS = /* glsl */ `${LIT_VARYINGS}
uniform vec3 ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
struct HemisphereLight { vec3 direction; vec3 skyColor; vec3 groundColor; };
uniform HemisphereLight hemisphereLights[NUM_HEMI_LIGHTS];
#endif
#if NUM_DIR_LIGHTS > 0
struct DirectionalLight { vec3 direction; vec3 color; };
uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
#endif
`;

const LIT_VERTEX = /* glsl */ `
{
    vec3 seen = normalize(transformedNormal);
    vec3 facing = inverseTransformDirection(seen, viewMatrix);
    vKeyOn = vec4(0.0);
    vLampOn = lampOn(vLampAt, facing, vKeyOn.a);
    vFillOn = ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) vFillOn += mix(hemisphereLights[i].groundColor, hemisphereLights[i].skyColor, 0.5 * dot(seen, hemisphereLights[i].direction) + 0.5);
#endif
#if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) vKeyOn.rgb += max(0.0, dot(seen, directionalLights[i].direction)) * directionalLights[i].color;
#endif
}
`;

const LIT_FROM_VERTICES = /* glsl */ `
    vec4 lamp = vLampOn;
    float sun = vKeyOn.a;
    vec3 matt = diffuseColor.rgb * (1.0 - metalnessFactor) * RECIPROCAL_PI;
    reflectedLight.indirectDiffuse += vFillOn * matt;
    reflectedLight.directDiffuse += vKeyOn.rgb * matt;`;

const LIT_FRAGMENT = /* glsl */ `
    // Where little is open round it the sky's light is less, and what is left has bounced off the same color.
    float open = lamp.a;
    vec3 shade = max(vec3(open), ((open * (2.04 * diffuseColor.rgb - 0.33) - 4.8 * diffuseColor.rgb + 0.64) * open + 2.76 * diffuseColor.rgb + 0.69) * open);
    reflectedLight.indirectDiffuse *= shade;
    reflectedLight.directDiffuse *= 0.6 + 0.4 * open;
    reflectedLight.indirectDiffuse += lamp.rgb * diffuseColor.rgb;
    // A lit surface eases toward a cap under the bloom's threshold, its hue kept: only what gives light glows.
    vec3 lit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float most = max(lit.r, max(lit.g, lit.b));
    // In a room the sun gets into that cap is lower, so that there is something left for the sun to do on a white floor.
    float knee = uShade * 0.57;
    float room = uShade - knee;
    if (most > knee) {
        float held = (knee + room * (1.0 - exp((knee - most) / room))) / most;
        reflectedLight.directDiffuse *= held;
        reflectedLight.indirectDiffuse *= held;
        reflectedLight.directSpecular *= held;
        reflectedLight.indirectSpecular *= held;
    }
    if (sun > 0.0) {
        reflectedLight.directDiffuse += uSunColor * sun * diffuseColor.rgb;
        vec3 now = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
        // Bright, never glaring: what is over the brightest keeps its hue.
        float over = max(now.r, max(now.g, now.b)) / ${BRIGHTEST.sun.toFixed(2)};
        if (over > 1.0) {
            reflectedLight.directDiffuse /= over;
            reflectedLight.indirectDiffuse /= over;
        }
    }`;

/** How a Pokémon's picture is lit: leaned up as `cardNormal` has it, seen from over the open front corner. */
const BODY_SEEN = new THREE.Vector3(0.58, 0.58, 0.58).normalize();
const BODY_NORMAL = new THREE.Vector3(0.28, 0.6, 0.28).normalize();

/** The cell of `FILLED` meters a point is in, as one number, and back to its middle. */
export function cellOf(x: number, y: number, z: number): number {
    const part = (value: number): number => Math.floor(value / FILLED) + 512;
    return (part(x) * 1024 + part(y)) * 1024 + part(z);
}
function cellMiddle(cell: number): THREE.Vector3 {
    const back = (value: number): number => (value - 512 + 0.5) * FILLED;
    return new THREE.Vector3(back(Math.floor(cell / 1048576)), back(Math.floor(cell / 1024) % 1024), back(cell % 1024));
}

function materialOf(mesh: THREE.Mesh): THREE.Material {
    return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
}

/** The file's node a mesh draws: one of several materials arrives as a group of meshes with names of their own. */
function nodeOf(mesh: THREE.Object3D): THREE.Object3D {
    return /^mesh/i.test(mesh.name) && mesh.parent ? mesh.parent : mesh;
}

/** The whole piece a node is part of: a drawer's cabinet. */
function pieceOf(node: THREE.Object3D, top: THREE.Object3D): THREE.Object3D {
    let piece = node;
    while (piece.parent && piece.parent !== top) piece = piece.parent;
    return piece;
}

/** From this many triangles for each square meter a shape's light may be worked out at its vertices alone: furniture and floors of boards, never a plastered wall. */
const DENSE = 40;

function isDense(shape: THREE.BufferGeometry, box: THREE.Box3): boolean {
    const { x, y, z } = box.getSize(new THREE.Vector3());
    const triangles = (shape.getIndex()?.count ?? shape.getAttribute('position').count) / 3;
    return triangles >= DENSE * (x * y + y * z + z * x);
}

/** Past this much glowing face, square meters, a light glows less. */
const BRIGHT_FACE = 1;
const LEAST_GLOW = 0.35;

function glowShare(box: THREE.Box3): number {
    const [, middle, longest] = box.getSize(new THREE.Vector3()).toArray().sort((a, b) => a - b);
    return Math.max(LEAST_GLOW, Math.min(1, BRIGHT_FACE / (middle * longest)));
}

/** The outermost moving part a node is on: a handle goes with its door. */
function movingNode(node: THREE.Object3D, top: THREE.Object3D): THREE.Object3D | null {
    let moving: THREE.Object3D | null = null;
    for (let at: THREE.Object3D | null = node; at && at !== top; at = at.parent) if (partKind(at.name)) moving = at;
    return moving;
}

/** A shape to point at, where it stands. It is never drawn. */
function standIn(geometry: THREE.BufferGeometry, parent: THREE.Object3D): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, POINTED);
    // Reads where its parent is without being one of its children.
    mesh.matrixWorld = parent.matrixWorld;
    return mesh;
}
const UP = new THREE.Vector3(0, 1, 0);
const POINTED = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const merged = mergeGeometries(geometries);
    geometries.forEach(each => each.dispose());
    return merged;
}

/** A mesh's shape in the set's own space, with only the attributes every mesh of the pack has. */
export function plainGeometry(from: THREE.BufferGeometry, world: THREE.Matrix4): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, from.getAttribute(name).clone());
    geometry.setIndex(from.getIndex()?.clone() ?? null);
    return geometry.applyMatrix4(world);
}

/** The same corners under another geometry. */
function sharing(source: THREE.BufferGeometry): THREE.BufferGeometry {
    const shape = new THREE.BufferGeometry().setIndex(source.getIndex());
    for (const [name, attribute] of Object.entries(source.attributes)) shape.setAttribute(name, attribute);
    return shape;
}

function each(points: Float32Array, visit: (x: number, y: number, z: number) => void): void {
    for (let i = 0; i < points.length; i += 3) visit(points[i], points[i + 1], points[i + 2]);
}

/** Points no further than `step` apart over every triangle of a shape. */
export function alongSurface(geometry: THREE.BufferGeometry, step: number, visit: (x: number, y: number, z: number) => void): void {
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
        a.fromBufferAttribute(position, index ? index.getX(i) : i);
        b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
        c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
        const n = Math.max(1, Math.ceil(Math.sqrt(Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a))) / step));
        for (let u = 0; u <= n; u++) {
            for (let v = 0; v <= n - u; v++) {
                const [s, t] = [u / n, v / n];
                const r = 1 - s - t;
                visit(a.x * r + b.x * s + c.x * t, a.y * r + b.y * s + c.y * t, a.z * r + b.z * s + c.z * t);
            }
        }
    }
}

/** Where a light's bulbs are: its middle, or several along a string or a long sign. */
function bulbsAlong(geometry: THREE.BufferGeometry, box: THREE.Box3): { point: { x: number; y: number; z: number }; share: number }[] {
    const size = box.getSize(new THREE.Vector3());
    const axis = size.x >= size.z ? 'x' : 'z';
    const count = Math.max(1, Math.round(size[axis] / BULB_SPAN));
    const position = geometry.getAttribute('position');
    const sums = Array.from({ length: count }, () => ({ at: new THREE.Vector3(), n: 0 }));
    const at = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i);
        const sum = sums[THREE.MathUtils.clamp(Math.floor(((at[axis] - box.min[axis]) / Math.max(1e-6, size[axis])) * count), 0, count - 1)];
        sum.at.add(at);
        sum.n++;
    }
    return sums.filter(sum => sum.n).map(({ at: { x, y, z }, n }) => ({ point: { x: x / n, y: y / n, z: z / n }, share: 1 }));
}
