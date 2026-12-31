import { isWalkPress, pressWalksGround, suppressCanvasContextMenu } from '../../../core/scenes/district-kit/click-walk';
import { tileToWorld, worldToTile } from '../../../shared/config/dungeon-grid/dungeon.config';
import { activeGamepad } from '../../../shared/lib/input/gamepad-poll';
import { PadPressEdge } from '../../../shared/lib/input/pad-press-edge';
import { isChordedPress } from '../../../shared/lib/input/chorded-press';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import {
    besideGoal,
    DungeonClickWalk,
    resolveClickGoal,
    resolveMapGoal,
    type ClickGoal,
    type ClickWalkCancelCause,
    type ClickWalkEnd,
    type ClickWalkGrid,
    type ClickWalkSnapshot,
} from '../lib/click-walk/dungeon-click-walk';
import { faceTowardPointer } from '../lib/click-walk/pointer-face';
import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';

/**
 * The dungeon's pointer (#4540): a left click or a tap on the bare canvas
 * walks the leader there, the left button held steers the walk, and the
 * right button held turns the leader toward the pointer without moving.
 * A left press while the right button is held is the regular attack toward
 * the pointer and never a walk (owner 2026-12-30), or with
 * `PointerWalkHost.mouseAttack` off only a turn. The browser's context menu
 * stays shut over the canvas, and wherever a right press that began on it is
 * let go.
 *
 * This is the glue between the scene's pointer and two Phaser-free pieces:
 * `DungeonClickWalk` (where a click goes, the path, when a walk stops) and
 * `DungeonPlayer`'s hooks (`autoStep`, `onStepLanded`, `faceToward`,
 * `canWalkStep`, `isRotationLocked`). A walk's steps go through the
 * leader's own move, one a turn, so a held key or stick always wins and
 * every lock a key press obeys holds for a click too.
 *
 * Lifetime: one controller per scene visit. `install` registers its
 * listeners (Phaser drops a scene's input listeners at shutdown; the window
 * ones are taken off by `dispose`), and `bind` points it at whichever leader
 * is current, which the scene rebuilds on every floor, a boss floor's entry
 * and a leader switch. A rebind ends any walk the old leader was on.
 *
 * The minimap starts the same walk (`walkToMapTile`, owner 2026-12-04): a
 * click or tap on the map, or its cursor and Enter or Ⓐ.
 *
 * With walking by mouse off (`PointerWalkHost.mouseWalk`, owner 2026-12-29)
 * a mouse click walks only to a Pokémon or an item lying on the floor, and
 * holding the button steers nothing. A finger, the right button's facing
 * and the minimap are as before.
 *
 * What stops a walk besides the walk's own rules (an enemy in view, lost HP,
 * a pickup, a trap found, a hunger warning, the stairs): any key that is not an auto-repeat, any pad button or stick
 * press, a second finger (a pinch), anything that captures dungeon input, a
 * boss scene or cutscene, a floor advance, a leader switch and leaving the
 * scene. A click is refused in every one of those states, and so are the
 * press that puts the level-up panel away and the press that cancels a
 * buffered action (`swallowBufferCancelPress`).
 */

/** The bits of a Phaser pointer this reads. */
export interface WalkPointer {
    readonly button: number;
    /** Held buttons as a bit mask: 1 left, 2 right (`MouseEvent.buttons`). */
    readonly buttons: number;
    readonly wasTouch?: boolean;
    readonly isDown: boolean;
    readonly downElement?: unknown;
    /** Screen (canvas) px. */
    readonly x: number;
    readonly y: number;
}

type PointerHandler = (pointer: WalkPointer) => void;

/** A touch pointer as the pinch check reads it. */
export interface PinchPointer {
    readonly isDown: boolean;
    readonly downElement?: unknown;
}

/**
 * Two fingers down ON THE FIELD: the dungeon's one pinch test, read by the
 * zoom (its refusal included) and by the click walk.
 *
 * Both pointers have to have come down on the game canvas. Phaser also
 * makes a pointer of a finger on a DOM control over the game (it listens on
 * window), so "two pointers down" alone counted a thumb held on a HUD
 * button, and a touch whose end was lost (release-lost-touches.ts), as a
 * pinch: the zoom refusal on every move by tap, Discord 2026-12-04.
 */
