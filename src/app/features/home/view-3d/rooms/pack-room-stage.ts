import * as THREE from 'three';

import type { StageTime } from '../../../../shared/lib/three/stage-time';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { GraphicsLimits, GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { lightingAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { bindOrbitInput } from '../../../../shared/lib/three/orbit-input';
import { PmdOrbitCamera } from '../../../../shared/lib/three/pmd-orbit-camera';
import { padButtonPressed, padStick } from '../../../../shared/lib/input/gamepad-poll';
import type { Direction8 } from '../../../../shared/types/grid';
import type { CampMovable } from '../../lib/camp-spots';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { home3dShell } from '../home/home-3d-layout';
import type { Home3dRoomArt } from '../home/home-3d-room';
import { Home3dScene } from '../home/home-3d-scene';
import {
    ROOM_KIND_OF_FILE,
    PACK_ROOM_SPECIES,
    filesOfKind,
    planOf,
    type FloorPoint,
    type Keeper,
    type NudgeWay,
    type PackRoomAction,
    type PackRoomDecorAct,
    type PackRoomPart,
    type PackRoomResult,
    type PackRoomSet,
    type PackRoomSpecies,
    type PackRoomStage,
    type RoomBody,
    type RoomSpot,
    type RoomStock,
} from './pack-room';
import { boundsOf, floorOf, roomById, type HomePlan } from './home-plan';
import { HOME_KIT_URL, readLooks } from './home-looks';
import { HomeKit } from './home-shell';
import { arrangeRoom, boxOf, type ArrangedPiece, type FloorRect } from './pack-room-arrange';
import { inBox } from './pack-room-group';
import { nextIn, carry, familyOf, normalTurn, parseDecor, type DecorPiece, type DecorState } from './pack-room-decor';
import { PackRoomEditor } from './pack-room-editor';
import { PackRoomGizmo, gizmoSize, handleDrag, handleSpot, isAxis, type GizmoHandle, type GizmoPoint } from './pack-room-gizmo';
import { RoomGuests } from './pack-room-guests';
import { PieceInspect, overRoom } from './pack-room-inspect';
import { clearedShop, counterOf, stocked } from './pack-room-shop-stock';
import { PackPieces, yardGround } from './pack-room-pieces';
import { PackFiles } from './pack-files';
import type { RoomFacts } from './pack-room-facts';
import { NOT_MOVING, type MoveState, type YardBox, type YardPlot, type YardScenery } from './pack-yard-plot';
import { BedMover } from './bed-mover';
import { PACK_PIECE_URL } from './pack-yard';
import { YardMover } from './yard-mover';
import { sleepsOn } from './pack-room-parts';
import { PackSet, type PackUse } from './pack-room-set';
import { RoomResidents, eightWay, type LivedRoom, type OtherBody } from './pack-room-residents';
import { PriceTags, tagShare } from './pack-room-tags';
import type { RoomGuest, RoomPose, RoomShareHooks } from './pack-room-together';
import { SHOP_VIEW, shopLook, shopSpots, shopToWalk } from './pack-room-shop-view';
import { besideView, clearestView, type ViewAngle } from './pack-room-view';

/**
 * The furnished rooms' stage: `Home3dScene`, the game's own 3D room, with a
 * pack room standing in the place of the game's shell (`dress`). The lights,
 * the shadow map, the post chain, the lens and the Pokémon are the game's;
 * only the camera (all the way round), the walk and what a press does are
 * this file's; the set and what can be used in it are `pack-room-set.ts`.
 */

export interface PackRoomStageDeps {
    readonly canvas: HTMLCanvasElement;
    /** The control whose focus gives the walk and the camera their keys: a shared button, so its ring shows it. */
    readonly keys: HTMLElement;
    readonly resolveUrl: (relative: string) => string;
    readonly graphics: (gpu: string) => GraphicsSettings;
    readonly limits: GraphicsLimits;
    /** Whether the preset lights plainly (`GraphicsSettings.plainLight`): asked before there is a context to tell the GPU. */
    readonly plainLight?: boolean;
    readonly reducedMotion: boolean;
    /** A frame is drawn. */
    readonly onFrame?: () => void;
    readonly onFrameError: (error: unknown) => void;
    readonly onContextLost: () => void;
    /** What a press would do now, on what the pointer or the Pokémon is at; null with nothing there. */
    readonly onHint: (action: PackRoomAction | null) => void;
    /** What the Use key would do, on what the Pokémon is at; `rise` or `seated` while it lies or sits. */
    readonly onNear?: (action: PackRoomAction | null) => void;
    /** Where in the view, 0 to 1 across and down, the words for that go: over the thing. Null with nothing there, and over nobody who sits or lies. */
    readonly onPrompt?: (at: { readonly x: number; readonly y: number } | null) => void;
    /** The Pokémon lies or sits where a night can be slept, or no longer does. */
    readonly onRest?: (canSleep: boolean) => void;
    readonly onDecor: (state: DecorState) => void;
    /** The house or the shop of the yard is being moved, or neither. */
    readonly onMove?: (state: MoveState) => void;
    /** One of the two was pressed: `takeUp` it, or do not. */
    readonly onMovable?: (which: CampMovable) => void;
    /** A garden bed was pressed, or the ground beside the one in hand (null). */
    readonly onBed?: (id: string | null) => void;
    /** Something of the room was pressed: `menu` when what can be done with it was asked for (right button, long press, the menu key). */
    readonly onSpot: (spot: RoomSpot | null, at: { readonly x: number; readonly y: number }, menu: boolean) => void;
    /** Where the chosen piece is in the view, 0 to 1 across and down, or null: its buttons go over it. */
    readonly onAnchor: (anchor: PieceAnchor | null) => void;
    /** A box is drawn round pieces, or no longer. */
    readonly onBox?: (box: ViewBox | null) => void;
    /** A group is asked to be put away by a key: `decorate('putAway')` once that is sure. */
    readonly onPutAway?: () => void;
    /** A Crafting Table is used. */
    readonly onCraft?: () => void;
    /** Which room of a home the Pokémon is in now. */
    readonly onRoom?: (room: number | null) => void;
    /** A room's kept arrangement, read back, and written (null forgets it). */
    readonly kept: { read(id: string): unknown; write(id: string, pieces: readonly DecorPiece[] | null): void };
    /** Whether the run key, or the pad's button for it, is held. */
    readonly running?: (pad: Gamepad | null) => boolean;
    /** The pad, while this view's dialog is the one it drives. */
    readonly pad?: () => Gamepad | null;
    /** Whether the pad's own button to use things is held; the one that presses what has the focus is not it. */
    readonly using?: (pad: Gamepad | null) => boolean;
    readonly fetch?: typeof fetch;
}

/** A part of the view, 0 to 1 across and down. */
export interface ViewBox {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface PieceAnchor {
    readonly x: number;
    readonly top: number;
    readonly bottom: number;
}

export type PackRoomStageFactory = (deps: PackRoomStageDeps) => PackRoomStage;

export const createPackRoomStage: PackRoomStageFactory = deps => new LivePackRoomStage(deps);

/** The hour each light choice stands for, on the town's own clock. */
const HOURS: Readonly<Record<StageTime, number>> = { day: 13, golden: 19, night: 23 };
const WALK_SPEED = 3;
/** Running is this many times a walk; a way longer than this many meters is run by itself, for a finger has no key to hold. */
const RUN = { times: 1.8, far: 4.5 } as const;
/** The Pokémon start at least this far from each other. */
const APART = 2.2;
/** How near a thing must be to be used without walking to it, and by the Use key. */
const AT_HAND = 0.95;
/** The words for what the Use key does go no higher than this over a tall thing, m. */
const PROMPT_HIGH = 1.9;
/**
 * How long a home whose walls stand waits for its furniture to be shown with
 * it, ms; then how often it is looked for, in how many goes it comes in, and
 * how long a go waits to be a full one. Few, for each builds the room again.
 */
const FILL = { wait: 400, every: 110, goes: 3, most: 900 } as const;
/** The ring of a piece that does not fit where it is held. */
const BLOCKED = '#ff3b30';
/** A press that moves less than this is a click, CSS px. */
const CLICK = 6;
/** A press on one's own seat gets up only this long after sitting down, ms. */
const SAT_DOWN = 400;
/** A finger held still this long asks what can be done, ms. */
const LONG_PRESS = 500;
/** Furnishing a room after another: this much of the other must find a place, and this many are tried for it. */
const IDEA = { share: 0.6, tries: 3, ownFiles: 6 } as const;
/** As near as a pointer must come to a handle to be on it, CSS px. */
const REACH = { mouse: 9, touch: 24 } as const;
/** A stick at full tilt slides the chosen piece, and the view, this many meters a second. */
const STICK = { piece: 1.4, house: 4, dead: 0.2, /** Between two pieces, seconds. */ next: 0.35 } as const;
const R3 = 11;
const TURN_STEP = Math.PI / 6;
/** How far a piece in the yard may reach over ground the house takes, meters. */
const TOUCH = 0.1;
/** Right and toward the camera, as the screen has it. */
const NUDGES: Readonly<Record<NudgeWay, readonly [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
/** Who keeps the shop, and how near a buyer must be to talk to them: Sudowoodo has a counter before him. */
const KEEPERS: Readonly<Record<Keeper, { readonly body: RoomBody; readonly reach: number; readonly high: number; /** Where their sign hangs, m: clear of the face. */ readonly sign: number }>> = {
    keeper: { body: { species: 'Sudowoodo', variant: {} }, reach: 4, high: 1.9, sign: 2 },
    helper: { body: { species: 'Bonsly', variant: {} }, reach: 1.8, high: 1.5, sign: 2.3 },
};
/** The same of who lives in a home. */
const RESIDENT = { reach: 1.8, high: 1.5 } as const;
/** Someone who can be talked to: what a press on them meets, where they stand, how near one must be, and how tall they are. */
interface Speaker {
    readonly spot: Extract<RoomSpot, { readonly kind: 'keeper' | 'resident' }>;
    readonly at: FloorPoint;
    readonly reach: number;
    readonly high: number;
}
/** The shop's hall, by its number in the plan (`shopFloor`). */
const SHOP_HALL = 1;
/** Shares of the room, from its middle, that whoever lives there stands near. */
const PLACES = [[0.3, -0.25], [-0.3, 0.4], [-0.35, -0.3], [0.35, 0.35], [0, -0.35], [0.1, 0.1], [-0.4, 0.05], [0.4, 0.05]] as const;
/** Behind a wall of the shop the view goes up, by these steps and no higher, radians, this fast a second; `high` is what must be seen of whoever walks, m. */
const RISE = { step: 0.08, least: 0.16, speed: 1.4, high: 0.95 } as const;
/** The corner view that shows both walls, as the pack's own pictures are taken. */
/** Less open floor than this round whoever walks is a corner they are shut in, square meters. */
const CORNER = 1.5;
/** How long a panel may take to come beside the view, or go, ms. */
const STEADY = 500;
const START = { az: Math.PI / 4, polar: 0.98 } as const;
/**
 * How far off whoever walks at home is seen from: as in the shop. A Pokémon is
 * drawn larger indoors than at the camp, so from the camp's own distance it
 * filled half the picture (owner 2026-12-26); from here it is about as large
 * as it was outside, and the room round it is seen.
 */
const WALK_DIST = SHOP_VIEW.dist;
/** Where the lens is, looking at a place of the floor from `dist` meters. */
const eyeOf = ({ x, z }: FloorPoint, { az, polar }: ViewAngle, dist: number): THREE.Vector3 =>
    new THREE.Vector3(x + Math.sin(polar) * Math.sin(az) * dist, HOME_3D.pivotRise + Math.cos(polar) * dist, z + Math.sin(polar) * Math.cos(az) * dist);
const FLAT_ART: Home3dRoomArt = {
    floor: { art: null, repeatY: 1 },
    wall: { art: null, repeatY: 1 },
    trim: 0xffffff,
    furniture: () => null,
};

/** A handle taken hold of: where the piece was, and where on the handle. */
interface HandleGrip {
    readonly handle: GizmoHandle;
    readonly at: THREE.Vector3;
    from: THREE.Vector3 | null;
}

/** A body on a seat: where, and where it stood before. */
interface Rest {
    readonly on: PackUse;
    readonly from: FloorPoint;
    readonly lying: boolean;
    /** When it got onto it, ms. */
    readonly since: number;
    /** The walk was let go of since: what was held on the way to the seat does not get it up again. */
    settled: boolean;
}

class LivePackRoomStage implements PackRoomStage {
    private scene: Home3dScene | null = null;
    private readonly files: PackFiles;
    /** The camp round the yard on show. */
    private around: YardScenery | null = null;
    /** What moves the house and the shop of the yard on show. */
    private mover: YardMover | null = null;
    private beds: BedMover | null = null;
    private bedRinged = false;
    /** What of the yard is in hand: the house, the shop or a garden bed. */
    private get carrier(): YardMover | BedMover | null {
        return this.mover?.chosen ? this.mover : this.beds?.chosen != null ? this.beds : null;
    }
    private set: PackSet | null = null;
    private pack: PackPieces | null = null;
    private shown = '';
    /** Its furniture is still coming in: nothing of it is used or moved yet. */
    private filling = false;
    private decorating = false;
    private browsing = false;
    /** Moving the furniture, and not only looking at it as in the shop. */
    private get furnishing(): boolean {
        return this.decorating && !this.browsing;
    }

    /** The chosen piece, or one of its handles, under a held pointer: once it has moved, the piece goes with it. */
    private drag: { readonly id: number; readonly x: number; readonly y: number; readonly grip: HandleGrip | null; readonly spins: boolean; /** Where on the ground the house or the shop is held. */ carries: THREE.Vector3 | null; moved: boolean; last: { x: number; y: number } } | null = null;
    /** What is in hand was dragged in from the list, and goes out again unless it is put down. */
    private carrying = false;
    private readonly gizmo = new PackRoomGizmo();
    private kit: Promise<HomeKit> | null = null;
    /** The rooms each room was furnished after lately, so the next idea is another; and whether one is being fetched. */
    private readonly tried = new Map<string, Set<number>>();
    private suggesting = false;
    private readonly tags = new PriceTags(HOME_3D.cameraFovDeg);
    private priceOf: ((file: number, name: string) => string | null) | null = null;
    private tagged = '';
    /** Whoever is of the shop on show, and where they stand at first: the residents, in this order. */
    private keepers: readonly { readonly who: Keeper; readonly at: FloorPoint }[] = [];
    private keeperTags: Readonly<Partial<Record<Keeper, string>>> | null = null;
    /** The piece of the shop that was taken up to be looked at. */
    private readonly inspect = new PieceInspect();
    private runs = false;
    private wall: string | null = null;
    private lit: GizmoHandle | null = null;
    private anchor = '';
    /** What the lens was brought to, in place of the room. */
    private lookedAt: { readonly x: number; readonly z: number } | null = null;
    /** How far the view was slid off that, meters. */
    private readonly panned = { x: 0, z: 0 };
    private r3Was = false;
    private usingWas = false;
    /** The shop's view gone up over a wall: how it was, and how it is now. */
    private risen: { readonly from: number; to: number } | null = null;
    private prompt = '';
    /** How high each body stands for the floor underfoot, eased, and where that was read. */
    private readonly footing = new Map<string, { x: number; z: number; high: number; now: number }>();
    private readonly editor: PackRoomEditor;
    /** The other players here, whoever is told what is done here, and what they turned while a piece was in hand. */
    private readonly guests = new RoomGuests(HOME_3D.cameraFovDeg);
    private sharing: RoomShareHooks | null = null;
    private readonly turns = new Map<string, number>();
    private taking = false;
    /** The pieces as the set on show was built from them. */
    private built: readonly DecorPiece[] = [];
    /** A replaced set, freed once the next one has been drawn, so its shaders are not built twice. */
    private spent: { readonly set: PackSet; frames: number }[] = [];
    private layout: RoomLayout = { id: 'preview', w: 1, h: 2, placed: [] };
    private readonly orbit: PmdOrbitCamera;
    private readonly unbind: () => void;
    private readonly held = new Set<'left' | 'right' | 'up' | 'down' | 'turnLeft' | 'turnRight'>();
    private readonly ray = new THREE.Raycaster();
    private readonly lens = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1);
    private readonly target = new THREE.Vector3();
    private light: LightingFrame = lightAt('day');
    private body: RoomBody = { species: PACK_ROOM_SPECIES[0], variant: {} };
    private housemates: readonly RoomBody[] | null = null;
    /** Whether whoever lives here can be talked to. */
    private talks = false;
    private stock: RoomStock | null = null;
    private bedrooms: readonly number[] = [];
    private home: HomePlan | null = null;
    /** Everyone's places are the set's own: its middle is 0, 0. */
    private leader: FloorPoint = { x: 0, z: 0 };
    private origin: FloorPoint = { x: 0, z: 0 };
    private rest: Rest | null = null;
    /** What the walk is on its way to use. */
    private errand: { readonly use: PackUse; readonly at: FloorPoint } | null = null;
    /** The pointer over the view, CSS px, until it is read; and what it was last on. */
    private pointer: { x: number; y: number } | null = null;
    private pointed: PackUse | null = null;
    private hint: PackRoomAction | null = null;
    /** What a press of the pointer would do, while decorating. */
    private pointHint: PackRoomAction | null = null;
    private face: FloorPoint = { x: 0, z: 1 };
    private dir: Direction8 = 'down';
    private moving = false;
    private way: FloorPoint[] = [];
    /** Whoever else is here: who lives in the home, or keeps the shop. */
    private readonly residents: RoomResidents;
    private follow = false;
    private stick = { x: 0, y: 0 };
    private pick = 0;
    private size: { w: number; h: number; dpr: number } | null = null;
    private press: { x: number; y: number } | null = null;
    private disposed = false;

    constructor(private readonly deps: PackRoomStageDeps) {
        this.files = new PackFiles(deps.fetch);
        this.orbit = new PmdOrbitCamera({
            reducedMotion: deps.reducedMotion,
            onPan: (dx, dy) => this.pan(dx, dy),
            orbit: {
                startAzimuth: START.az, startPolar: START.polar, startDistance: 13,
                minDistance: 2.5, maxDistance: 45, minPolar: 0.12, maxPolar: 1.45,
                dragRadPerPx: 0.006, stickRadPerSec: 1.6, keyRadPerSec: 1.6, stickDeadzone: 0.2,
                zoomPerWheelPx: 0.0012, zoomPerSec: 6, damping: 10, leftStickOrbits: false, triggersZoom: false, r3Recentres: false,
            },
        });
        const tuning = () => (this.keepers.length ? BALANCE.waresHelper : BALANCE.homeResidents);
        this.residents = new RoomResidents({
            get tuning() { return tuning(); },
            stays: i => this.keepers[i]?.who === 'keeper',
            calm: deps.reducedMotion,
            idOf: i => this.residentId(i),
            spotOn: ({ id, at }) => {
                const use = this.set?.seatOf(id);
                return use ? this.guests.roomOn(use, at) : null;
            },
            dozes: at => this.dozes(at),
        });
        this.editor = new PackRoomEditor({
            set: () => this.set!,
            pieces: () => this.pack!,
            rebuild: pieces => this.rebuild(pieces),
            azimuth: () => this.orbit.goal.az,
            onState: state => deps.onDecor(state),
            onKeep: pieces => deps.kept.write(this.shown, pieces),
        });
        const { canvas, keys } = deps;
        // Heard before the camera: a drag that begins on the chosen piece moves it, and does not turn the view.
        const grab = (event: PointerEvent): void => {
            if (this.boxes(event)) return;
            if (event.type === 'pointerdown') {
                // One hand at a time: a second finger does not turn the view under a piece being moved.
                if (this.drag) event.stopImmediatePropagation();
                const taken = this.takesDrag(event);
                if (!taken) return;
                event.stopImmediatePropagation();
                this.press = null;
                this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, grip: taken.grip, spins: this.browsing, carries: taken.carries ?? null, moved: false, last: { x: event.clientX, y: event.clientY } };
                if (this.browsing) this.inspect.hold(true);
                canvas.setPointerCapture?.(event.pointerId);
                return;
            }
            if (this.drag?.id !== event.pointerId) return;
            event.stopImmediatePropagation();
            if (event.type === 'pointermove') this.dragTo(event);
            else this.endDrag(event);
        };
        const grabs = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
        for (const type of grabs) canvas.addEventListener(type, grab, true);
        const orbitInput = bindOrbitInput(canvas, this.orbit, {
            keydown: event => this.onKey(event),
            keyup: event => {
                const meaning = keyMeaning(event);
                if (meaning) this.held.delete(meaning);
            },
            release: () => this.held.clear(),
        });
        const fingers = new Set<number>();
        let asked: { readonly x: number; readonly y: number } | null = null;
        let holding = 0;
        const letGo = (): void => {
            clearTimeout(holding);
            asked = null;
        };
        // Only a plain press of one finger, or of the main button, is a click.
        const down = (event: PointerEvent): void => {
            fingers.add(event.pointerId);
            const plain = fingers.size === 1 && this.second !== event.pointerId && event.button === 0 && !event.shiftKey;
            this.second = null;
            this.press = plain ? { x: event.clientX, y: event.clientY } : null;
            letGo();
            const at = { x: event.clientX, y: event.clientY };
            if (event.button === 2) asked = at;
            else if (plain && event.pointerType !== 'mouse') {
                holding = window.setTimeout(() => {
                    if (!this.press) return;
                    this.press = null;
                    this.ask(at);
                }, LONG_PRESS);
            }
        };
        const up = (event: PointerEvent): void => {
            fingers.delete(event.pointerId);
            const press = this.press;
            const menu = asked;
            this.press = null;
            letGo();
            if (menu && event.button === 2 && Math.hypot(event.clientX - menu.x, event.clientY - menu.y) < CLICK) this.ask(menu);
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK) this.pressOn(event);
        };
        const move = (event: PointerEvent): void => {
            this.pointer = { x: event.clientX, y: event.clientY };
            const { press } = this;
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= CLICK) clearTimeout(holding);
        };
        const lost = (event: PointerEvent): void => {
            fingers.delete(event.pointerId);
            this.press = null;
            letGo();
        };
        const leave = (): void => {
            this.pointer = null;
            this.pointHint = null;
            this.pointed = null;
        };
        const blur = (): void => {
            this.held.clear();
            this.orbit.releaseKeys();
        };
        keys.addEventListener('blur', blur);
        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', lost);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerleave', leave);
        this.unbind = () => {
            this.boxing = null;
            letGo();
            for (const type of grabs) canvas.removeEventListener(type, grab, true);
            orbitInput();
            keys.removeEventListener('blur', blur);
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointercancel', lost);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerleave', leave);
        };
    }

    async show(set: PackRoomSet): Promise<PackRoomResult> {
        if (this.set) this.editor.close();
        const pick = ++this.pick;
        const stale = (): boolean => this.disposed || pick !== this.pick;
        const loaded: { part: PackRoomPart; root: THREE.Object3D; facts?: RoomFacts }[] = [];
        const free = (): void => loaded.forEach(entry => freeTree(entry.root));
        const results = await Promise.allSettled(set.parts.map(async part => loaded.push({ part, ...(part.home ? { root: (await this.homeKit()).build(part.home) } : part.yard ? { root: yardGround(part.yard) } : await this.files.ofRoom(part.file)) })));
        if (stale()) {
            free();
            return { kind: 'stale' };
        }
        const failed = results.findIndex(result => result.status === 'rejected');
        if (failed >= 0) {
            free();
            const { reason } = results[failed] as PromiseRejectedResult;
            return reason instanceof TypeError ? { kind: 'unreachable' } : { kind: 'failed', file: set.parts[failed].file };
        }
        const pack = new PackPieces(loaded, loaded.flatMap(({ facts }) => facts ?? []));
        const kept = parseDecor(this.deps.kept.read(set.id));
        const [{ home, stock, keeper, placed, yard }] = set.parts;
        await this.files.know(pack, [...Object.values(stock ?? {}), ...(keeper ? [keeper.file] : [])]);
        const counter = home && keeper ? counterOf(pack, home, keeper) : null;
        const wanted = kept ?? placed ?? (home && stock ? [...stocked(pack, home, stock), ...(counter?.pieces ?? [])] : null);
        // A piece whose file does not answer is left out below.
        let landed = false;
        const bringing = this.files.into(pack, wanted ?? []).then(() => { landed = true; });
        // A home is walked into once its walls stand; seen again after a change, it is changed whole.
        const alone = !!home && !stock && !this.decorating && this.shown !== set.id;
        await (alone ? Promise.race([bringing, pause(FILL.wait)]) : bringing);
        if (stale()) {
            pack.roots().forEach(freeTree);
            return { kind: 'stale' };
        }
        const bare = !landed;
        const here = bare ? [] : wanted?.filter(({ file, name }) => pack.has(file, name)) ?? pack.first;
        // As its own rooms have the furniture, half the shop's doorways had something before them.
        const pieces = home && stock ? clearedShop(pack, home, stock, here) : here;
        const next = new PackSet(pack.build(pieces), null, this.deps.plainLight);
        const around = yard?.around?.() ?? null;
        next.surround(around);
        this.settle(next, set.id, set.parts[0].home ?? null);
        // In at the front of the shop's hall, or in the middle of a home's room nearest the camera: the home's own middle may be a wall.
        const first = home && !keeper ? floorOf(home, home.rooms.reduce((a, b) => (b.x + b.w + b.z + b.d > a.x + a.w + a.z + a.d ? b : a))) : null;
        const door = home && keeper ? shopSpots(floorOf(home, roomById(home, keeper.room)!)).buyer : first && { x: (first.minX + first.maxX) / 2, z: (first.minZ + first.maxZ) / 2 };
        // The same rooms shown anew, as a visitor sees them when their owner saves a change: whoever is in there stays where they are.
        const stays = !this.decorating && this.set && this.shown === set.id ? next.floor.nearest(this.leader.x, this.leader.z) : null;
        this.leader = stays ?? (door ? next.floor.nearest(door.x, door.z) : placed ? next.floor.nearest(next.width * 0.3, next.depth * 0.3, [], 0, 1) : next.floor.nearest(0, next.depth * 0.2, [], 0, 1)) ?? { x: 0, z: 0 };
        this.keepers = counter?.keepers.flatMap(({ who, at }) => { const spot = who === 'keeper' ? at : next.floor.nearest(at.x, at.z); return spot ? [{ who, at: spot }] : []; }) ?? [];
        this.tagged = '';
        this.stop();
        this.rest = null;
        this.footing.clear();
        this.pointed = null;
        this.drag = null;
        // A buyer looks at the furniture: nobody else stands in front of it.
        this.residents.place(this.keepers.length ? this.keepers.map(({ at }) => at) : this.browsing || placed || bare ? [] : this.places(next));
        try {
            this.ensureScene().showRoom(this.layout, FLAT_ART, set.id);
        } catch (error) {
            next.dispose();
            around?.dispose();
            pack.roots().forEach(freeTree);
            throw error;
        }
        this.scene?.dress(next);
        this.set?.dispose();
        this.around?.dispose();
        this.around = around;
        this.pack?.roots().forEach(freeTree);
        this.set = next;
        this.pack = pack;
        this.shown = set.id;
        this.filling = bare;
        this.wall = null;
        this.tried.clear();
        next.setHour(this.light);
        this.turns.clear();
        this.built = pieces;
        this.hear(next);
        this.editor.open(pieces);
        this.moveIn();
        this.standMover(yard ?? {}, around);
        // The same rooms again keep the view: it is no arrival.
        if (!stays) {
            this.reset();
            this.openView();
        }
        await Promise.race([this.scene?.postReady(), pause(POST_WAIT)]);
        if (stale()) return { kind: 'stale' };
        this.scene?.start();
        if (bare) return { kind: 'shown', filled: this.fill(pack, kept ?? [], () => landed, stale) };
        this.sharing?.room(set.id);
        return { kind: 'shown' };
    }

    /** Stand a home's furniture in it as its files come, the large pieces first, and then who lives there. */
    private async fill(pack: PackPieces, wanted: readonly DecorPiece[], landed: () => boolean, stale: () => boolean): Promise<void> {
        const most = Math.ceil(wanted.length / FILL.goes);
        const inside = new Set<string>();
        let last = performance.now();
        for (;;) {
            const all = landed();
            const ready = nextIn(wanted, inside, pack, all);
            if (ready.length && (all || ready.length >= most || performance.now() - last > FILL.most)) {
                last = performance.now();
                for (const { id } of ready.slice(0, most)) inside.add(id);
                this.bringIn(wanted.filter(({ id }) => inside.has(id)));
            } else if (all && !ready.length) break;
            await pause(FILL.every);
            if (stale()) return;
        }
        this.filling = false;
        this.editor.open(this.built);
        if (this.set) this.residents.place(this.places(this.set));
        this.moveIn();
        this.sharing?.room(this.shown);
    }

    /** The room again with more in it. Whoever walks goes on, and steps out from under what came to stand on them. */
    private bringIn(pieces: readonly DecorPiece[]): void {
        const { leader, way } = this;
        this.rebuild(pieces);
        const free = this.leader;
        if (this.held.size) return;
        this.leader = leader;
        if (free !== leader) this.way = [free];
        else if (way.length) this.head(way.at(-1)!);
    }

    private standMover({ moves, beds }: Pick<YardPlot, 'moves' | 'beds'>, around: YardScenery | null): void {
        const { movable, cell, beds: bedParts } = around ?? {};
        this.beds?.dispose();
        this.beds = beds && bedParts && cell ? new BedMover(beds, { beds: bedParts, cell }, {
            onTaken: () => {
                this.mover?.choose(null);
                this.freeHands();
            },
            onGround: () => this.rebuild(this.built),
        }) : null;
        this.mover = moves && movable && cell ? new YardMover(moves, { movable, cell }, {
            standing: () => this.standingBoxes(),
            onState: state => this.deps.onMove?.(state),
            // The ground they take up is asked for again as the yard is built.
            onKept: () => this.rebuild(this.built),
        }) : null;
        if (!this.mover) this.deps.onMove?.(NOT_MOVING);
    }

    /** What the pieces in the yard stand on; one may touch the house's wall. */
    private standingBoxes(): YardBox[] {
        return this.built.flatMap(({ id }) => {
            const box = this.set?.boxOf(id);
            return !box || box.isEmpty() ? [] : [{ minX: box.min.x + TOUCH, maxX: box.max.x - TOUCH, minZ: box.min.z + TOUCH, maxZ: box.max.z - TOUCH }];
        });
    }

    takeUp(which: CampMovable | null): void {
        const { mover } = this;
        if (!mover || (which && !this.decorating)) return;
        if (which) this.freeHands();
        this.drag = null;
        this.beds?.putBack();
        mover.choose(which);
    }

    /** Nothing else is held, and nobody walks, while something of the yard is moved. */
    private freeHands(): void {
        this.editor.choose(null);
        this.stop();
        this.held.clear();
        this.drag = null;
    }

    nudge(way: NudgeWay): void {
        const { az } = this.orbit.goal;
        const [across, along] = NUDGES[way];
        this.carrier?.step(across * Math.cos(az) + along * Math.sin(az), -across * Math.sin(az) + along * Math.cos(az));
    }

    sendHome(): void {
        this.mover?.home();
    }

    setDown(): boolean {
        this.drag = null;
        return this.carrier?.setDown() ?? false;
    }

    share(hooks: RoomShareHooks | null): void {
        this.sharing = hooks;
        if (this.set && !this.filling) hooks?.room(this.shown);
    }

    pose(): RoomPose | null {
        const { set, leader, rest } = this;
        if (!set) return null;
        const seat = rest && set.pieceOf(rest.on);
        return { x: leader.x, z: leader.z, dir: this.dir, moving: this.moving, seat, lying: !!seat && !!rest?.lying };
    }

    takeSwitches(states: ReadonlyMap<string, boolean>): void {
        this.set?.setSwitches(states);
    }

    takeTurns(turns: ReadonlyMap<string, number>): void {
        // Decorating, the room is this player's to arrange and to keep.
        if (this.browsing) for (const [id, turn] of turns) this.turns.set(id, turn);
    }

    showGuests(guests: readonly RoomGuest[]): void {
        if (!this.disposed) this.guests.show(guests);
    }

    /** Tell of what is used in a set that has come on show. */
    private hear(set: PackSet): void {
        set.switched = (key, on) => this.sharing?.switched(key, on);
        set.crafting = () => this.deps.onCraft?.();
        set.showNames(this.guests.names);
    }

    /** Turn what the others turned, once nothing is in hand here. Whoever sits or walks goes on with it. */
    private turnTaken(): void {
        const { turns, editor } = this;
        if (!turns.size || editor.holding || this.drag) return;
        const news = editor.arranged.filter(({ id, turn }) => turns.has(id) && turns.get(id) !== wholeTurn(turn)).map(({ id }) => [id, turns.get(id)!] as const);
        turns.clear();
        if (!news.length || !this.browsing || !this.set) return;
        const { rest, leader, errand, way, set } = this;
        const seat = rest && set.pieceOf(rest.on);
        const bound = errand && set.pieceOf(errand.use);
        this.taking = true;
        editor.adopt(pieces => news.reduce((all, [id, turn]) => {
            const piece = all.find(each => each.id === id);
            return piece ? carry(all, id, { x: piece.x, y: piece.y, z: piece.z, turn }, piece.on) : all;
        }, pieces));
        this.taking = false;
        const again = seat && this.set.seatOf(seat);
        if (again) {
            this.leader = rest!.from;
            this.arrive({ use: again, at: leader });
        } else if (way.length) {
            this.head(way.at(-1)!);
            const use = bound && (this.set.seatOf(bound) ?? this.set.useOf(bound));
            this.errand = use ? { use, at: errand!.at } : null;
        }
    }

    setGraphics(settings: GraphicsSettings): void {
        this.scene?.setGraphics(settings);
    }

    setTime(time: StageTime): void {
        this.light = lightAt(time);
        this.set?.setHour(this.light);
        this.scene?.relight();
    }

    setSpecies(species: PackRoomSpecies): void {
        this.body = { species, variant: {} };
    }

    setBodies(leader: RoomBody, others: readonly RoomBody[], talk = false): void {
        this.body = leader;
        this.housemates = others;
        this.talks = talk;
        if (!this.set || this.filling) return;
        this.residents.place(this.places(this.set).slice(0, others.length));
        this.moveIn();
    }

    peopled(): boolean {
        return !!this.scene && this.scene.counts().residentsShown >= this.residents.bodies.length;
    }

    setBedrooms(rooms: readonly number[]): void {
        this.bedrooms = rooms;
    }

    /** Whether a finished set lets whoever stands here sleep. */
    private dozes({ x, z }: FloorPoint): boolean {
        const { home } = this;
        return !!home && this.bedrooms.some(room => {
            const at = roomById(home, room);
            return !!at && within({ x, z }, floorOf(home, at));
        });
    }

    setStock(stock: RoomStock | null): void {
        this.stock = stock;
    }

    /** Where whoever else is here stands: apart from each other and from the player. */
    private places(set: PackSet): FloorPoint[] {
        const standing = [this.leader];
        const count = this.housemates?.length ?? 2;
        for (let i = 0; i < count; i++) {
            const [x, z] = PLACES[i % PLACES.length];
            const spot = set.floor.nearest(set.width * x, set.depth * z, standing, APART, 1);
            if (spot) standing.push(spot);
        }
        return standing.slice(1);
    }

    setFollow(on: boolean, stay = false): void {
        if (!stay || !this.set) {
            this.follow = on;
            this.reset();
            this.openView();
            return;
        }
        // The panel is about to take a part of the view, or give it back.
        this.steady = performance.now() + STEADY;
        const at = this.about();
        this.lookedAt = null;
        this.follow = on;
        this.unpan();
        const about = this.about();
        this.panned.x = at.x - about.x;
        this.panned.z = at.z - about.z;
    }

    setDecorating(on: boolean): void {
        if (on === this.decorating) return;
        this.stop();
        this.getUp();
        if (this.set) this.editor.close();
        this.mover?.choose(null);
        this.beds?.putBack();
        // They stand still, and shut what they opened, while the furniture is moved.
        this.residents.rest();
        this.decorating = on;
        this.drag = null;
        this.pointed = null;
        this.tellHint(null);
        this.deps.canvas.style.cursor = '';
        if (!this.set) return;
        this.set.ringed = null;
        if (this.lived) this.residents.move(this.livedIn(this.set), at => at);
        if (!on) this.freeLeader(this.set);
    }

    /** Furniture put down round whoever walks may leave them a corner no key gets out of: they start on the open floor then. */
    private freeLeader({ floor }: PackSet): void {
        const { x, z } = this.leader;
        if (floor.space(x, z) < CORNER) this.leader = floor.nearest(x, z, [], 0, 1) ?? this.leader;
    }

    setBrowsing(on: boolean): void {
        this.setDecorating(on);
        this.browsing = on;
    }

    showPiece(file: number, name: string): boolean {
        const { set, pack } = this;
        const known = pack?.nameIn(file, name);
        const piece = known && this.editor.arranged.find(each => each.file === file && each.name === known);
        if (!set || !piece) return false;
        this.editor.choose(piece.id);
        const box = set.boxOf(piece.id);
        const middle = box.getCenter(new THREE.Vector3());
        this.lookedAt = { x: middle.x, z: middle.z };
        this.unpan();
        const size = box.getSize(new THREE.Vector3());
        const { goal } = this.orbit;
        // Far enough for the room round it to be seen, and for a high one to be in the picture.
        const dist = Math.min(this.fitDistance(), 4.2 + size.length() * 1.3 + middle.y * 1.2);
        const { az, polar } = clearestView({ az: goal.az, polar: goal.polar }, [START.polar, SHOP_VIEW.polar], (view, most) => set.hiddenFrom(eyeOf(middle, view, dist), piece.id, box, most));
        goal.az = az;
        goal.polar = polar;
        goal.dist = dist;
        // In the shop the buyer goes along to look at it, and stands out of the way.
        if (this.keepers.length) this.standBy(set, middle, Math.hypot(size.x, size.z) / 2 + 0.6, az);
        return true;
    }

    /** Take the buyer to a piece of the shop: beside it as the view has it, in its own room. */
    private standBy(set: PackSet, at: FloorPoint, off: number, az: number): void {
        const room = set.homeRoomAt(at.x, at.z);
        const spots = besideView(at, off, az).flatMap(want => {
            const spot = set.floor.nearest(want.x, want.z);
            return spot && set.homeRoomAt(spot.x, spot.z) === room ? [{ spot, off: Math.hypot(spot.x - want.x, spot.z - want.z) }] : [];
        });
        const near = spots.find(({ off: by }) => by < 0.4) ?? spots.sort((a, b) => a.off - b.off)[0];
        const spot = near?.spot ?? set.floor.nearest(at.x, at.z);
        if (!spot) return;
        this.getUp();
        this.way = [];
        this.errand = null;
        this.leader = spot;
        this.turnTo(at.x - spot.x, at.z - spot.z);
    }

    async suggest(only?: number): Promise<boolean> {
        const { pack, set } = this;
        if (!pack || !set || this.browsing || !this.decorating || this.suggesting) return false;
        this.suggesting = true;
        try {
            const rooms = this.roomsToFurnish(pack, set, only);
            // The rooms a home is not asked about stay as they are.
            const base = this.editor.settled();
            const kept = set.home && only !== undefined ? base.filter(piece => set.homeRoomAt(piece.x, piece.z) !== only) : [];
            const pieces: DecorPiece[] = [...kept];
            let found = false;
            for (const { id, kind, but, room, own, openings } of rooms) {
                const best = this.stock ? await this.ideaOfOwn(pack, this.stock, { id, kind, room, openings }, pieces) : await this.ideaFor(pack, id, filesOfKind(kind, but), after => arrangeRoom({ id: `${id}.${this.ideas++}`, room, own, openings, after }));
                if (this.disposed || this.pack !== pack || !this.decorating) return false;
                if (best) found = true;
                pieces.push(...(best ?? base.filter(piece => within(piece, room))));
            }
            if (!found) return false;
            await this.files.into(pack, pieces);
            if (this.disposed || this.pack !== pack || !this.decorating) return false;
            this.editor.tryOut(standing(pieces, pack));
            this.letGo(pack);
            return true;
        } finally {
            this.suggesting = false;
        }
    }

    private ideas = 0;

    private roomsToFurnish(pack: PackPieces, set: PackSet, only?: number): { id: string; kind: string | undefined; but: number; room: FloorRect; own: readonly ArrangedPiece[]; openings: readonly THREE.Box3[] }[] {
        const { home } = set;
        if (!home) {
            return pack.parts.flatMap(part => {
                const its = pack.roomOf(part);
                return its ? [{ id: `${part.col}.${part.row}`, kind: ROOM_KIND_OF_FILE.get(part.file), but: part.file, ...its }] : [];
            });
        }
        const openings = pack.openings(pack.parts[0]);
        return home.rooms.filter(({ id }) => only === undefined || id === only).map(room => ({
            id: `room${room.id}`, kind: room.kind, but: 0, own: [], openings,
            room: floorOf(home, room),
        }));
    }

    /** A room of the kind that was not shown lately, and of which enough fits; the best of those tried when none does. */
    private async ideaFor(pack: PackPieces, id: string, { same, like }: { readonly same: readonly number[]; readonly like: readonly number[] }, arrange: (after: NonNullable<ReturnType<PackPieces['furnished']>>) => ReturnType<typeof arrangeRoom>): Promise<readonly DecorPiece[] | null> {
        const files = same.length > 1 ? same : [...same, ...like];
        const shown = this.tried.get(id) ?? new Set<number>();
        this.tried.set(id, shown);
        if (files.every(file => shown.has(file))) shown.clear();
        const left = files.filter(file => !shown.has(file)).sort(() => Math.random() - 0.5);
        let best: ReturnType<typeof arrangeRoom> | null = null;
        for (const file of left.slice(0, IDEA.tries)) {
            shown.add(file);
            await this.files.know(pack, [file]);
            if (this.disposed || this.pack !== pack) return null;
            const after = pack.furnished(file);
            if (!after) continue;
            const idea = arrange(after);
            if (idea.pieces.length && (!best || idea.share > best.share)) best = idea;
            if (best && best.share >= IDEA.share) break;
        }
        return best?.pieces ?? null;
    }

    /** A room furnished with what the player has that stands nowhere else: what suits the room first, each room file's pieces as they stood together there. */
    private async ideaOfOwn(pack: PackPieces, stock: RoomStock, { id, kind, room, openings }: { readonly id: string; readonly kind: string | undefined; readonly room: FloorRect; readonly openings: readonly THREE.Box3[] }, elsewhere: readonly DecorPiece[]): Promise<readonly DecorPiece[] | null> {
        const left = new Map<string, number>();
        const spare = (ware: string): number => left.get(ware) ?? stock.count(ware);
        for (const piece of elsewhere) {
            const ware = stock.wareOf(piece);
            if (ware) left.set(ware, spare(ware) - 1);
        }
        const { same, like } = filesOfKind(kind);
        const rank = (file: number): number => (same.includes(file) ? 0 : like.includes(file) ? 1 : 2);
        const files = [...stock.files].map(file => ({ file, by: rank(file) + Math.random() })).sort((a, b) => a.by - b.by).map(({ file }) => file);
        const out: DecorPiece[] = [];
        const taken: ReturnType<typeof boxOf>[] = [];
        for (const file of files.slice(0, IDEA.ownFiles)) {
            await this.files.know(pack, [file]);
            if (this.disposed || this.pack !== pack) return null;
            const after = pack.furnished(file);
            if (!after) continue;
            const mine = after.pieces.filter(piece => {
                const ware = stock.wareOf(piece);
                if (!ware || spare(ware) < 1) return false;
                left.set(ware, spare(ware) - 1);
                return true;
            });
            const has = new Set(mine.map(piece => piece.id));
            // What stood on a piece the player has not got would hang in the air.
            const whole = mine.filter(piece => piece.on === null || has.has(piece.on));
            const sizes = new Map(whole.map(piece => [piece.name, piece]));
            const { pieces } = arrangeRoom({ id: `${id}.${this.ideas++}`, room, own: [], openings: [...openings, ...taken], after: { room: after.room, pieces: whole } });
            out.push(...pieces);
            for (const piece of pieces) {
                const like = sizes.get(piece.name);
                if (like && piece.on === null) taken.push(boxOf({ ...like, ...piece }));
            }
        }
        return out.length ? out : null;
    }

    /** Free the pieces nothing here is from any more, nor would be after an undo. */
    private letGo(pack: PackPieces): void {
        for (const node of pack.letGo(this.editor.inUse())) {
            // Their paint is the other rooms' too.
            node.traverse(object => (object as THREE.Mesh).geometry?.dispose());
        }
    }

    keepIdea(): void {
        this.editor.accept();
    }

    dropIdea(): void {
        this.editor.reject();
        if (this.pack) this.letGo(this.pack);
    }

    async reshape(set: PackRoomSet, refit: (pieces: readonly DecorPiece[]) => readonly DecorPiece[], exactly?: readonly DecorPiece[]): Promise<boolean> {
        const plan = planOf(set);
        const kit = plan && await this.homeKit().catch(() => null);
        const { pack, set: before } = this;
        if (!kit || !plan || !pack || !before?.home || this.disposed || this.shown !== set.id) return false;
        const pieces = this.editor.refit(refit, exactly);
        const [part] = set.parts;
        const spent = pack.reshape({ part, root: kit.build(plan) });
        const same = before.width === part.size![0] && before.depth === part.size![1];
        const next = new PackSet(pack.build(pieces), same ? before : null, this.deps.plainLight);
        next.keep(before);
        const [was, now] = [boundsOf(before.home), boundsOf(plan)];
        // The set's middle has moved: everyone and the view stay where they are in the home.
        const [dx, dz] = [was.x + was.w / 2 - now.x - now.w / 2, was.z + was.d / 2 - now.z - now.d / 2];
        const origin = this.origin;
        this.settle(next, set.id, set.parts[0].home ?? null);
        const shift = (point: FloorPoint): FloorPoint => ({ x: point.x + dx, z: point.z + dz });
        this.target.x += this.origin.x - origin.x + dx;
        this.target.z += this.origin.z - origin.z + dz;
        if (this.lookedAt) this.lookedAt = shift(this.lookedAt);
        else if (!this.follow) {
            this.panned.x += dx;
            this.panned.z += dz;
        }
        if (!same) this.scene?.showRoom(this.layout, FLAT_ART, set.id);
        this.put(next, before, point => {
            const at = shift(point);
            return next.isIndoors(at.x, at.z) ? at : { x: 0, z: 0 };
        });
        for (const node of spent) node.traverse(object => (object as THREE.Mesh).geometry?.dispose());
        next.marked = this.wall ? next.wallShape(this.wall) : this.editor.shapes(next);
        return true;
    }

    setPrices(priceOf: ((file: number, name: string) => string | null) | null, keepers: Readonly<Partial<Record<Keeper, string>>> | null = null): void {
        this.keeperTags = keepers;
        this.priceOf = priceOf;
        this.tagged = '';
    }

    /** Tags on what stands in the room the buyer is in. */
    private showPrices(set: PackSet): void {
        const { priceOf } = this;
        if (!priceOf) {
            set.showTags(null);
            return;
        }
        const room = set.homeRoomAt(this.leader.x, this.leader.z);
        const key = `${this.shown} ${room} ${set.group.id}`;
        if (key !== this.tagged) {
            this.tagged = key;
            this.deps.onRoom?.(room);
            const { keepers, keeperTags } = this;
            const kept = keepers.flatMap(({ who, at: { x, z } }) => {
                const price = keeperTags?.[who];
                return price && set.homeRoomAt(x, z) === room ? [{ id: who, price, always: true, box: new THREE.Box3(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, KEEPERS[who].sign, z)) }] : [];
            });
            this.tags.show([...kept, ...this.editor.arranged.flatMap(({ id, file, name, x, z, on }) => {
                if (on !== null || (room !== null && set.homeRoomAt(x, z) !== room)) return [];
                const price = priceOf(file, name);
                return price ? [{ id, price, box: set.boxOf(id) }] : [];
            })]);
        }
        set.showTags(this.tags.group);
        // The words for the Use key stand where the sign of whoever is near does.
        const near = this.rest ? null : this.speakerNear()?.spot;
        this.tags.part(this.lens, this.editor.current, near?.kind === 'keeper' ? near.who : null);
    }

    pieces(): readonly DecorPiece[] {
        return this.editor.settled();
    }

    standing(): readonly DecorPiece[] {
        return this.editor.arranged;
    }

    spotAt(clientX: number, clientY: number): RoomSpot | null {
        const { set } = this;
        if (!set || !this.aim(clientX, clientY)) return null;
        const [hit] = set.struck(this.ray);
        for (const { spot, high, at: { x, z } } of this.speakers()) {
            const body = new THREE.Box3(new THREE.Vector3(x - 0.5, 0, z - 0.5), new THREE.Vector3(x + 0.5, high, z + 0.5)).translate(set.group.position);
            const met = this.ray.ray.intersectBox(body, new THREE.Vector3());
            if (met && (!hit || met.distanceTo(this.ray.ray.origin) < hit.point.clone().add(set.group.position).distanceTo(this.ray.ray.origin) + 0.9)) return spot;
        }
        if (!hit) return null;
        const piece = hit.id && this.editor.arranged.find(({ id }) => id === hit.id);
        if (piece) return { kind: 'piece', id: piece.id, file: piece.file, name: piece.name, action: set.useOf(piece.id)?.action() ?? null };
        const { direction } = this.ray.ray;
        // The side of a window's frame looks along the wall: then the way it was looked at tells the wall.
        const faces = [hit.normal, new THREE.Vector3(-Math.sign(direction.x), 0, 0), new THREE.Vector3(0, 0, -Math.sign(direction.z))];
        if (hit.point.y > 0.05) for (const normal of Math.abs(hit.normal.y) > 0.7 ? faces.slice(1) : faces) {
            const face = set.wallFaceAt({ point: hit.point, normal });
            if (face) return { kind: 'wall', ...face };
        }
        const room = set.homeRoomAt(hit.point.x, hit.point.z);
        // A showroom is no home, and has no rooms to tell apart; its floor is a floor.
        return room === null ? (this.browsing ? { kind: 'floor', room: 0 } : null) : { kind: 'floor', room };
    }

    markWall(key: string | null): void {
        const { set } = this;
        if (!set || (key === null && this.wall === null)) return;
        this.wall = key;
        set.marked = key ? set.wallShape(key) : this.editor.shapes(set);
    }

    choosePiece(id: string | null): void {
        this.editor.choose(id);
    }

    actionOf(id: string): PackRoomAction | null {
        return this.set?.useOf(id)?.action() ?? null;
    }

    usePiece(id: string): void {
        if (this.set?.useOf(id)?.seat) this.editor.choose(null);
        const use = this.set?.useOf(id);
        if (!use) return;
        const at = use.box.getCenter(new THREE.Vector3());
        if (use.seat) {
            this.getUp();
            this.head({ x: at.x, z: at.z });
            this.errand = { use, at: { x: at.x, z: at.z } };
        } else if (!use.seat) use.act({ x: at.x, z: at.z });
    }

    /** What can be done with what is under a spot of the page. */
    private ask(at: { readonly x: number; readonly y: number }): void {
        if (this.editor.holding || !this.set) return;
        const spot = this.spotAt(at.x, at.y);
        if (this.decorating) this.editor.choose(spot?.kind === 'piece' ? spot.id : null);
        this.deps.onSpot(spot, at, true);
    }

    /** The same without a pointer: the chosen piece, else what is before the Pokémon, else the floor it stands on. */
    private askHere(): void {
        const { set, editor } = this;
        if (!set || editor.holding) return;
        const rect = this.deps.canvas.getBoundingClientRect();
        const chosen = editor.current ?? (this.decorating ? null : nearest(editor.arranged, set, this.leader));
        const piece = editor.arranged.find(({ id }) => id === chosen);
        const at = piece ? set.boxOf(piece.id).getCenter(new THREE.Vector3()) : new THREE.Vector3(this.leader.x, 0.7, this.leader.z);
        this.aim(0, 0);
        at.add(set.group.position).project(this.lens);
        const on = { x: rect.left + THREE.MathUtils.clamp((at.x + 1) / 2, 0, 1) * rect.width, y: rect.top + THREE.MathUtils.clamp((1 - at.y) / 2, 0, 1) * rect.height };
        const room = set.homeRoomAt(this.leader.x, this.leader.z);
        this.deps.onSpot(piece ? { kind: 'piece', id: piece.id, file: piece.file, name: piece.name, action: set.useOf(piece.id)?.action() ?? null } : room === null ? null : { kind: 'floor', room }, on, true);
    }

    decorate(act: PackRoomDecorAct): void {
        if (!this.set) return;
        const { editor } = this;
        if (this.browsing && !BROWSING_ACTS.has(act)) return;
        if (act !== 'next' && act !== 'save') this.getUp();
        // A button takes the piece out of the pointer's hand: it stays where the button leaves it.
        this.pointer = null;
        if (this.browsing && act !== 'next') {
            this.inspect.turn(act === 'turnLeft' ? -1 : 1);
            return;
        }
        switch (act) {
            case 'take': return editor.holding ? void editor.putDown() : editor.all.length ? editor.take(editor.all[0]) : undefined;
            case 'next': return editor.next(this.leader);
            case 'turnLeft': return editor.turn(1);
            case 'turnRight': return editor.turn(-1);
            case 'moveLeft': return editor.nudge(-1, 0);
            case 'moveRight': return editor.nudge(1, 0);
            case 'moveAway': return editor.nudge(0, 1);
            case 'moveNear': return editor.nudge(0, -1);
            case 'raise': return editor.raiseBy(1);
            case 'lower': return editor.raiseBy(-1);
            case 'putAway': return editor.putAway();
            case 'undo': return editor.undo();
            case 'startOver': return editor.startOver();
            case 'save': return editor.save();
            case 'discard': return editor.discard();
            // Put down where it is; one that does not fit there stays in hand.
            case 'done': {
                if (editor.holding && !editor.putDown()) return;
                editor.setSeveral(false);
                return editor.choose(null);
            }
        }
    }

    async addPiece(file: number, name: string): Promise<boolean | 'indoors'> {
        this.mover?.choose(null);
        this.beds?.putBack();
        const loaded = await this.loadPiece(file, name);
        if (loaded === true) this.bringBefore(file, name);
        return loaded;
    }

    /** In hand, before whoever walks. */
    private bringBefore(file: number, name: string): void {
        this.beds?.putBack();
        this.pointer = null;
        this.editor.add(file, name, { x: this.leader.x + this.face.x, z: this.leader.z + this.face.z });
    }

    async loadPiece(file: number, name: string): Promise<boolean | 'indoors'> {
        const { pack, set } = this;
        if (!pack || !set) return false;
        if (!pack.has(file, name)) {
            try {
                await this.files.bring(pack, { file, name });
            } catch {
                return false;
            }
        }
        if (this.disposed || this.pack !== pack || !pack.has(file, name)) return false;
        return !pack.parts[0].yard || pack.ways({ file, name }).mount === 'stand' || 'indoors';
    }

    carry(piece: { readonly file: number; readonly name: string } | null, clientX = 0, clientY = 0): void {
        const { editor } = this;
        if (!piece) {
            if (this.carrying && editor.holding) editor.cancel();
            this.carrying = false;
            return;
        }
        if (!this.set || !this.furnishing) return;
        if (!this.carrying || !editor.holding) {
            this.mover?.choose(null);
            this.bringBefore(piece.file, piece.name);
            this.carrying = true;
            if (this.aim(clientX, clientY)) editor.place(this.ray);
        }
        this.pointer = { x: clientX, y: clientY };
    }

    land(clientX: number, clientY: number): boolean {
        const { editor } = this;
        if (!this.carrying || !editor.holding) return false;
        if (this.aim(clientX, clientY)) editor.place(this.ray);
        this.pointer = null;
        const lies = editor.putDown();
        if (!lies) editor.cancel();
        this.carrying = false;
        return lies;
    }

    turn(direction: -1 | 1): void {
        this.orbit.turn(direction * TURN_STEP, 0);
    }

    zoom(direction: -1 | 1): void {
        this.orbit.zoom(direction * this.orbit.goal.dist * 0.2);
    }

    reset(): void {
        const { goal } = this.orbit;
        this.lookedAt = null;
        this.unpan();
        // A shop's room is seen whole and from higher up, over the walls between.
        const shop = this.follow && this.keepers.length > 0;
        const az = shop ? SHOP_VIEW.az : START.az;
        // The nearest whole turn, so a camera that went round several times does not unwind.
        goal.az = az + Math.round((goal.az - az) / (Math.PI * 2)) * Math.PI * 2;
        goal.polar = shop ? SHOP_VIEW.polar : START.polar;
        goal.dist = shop ? SHOP_VIEW.dist : this.follow ? Math.min(WALK_DIST, this.fitDistance()) : this.fitDistance();
        this.risen = null;
    }

    /** Look from where the view belongs at once: it opens there, and does not fly in. */
    private openView(): void {
        this.orbit.snap();
        const { x, z } = this.about();
        this.target.x = this.origin.x + x;
        this.target.z = this.origin.z + z;
    }

    /** Slide the view along the floor by a hand's travel, CSS px: what was under it stays under it. */
    private pan(dx: number, dy: number): void {
        const { goal } = this.orbit;
        const perPx = (2 * goal.dist * Math.tan(THREE.MathUtils.degToRad(HOME_3D.cameraFovDeg) / 2)) / Math.max(1, this.deps.canvas.getBoundingClientRect().height);
        // The floor is seen at a slant: further along it for as far up the screen.
        this.slide(-dx * perPx, (dy * perPx) / Math.max(0.35, Math.cos(goal.polar)));
    }

    /** Slide the view, meters to its right and away from the lens, no further than the room's edge. */
    private slide(right: number, away: number): void {
        const { set, panned } = this;
        if (!set) return;
        const { az } = this.orbit.goal;
        const about = this.about();
        const to = (value: number, most: number): number => THREE.MathUtils.clamp(value, -most, most);
        const x = to(about.x + right * Math.cos(az) - away * Math.sin(az), set.width / 2) - about.x;
        const z = to(about.z - right * Math.sin(az) - away * Math.cos(az), set.depth / 2) - about.z;
        // At once, and not eased after: a hand holds the floor.
        this.target.x += x;
        this.target.z += z;
        panned.x += x;
        panned.z += z;
    }

    private unpan(): void {
        this.panned.x = this.panned.z = 0;
    }

    /** The middle of the shop's room the buyer is in, a little toward them; null in no shop. */
    private inShop(): FloorPoint | null {
        const { set, leader } = this;
        const home = set?.home;
        const id = this.keepers.length ? set?.homeRoomAt(leader.x, leader.z) : null;
        const room = home && typeof id === 'number' ? roomById(home, id) : undefined;
        if (!home || !room) return null;
        return shopLook(home, room, leader);
    }

    /** What the view is brought to, the set's space. */
    private about(): FloorPoint {
        const on = this.lookedAt ?? (this.follow ? this.inShop() ?? this.leader : { x: 0, z: 0 });
        return { x: on.x + this.panned.x, z: on.z + this.panned.z };
    }

    /** The picture's place on the page, and until when a change of it leaves everything as large and where it was. */
    private edges: DOMRect | null = null;
    private steady = 0;

    /** Keep what is seen under the same spot of the page, as large, as the view is given other edges; `walk` then eases its middle back. */
    private holdStill(): void {
        const { edges, orbit } = this;
        const now = this.edges = this.deps.canvas.getBoundingClientRect();
        if (!edges?.height || !now.height || performance.now() > this.steady) return;
        orbit.goal.dist *= now.height / edges.height;
        orbit.snap();
        const { az, polar, dist } = orbit.goal;
        const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(HOME_3D.cameraFovDeg) / 2)) / now.height;
        const right = (now.left + now.width / 2 - edges.left - edges.width / 2) * perPx;
        const near = ((now.top + now.height / 2 - edges.top - edges.height / 2) * perPx) / Math.max(0.35, Math.cos(polar));
        this.target.x += right * Math.cos(az) + near * Math.sin(az);
        this.target.z += -right * Math.sin(az) + near * Math.cos(az);
    }

    resize(width: number, height: number, dpr: number): void {
        this.holdStill();
        this.size = { w: width, h: height, dpr };
        // A canvas given another size is wiped: it is drawn in the same frame, or a drag of the panel's edge flashes black.
        this.resized = this.scene !== null;
        this.lens.aspect = width / Math.max(1, height);
        this.lens.updateProjectionMatrix();
        const share = tagShare(height / dpr, Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-magnification')) || 1);
        this.tags.size(share);
        this.guests.size(share);
        if (performance.now() < this.steady) this.scene?.drawNow();
    }

    dispose(): void {
        if (this.disposed) return;
        if (this.set) this.editor.close();
        this.disposed = true;
        this.unbind();
        this.scene?.dress(null);
        this.scene?.dispose();
        this.scene = null;
        this.residents.place([]);
        this.set?.dispose();
        this.set = null;
        this.spent.forEach(({ set }) => set.dispose());
        this.spent = [];
        this.pack?.roots().forEach(freeTree);
        this.pack = null;
        this.gizmo.dispose();
        this.inspect.dispose();
        this.tags.dispose();
        this.sharing = null;
        this.guests.dispose();
        void this.kit?.then(kit => kit.dispose(), () => undefined);
        this.mover = null;
        this.beds?.dispose();
        this.beds = null;
        this.around?.dispose();
        this.around = null;
        this.files.dispose();
    }

    /** Give a set its place in the game's room, which is as large as the set. */
    private settle(next: PackSet, id: string, home: HomePlan | null): void {
        this.home = home;
        this.layout = {
            id: `preview-${id}`,
            w: Math.ceil(next.width / HOME_3D.cellWorld),
            h: Math.ceil(next.depth / HOME_3D.cellWorld) + 1,
            placed: [],
        };
        const { centre } = home3dShell(this.layout);
        this.origin = centre;
        next.stand(centre.x, centre.z);
    }

    private homeKit(): Promise<HomeKit> {
        return this.kit ??= (async () => {
            const request = this.deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
            const [list, root] = await Promise.all([request(`${HOME_KIT_URL}shell.json`).then(response => response.json() as Promise<unknown>), this.files.packed(`${PACK_PIECE_URL}shell.glb`)]);
            return new HomeKit(root, new Map(readLooks(list).windows.map(window => [window.id, window])));
        })().catch((error: unknown) => {
            this.kit = null;
            throw error;
        });
    }

    /** The room again, from its pieces as they are now. Doors, lamps and the camera stay as they were. */
    private rebuild(pieces: readonly DecorPiece[]): void {
        const { pack, set } = this;
        if (!pack || !set) return;
        if (this.browsing && !this.taking && this.sharing) this.tellTurned(pieces);
        this.built = pieces;
        const next = new PackSet(pack.build(pieces), set, this.deps.plainLight);
        next.keep(set);
        next.surround(this.around);
        next.stand(this.origin.x, this.origin.z);
        this.put(next, set, point => point);
    }

    /** Tell of every piece turned since the room was built; what stands on one goes with it untold. */
    private tellTurned(pieces: readonly DecorPiece[]): void {
        const before = new Map(this.built.map(piece => [piece.id, piece.turn]));
        const turned = new Set(pieces.filter(({ id, turn }) => before.has(id) && before.get(id) !== turn).map(({ id }) => id));
        for (const { id, turn, on } of pieces) if (turned.has(id) && !(on !== null && turned.has(on))) this.sharing?.turned(id, wholeTurn(turn));
    }

    /** Show a set in place of the one before it, everyone in it where `where` has them, or the nearest open floor. */
    private put(next: PackSet, before: PackSet, where: (point: FloorPoint) => FloorPoint): void {
        next.setHour(this.light);
        this.stop();
        this.rest = null;
        this.footing.clear();
        this.pointed = null;
        this.set = next;
        this.hear(next);
        this.scene?.dress(next);
        this.spent.push({ set: before, frames: 3 });
        const clear = (point: FloorPoint): FloorPoint => (next.floor.isOpen(point.x, point.z) ? point : next.floor.nearest(point.x, point.z) ?? point);
        this.leader = clear(where(this.leader));
        this.residents.move(this.livedIn(next), point => clear(where(point)));
    }

    /** Far enough back that the set's floor fits the lens, whichever way it is turned. */
    private fitDistance(): number {
        const set = this.set;
        if (!set) return 13;
        const half = THREE.MathUtils.degToRad(HOME_3D.cameraFovDeg) / 2;
        const across = Math.atan(Math.tan(half) * this.lens.aspect);
        const radius = Math.hypot(set.width, set.depth) / 2;
        // Seen at a slant the floor is as wide as ever and only half as tall; a small room is as tall as it is wide.
        return Math.max(radius / Math.sin(across), Math.max(radius * 0.88, radius * 0.35 + 3.15) / Math.sin(half)) * 0.96;
    }

    private ensureScene(): Home3dScene {
        if (this.scene) return this.scene;
        const { deps } = this;
        const scene = new Home3dScene(deps.canvas, this.layout, {
            resolveAssetUrl: deps.resolveUrl,
            camera: {
                step: dt => {
                    deps.onFrame?.();
                    this.live(Math.min(dt, 0.1));
                    this.walk(Math.min(dt, 0.1));
                    this.set?.step(dt, this.deps.reducedMotion);
                    if (this.decorating) this.editor.step(dt);
                    this.fitCanvas();
                    this.turnTaken();
                    if (this.set) this.guests.step(dt, this.set, this.deps.reducedMotion);
                    for (const old of this.spent) if (--old.frames <= 0) old.set.dispose();
                    this.spent = this.spent.filter(({ frames }) => frames > 0);
                    const pad = this.deps.pad?.() ?? null;
                    this.readPad(pad, Math.min(dt, 0.1));
                    this.look(dt);
                    return this.orbit.step(dt, pad);
                },
                targetX: () => this.target.x,
                targetZ: () => this.target.z,
            },
            frame: () => this.frame(),
            art: FLAT_ART,
            outdoorLight: () => this.light,
            graphics: deps.graphics,
            limits: deps.limits,
            reducedMotion: deps.reducedMotion,
            onFrameError: deps.onFrameError,
            onContextLost: deps.onContextLost,
            // Four samples a pixel are half of a software rasteriser's frame.
            smoothEdges: !deps.plainLight,
            loadOutline: () => import('../../../../shared/lib/three/object-outline-rings'),
            loadPost: () => import('../../../../shared/lib/three/stage-post'),
        });
        this.scene = scene;
        if (this.size) scene.resize(this.size.w, this.size.h, this.size.dpr);
        return scene;
    }

    private resized = false;
    private fitCanvas(): void {
        if (!this.resized || !this.size) return;
        this.resized = false;
        this.scene?.resize(this.size.w, this.size.h, this.size.dpr);
    }

    /** The keys the walk and the turn take; `-`, `+` go on to the camera, and the rest stay the dialog's. */
    private onKey(event: KeyboardEvent): 'done' | 'camera' {
        if (event.target !== this.deps.keys || event.isComposing || event.metaKey || event.altKey) return 'done';
        if (event.ctrlKey && !(this.decorating && event.key.toLowerCase() === 'z')) return 'done';
        if (this.carrier && this.moveKey(event)) {
            event.preventDefault();
            event.stopPropagation();
            return 'done';
        }
        if (this.decorating && this.decorKey(event)) {
            event.preventDefault();
            event.stopPropagation();
            return 'done';
        }
        if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
            this.askHere();
            event.preventDefault();
            event.stopPropagation();
            return 'done';
        }
        const meaning = keyMeaning(event);
        if (meaning) {
            this.held.add(meaning);
            this.stop();
            // Walking gets up, off a chair as out of a bed; the camera's keys only look round.
            if (meaning !== 'turnLeft' && meaning !== 'turnRight' && !event.repeat) this.getUp();
        } else if (event.key.toLowerCase() === 'r') {
            this.reset();
        } else {
            return /^[-_+=]$/.test(event.key) ? 'camera' : 'done';
        }
        event.preventDefault();
        event.stopPropagation();
        return 'done';
    }

    /** Put back what is in hand of the yard. */
    private putDown(): void {
        if (this.beds?.chosen != null) this.beds.putBack();
        else this.takeUp(null);
    }

    /** With the house, the shop or a bed in hand the arrows move it; Use sets it down (`use`). */
    private moveKey(event: KeyboardEvent): boolean {
        const meaning = keyMeaning(event);
        if (event.key === 'Escape') this.putDown();
        else if (meaning && meaning in NUDGES) this.nudge(meaning as NudgeWay);
        else return false;
        return true;
    }

    /** The keys decorating takes over the walk; the arrows only while a piece is chosen. */
    private decorKey(event: KeyboardEvent): boolean {
        const key = event.key.toLowerCase();
        if (event.ctrlKey) {
            this.decorate('undo');
            return true;
        }
        if (key === 'escape' && (this.editor.all.length || this.editor.choosing)) {
            if (this.editor.holding) this.editor.cancel();
            else if (this.editor.choosing) this.editor.setSeveral(false);
            else this.editor.choose(null);
            return true;
        }
        // Shift turns a comma and a period into other signs, by the keyboard's own layout.
        const act = DECOR_KEYS[key] ?? (event.shiftKey ? SHIFTED_KEYS[event.code] : undefined);
        if (this.browsing && !(act && BROWSING_ACTS.has(act))) return false;
        if (!act) return false;
        // Choosing several, the arrows go from piece to piece; let go of that, and they move them all.
        const step = this.editor.choosing && !this.browsing ? STEPS[act] : undefined;
        if (step) {
            this.editor.next(this.leader, step);
            return true;
        }
        if (!this.editor.all.length && act !== 'next') return false;
        if (act === 'putAway' && this.editor.grouped) {
            this.deps.onPutAway?.();
            return true;
        }
        this.editor.fine = event.shiftKey;
        this.decorate(act);
        this.editor.fine = false;
        return true;
    }

    private walk(dt: number): void {
        const { held } = this;
        const across = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) || this.stick.x;
        const along = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0) || -this.stick.y;
        const steers = across !== 0 || along !== 0;
        if (this.rest?.settled && steers) this.getUp();
        else if (this.rest && !steers) this.rest.settled = true;
        this.orbit.turn(((held.has('turnRight') ? 1 : 0) - (held.has('turnLeft') ? 1 : 0)) * 1.8 * dt, 0);
        const floor = this.set?.floor;
        const { x: fromX, z: fromZ } = this.leader;
        this.runs = !!this.deps.running?.(this.deps.pad?.() ?? null) || (this.runs && this.way.length > 0) || this.wayLength() > RUN.far;
        const pace = WALK_SPEED * (this.runs ? RUN.times : 1);
        if (floor) {
            if (steers && !this.rest) {
                const { az } = this.orbit.goal;
                const x = across * Math.cos(az) - along * Math.sin(az);
                const z = -across * Math.sin(az) - along * Math.cos(az);
                const step = (pace * dt) / Math.max(1, Math.hypot(across, along));
                this.leader = floor.slide(this.leader, x * step, z * step);
            } else if (!steers) {
                this.leader = this.followWay(pace * dt);
                if (this.errand && !this.way.length) this.arrive(this.errand);
            }
        }
        const dx = this.leader.x - fromX;
        const dz = this.leader.z - fromZ;
        // Getting onto a seat is no step: it keeps the way the seat faces.
        this.moving = !this.rest && Math.hypot(dx, dz) > 1e-4;
        if (this.moving) this.turnTo(dx, dz);
        // Walking up close brings the view back to whoever walks.
        if (this.moving && this.follow) this.unpan();
        this.standOnFloor(dt);
        const about = this.about();
        const to = { x: this.origin.x + about.x, z: this.origin.z + about.z };
        const ease = this.deps.reducedMotion ? 1 : 1 - Math.exp(-6 * dt);
        this.target.x += (to.x - this.target.x) * ease;
        this.target.z += (to.z - this.target.z) * ease;
    }

    /** The walk's and the camera's sticks. Decorating, the left one slides the chosen piece, or else the view. */
    private readPad(pad: Gamepad | null, dt: number): void {
        const left = padStick(pad, 'left', STICK.dead);
        const tilted = left.x !== 0 || left.y !== 0;
        const { carrier } = this;
        const walks = !carrier && (!this.decorating || this.browsing || (!this.editor.choosing && !this.editor.all.length));
        this.stick = walks ? left : { x: 0, y: 0 };
        if (tilted && !walks) {
            const { editor } = this;
            const { az } = this.orbit.goal;
            if (carrier) {
                const by = STICK.house * dt;
                carrier.push((left.x * Math.cos(az) + left.y * Math.sin(az)) * by, (-left.x * Math.sin(az) + left.y * Math.cos(az)) * by);
            } else if (editor.choosing && !editor.holding) {
                // One piece for a tilt, and on and on while it is held.
                this.pointer = null;
                if (this.tilted <= 0) {
                    editor.next(this.leader, (Math.abs(left.x) > Math.abs(left.y) ? left.x : -left.y) > 0 ? 1 : -1);
                    this.tilted = STICK.next;
                }
                this.tilted -= dt;
            } else if (editor.all.length) {
                const by = STICK.piece * dt;
                this.pointer = null;
                editor.push((left.x * Math.cos(az) + left.y * Math.sin(az)) * by, 0, (-left.x * Math.sin(az) + left.y * Math.cos(az)) * by);
            }
        } else if (tilted) {
            this.way = [];
            this.errand = null;
        }
        if (!tilted) this.tilted = 0;
        const r3 = padButtonPressed(pad, R3);
        if (r3 && !this.r3Was) this.reset();
        this.r3Was = r3;
        const using = !!pad && !!this.deps.using?.(pad);
        if (using && !this.usingWas && this.near) this.use();
        this.usingWas = using;
    }

    /** Whether those here go about their day: at home not while it is decorated, and in the shop always. */
    private get lived(): boolean {
        if (this.keepers.length) return true;
        return !!this.housemates && !!this.home && !this.decorating && !this.filling;
    }

    /** The room as they know it. */
    private livedIn(set: PackSet): LivedRoom {
        const { home } = this;
        const hall = home && this.keepers.length ? roomById(home, SHOP_HALL) : null;
        return home && hall ? shopToWalk(set, floorOf(home, hall)) : set;
    }

    /** Whoever is of the shop, where they are now. */
    private keepersNow(): readonly { readonly who: Keeper; readonly at: FloorPoint }[] {
        return this.keepers.map((keeper, i) => ({ ...keeper, at: this.residents.bodies[i] ?? keeper.at }));
    }

    /** Whoever here can be talked to, where they are now: who is of the shop, or who lives in a home that is visited. */
    private speakers(): readonly Speaker[] {
        if (this.keepers.length) return this.keepersNow().map(({ who, at }) => ({ spot: { kind: 'keeper', who }, at, ...KEEPERS[who] }));
        return this.talks && this.lived ? this.residents.bodies.map((at, index) => ({ spot: { kind: 'resident', index }, at, ...RESIDENT })) : [];
    }

    talkWith(on: boolean, resident?: number): void {
        const i = resident ?? this.keepers.findIndex(({ who }) => who === 'helper');
        const helper = this.residents.bodies[i];
        if (!helper) return;
        if (!on) {
            this.residents.letGo(i);
            return;
        }
        this.residents.heed(i, this.leader);
        if (this.rest) return;
        this.stop();
        this.turnTo(helper.x - this.leader.x, helper.z - this.leader.z);
    }

    /** Whoever lives here has come into a room that has all its furniture. */
    private moveIn(): void {
        if (!this.set || !this.lived) return;
        this.residents.place(this.residents.bodies, this.livedIn(this.set));
        this.residents.settleIn(this.bodiesHere());
    }

    private live(dt: number): void {
        if (this.lived) this.residents.step(dt, this.bodiesHere());
    }

    /** The player and whoever visits, and the piece each uses or walks to. */
    private bodiesHere(): OtherBody[] {
        const { set, leader } = this;
        const on = this.rest?.on ?? this.errand?.use;
        return [{ ...leader, seat: (this.rest && on && set?.pieceOf(on)) || null }, ...(on && !this.rest ? [{ ...leader, seat: set?.pieceOf(on) ?? null }] : []), ...this.guests.bodiesNow()];
    }

    /** Stand everyone on the carpet or the step under them, not in it. */
    private standOnFloor(dt: number): void {
        const { set } = this;
        if (!set) return;
        const bodies: [string, FloorPoint][] = [...(this.rest ? [] : [['leader', this.leader] as [string, FloorPoint]]), ...this.residents.bodies.flatMap((at, i): [string, FloorPoint][] => (at.seat ? [] : [[this.residentId(i), at]]))];
        for (const [id, at] of bodies) {
            let foot = this.footing.get(id);
            if (!foot || Math.hypot(at.x - foot.x, at.z - foot.z) > (id === 'leader' ? 0.03 : 0.1)) {
                const high = set.underfoot(at.x, at.z);
                foot = { x: at.x, z: at.z, high, now: foot?.now ?? high };
                this.footing.set(id, foot);
            }
            foot.now += (foot.high - foot.now) * (1 - Math.exp(-18 * dt));
            set.raised.set(id, foot.now);
        }
    }

    private residentId(i: number): string {
        return `roster:${this.company()[i].species}-${i}`;
    }

    /** Who else is here. */
    private company(): readonly RoomBody[] {
        return this.keepers.length ? this.keepers.map(({ who }) => KEEPERS[who].body) : this.housemates ?? PACK_ROOM_SPECIES.filter(species => species !== this.body.species).map(species => ({ species, variant: {} }));
    }

    private wayLength(): number {
        let [at, all] = [this.leader, 0];
        for (const next of this.way) {
            all += Math.hypot(next.x - at.x, next.z - at.z);
            at = next;
        }
        return all;
    }

    private followWay(distance: number): FloorPoint {
        let at = this.leader;
        let left = distance;
        while (left > 0 && this.way.length) {
            const next = this.way[0];
            const gap = Math.hypot(next.x - at.x, next.z - at.z);
            if (gap > left) return { x: at.x + ((next.x - at.x) * left) / gap, z: at.z + ((next.z - at.z) * left) / gap };
            at = next;
            left -= gap;
            this.way.shift();
        }
        return at;
    }

    use(): void {
        const { editor, set } = this;
        if (!set || this.filling) return;
        if (this.carrier) {
            this.setDown();
            return;
        }
        if (this.furnishing && editor.choosing && !editor.holding) {
            if (editor.pointedAt) editor.toggle(editor.pointedAt);
            else editor.next(this.leader);
            return;
        }
        // A piece chosen comes first; then what the Pokémon stands at.
        if (this.furnishing && editor.all.length) {
            if (editor.holding) editor.putDown();
            else editor.take(editor.all[0]);
            return;
        }
        if (this.rest) {
            this.getUp();
            return;
        }
        const met = this.speakerNear();
        if (met) {
            this.talk(met);
            return;
        }
        // Decorating, nothing is used: the furniture is only moved.
        const use = this.furnishing ? null : set.inReach(this.leader, this.face, AT_HAND);
        if (use) this.arrive({ use, at: this.leader });
        else if (this.decorating) editor.next(this.leader);
    }

    /**
     * Who is near enough to talk to, with no wall between; of two, the nearer
     * for their reach. Bonsly and a resident come by anywhere: beside a thing
     * that can be used, only whoever looks at them talks to them.
     */
    private speakerNear(): Speaker | null {
        const { leader: { x, z }, face, set } = this;
        const room = set?.homeRoomAt(x, z);
        const looked = ({ spot, at }: Speaker): boolean => (spot.kind === 'keeper' && spot.who === 'keeper')
            || (at.x - x) * face.x + (at.z - z) * face.z > Math.hypot(at.x - x, at.z - z) * 0.7 || !set?.inReach(this.leader, face, AT_HAND);
        const near = this.speakers().filter(looked).filter(({ at }) => set?.homeRoomAt(at.x, at.z) === room).map(who => ({ who, far: Math.hypot(who.at.x - x, who.at.z - z) / who.reach })).filter(({ far }) => far < 1);
        return near.sort((a, b) => a.far - b.far)[0]?.who ?? null;
    }

    /** As a press on them, from the keys. */
    private talk({ spot, at: { x, z } }: Speaker): void {
        const { set } = this;
        if (!set || !this.aim(0, 0)) return;
        const rect = this.deps.canvas.getBoundingClientRect();
        const at = new THREE.Vector3(x, 1.2, z).add(set.group.position).project(this.lens);
        this.deps.onSpot(spot, { x: rect.left + ((at.x + 1) / 2) * rect.width, y: rect.top + ((1 - at.y) / 2) * rect.height }, false);
    }

    /** How long until a stick held over goes on to the next piece, seconds. */
    private tilted = 0;
    /** Drawing a box round pieces, or about to press one of several: by whom, and from where. */
    private boxing: { readonly id: number; readonly x: number; readonly y: number; readonly touch: boolean; moved: boolean } | null = null;

    /**
     * Choosing several: with Ctrl (or Cmd) held, or with the button for it on,
     * a press adds a piece or takes it out, and a drag draws a box. With the
     * button, a drag that starts on what is chosen moves it. A second finger
     * gives the first back to the camera. True when no piece is to be dragged
     * by it.
     */
    private boxes(event: PointerEvent): boolean {
        const { boxing, editor } = this;
        const { type, clientX: x, clientY: y } = event;
        if (type === 'pointerdown') {
            if (boxing) {
                if (event.pointerId === boxing.id) return false;
                this.dropBox();
                this.orbit.pointerDown(boxing.id, boxing.x, boxing.y);
                // This one is not stopped: the camera hears it too.
                this.second = event.pointerId;
                return true;
            }
            const { drag } = this;
            if (editor.choosing && drag && !drag.moved && event.pointerType !== 'mouse') {
                this.drag = null;
                this.second = event.pointerId;
                this.orbit.pointerDown(drag.id, drag.x, drag.y);
                return true;
            }
            const held = event.pointerType === 'mouse' && (event.ctrlKey || event.metaKey);
            if (!this.decorating || this.browsing || this.drag || this.orbit.dragging || !this.set || editor.holding || event.button !== 0 || event.shiftKey) return false;
            if (!held && (!editor.choosing || !this.aim(x, y) || editor.isOnChosen(this.ray))) return false;
            event.stopImmediatePropagation();
            this.press = null;
            this.boxing = { id: event.pointerId, x, y, touch: event.pointerType !== 'mouse', moved: false };
            this.deps.canvas.setPointerCapture?.(event.pointerId);
            return true;
        }
        if (boxing?.id !== event.pointerId) return false;
        event.stopImmediatePropagation();
        if (type === 'pointermove') {
            boxing.moved ||= Math.hypot(x - boxing.x, y - boxing.y) >= CLICK;
            if (boxing.moved) this.deps.onBox?.(this.boxOnView(boxing, { x, y }));
            return true;
        }
        this.dropBox();
        if (type === 'pointercancel') return true;
        this.letGoOfYard();
        if (boxing.moved) editor.addAll(inBox(this.middlesOnScreen(), boxing, { x, y }));
        else if (this.aim(x, y)) editor.toggle(editor.at(this.ray));
        return true;
    }

    /** The finger that gave the first back to the camera: no press of its own. */
    private second: number | null = null;

    private dropBox(): void {
        this.boxing = null;
        this.deps.onBox?.(null);
    }

    /** What else of the room or the yard was chosen is not, once pieces are. */
    private letGoOfYard(): void {
        this.mover?.choose(null);
        this.beds?.putBack();
        this.deps.onSpot(null, { x: 0, y: 0 }, false);
    }

    /** A box between two points of the page, as shares of the view. */
    private boxOnView(a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): ViewBox {
        const { left, top, width, height } = this.deps.canvas.getBoundingClientRect();
        const share = (value: number, from: number, size: number): number => THREE.MathUtils.clamp((value - from) / Math.max(1, size), 0, 1);
        const [x, y] = [share(Math.min(a.x, b.x), left, width), share(Math.min(a.y, b.y), top, height)];
        return { x, y, w: share(Math.max(a.x, b.x), left, width) - x, h: share(Math.max(a.y, b.y), top, height) - y };
    }

    /** Where on the page the middle of every piece is that is before the lens. */
    private *middlesOnScreen(): Generator<{ readonly id: string; readonly x: number; readonly y: number }> {
        const { set } = this;
        if (!set || !this.aim(0, 0)) return;
        const { left, top, width, height } = this.deps.canvas.getBoundingClientRect();
        for (const { id } of this.editor.arranged) {
            const at = set.boxOf(id).getCenter(new THREE.Vector3()).add(set.group.position).project(this.lens);
            if (at.z < 1) yield { id, x: left + ((at.x + 1) / 2) * width, y: top + ((1 - at.y) / 2) * height };
        }
    }

    putBack(): void {
        this.editor.cancel();
    }

    setSeveral(on: boolean): void {
        if (!this.set || this.browsing || (on && !this.decorating)) return;
        if (on) this.letGoOfYard();
        this.pointer = null;
        this.editor.setSeveral(on);
    }

    /** Does a pointer going down take hold of the chosen piece, or of a handle on it? */
    private takesDrag(event: PointerEvent): { readonly grip: HandleGrip | null; readonly carries?: THREE.Vector3 } | null {
        if (!this.decorating || this.drag || !this.set) return null;
        if (event.pointerType === 'mouse' && (event.button !== 0 || event.shiftKey)) return null;
        if (!this.aim(event.clientX, event.clientY)) return null;
        if (this.browsing) return this.inspect.isHit(this.ray.ray) ? { grip: null } : null;
        const { carrier } = this;
        if (carrier) {
            const met = carrier.hit(this.ray);
            const at = met && ('which' in met ? met.which : met.id) === carrier.chosen ? this.ray.ray.intersectPlane(GROUND, new THREE.Vector3()) : null;
            return at && { grip: null, carries: at };
        }
        const handle = this.editor.holding ? null : this.handleAt(event, event.pointerType === 'mouse' ? REACH.mouse : REACH.touch);
        if (handle) {
            const at = this.middle();
            return at && { grip: { handle, at, from: handleSpot(handle, at, this.ray.ray) } };
        }
        return this.editor.isOnChosen(this.ray) ? { grip: null } : null;
    }

    private handleAt({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }, reach: number): GizmoHandle | null {
        const rect = this.deps.canvas.getBoundingClientRect();
        const spot = new THREE.Vector3();
        const onScreen = (at: THREE.Vector3): GizmoPoint => {
            spot.copy(at).project(this.lens);
            return { x: rect.left + ((spot.x + 1) / 2) * rect.width, y: rect.top + ((1 - spot.y) / 2) * rect.height };
        };
        return this.gizmo.hit({ x: clientX, y: clientY }, reach, onScreen);
    }

    /** The chosen piece's middle, world space. */
    private middle(): THREE.Vector3 | null {
        // A group has no handles: it is dragged by any of its pieces.
        const box = this.editor.grouped || this.editor.choosing ? null : this.editor.chosenBox();
        return box && !box.isEmpty() ? box.getCenter(new THREE.Vector3()).add(this.set!.group.position) : null;
    }

    private dragTo({ clientX, clientY, shiftKey }: PointerEvent): void {
        const { drag, editor } = this;
        if (!drag) return;
        if (!drag.moved) {
            if (Math.hypot(clientX - drag.x, clientY - drag.y) < CLICK || !this.aim(drag.x, drag.y)) return;
            drag.moved = true;
            if (!drag.spins) this.getUp();
            if (drag.grip) editor.hold();
            else if (!drag.spins && !drag.carries) editor.grab(this.ray);
        }
        if (drag.spins) {
            this.inspect.drag(clientX - drag.last.x, clientY - drag.last.y);
            drag.last = { x: clientX, y: clientY };
            return;
        }
        if (drag.carries) {
            const to = this.aim(clientX, clientY) ? this.ray.ray.intersectPlane(GROUND, new THREE.Vector3()) : null;
            if (!to) return;
            this.carrier?.push(to.x - drag.carries.x, to.z - drag.carries.z);
            drag.carries = to;
            return;
        }
        if (!drag.grip) {
            this.pointer = { x: clientX, y: clientY };
            return;
        }
        const { handle, at, from } = drag.grip;
        if (!this.aim(clientX, clientY)) return;
        const to = handleSpot(handle, at, this.ray.ray);
        editor.fine = shiftKey;
        if (from && to) editor.slide(handleDrag(handle, from, to));
        else if (to) drag.grip.from = to;
        editor.fine = false;
    }

    private endDrag({ type, clientX, clientY }: PointerEvent): void {
        const { drag, editor } = this;
        this.drag = null;
        this.pointer = null;
        if (!drag) return;
        if (drag.spins) {
            this.inspect.hold(false);
            return;
        }
        if (drag.carries) return;
        if (!drag.moved) {
            if (type !== 'pointerup') return;
            if (drag.grip) this.tapHandle(drag.grip.handle);
            else if (editor.choosing && this.aim(clientX, clientY)) editor.toggle(editor.at(this.ray));
            return;
        }
        if (type === 'pointercancel') {
            editor.cancel();
            return;
        }
        if (!drag.grip && this.aim(clientX, clientY)) editor.place(this.ray);
        editor.drop();
    }

    /** A handle clicked and not dragged: one step the way it points. */
    private tapHandle(handle: GizmoHandle): void {
        const { editor, gizmo } = this;
        if (handle === 'turn') editor.turn(1);
        else if (isAxis(handle)) {
            const by = new THREE.Vector3();
            by[handle] = gizmo.signOf(handle) * editor.stride;
            editor.push(by.x, by.y, by.z);
        }
    }

    /** Stand the handles on the chosen piece, or put them away. */
    private showHandles(set: PackSet, dt: number): void {
        const { editor, gizmo, drag } = this;
        if (this.browsing) {
            this.hangUp(set, dt);
            return;
        }
        const at = this.decorating && (!editor.holding || drag?.grip) ? this.middle() : null;
        if (!at || !this.aim(0, 0)) {
            set.showTools(null);
            return;
        }
        const { width, height } = this.deps.canvas.getBoundingClientRect();
        gizmo.place(at.sub(set.group.position), set.group.position, 'free', this.lens, gizmoSize(width, height), height, drag?.grip?.handle ?? this.lit);
        set.showTools(gizmo.group);
    }

    /** The chosen piece of the shop, turning before the lens. */
    private hangUp(set: PackSet, dt: number): void {
        const { inspect, editor, pack } = this;
        const id = editor.current;
        if (inspect.shown !== id) {
            const piece = id === null ? undefined : editor.arranged.find(each => each.id === id);
            const copy = piece ? pack?.single(piece.file, piece.name) ?? null : null;
            if (copy) overRoom(copy);
            inspect.show(id, copy);
        }
        if (id === null || !this.aim(0, 0)) {
            set.showTools(null);
            return;
        }
        inspect.step(dt, this.lens, set.group.position, this.deps.reducedMotion);
        set.showTools(inspect.group);
    }

    /** A click on something to use walks there and uses it; anywhere else walks to the floor there. */
    private pressOn(event: PointerEvent): void {
        const { set } = this;
        if (!set || !this.aim(event.clientX, event.clientY)) return;
        if (this.decorating) {
            this.pointer = null;
            if (this.mover?.chosen) return;
            const held = this.editor.holding;
            const spot = this.spotAt(event.clientX, event.clientY);
            const bed = !held && spot?.kind !== 'piece' && this.aim(event.clientX, event.clientY) ? this.beds?.hit(this.ray) : null;
            // The one in hand pressed again stays in hand; anywhere else it is put down first.
            if (bed || this.beds?.chosen != null) {
                if (bed?.id !== this.beds?.chosen) this.deps.onBed?.(bed?.id ?? null);
                return;
            }
            const movable = !held && spot?.kind !== 'piece' && this.aim(event.clientX, event.clientY) ? this.mover?.hit(this.ray) : null;
            if (movable) {
                this.deps.onMovable?.(movable.which);
                return;
            }
            // Past the walls: what is taken up goes back first, and only then is that a way out.
            if (this.browsing && !spot && this.editor.current) {
                this.editor.choose(null);
                return;
            }
            if (spot?.kind === 'keeper') this.editor.choose(null);
            else if (this.aim(event.clientX, event.clientY)) this.editor.press(this.ray);
            if (!held) this.deps.onSpot(spot, { x: event.clientX, y: event.clientY }, false);
            // The floor is walked on, by whoever decorates too; past the walls of the shop there is none.
            if ((this.browsing && !spot) || held || spot?.kind === 'piece' || spot?.kind === 'keeper' || (spot?.kind === 'wall' && !this.browsing) || !this.aim(event.clientX, event.clientY)) return;
            this.stop();
            this.getUp();
            this.headToFloor();
            return;
        }
        const on = this.filling ? null : set.pointedAt(this.ray);
        this.stop();
        if (on && on.use === this.rest?.on) {
            // Its own seat: up, and not onto it again. The second click of a double one is still the press that sat down.
            if (performance.now() - this.rest.since > SAT_DOWN) this.getUp();
            return;
        }
        this.getUp();
        const spot = this.spotAt(event.clientX, event.clientY);
        this.deps.onSpot(spot, { x: event.clientX, y: event.clientY }, false);
        if (spot?.kind === 'resident') return;
        if (on) {
            this.head(on.at);
            this.errand = on;
            return;
        }
        this.headToFloor();
    }

    /** Walk to the floor the ray is on. */
    private headToFloor(): void {
        const hit = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        if (hit) this.head({ x: hit.x - this.origin.x, z: hit.z - this.origin.z });
    }

    /** Set off for a place. Where the furniture leaves no way there, be there at once. */
    private head(to: FloorPoint): void {
        const { way, cut } = this.set?.floor.path(this.leader, to) ?? { way: [], cut: false };
        if (cut) [this.leader] = way;
        this.way = cut ? [] : way;
    }

    /** Point the ray through a spot of the page, as the scene's lens stands now. */
    private aim(clientX: number, clientY: number): boolean {
        if (!this.scene) return false;
        const rect = this.deps.canvas.getBoundingClientRect();
        const { x, y, z } = this.scene.cameraState();
        this.lens.position.set(x, y, z);
        this.lens.lookAt(this.target.x, HOME_3D.pivotRise, this.target.z);
        this.lens.updateMatrixWorld();
        this.ray.setFromCamera(
            new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2),
            this.lens,
        );
        return true;
    }

    /** Ring and name what the pointer is on, else what the Pokémon stands at. */
    private look(dt: number): void {
        const { set } = this;
        if (!set) return;
        const seat = set.raised.get('leader') ?? 0;
        this.aim(0, 0);
        // The shop's walls stay whole, or what stands before them is hard to see (owner 2026-12-26): the view goes up instead.
        const shop = this.keepers.length > 0;
        if (shop && this.follow) this.riseOverWalls(set, dt);
        set.keepInSight(this.follow && !shop && (!this.decorating || this.browsing || !this.editor.all.length) ? { ...this.leader, y: seat } : null, this.lens.position, dt, this.deps.reducedMotion);
        if (this.decorating) this.lookToDecorate(set);
        this.showHandles(set, dt);
        this.showPrices(set);
        this.tellAnchor(set);
        this.tellRest(set);
        if (this.filling) return;
        this.tellPrompt(set);
        if (this.decorating) {
            this.tellHint(this.pointHint);
            this.tellNear(this.furnishing ? null : this.nearHint(set));
            return;
        }
        if (this.orbit.dragging) this.pointer = null;
        else if (this.pointer && this.aim(this.pointer.x, this.pointer.y)) {
            this.pointed = set.pointedAt(this.ray)?.use ?? null;
            this.pointer = null;
            this.deps.canvas.style.cursor = this.pointed ? 'pointer' : '';
        }
        this.tellNear(this.nearHint(set));
        const near = this.rest || this.moving ? null : set.inReach(this.leader, this.face, AT_HAND);
        const use = this.pointed ?? near;
        // Whoever sits or lies does so in peace (owner 2026-12-30): only another thing that is pointed at is ringed and named.
        const other = use === this.rest?.on ? null : use;
        set.ringed = other?.ringed() ?? null;
        this.tellHint(other?.action() ?? null);
    }

    /** Look down from higher up while a wall of the shop is before whoever walks, and as before once none is. */
    private riseOverWalls(set: PackSet, dt: number): void {
        const { goal } = this.orbit;
        if (this.orbit.dragging) return;
        // Tipped by hand since: that is how it is wanted now.
        if (this.risen && Math.abs(this.risen.to - goal.polar) > 1e-3) this.risen = null;
        const from = this.risen?.from ?? goal.polar;
        const { x, z } = this.about();
        const head = new THREE.Vector3(this.leader.x, RISE.high, this.leader.z);
        const lensAt = (polar: number): THREE.Vector3 => eyeOf({ x: x + this.origin.x, z: z + this.origin.z }, { az: goal.az, polar }, goal.dist);
        let want = from;
        while (want > RISE.least && set.walled(head, lensAt(want))) want = Math.max(RISE.least, want - RISE.step);
        if (want === from && !this.risen) return;
        const most = this.deps.reducedMotion ? Number.POSITIVE_INFINITY : RISE.speed * dt;
        const to = goal.polar + THREE.MathUtils.clamp(want - goal.polar, -most, most);
        goal.polar = to;
        this.risen = want === from && Math.abs(to - from) < 1e-4 ? null : { from, to };
    }

    /** What the keys would do here. */
    private nearHint(set: PackSet): PackRoomAction | null {
        if (this.rest) return this.rest.lying ? 'rise' : 'seated';
        if (this.moving) return null;
        return this.speakerNear() ? 'talk' : set.inReach(this.leader, this.face, AT_HAND)?.action() ?? null;
    }

    private lookToDecorate(set: PackSet): void {
        const { editor, pointer } = this;
        this.pointer = null;
        if (pointer && !this.orbit.dragging && this.aim(pointer.x, pointer.y)) {
            this.lit = editor.holding || this.browsing ? null : this.handleAt({ clientX: pointer.x, clientY: pointer.y }, REACH.mouse);
            if (editor.holding) editor.place(this.ray);
            else if (this.lit) {
                set.ringed = null;
                this.deps.canvas.style.cursor = 'grab';
                this.pointHint = this.lit === 'turn' ? 'spin' : 'slide';
            } else {
                const id = editor.at(this.ray);
                const drags = this.browsing ? this.inspect.isHit(this.ray.ray) : editor.isOnChosen(this.ray);
                set.ringed = id && !editor.all.includes(id) && !drags ? set.shapeOf(id) : null;
                this.deps.canvas.style.cursor = drags ? (this.browsing ? 'ew-resize' : 'move') : id ? 'pointer' : '';
                this.pointHint = drags ? (this.browsing ? 'spin' : 'drag') : id ? (this.browsing ? 'look' : 'pick') : null;
            }
        }
        if (editor.pointedAt && (!pointer || this.boxing)) set.ringed = set.shapeOf(editor.pointedAt);
        set.stuck = editor.blocking ? familyOf(editor.arranged, editor.blocking) : null;
        set.outlineColor = !editor.fitting && (editor.holding || editor.grouped) || this.beds?.fits === false ? BLOCKED : null;
        const bed = this.beds?.shape() ?? null;
        if (bed || this.bedRinged) set.ringed = bed;
        this.bedRinged = bed !== null;
        if (!editor.holding) {
            if (this.pointHint === 'place' || this.pointHint === 'blocked') this.pointHint = null;
            if (this.deps.canvas.style.cursor === 'grabbing' || this.deps.canvas.style.cursor === 'not-allowed') this.deps.canvas.style.cursor = '';
            return;
        }
        this.deps.canvas.style.cursor = editor.fitting ? 'grabbing' : 'not-allowed';
        this.pointHint = this.browsing ? 'spin' : editor.fitting ? 'place' : 'blocked';
    }

    /** Where the chosen piece is on screen, told when that changes. */
    private tellAnchor(set: PackSet): void {
        const bed = this.decorating ? this.beds?.shape() ?? null : null;
        // In the set's own space, as a piece's is.
        const box = bed ? new THREE.Box3().setFromObject(bed).translate(set.group.position.clone().negate()) : this.decorating ? this.editor.chosenBox() : null;
        let anchor: PieceAnchor | null = null;
        if (box && !box.isEmpty() && this.aim(0, 0)) {
            const at = new THREE.Vector3();
            const seen = new THREE.Box2();
            for (let i = 0; i < 8; i++) {
                at.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).add(set.group.position).project(this.lens);
                if (at.z < 1) seen.expandByPoint(new THREE.Vector2(at.x, at.y));
            }
            const round = (value: number): number => Math.round(value * 1000) / 1000;
            const { up, round: wide } = this.gizmo.reach();
            const middle = box.getCenter(new THREE.Vector3()).add(set.group.position);
            const tips = [[0, up, 0], [wide, 0, 0], [-wide, 0, 0], [0, 0, wide], [0, 0, -wide]];
            // A bed has no handles to keep clear of.
            for (const [x, y, z] of bed || this.editor.grouped || this.editor.choosing ? [] : tips) {
                at.set(x, y, z).add(middle).project(this.lens);
                if (at.z < 1) seen.expandByPoint(new THREE.Vector2(at.x, at.y));
            }
            if (!seen.isEmpty()) anchor = { x: round((seen.min.x + seen.max.x + 2) / 4), top: round((1 - seen.max.y) / 2), bottom: round((1 - seen.min.y) / 2) };
        }
        const told = JSON.stringify(anchor);
        if (told === this.anchor) return;
        this.anchor = told;
        this.deps.onAnchor(anchor);
    }

    private tellHint(hint: PackRoomAction | null): void {
        if (hint === this.hint) return;
        this.hint = hint;
        this.deps.onHint(hint);
    }

    private sleepy = false;
    private tellRest(set: PackSet): void {
        const seat = this.rest && !this.decorating ? set.pieceOf(this.rest.on) : null;
        const sleepy = this.built.some(({ id, name }) => id === seat && sleepsOn(name));
        if (sleepy === this.sleepy) return;
        this.sleepy = sleepy;
        this.deps.onRest?.(sleepy);
    }

    private near: PackRoomAction | null = null;
    private tellNear(near: PackRoomAction | null): void {
        if (near === this.near) return;
        this.near = near;
        this.deps.onNear?.(near);
    }

    /** Where the words for the Use key go: over the keeper or the thing. Over whoever sits or lies there are none. */
    private tellPrompt(set: PackSet): void {
        let told = '';
        let at: { readonly x: number; readonly y: number } | null = null;
        if (this.near && !this.rest && this.aim(0, 0)) {
            const met = this.speakerNear();
            const box = met ? null : set.inReach(this.leader, this.face, AT_HAND)?.box;
            const over = met ? new THREE.Vector3(met.at.x, met.high, met.at.z)
                : box ? box.getCenter(new THREE.Vector3()).setY(Math.min(box.max.y, PROMPT_HIGH))
                    : new THREE.Vector3(this.leader.x, (set.raised.get('leader') ?? 0) + 1.3, this.leader.z);
            over.add(set.group.position).project(this.lens);
            const round = (value: number): number => Math.round(value * 1000) / 1000;
            if (over.z < 1) at = { x: round((over.x + 1) / 2), y: round((1 - over.y) / 2) };
            told = JSON.stringify(at);
        }
        if (told === this.prompt) return;
        this.prompt = told;
        this.deps.onPrompt?.(at);
    }

    private arrive({ use, at }: { readonly use: PackUse; readonly at: FloorPoint }): void {
        this.errand = null;
        const spot = use.seat ? this.seatFor(use, at) : use.act(at);
        const { x, z } = use.box.getCenter(new THREE.Vector3());
        if (!spot) {
            this.turnTo(x - this.leader.x, z - this.leader.z);
            return;
        }
        this.rest = { on: use, from: this.leader, lying: use.seat === 'lie', since: performance.now(), settled: false };
        this.leader = spot;
        this.set?.raised.set('leader', spot.y);
        if (spot.faceX || spot.faceZ) this.set?.seated.set('leader', { x: spot.faceX, z: spot.faceZ });
        // A stool has no back: whoever sits on it looks back at the room.
        if (spot.faceX || spot.faceZ) this.turnTo(spot.faceX, spot.faceZ);
        else this.turnTo(this.rest.from.x - spot.x, this.rest.from.z - spot.z);
    }

    /** Room on a seat for the player; whoever lives here gets up from a full one. */
    private seatFor(use: PackUse, at: FloorPoint): ReturnType<PackUse['act']> {
        const piece = this.set?.pieceOf(use);
        const its = this.residents.bodies.filter(({ seat }) => seat !== null && seat === piece);
        const beside = use.seat === 'sit' ? this.guests.roomOn(use, at, its) : null;
        if (beside || !piece) return beside;
        this.residents.giveUp(piece);
        return this.guests.roomOn(use, at);
    }

    private getUp(): void {
        if (!this.rest) return;
        this.leader = this.rest.from;
        this.rest = null;
        this.set?.raised.delete('leader');
        this.set?.seated.delete('leader');
        this.footing.delete('leader');
    }

    private stop(): void {
        this.way = [];
        this.errand = null;
    }

    private turnTo(x: number, z: number): void {
        const far = Math.hypot(x, z);
        if (far < 1e-6) return;
        this.face = { x: x / far, z: z / far };
        this.dir = eightWay(x, z);
    }

    private frame(): Home3dRoomFrame | null {
        if (!this.set) return null;
        const place = (point: FloorPoint): { x: number; y: number } => ({
            x: ((point.x + this.origin.x) / HOME_3D.cellWorld + this.layout.w / 2) * CELL_PX,
            y: ((point.z + this.origin.z) / HOME_3D.cellWorld + this.layout.h / 2) * CELL_PX,
        });
        const rest = this.company();
        return {
            roomId: this.layout.id,
            leader: { ...this.body, ...place(this.leader), dir: this.dir, moving: this.moving, running: this.moving && this.runs, sitting: false, anim: this.rest?.lying ? 'Sleep' : undefined },
            ghosts: this.guests.frames(place),
            residents: this.residents.bodies.map((body, i) => ({
                id: `${rest[i].species}-${i}`, ...rest[i], ...place(body), dir: body.dir, moving: body.moving, ...((body.lying || (body.idle && this.dozes(body))) && { anim: 'Sleep' }),
            })),
            prompt: null,
        };
    }
}

