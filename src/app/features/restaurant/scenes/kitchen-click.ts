import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { isWalkPress, pressWalksGround, suppressCanvasContextMenu } from '../../../core/scenes/district-kit/click-walk';
import { hideClickWalkMarker, showClickWalkMarker } from '../../../core/scenes/district-kit/click-walk-marker';
import { DISTRICT_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';
import { cellChebyshev } from '../lib/kitchen/kitchen-grid';
import { chefCell, chefMoveSpeed, gridOf } from '../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir } from '../lib/kitchen/kitchen-protocol';
import { KitchenClickWalk, KitchenPointer, kitchenCellAt, kitchenClickTarget } from './input/kitchen-click-walk';
import type { KitchenClickTarget } from './input/kitchen-click-walk';
import { workable } from './input/kitchen-input';
import type { KitchenLink } from './kitchen-link';
import { ROOM_CELL_PX, standOnCell } from './restaurant-map';

/**
 * The café scene's click and tap during a service (owner 2026-11-26,
 * movement parity with the square): Phaser's pointer events in, a
 * `KitchenClickWalk` steered from the scene's move read, and a station used
 * through `KitchenPointer` once the chef is there. The decisions are
 * `input/kitchen-click-walk.ts`'s; this is the wiring, the marker and the
 * pointing hand.
 *
 * What a press does:
 * - **On the floor** (or a counter, a wall: the nearest floor to it): walk
 *   there. The square's gold ring marks the spot (`click-walk-marker.ts`).
 *   Nothing, for a mouse whose player turned that off (`mouseWalk`).
 * - **On a station, a table or a seated customer**: walk to the nearest
 *   cell it can be used from, stop facing it, and use it as a key would:
 *   Work (Space) where there is work to do (`workable`: something to chop,
 *   plates to wash), Interact (E) anywhere else. A press still held when
 *   the chef gets there, or made where the chef already stands, is Work
 *   HELD, for as long as the press is.
 * - **On the board a knife is gripped at**: a Work press (one stroke in
 *   Alternate), never a walk, so tapping the board chops.
 * - **A second press** retargets; **any movement key or the stick** drops
 *   the walk at once (`RestaurantScene.readMove`).
 *
 * Presses are the canvas's only (`isWalkPress`): the HUD, a dialog and the
 * touch deck keep theirs, and the deck's stick swallows its own touches
 * before Phaser hears them, so a touch on the stick never walks.
 */
/** How long a stopped walk waits for the machine's chef to stand still before it gives the press up, ms. */
const SETTLE_MS = 1500;
/** How many times a stop the machine left short of the station is walked again. */
const RETRIES = 2;

export interface KitchenClickHost {
    /** The service on screen when a press may walk its chef now, else null (watching, the countdown, a dialog, the layout editor). */
    clickableKitchen(): KitchenLink | null;
    /** Why `clickableKitchen` is null now, for the trace (`__pmdTestApi.restaurantGrid().clickTrace`). */
    refusal?(): string | null;
    reducedMotion(): boolean;
    /** Whether a mouse click on the floor walks (`UiSettingsService.mouseWalk`). */
    mouseWalk(): boolean;
}

/** One frame of the click walk for the scene's move read. */
export type KitchenClickMove =
    | { kind: 'walk'; dir: KitchenDir }
    /** Stop; a station's walk also turns to face it (`face` 1–8), a floor walk keeps its facing (0). */
    | { kind: 'stop'; face: KitchenDir };

export class KitchenClickControl {
    /** Read by the stations layer (`KitchenLayerContext.pointer`). */
    readonly pointer = new KitchenPointer();
    private readonly walk = new KitchenClickWalk();
    private marker?: Phaser.GameObjects.Graphics;
    private cursorShown = false;
    /** The station cell a press is down on (-1 for the floor), null with no press down. */
    private downOn: number | null = null;
    /**
     * A walk that has stopped where it was going, waiting for the machine's
     * own chef to stand still there before a station is used.
     * The walk steers off the PREDICTED chef, and a prediction a tick ahead
     * stops it a step short; the press is applied against where the machine
     * has the chef, so it waits for that, and walks the rest if it is short.
     */
    private settling: { target: KitchenClickTarget; goal: number; until: number; tries: number } | null = null;
    /** How many times the walk now under way has re-walked a stop the machine left short. */
    private tries = 0;
    /** The way the walk last asked for. */
    private lastDir: KitchenDir = 0;
    /**
     * A re-walk that is over by the prediction, still holding its last
     * direction until the machine has the chef there. A walk and the stop
     * after it that reach the machine in one tick are one order, the stop
     * (`mv` is superseded), while the prediction counts the step: a slow
     * device lost the last step that way on every try (e2e 2026-12-25).
     */
    private finishing: { target: KitchenClickTarget; goal: number; face: KitchenDir; until: number } | null = null;

    private readonly onDown = (pointer: Phaser.Input.Pointer, over: readonly unknown[] = []) => {
        if (over.length > 0) return this.note(`down: over ${over.length} interactive`);
        if (!isWalkPress(pointer, this.scene.game?.canvas)) return this.note('down: not the canvas');
        const at = this.worldOf(pointer);
        this.press(at.x, at.y, pressWalksGround(pointer, this.host.mouseWalk()));
    };

    private readonly onMove = (pointer: Phaser.Input.Pointer, over: readonly unknown[] = []) => {
        // A finger has no hover; the mouse shows what a click would use.
        const at = this.worldOf(pointer);
        this.hoverAt(pointer.wasTouch || over.length > 0 ? null : at);
    };

    private readonly onUp = () => {
        this.downOn = null;
        this.pointer.release();
    };

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly host: KitchenClickHost,
    ) {}

    /** Every visit (Phaser drops a scene's input listeners at its shutdown). */
    install(): void {
        this.reset();
        suppressCanvasContextMenu(this.scene.game?.canvas);
        this.scene.input.on('pointerdown', this.onDown);
        this.scene.input.on('pointermove', this.onMove);
        this.scene.input.on('pointerup', this.onUp);
        this.scene.input.on('pointerupoutside', this.onUp);
    }

    uninstall(): void {
        this.reset();
        this.scene.input?.off('pointerdown', this.onDown);
        this.scene.input?.off('pointermove', this.onMove);
        this.scene.input?.off('pointerup', this.onUp);
        this.scene.input?.off('pointerupoutside', this.onUp);
    }

    /**
     * What the last few presses and walk ends did, newest last, for
     * `__pmdTestApi.restaurantGrid()` (a spec's failure names why a press
     * walked nowhere). Eight lines at most.
     */
    readonly trace: string[] = [];

    private note(line: string): void;
    private note(line: string, result: boolean): boolean;
    private note(line: string, result?: boolean): boolean | void {
        this.trace.push(line);
        if (this.trace.length > 8) this.trace.shift();
        return result;
    }

    /** A walk is under way. */
    get walking(): boolean {
        return this.walk.active || this.finishing !== null;
    }

    /** The cell the walk ends on, -1 with none. */
    get goal(): number {
        return this.walk.goal;
    }

    /**
     * A press at world point (x, y) of the room: walk, use, or stroke. False
     * when it did nothing (no service it may act in, off the grid, nothing
     * reachable, the floor for a press that does not walk there:
     * `walksGround`). Public for the test API's hooks and the spec.
     */
    press(x: number, y: number, walksGround = true): boolean {
        const kitchen = this.host.clickableKitchen();
        if (!kitchen) return this.note(`press (${Math.round(x)},${Math.round(y)}): refused, ${this.host.refusal?.() ?? 'no service takes a press'}`, false);
        const grid = gridOf(kitchen.state);
        const cell = kitchenCellAt(grid, x, y, ROOM_CELL_PX);
        if (cell < 0) return this.note(`press (${Math.round(x)},${Math.round(y)}): off the grid`, false);
        // A gripped knife: a press on its board is a stroke, and the knife stays in hand.
        if (this.pointer.gripCell >= 0 && cell === this.pointer.gripCell) {
            this.cancel();
            this.downOn = cell;
            this.pointer.work(cell, true);
            return true;
        }
        const target = kitchenClickTarget(grid, cell);
        const at = kitchen.ownChef();
        if (!target || !at) return this.note(`press cell ${cell}: no target or no chef`, false);
        if (target.kind === 'floor' && !walksGround) return this.note(`press cell ${cell}: floor, walking by mouse is off`, false);
        this.settling = null;
        this.finishing = null;
        this.tries = 0;
        const plan = this.walk.start(grid, at, target);
        this.downOn = target.kind === 'station' ? target.cell : -1;
        this.note(`press cell ${cell}: ${target.kind} ${target.cell} from (${at.x},${at.y}) → ${plan ? `goal ${plan.goal}, ${plan.cells.length} cells` : 'unreachable'}`);
        if (!plan) {
            this.hideMarker();
            return false;
        }
        if (target.kind === 'floor') this.showMarker(grid.w, plan.goal);
        else this.hideMarker();
        return true;
    }

    /**
     * One frame of the walk, from the scene's move read when no key and no
     * stick is held. `sprint`: Sprint is held, so the chef covers a tick's
     * ground at the sprint's pace (the corners' slack follows it). Null with
     * no walk, or when the service no longer takes a press (the walk drops).
     */
    steer(kitchen: KitchenLink, sprint: boolean, nowMs: number): KitchenClickMove | null {
        if (this.settling) return this.settle(kitchen, nowMs);
        if (!this.walking) return null;
        if (this.host.clickableKitchen() !== kitchen) {
            this.note(`walk dropped: ${this.host.refusal?.() ?? 'the service stopped taking presses'}`);
            this.cancel();
            return null;
        }
        const at = kitchen.ownChef();
        if (!at) return null;
        const state = kitchen.state;
        if (this.finishing) return this.finish(state, state.chefs[kitchen.self], nowMs);
        const step = Math.floor(chefMoveSpeed(state.appliances, false) * (sprint ? BALANCE.restaurant.chefSprintMult : 1));
        const applied = state.chefs[kitchen.self];
        const goal = this.walk.goal;
        const result = this.walk.steer(at, Math.floor(step / 2), nowMs, applied ? { x: applied.x, y: applied.y } : at);
        if (!result) return null;
        if (result.kind === 'walk') {
            this.lastDir = result.dir;
            return result;
        }
        this.hideMarker();
        const target = result.target;
        this.note(`walk ${result.kind} at (${at.x},${at.y})`);
        if (result.kind === 'arrived' && this.tries > 0 && this.lastDir !== 0) {
            this.finishing = { target, goal, face: result.face, until: nowMs + SETTLE_MS };
            return this.finish(state, applied, nowMs);
        }
        // Arrived, or held short (a station in reach anyway is still used, as
        // the square's walk-ups are): either way the use waits for the machine.
        // A floor walk something held short stays where it was held.
        if (target.kind === 'station' || result.kind === 'arrived') this.settling = { target, goal, until: nowMs + SETTLE_MS, tries: this.tries };
        return { kind: 'stop', face: result.kind === 'arrived' ? result.face : 0 };
    }

    /** Hold a re-walk's last direction until the machine has the chef where it was going, or long enough has passed. */
    private finish(state: KitchenState, chef: { x: number; y: number } | undefined, nowMs: number): KitchenClickMove {
        const { target, goal, face, until } = this.finishing!;
        if (!(chef && this.there(state, chef, target, goal)) && nowMs <= until) return { kind: 'walk', dir: this.lastDir };
        this.finishing = null;
        this.settling = { target, goal, until: nowMs + SETTLE_MS, tries: this.tries };
        return { kind: 'stop', face };
    }

    /** Is the machine's chef where the walk was going: in reach of the station, or on the floor cell? */
    private there(state: KitchenState, chef: { x: number; y: number }, target: KitchenClickTarget, goal: number): boolean {
        const grid = gridOf(state);
        const cell = chefCell(grid, chef);
        return target.kind === 'station' ? cellChebyshev(grid, cell, target.cell) <= BALANCE.restaurant.reachCells : cell === goal;
    }

    /**
     * After a walk stopped: once the machine's chef stands still, use the
     * station if it is in reach (a floor walk is just over), or, once the prediction agrees with
     * it, walk the rest of the way from where the machine has the chef (twice
     * at most). Nothing new to send meanwhile: the stop is out.
     */
    private settle(kitchen: KitchenLink, nowMs: number): null {
        const settling = this.settling!;
        const state = kitchen.state;
        const chef = state.chefs[kitchen.self];
        if (!chef || this.host.clickableKitchen() !== kitchen || nowMs > settling.until) {
            if (settling.target.kind === 'station') this.note('use dropped: the machine never stood the chef still in time');
            this.settling = null;
            return null;
        }
        if (chef.move !== 0) return null;
        const grid = gridOf(state);
        const there = this.there(state, chef, settling.target, settling.goal);
        // Short of it, the walk would steer off a prediction that still counts
        // the steps from before the stop: it "arrives" at once, unwalked, and a
        // slow device spent every retry on that in three frames (e2e 2026-12-24).
        const at = kitchen.ownChef();
        if (!there && at && (at.x !== chef.x || at.y !== chef.y)) return null;
        this.settling = null;
        if (there) {
            if (settling.target.kind !== 'station') return null;
            this.note(`use station ${settling.target.cell} from (${chef.x},${chef.y})`);
            this.use(kitchen, settling.target);
        } else if (settling.tries < RETRIES && this.walk.start(grid, chef, settling.target)) {
            this.note(`short at (${chef.x},${chef.y}): walking the rest`);
            this.tries = settling.tries + 1;
        } else {
            this.note(`short at (${chef.x},${chef.y}): given up`);
        }
        return null;
    }

    /** Drop the walk (a key, the stick, a dialog): the chef stands where the next move read leaves it. */
    cancel(): void {
        if (this.walking || this.settling) this.note('walk canceled');
        this.walk.cancel();
        this.settling = null;
        this.finishing = null;
        this.hideMarker();
    }

    /** A new service, the end of one, or the visit's: nothing walking, pressed or hovered. */
    reset(): void {
        this.cancel();
        this.settling = null;
        this.tries = 0;
        this.pointer.clear();
        this.downOn = null;
        if (this.cursorShown) this.scene.input?.setDefaultCursor?.('');
        this.cursorShown = false;
    }

    /** Arrived at a station: Work where there is work to do, Interact anywhere else. */
    private use(kitchen: KitchenLink, target: Extract<KitchenClickTarget, { kind: 'station' }>): void {
        const state = kitchen.state;
        const held = this.downOn === target.cell;
        if (workable(state, gridOf(state), target.cell)) this.pointer.work(target.cell, held);
        else this.pointer.interact(target.cell);
    }

    private hoverAt(at: { x: number; y: number } | null): void {
        const kitchen = at ? this.host.clickableKitchen() : null;
        let hover = -1;
        if (kitchen && at) {
            const grid = gridOf(kitchen.state);
            const target = kitchenClickTarget(grid, kitchenCellAt(grid, at.x, at.y, ROOM_CELL_PX));
            if (target?.kind === 'station') hover = target.cell;
        }
        this.pointer.hover = hover;
        const over = hover >= 0;
        if (over === this.cursorShown) return;
        this.cursorShown = over;
        this.scene.input.setDefaultCursor(over ? 'pointer' : '');
    }

    /** Where in the room a pointer is, through the world camera (the café's follows the chef). */
    private worldOf(pointer: Phaser.Input.Pointer): { x: number; y: number } {
        const point = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
        return { x: point.x, y: point.y };
    }

    private showMarker(gridW: number, cell: number): void {
        this.hideMarker();
        this.marker = showClickWalkMarker(this.scene, standOnCell(gridW, cell), {
            depth: DISTRICT_DEPTHS.exitMarker,
            reducedMotion: this.host.reducedMotion(),
        });
    }

    private hideMarker(): void {
        const marker = this.marker;
        this.marker = undefined;
        hideClickWalkMarker(this.scene, marker);
    }
}