export function pinchingOnCanvas(
    input: { readonly pointer1?: PinchPointer | null; readonly pointer2?: PinchPointer | null },
    canvas: unknown,
): boolean {
    const onField = (p: PinchPointer | null | undefined): boolean =>
        !!p?.isDown && canvas != null && p.downElement === canvas;
    return onField(input.pointer1) && onField(input.pointer2);
}

/** The bits of the scene this reads. */
export interface PointerWalkScene {
    readonly input: {
        on(event: string, fn: PointerHandler): unknown;
        off(event: string, fn: PointerHandler): unknown;
        readonly pointer1?: PinchPointer | null;
        readonly pointer2?: PinchPointer | null;
    };
    readonly cameras: { readonly main: { getWorldPoint(x: number, y: number): { x: number; y: number } } };
    readonly game?: { readonly canvas?: HTMLCanvasElement | null } | null;
}

/** The leader's hooks this wires and reads. */
export type PointerWalkLeader = Pick<
    DungeonPlayer,
    'autoStep' | 'onStepLanded' | 'isFacePointerHeld' | 'faceToward' | 'attackToward' | 'canWalkStep' | 'isRotationLocked' | 'currentGridPosition'
>;

/** What the floor looks like to a click (`dungeonClickGrid` builds the planner's grid from it). */
export interface PointerWalkFloor {
    /** The tile has been explored (the minimap's `exploredTiles`). */
    isKnown(x: number, y: number): boolean;
    knownTrapAt(x: number, y: number): boolean;
    isStairs(x: number, y: number): boolean;
    /** Somebody other than the leader the player may know of stands there. */
    occupantAt(x: number, y: number): boolean;
    /** An item nobody has picked up lies there. */
    itemAt(x: number, y: number): boolean;
}

/** What the scene answers for the controller. */
export interface PointerWalkHost {
    /**
     * Why a click is refused and a walk dropped right now, or null when the
     * floor is the player's: `menu` while anything captures dungeon input,
     * `floor` while a boss scene or a cutscene owns the floor or no run is live.
     */
    blockedBy(): ClickWalkCancelCause | null;
    /** The floor's facts, for the planner. */
    readonly floor: PointerWalkFloor;
    /** The state a walk watches after each step (`DungeonClickWalk.observe`). */
    snapshot(): ClickWalkSnapshot;
    /** The level-up panel would take the next press (`DungeonTurnStore.levelUpDismissible`). */
    levelUpDismissible(): boolean;
    /** Whether a mouse click on the bare floor walks (`UiSettingsService.mouseWalk`). */
    mouseWalk(): boolean;
    /** Whether a left press while the right button is held attacks (`UiSettingsService.mouseAttack`). */
    mouseAttack(): boolean;
}

export interface PointerWalkOptions {
    /** Where keys and the capture-phase press are heard. Default `window`. */
    readonly domTarget?: EventTarget;
    /** The pad to watch for a press. Default `activeGamepad`. */
    readonly readPad?: () => Gamepad | null;
}

const LEFT = 1;
const RIGHT = 2;

/**
 * A count that rises with every pickup: the bag's items plus the run's
 * money. Using or dropping an item lowers it, which never reads as a pickup
 * (`DungeonClickWalk.observe` stops only on a rise).
 */
export function pickupTally(inventory: readonly { readonly count: number }[], money: number): number {
    let total = money;
    for (const item of inventory) total += item.count;
    return total;
}

/** The planner's grid over a leader and the floor's facts. */
export function dungeonClickGrid(leader: Pick<PointerWalkLeader, 'canWalkStep'>, floor: PointerWalkFloor): ClickWalkGrid {
    return {
        stepLegal: (from, dx, dy, ignoreBodies) => leader.canWalkStep(from.x, from.y, dx, dy, ignoreBodies),
        isKnown: (x, y) => floor.isKnown(x, y),
        knownTrapAt: (x, y) => floor.knownTrapAt(x, y),
        isStairs: (x, y) => floor.isStairs(x, y),
        occupantAt: (x, y) => floor.occupantAt(x, y),
    };
}

export class DungeonPointerWalk {
    readonly walk = new DungeonClickWalk(end => this.onWalkEnd(end));

