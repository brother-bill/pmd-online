import { HOME_PLAN_START, homePart, type HomePlan, type HomeSide } from './home-plan';
import type { DecorPiece } from './pack-room-decor';
import type { SharedRoomStage } from './pack-room-together';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import type { StageTime } from '../../../../shared/lib/three/stage-time';
import type { CampMovable } from '../../lib/camp-spots';
import type { YardPlot } from './pack-yard-plot';
import type { SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { SQUARE_ROOMS } from './pack-room-squares';

/**
 * The furniture packs' own arranged rooms, and the homes and the shop built
 * of the same pieces, drawn by the game's 3D room renderer with the game's
 * lights and Pokémon.
 *
 * This half is free of three.js, so the dialog that lists the rooms fetches
 * no renderer (`pack-room-chunk.spec.ts`). The stage
 * (`pack-room-stage.ts`) is a dynamic import.
 */

/** Where the game opens without the browser asking about local network access. */
export const PACK_ROOM_LOCAL_GAME = 'http://localhost:4201/?dev';

/** One room file in a set, `col` rooms along and `row` rooms toward the front. */
export interface PackRoomPart {
    readonly file: number;
    readonly col: number;
    readonly row: number;
    /** Its plot, meters along x and z, where it is not the interactive pack's `ROOM_PLOT`. */
    readonly size?: readonly [w: number, d: number];
    /** Its windows that become doorways to the room beyond that wall. */
    readonly doors?: readonly string[];
    /** Pieces left out: they stand in a doorway, here or next door. */
    readonly without?: readonly string[];
    /** Its walls, floor and windows only. */
    readonly empty?: boolean;
    /** Built to this plan (`home-plan.ts`) in place of a file. */
    readonly home?: HomePlan;
    /** The rooms of a home that come furnished: after which file each is. */
    readonly stock?: Readonly<Record<number, number>>;
    /** The pieces a home comes with, each where it stands. */
    readonly placed?: readonly DecorPiece[];
    /** Whoever keeps the shop stands at a counter in this room, the file's own; with whoever helps there. */
    readonly keeper?: { readonly room: number; readonly file: number; readonly register: string };
    /** The ground outside, in place of a file. */
    readonly yard?: YardPlot;
}

/** One thing the list offers: a single room, or several joined into a home. */
export interface PackRoomSet {
    readonly id: string;
    readonly labelKey: string;
    /** Which of several rooms of one kind it is, for the label. */
    readonly number?: number;
    readonly parts: readonly PackRoomPart[];
    /** Whose picture stands for it, where it has none of its own. */
    readonly picture?: string;
}

/** A room's name for people. */
export function roomLabel(t: (key: string, params?: Record<string, unknown>) => string, set: PackRoomSet): string {
    const name = t(set.labelKey);
    return set.number ? t('packRooms.numbered', { name, number: set.number }) : name;
}

/**
 * A room file's plot, meters: the interactive pack builds every room to it, so
 * rooms tile. A square room starts at the same back left corner.
 */
export const ROOM_PLOT = { minX: -2.5, maxX: 2.3, minZ: -4.4, maxZ: 4.4 } as const;
export const ROOM_PLOT_W = ROOM_PLOT.maxX - ROOM_PLOT.minX;
export const ROOM_PLOT_D = ROOM_PLOT.maxZ - ROOM_PLOT.minZ;

type JoinedRoom = Pick<PackRoomPart, 'file' | 'doors' | 'without'>;

const joined = (id: (typeof PACK_ROOM_HOMES)[number], rows: readonly (readonly JoinedRoom[])[]): PackRoomSet => ({
    id,
    labelKey: `packRooms.name.${id}`,
    parts: rows.flatMap((rooms, row) => rooms.map((room, col) => ({ ...room, col, row }))),
});

/**
 * The rooms were made to be seen alone, so few have a wall with room for a
 * door. These do: a window with next to nothing under it.
 */
const KITCHEN: JoinedRoom = { file: 9, doors: ['R9_Window_3'], without: ['R9_Plant_1'] };
/** Its table and armchair stand in the way to a room in front of it. */
const THROUGH_KITCHEN: JoinedRoom = {
    ...KITCHEN,
    without: ['R9_Plant_1', 'R9_Armchair_1', 'R9_Table_1', 'R9_Vase_Flower_1', 'R9_Wine_Decanter_2', 'R9_Wine_Glass_1', 'R9_Wine_Glass_2'],
};
const LIVING: JoinedRoom = { file: 1, doors: ['R1_Window_3'], without: ['R1_Flower_3', 'R1_Vase_2', 'R1_Curtains_4'] };
const BEDROOM: JoinedRoom = { file: 12, doors: ['R12_Window_1', 'R12_Window_2'], without: ['R12_Big_Storage_Baskets_1', 'R12_Plant_3'] };
const KIDS: JoinedRoom = { file: 5, doors: ['R5_Window_2'], without: ['R5_Pillow_6'] };

const single = (file: number, kind: PackRoomKind, number?: number, size?: PackRoomPart['size']): PackRoomSet => ({
    id: `room-${file}`,
    labelKey: `packRooms.name.${kind}`,
    number,
    parts: [{ file, col: 0, row: 0, size }],
});

/** Rooms whose furniture goes in one another. */
const RELATED: readonly (readonly PackRoomKind[])[] = [
    ['livingRoom', 'lounge', 'library', 'study', 'office', 'gardenRoom', 'gameRoom'], ['bedroom', 'kidsRoom', 'nursery', 'kindergarten'], ['bathroom', 'laundry'],
    ['kitchen', 'cafe', 'bakery', 'donutShop', 'iceCreamShop', 'sweetShop', 'pizzeria', 'burgerShop', 'hotDogShop', 'restaurant', 'bar'],
    ['garden', 'greenhouse', 'frontYard', 'backyard', 'farm', 'flowerShop'], ['gym', 'yogaStudio', 'sportsShop'], ['garage', 'carWorkshop', 'warehouse', 'hardwareShop', 'bikeShop'],
    ['beautySalon', 'barbershop', 'cosmeticsShop'], ['hospital', 'dentist', 'pharmacy'], ['artStudio', 'artGallery', 'museum'], ['sewingRoom', 'tailor', 'clothesShop'],
    ['supermarket', 'greengrocer'], ['classroom', 'meetingRoom'], ['cinema', 'boxOffice', 'theater'], ['bank', 'bankVault'],
];

/** The rooms of a home first, then the shops and the places people work. */
export const PACK_ROOM_KINDS = [
    'livingRoom', 'bedroom', 'kitchen', 'bathroom', 'kidsRoom', 'nursery', 'study', 'office', 'library', 'gameRoom', 'gardenRoom', 'lounge', 'gym', 'laundry',
    'sewingRoom', 'garage', 'greenhouse', 'garden', 'frontYard', 'backyard', 'beautySalon',
    'cafe', 'bakery', 'donutShop', 'iceCreamShop', 'sweetShop', 'pizzeria', 'burgerShop', 'hotDogShop', 'restaurant', 'bar',
    'bookShop', 'clothesShop', 'cosmeticsShop', 'flowerShop', 'greengrocer', 'supermarket', 'hardwareShop', 'bikeShop', 'musicShop', 'petShop', 'sportsShop', 'toyShop',
    'artGallery', 'artStudio', 'museum', 'observatory', 'photoStudio', 'theater', 'cinema', 'boxOffice', 'circus', 'stadium', 'yogaStudio',
    'classroom', 'kindergarten', 'meetingRoom', 'bank', 'bankVault', 'barbershop', 'carWorkshop', 'dentist', 'farm', 'fireStation', 'gasStation', 'hospital', 'hotel',
    'pharmacy', 'policeStation', 'postOffice', 'tailor', 'warehouse',
] as const;
export type PackRoomKind = (typeof PACK_ROOM_KINDS)[number];
export const PACK_ROOM_HOMES = ['apartment', 'house'] as const;

/** The interactive pack's rooms, whose doors, drawers and lids move. */
const LONG_ROOMS: Readonly<Partial<Record<PackRoomKind, readonly number[]>>> = {
    livingRoom: [1], bedroom: [2, 8, 12, 15, 19], kidsRoom: [5, 16], kitchen: [3, 9, 13, 20], bathroom: [4, 14],
    library: [6], gameRoom: [7], gardenRoom: [10], lounge: [11], gym: [17], laundry: [18],
};

/** Every room of the packs by its kind, numbered through it. */
export const PACK_ROOM_ROOMS: readonly PackRoomSet[] = PACK_ROOM_KINDS.flatMap(kind => {
    const rooms: readonly (readonly [file: number, w?: number, d?: number])[] = [...(LONG_ROOMS[kind] ?? []).map(file => [file] as const), ...(SQUARE_ROOMS[kind] ?? [])];
    return rooms.map(([file, w, d], i) => single(file, kind, rooms.length > 1 ? i + 1 : undefined, w && d ? [w, d] : undefined));
});

/** The joined homes first, then the packs' rooms by kind. */
export const PACK_ROOM_SETS: readonly PackRoomSet[] = [
    joined('apartment', [[{ file: 2 }, KITCHEN, LIVING]]),
    joined('house', [[{ file: 6 }, THROUGH_KITCHEN, LIVING], [{ file: 4 }, BEDROOM, KIDS]]),
    ...PACK_ROOM_ROOMS,
];

/**
 * A player's template house (owner 2026-12-21, one house since 2026-12-24):
 * a whole house to try things out in, seen by nobody else, with every piece
 * there is to use, whether it is owned or not.
 */
export const DESIGN_ROOMS: readonly PackRoomSet[] = [{ id: 'design-1', labelKey: 'packRooms.design.1', parts: [homePart(HOME_PLAN_START)] }];

/** The home a player builds room by room (`home-plan.ts`). */
export const BIG_HOME: PackRoomSet = { id: 'home-1', labelKey: 'packRooms.home.name', parts: [homePart(HOME_PLAN_START)] };

/** The plan a set is built to, or null for a room of the packs. */
export function planOf({ parts: [part] }: PackRoomSet): HomePlan | null {
    return part.home ?? null;
}

/** A set built to another plan, with the pieces it comes with. */
export function setIn(set: PackRoomSet, plan: HomePlan): PackRoomSet {
    const { placed } = set.parts[0];
    return { ...set, parts: [{ ...homePart(plan), ...(placed && { placed }) }] };
}

export function isDesignRoom({ id }: Pick<PackRoomSet, 'id'>): boolean {
    return id.startsWith('design-');
}

/** What kind of room each file is. */
export const ROOM_KIND_OF_FILE: ReadonlyMap<number, PackRoomKind> = new Map(
    PACK_ROOM_ROOMS.map(({ labelKey, parts: [{ file }] }) => [file, labelKey.slice(labelKey.lastIndexOf('.') + 1) as PackRoomKind]),
);

/** The files whose furniture suits a file's room: those of its own kind first, then of a like one. */
export function relatedFiles(file: number): { readonly same: number[]; readonly like: number[] } {
    return filesOfKind(ROOM_KIND_OF_FILE.get(file), file);
}

/** The files of a kind of room, and of the kinds whose furniture goes with it. */
export function filesOfKind(kind: string | undefined, but = 0): { readonly same: number[]; readonly like: number[] } {
    const others = [...ROOM_KIND_OF_FILE].filter(([other]) => other !== but);
    const kin = RELATED.find(kinds => kinds.some(each => each === kind)) ?? [];
    return {
        same: others.filter(([, its]) => its === kind).map(([other]) => other),
        like: others.filter(([, its]) => its !== kind && kin.includes(its)).map(([other]) => other),
    };
}

/** Who can walk the room: a small, a medium, a tall and a wide body, to judge the furniture's size by. */
export const PACK_ROOM_SPECIES = ['Pikachu', 'Eevee', 'Charizard', 'Snorlax'] as const;
export type PackRoomSpecies = (typeof PACK_ROOM_SPECIES)[number];

export type PackRoomResult =
    /** `filled`: only the walls stand yet, and the furniture comes in after them until this answers. */
    | { readonly kind: 'shown'; readonly filled?: Promise<void> }
    /** Nothing answered at the preview server's address, or the browser would not let the page ask. */
    | { readonly kind: 'unreachable' }
    /** The server answered without the file, or the file would not load. */
    | { readonly kind: 'failed'; readonly file: number }
    /** A later pick overtook this one, or the stage is gone. */
    | { readonly kind: 'stale' };

/** What using a thing would do now, for the hint. */
export const PACK_ROOM_ACTIONS = ['open', 'close', 'turn', 'sit', 'lie', 'rise', 'seated', 'face', 'lightOn', 'lightOff', 'pick', 'drag', 'look', 'place', 'blocked', 'slide', 'spin', 'talk', 'craft'] as const;
export type PackRoomAction = (typeof PACK_ROOM_ACTIONS)[number];

/** What can be done to the chosen piece: the buttons over it, in their order. */
export const PACK_ROOM_PIECE_ACTS = [
    'turnLeft', 'turnRight', 'take', 'putAway',
] as const;
/** Moving it a step: the keys', for what the handles on it do. */
const MOVES = ['moveLeft', 'moveRight', 'moveAway', 'moveNear', 'raise', 'lower'] as const;
/** All of decorating, with what is done to the room. */
export const PACK_ROOM_DECOR_ACTS = [...PACK_ROOM_PIECE_ACTS, ...MOVES, 'undo', 'next', 'startOver', 'save', 'discard', 'done'] as const;
export type PackRoomDecorAct = (typeof PACK_ROOM_DECOR_ACTS)[number];

/** What a press on the room meets. */
export type RoomSpot =
    | { readonly kind: 'piece'; readonly id: string; readonly file: number; readonly name: string; readonly action: PackRoomAction | null }
    /** `room` and `side` are the face that was met; `key` its stretch. */
    | { readonly kind: 'wall'; readonly key: string; readonly room: number; readonly side: HomeSide }
    | { readonly kind: 'floor'; readonly room: number }
    | { readonly kind: 'keeper'; readonly who: Keeper }
    /** Who lives in the home, by their place among those `setBodies` was given. */
    | { readonly kind: 'resident'; readonly index: number };

/** Who is of the shop: Sudowoodo at the counter, and Bonsly, who walks about it (owner 2026-12-26). */
export type Keeper = 'keeper' | 'helper';

/** A Pokémon as a room draws it. */
export interface RoomBody {
    readonly species: string;
    readonly variant: SpriteVariant;
}

/** The furniture a player owns: which ware a piece is, and how many of it they have. */
export interface RoomStock {
    readonly wareOf: (piece: { readonly file: number; readonly name: string }) => string | null;
    readonly count: (ware: string) => number;
    /** Every room file one of the owned pieces is from. */
    readonly files: readonly number[];
}

export type NudgeWay = 'left' | 'right' | 'up' | 'down';

export interface PackRoomStage extends SharedRoomStage {
    show(set: PackRoomSet): Promise<PackRoomResult>;
    setTime(time: StageTime): void;
    /** The video settings, changed under an open room. */
    setGraphics(settings: GraphicsSettings): void;
    setSpecies(species: PackRoomSpecies): void;
    /** Who walks the room, and who else lives in it; `talk` when those can be talked to (`RoomSpot`'s `resident`). */
    setBodies(leader: RoomBody, others: readonly RoomBody[], talk?: boolean): void;
    /** What the player has to furnish with: `suggest` then uses nothing else. Null for everything there is. */
    setStock(stock: RoomStock | null): void;
    /** Whether everyone who is here can be seen yet: their pictures come after the room. */
    peopled(): boolean;
    /** The rooms of the home on show whose finished set lets the team sleep there. */
    setBedrooms(rooms: readonly number[]): void;
    /** Keep the camera on the Pokémon, close, or on the whole room. `stay` leaves it as it is until somebody walks or moves it. */
    setFollow(on: boolean, stay?: boolean): void;
    turn(direction: -1 | 1): void;
    /** Use what the Pokémon stands at, or get up. */
    use(): void;
    zoom(direction: -1 | 1): void;
    reset(): void;
    /** Move the furniture instead of using it. */
    setDecorating(on: boolean): void;
    decorate(act: PackRoomDecorAct): void;
    /** Choose several pieces, one press after another, until this is put off again. */
    setSeveral(on: boolean): void;
    /** Put back what is in hand. */
    putBack(): void;
    /** Look at the furniture instead of using it: a press takes a copy of a piece up to be turned, and nothing in the room moves. */
    setBrowsing(on: boolean): void;
    /** Choose a piece of the room by its name in the pack, and bring the camera to it; false when it is not there. */
    showPiece(file: number, name: string): boolean;
    /** Furnish the room anew after another of its kind, as something to look at: `keepIdea` or `dropIdea` ends it. False when nothing could be loaded for it. `room` is the one room of a home to furnish. */
    suggest(room?: number): Promise<boolean>;
    keepIdea(): void;
    dropIdea(): void;
    /** Build the home again to another plan, its furniture put where `refit` says, or as `exactly` has it; false when it could not be. */
    reshape(set: PackRoomSet, refit: (pieces: readonly DecorPiece[]) => readonly DecorPiece[], exactly?: readonly DecorPiece[]): Promise<boolean>;
    /** Say what each piece costs, on a tag over it, or take the tags off; `keepers` are the tags of who is of the shop. */
    setPrices(priceOf: ((file: number, name: string) => string | null) | null, keepers?: Readonly<Partial<Record<Keeper, string>>>): void;
    /** Bonsly, or a resident, stops and looks at the player while they talk, and goes on after. */
    talkWith(on: boolean, resident?: number): void;
    /** What stands where, now. */
    pieces(): readonly DecorPiece[];
    /** The same with whatever is in hand where it is held: only a look, it puts nothing down. */
    standing(): readonly DecorPiece[];
    /** What is under a spot of the page: a piece, or a wall or the floor of a room. */
    spotAt(clientX: number, clientY: number): RoomSpot | null;
    /** Ring one stretch of a home's wall, or none. */
    markWall(key: string | null): void;
    /** Choose a piece by its id, or none. */
    choosePiece(id: string | null): void;
    /** What using a piece would do now, or null for one that does nothing. */
    actionOf(id: string): PackRoomAction | null;
    /** Use what a piece does: open it, light it, sit on it. */
    usePiece(id: string): void;
    /** Bring in a piece of the pack; false when its file would not load, and `indoors` for one that needs a wall or a ceiling where there is none. */
    addPiece(file: number, name: string): Promise<boolean | 'indoors'>;
    /** Fetch a piece without bringing it in, answered as `addPiece` is: `carry` then has it at once. */
    loadPiece(file: number, name: string): Promise<boolean | 'indoors'>;
    /** Hold a fetched piece at a spot of the page, as one dragged in from the list; null takes it out again. */
    carry(piece: { readonly file: number; readonly name: string } | null, clientX?: number, clientY?: number): void;
    /** Let go of what is carried: it stays where it fits, and is out again where it does not (false). */
    land(clientX: number, clientY: number): boolean;
    /** Take the house or the shop of the yard up to be moved, or put it back where it was. */
    takeUp(which: CampMovable | null): void;
    /** Move it one cell, the way it is on the screen. */
    nudge(way: NudgeWay): void;
    /** Hold it where the camp itself puts it. */
    sendHome(): void;
    /** Set it down for good; false where it may not stand. */
    setDown(): boolean;
    /** Device px, and the ratio they were measured at. */
    resize(width: number, height: number, dpr: number): void;
    dispose(): void;
}

export interface MeshBox {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/** The walls' own thickness: whatever lies inside it is part of the wall, however low it starts. */
const WALL_THICK = 0.55;

/** Is a mesh a wall, or part of one: a window, a curtain, or whatever lies inside its thickness? */
export function packRoomWall(name: string, box: MeshBox): boolean {
    return /(^|_)Wall_\d+$|window|curtain/i.test(name) || box.max.x < ROOM_PLOT.minX + WALL_THICK || box.max.z < ROOM_PLOT.minZ + WALL_THICK;
}

export interface FloorPoint {
    readonly x: number;
    readonly z: number;
}

/** How far a body keeps off furniture. Its picture sorts almost this much nearer the lens, so a chair's arm beside it never cuts it. */
export const BODY = 0.35;
/** Furniture between these heights is in a body's way. */
export const IN_THE_WAY = { from: 0.12, to: 1.4 } as const;
/** Smaller than this, a thing on the floor is stepped over. */
export const STEPPED_OVER = 0.25;

/** Fewer cells than this is not a part of the floor worth standing on. */
const POCKET = 30;

/**
 * Where a body may stand on a set's floor: a fine grid, each cell open or
 * blocked, in the connected parts the furniture leaves. Everyone starts on
 * the largest. The pack's rooms were not made to be joined, so a walk may
 * have no way to another part: `path` says so.
 */
export class PackRoomFloor {
    static readonly CELL = 0.1;
    readonly cols: number;
    readonly rows: number;
    /** Per cell: 0 blocked, else its part, 1 the largest. */
    private readonly parts: Uint16Array;

    /**
     * `blocked` says whether furniture stands over a point; `radius` is the
     * walker's own. `whole`: only the largest part is floor at all, so nobody
     * is ever put behind a counter that no key gets them out from.
     */
    constructor(
        private readonly minX: number,
        private readonly minZ: number,
        width: number,
        depth: number,
        blocked: (x: number, z: number) => boolean,
        radius = 0.3,
        whole = false,
    ) {
        const { CELL } = PackRoomFloor;
        this.cols = Math.max(1, Math.round(width / CELL));
        this.rows = Math.max(1, Math.round(depth / CELL));
        const solid = new Uint8Array(this.cols * this.rows);
        for (let i = 0; i < solid.length; i++) {
            const point = this.point(i);
            if (blocked(point.x, point.z)) solid[i] = 1;
        }
        const reach = Math.ceil(radius / CELL);
        const clear = new Uint8Array(solid.length);
        for (let i = 0; i < solid.length; i++) {
            const col = i % this.cols;
            const row = Math.floor(i / this.cols);
            // The floor's own edge holds a body back as a wall does.
            let free = col >= reach && row >= reach && col < this.cols - reach && row < this.rows - reach;
            for (let dr = -reach; free && dr <= reach; dr++) {
                for (let dc = -reach; free && dc <= reach; dc++) {
                    if (Math.hypot(dc, dr) * CELL <= radius && solid[(row + dr) * this.cols + col + dc]) free = false;
                }
            }
            clear[i] = free ? 1 : 0;
        }
        this.parts = this.split(clear, whole);
    }

    isOpen(x: number, z: number): boolean {
        const i = this.index(x, z);
        return i >= 0 && this.parts[i] > 0;
    }

    /** How much floor can be walked to from a point, square meters; 0 where nobody can stand. */
    space(x: number, z: number): number {
        const i = this.index(x, z);
        const part = i < 0 ? 0 : this.parts[i];
        let cells = 0;
        if (part) for (const each of this.parts) if (each === part) cells++;
        return cells * PackRoomFloor.CELL ** 2;
    }

    /** The open point nearest to one, on `part` if given, that keeps `clear` off each of `others`; or null on a floor with none. */
    nearest(x: number, z: number, others: readonly FloorPoint[] = [], clear = 0, part = 0): FloorPoint | null {
        let best: FloorPoint | null = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (let i = 0; i < this.parts.length; i++) {
            if (!this.parts[i] || (part && this.parts[i] !== part)) continue;
            const point = this.point(i);
            if (others.some(other => Math.hypot(point.x - other.x, point.z - other.z) < clear)) continue;
            const distance = Math.hypot(point.x - x, point.z - z);
            if (distance < bestDistance) {
                best = point;
                bestDistance = distance;
            }
        }
        return best;
    }

    /** One step of a held direction, sliding along whatever stands in the way. */
    slide(from: FloorPoint, dx: number, dz: number): FloorPoint {
        if (this.isOpen(from.x + dx, from.z + dz)) return { x: from.x + dx, z: from.z + dz };
        if (this.isOpen(from.x + dx, from.z)) return { x: from.x + dx, z: from.z };
        if (this.isOpen(from.x, from.z + dz)) return { x: from.x, z: from.z + dz };
        return from;
    }

    /**
     * The way round the furniture to the open point nearest `to`; empty when
     * already there. `cut`: that point is on another part, and is all there is.
     */
    path(from: FloorPoint, to: FloorPoint): { readonly way: FloorPoint[]; readonly cut: boolean } {
        const start = this.nearest(from.x, from.z);
        const nearest = this.nearest(to.x, to.z);
        if (!start || !nearest) return { way: [], cut: false };
        const first = this.index(start.x, start.z);
        // This side of a sofa does as well as the pocket behind it.
        const here = this.nearest(to.x, to.z, [], 0, this.parts[first]) ?? start;
        const far = (point: FloorPoint): number => Math.hypot(point.x - to.x, point.z - to.z);
        const goal = far(here) <= Math.max(1, far(nearest) + 0.4) ? here : nearest;
        if (goal !== here) return { way: [goal], cut: true };
        const last = this.index(goal.x, goal.z);
        const cameFrom = new Int32Array(this.parts.length).fill(-1);
        cameFrom[last] = last;
        // From the goal back, so following the links leads there.
        const queue = [last];
        for (let head = 0; head < queue.length && cameFrom[first] < 0; head++) {
            for (const next of this.neighbors(queue[head], this.parts)) {
                if (cameFrom[next] >= 0) continue;
                cameFrom[next] = queue[head];
                queue.push(next);
            }
        }
        const way: FloorPoint[] = [];
        for (let i = first; i !== last && cameFrom[i] >= 0; i = cameFrom[i]) way.push(this.point(cameFrom[i]));
        return { way, cut: false };
    }

    private point(i: number): FloorPoint {
        const { CELL } = PackRoomFloor;
        return { x: this.minX + ((i % this.cols) + 0.5) * CELL, z: this.minZ + (Math.floor(i / this.cols) + 0.5) * CELL };
    }

    private index(x: number, z: number): number {
        const col = Math.floor((x - this.minX) / PackRoomFloor.CELL);
        const row = Math.floor((z - this.minZ) / PackRoomFloor.CELL);
        return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? -1 : row * this.cols + col;
    }

    /** The eight around a cell, straight ones first; a diagonal only where both its sides are open. */
    private neighbors(i: number, open: Uint8Array | Uint16Array): number[] {
        const col = i % this.cols;
        const row = Math.floor(i / this.cols);
        const at = (c: number, r: number): number =>
            c < 0 || r < 0 || c >= this.cols || r >= this.rows || !open[r * this.cols + c] ? -1 : r * this.cols + c;
        const [w, e, n, s] = [at(col - 1, row), at(col + 1, row), at(col, row - 1), at(col, row + 1)];
        const out = [w, e, n, s];
        if (w >= 0 && n >= 0) out.push(at(col - 1, row - 1));
        if (e >= 0 && n >= 0) out.push(at(col + 1, row - 1));
        if (w >= 0 && s >= 0) out.push(at(col - 1, row + 1));
        if (e >= 0 && s >= 0) out.push(at(col + 1, row + 1));
        return out.filter(index => index >= 0);
    }

    /** Number the connected parts, the largest first; a pocket too small to turn round in stays blocked. */
    private split(open: Uint8Array, whole: boolean): Uint16Array {
        const seen = new Uint8Array(open.length);
        const found: number[][] = [];
        for (let i = 0; i < open.length; i++) {
            if (!open[i] || seen[i]) continue;
            const part = [i];
            seen[i] = 1;
            for (let head = 0; head < part.length; head++) {
                for (const next of this.neighbors(part[head], open)) {
                    if (seen[next]) continue;
                    seen[next] = 1;
                    part.push(next);
                }
            }
            found.push(part);
        }
        found.sort((a, b) => b.length - a.length);
        const out = new Uint16Array(open.length);
        found.forEach((part, n) => {
            if (n === 0 || (!whole && part.length >= POCKET)) for (const i of part) out[i] = n + 1;
        });
        return out;
    }
}