/** The longest a room's first picture waits for what finishes it, ms. */
const POST_WAIT = 1500;
const pause = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

/** As a turn is told to the others. */
function wholeTurn(turn: number): number {
    return Math.round(normalTurn(turn)) % 360;
}

type Held = 'left' | 'right' | 'up' | 'down' | 'turnLeft' | 'turnRight';
const KEYS: Readonly<Record<string, Held>> = {
    arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down',
    // Beside the walk's own keys, and clear of the one that uses things (E).
    z: 'turnLeft', x: 'turnRight',
};

const DECOR_KEYS: Readonly<Record<string, PackRoomDecorAct>> = {
    arrowleft: 'moveLeft', arrowright: 'moveRight', arrowup: 'moveAway', arrowdown: 'moveNear',
    ',': 'turnLeft', '.': 'turnRight', pageup: 'raise', pagedown: 'lower', n: 'next', m: 'take', delete: 'putAway', backspace: 'putAway',
};

/** Where the arrows go while several are chosen. */
const STEPS: Partial<Readonly<Record<PackRoomDecorAct, -1 | 1>>> = { moveLeft: -1, moveNear: -1, moveRight: 1, moveAway: 1 };

/** Where a comma and a period are. */
const SHIFTED_KEYS: Readonly<Record<string, PackRoomDecorAct>> = { Comma: 'turnLeft', Period: 'turnRight' };