    private leader: PointerWalkLeader | null = null;
    private grid: ClickWalkGrid | null = null;
    /** The pointer that started the walk, while its button (or finger) stays down. */
    private steering: WalkPointer | null = null;
    private rightDown = false;
    /** The last right press began on the canvas: the menu it would open stays shut wherever it ends. */
    private quietMenu = false;
    /** The press being handled was the one that put the level-up panel away. */
    private swallowPress = false;
    /**
     * The press being handled canceled a buffered action
     * (`swallowBufferCancelPress`): it does that and nothing else.
     */
    private swallowCancelPress = false;
    private readonly padEdge = new PadPressEdge();
    private installed = false;

    private readonly domTarget: EventTarget | undefined;
    private readonly readPad: () => Gamepad | null;

    constructor(
        private readonly scene: PointerWalkScene,
        private readonly host: PointerWalkHost,
        options: PointerWalkOptions = {},
    ) {
        this.domTarget = options.domTarget ?? (typeof window === 'undefined' ? undefined : window);
        this.readPad = options.readPad ?? activeGamepad;
    }

    /** The right button is held on the canvas: the leader faces instead of walking. */
    get rightHeld(): boolean {
        return this.rightDown;
    }

    /** Register this visit's listeners. Once; `dispose` takes them off. */
    install(): void {
        if (this.installed) return;
        this.installed = true;
        suppressCanvasContextMenu(this.scene.game?.canvas);
        const input = this.scene.input;
        input.on('pointerdown', this.onPointerDown);
        input.on('pointermove', this.onPointerMove);
        input.on('pointerup', this.onPointerUp);
        input.on('pointerupoutside', this.onPointerUp);
        this.domTarget?.addEventListener('keydown', this.onKeyDown);
        this.domTarget?.addEventListener('pointerdown', this.onDomPointerDown, { capture: true });
        this.domTarget?.addEventListener('mousedown', this.onDomMouseDown, { capture: true });
        this.domTarget?.addEventListener('contextmenu', this.onContextMenu, { capture: true });
    }

    /**
     * Point the controller at the current leader, and wire its click-walk
     * hooks. Whatever the last leader was walking ends: a new floor, a boss
     * floor's entry and a leader switch each build a new one.
     */
    bind(leader: PointerWalkLeader): void {
        this.walk.cancel('floor');
        this.steering = null;
        this.leader = leader;
        this.grid = dungeonClickGrid(leader, this.host.floor);
        leader.isFacePointerHeld = () => this.rightDown;
        leader.autoStep = () => this.nextStep(leader);
        leader.onStepLanded = () => {
            if (this.leader === leader) this.walk.observe(this.host.snapshot());
        };
    }

    /**
     * Once a frame: drop the walk when something took the floor, a second
     * finger came down, or a pad button or the stick was pressed.
     */
    tick(): void {
        const padPressed = this.padPressed();
        if (!this.walk.active) return;
        const blocked = this.host.blockedBy();
        if (blocked) this.cancel(blocked);
        else if (this.pinching()) this.cancel('input');
        else if (padPressed) this.cancel('input');
    }

    /**
     * Walk the leader up beside `target` and face it, as a click on a
     * Pokémon does (the walk-up prompt's Talk, from its key or a press on
     * the prompt). False when the floor is not the player's right now or no
     * tile beside it can be reached. The walk then obeys every rule a click
     * walk does: any key or pad press stops it.
     */
    walkBeside(target: GridPosition): boolean {
        const leader = this.leader;
        const grid = this.grid;
        if (!leader || !grid || this.host.blockedBy()) return false;
        const goal = besideGoal(leader.currentGridPosition, target, grid);
        if (!goal) return false;
        this.steering = null;
        this.walk.start(goal, this.host.snapshot());
        return true;
    }

    /**
     * Walk the leader to a tile picked on the minimap (a click or tap there,
     * or its cursor and Enter or Ⓐ). A wall or unexplored tile takes the
     * nearest tile a click would accept, within
     * `BALANCE.dungeonClickWalk.mapSnapTiles` (`resolveMapGoal`). False when
     * the floor is not the player's right now or nothing near can be walked
     * to. Every rule of a click walk holds, any key or pad press included.
     */
    walkToMapTile(tile: GridPosition): boolean {
        const leader = this.leader;
        const grid = this.grid;
        if (!leader || !grid || this.host.blockedBy()) return false;
        const goal = resolveMapGoal(leader.currentGridPosition, tile, grid, BALANCE.dungeonClickWalk.mapSnapTiles);
        if (!goal) return false;
        this.steering = null;
        // The Ⓐ that picked the tile is down now: take it as the baseline,
        // or the next tick reads it as a press and stops the walk at once.
        this.padPressed();
        this.walk.start(goal, this.host.snapshot());
        return true;
    }

    /**
     * The canvas press now going down canceled a buffered action
     * (`BufferedActionCancel`, owner 2026-12-06): it plans no walk and turns
     * nobody. Called from the capture phase, before Phaser hears the press,
     * and only for a press on the canvas, so the flag is always spent by
     * the very next `pointerdown` here.
     */
    swallowBufferCancelPress(): void {
        this.swallowCancelPress = true;
    }

    /** Leaving the scene: end the walk and take every listener off. */
    dispose(): void {
        this.walk.cancel('floor');
        this.steering = null;
        this.rightDown = false;
        this.swallowCancelPress = false;
        const leader = this.leader;
        if (leader) {
            leader.autoStep = undefined;
            leader.onStepLanded = undefined;
            leader.isFacePointerHeld = undefined;
        }
        this.leader = null;
        this.grid = null;
        if (!this.installed) return;
        this.installed = false;
        const input = this.scene.input;
        input.off('pointerdown', this.onPointerDown);
        input.off('pointermove', this.onPointerMove);
        input.off('pointerup', this.onPointerUp);
        input.off('pointerupoutside', this.onPointerUp);
        this.domTarget?.removeEventListener('keydown', this.onKeyDown);
        this.domTarget?.removeEventListener('pointerdown', this.onDomPointerDown, { capture: true });
        this.domTarget?.removeEventListener('mousedown', this.onDomMouseDown, { capture: true });
        this.domTarget?.removeEventListener('contextmenu', this.onContextMenu, { capture: true });
    }

    private cancel(cause: ClickWalkCancelCause): void {
        this.steering = null;
        this.walk.cancel(cause);
    }

    /** The leader's `autoStep`: steer to the held pointer, then the planner's next step. */
    private nextStep(leader: PointerWalkLeader): { dx: number; dy: number } | null {
        const grid = this.grid;
        if (this.leader !== leader || !grid || !this.walk.active) return null;
        const at = leader.currentGridPosition;
        const steering = this.steering;
        if (steering && this.leftOrFingerDown(steering)) {
            const goal = this.goalAt(steering, at, grid);
            if (goal) this.walk.retarget(goal);
        } else {
            this.steering = null;
        }
        // The turn has played out since the step landed: what it did (a hit,
        // a pickup, a trap, the belly) stops the walk before another step.
        this.walk.observe(this.host.snapshot());
        if (!this.walk.active) return null;
        return this.walk.nextStep(at, grid);
    }

    private onWalkEnd(end: ClickWalkEnd): void {
        this.steering = null;
        if (end.reason === 'arrived' && end.goal.face) this.leader?.faceToward(end.goal.face);
    }

    /** Where a click at the pointer sends a leader on `at`, or null for a wall or the unknown. */
    private goalAt(pointer: WalkPointer, at: GridPosition, grid: ClickWalkGrid): ClickGoal | null {
        const world = this.worldPoint(pointer);
        return resolveClickGoal(at, { x: worldToTile(world.x), y: worldToTile(world.y) }, grid);
    }

    /** The click is on somebody or on an item, not on the bare floor (a trap and the stairs are floor). */
    private isOnSomething(goal: ClickGoal): boolean {
        return goal.kind === 'occupant' || (goal.kind === 'tile' && this.host.floor.itemAt(goal.clicked.x, goal.clicked.y));
    }

    private worldPoint(pointer: WalkPointer): { x: number; y: number } {
        const point = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
        return { x: point.x, y: point.y };
    }

    /** The way from the leader to the pointer, or null while it is over the leader's own tile. */
    private facingTo(leader: PointerWalkLeader, pointer: WalkPointer): Direction8 | null {
        const at = leader.currentGridPosition;
        return faceTowardPointer({ x: tileToWorld(at.x), y: tileToWorld(at.y) }, this.worldPoint(pointer));
    }

    /** Turn the leader toward the pointer. */
    private face(pointer: WalkPointer): void {
        const facing = this.leader && this.facingTo(this.leader, pointer);
        if (facing) this.leader?.faceToward(facing);
    }