/** What may be done to a piece that is only being looked at. */
const BROWSING_ACTS: ReadonlySet<PackRoomDecorAct> = new Set(['next', 'turnLeft', 'turnRight']);

function keyMeaning(event: KeyboardEvent): Held | undefined {
    return KEYS[event.key.toLowerCase()];
}

function lightAt(time: StageTime): LightingFrame {
    return lightingAtTime(new Date(2026, 5, 15, HOURS[time]));
}

/** Those that came, and stand on something that did. */
function standing(pieces: readonly DecorPiece[], pack: PackPieces): DecorPiece[] {
    const here = new Set(pieces.filter(({ file, name }) => pack.has(file, name)).map(({ id }) => id));
    return pieces.filter(({ id, on }) => here.has(id) && (on === null || here.has(on)));
}

function within({ x, z }: FloorPoint, { minX, maxX, minZ, maxZ }: FloorRect): boolean {
    return x > minX - 0.3 && x < maxX + 0.1 && z > minZ - 0.3 && z < maxZ + 0.1;
}

function nearest(pieces: readonly DecorPiece[], set: PackSet, { x, z }: FloorPoint): string | null {
    const at = new THREE.Vector3(x, 0.7, z);
    let [best, least] = [null as string | null, 1.6];
    for (const { id } of pieces) {
        const far = set.boxOf(id).distanceToPoint(at);
        if (far < least) [best, least] = [id, far];
    }
    return best;
}

function freeTree(root: THREE.Object3D): void {
    root.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
            material.dispose();
        }
    });
}