    /**
     * A left press with the right button held as well. Read off the buttons
     * down now, not off `rightDown` alone: a right press that something else
     * took (it put the level-up panel away) is still held, and a release
     * nobody saw is not.
     */
    private isAimedPress(pointer: WalkPointer): boolean {
        if (pointer.wasTouch || pointer.button !== 0 || (pointer.buttons & RIGHT) === 0) return false;
        // macOS reports a Ctrl+click, a one-button mouse's, as the right button alone.
        return this.rightDown || (pointer.buttons & LEFT) !== 0;
    }

    private leftOrFingerDown(pointer: WalkPointer): boolean {
        if (!pointer.isDown) return false;
        return !!pointer.wasTouch || (pointer.buttons & LEFT) !== 0;
    }

    private pinching(): boolean {
        return pinchingOnCanvas(this.scene.input, this.scene.game?.canvas);
    }

    private readonly onPointerDown = (pointer: WalkPointer): void => {
        const swallow = this.swallowPress || this.swallowCancelPress;
        this.swallowPress = false;
        this.swallowCancelPress = false;
        const canvas = this.scene.game?.canvas;
        if (pointer.wasTouch && this.pinching()) {
            this.cancel('input');
            return;
        }
        if (!isWalkPress(pointer, canvas) || swallow) return;
        const leader = this.leader;
        const grid = this.grid;
        if (!leader || !grid || this.host.blockedBy()) return;

        if (!pointer.wasTouch && pointer.button === 2) {
            // Face-only mode: the right button held. Never a snap to an enemy.
            this.cancel('input');
            this.rightDown = true;
            this.face(pointer);
            return;
        }
        if (this.isAimedPress(pointer)) {
            this.cancel('input');
            this.rightDown = true;
            if (this.host.mouseAttack()) leader.attackToward(this.facingTo(leader, pointer));
            else this.face(pointer);
            return;
        }
        if (!pointer.wasTouch) this.rightDown = false;
        // Facing in place by any route turns the leader instead of walking.
        if (this.rightDown || leader.isRotationLocked) {
            this.face(pointer);
            return;
        }
        const goal = this.goalAt(pointer, leader.currentGridPosition, grid);
        if (!goal) return;
        const walksGround = pressWalksGround(pointer, this.host.mouseWalk());
        if (!walksGround && !this.isOnSomething(goal)) return;
        this.walk.start(goal, this.host.snapshot());
        this.steering = walksGround ? pointer : null;
    };

    private readonly onPointerMove = (pointer: WalkPointer): void => {
        if (!this.rightDown || pointer.wasTouch) return;
        if ((pointer.buttons & RIGHT) === 0) {
            this.rightDown = false;
            return;
        }
        if (this.host.blockedBy()) return;
        this.face(pointer);
    };

    private readonly onPointerUp = (pointer: WalkPointer): void => {
        if (!pointer.wasTouch && (pointer.buttons & RIGHT) === 0) this.rightDown = false;
        if (this.steering === pointer && !this.leftOrFingerDown(pointer)) this.steering = null;
    };

    private readonly onKeyDown = (event: Event): void => {
        if ((event as KeyboardEvent).repeat) return;
        this.cancel('input');
    };

    /**
     * Capture phase, ahead of the level-up panel's `document:pointerdown`
     * and of the mousedown / touchstart Phaser turns into `pointerdown`:
     * note whether this press is the one the panel will take.
     */
    private readonly onDomPointerDown = (): void => {
        this.swallowPress = this.host.levelUpDismissible();
        this.quietMenu = false;
    };

    /** The same for a second mouse button, which has no `pointerdown`; and where a right press began. */
    private readonly onDomMouseDown = (event: Event): void => {
        if (isChordedPress(event)) this.swallowPress = this.host.levelUpDismissible();
        if ((event as MouseEvent).button === 2) this.quietMenu = event.target === this.scene.game?.canvas;
    };

    /** Some systems open the menu on the release, which may be over the HUD. */
    private readonly onContextMenu = (event: Event): void => {
        if (this.quietMenu && (event as MouseEvent).button === 2) event.preventDefault();
    };

    /** A pad button or the stick went down since last frame. */
    private padPressed(): boolean {
        return this.padEdge.pressed(this.readPad());
    }
}
