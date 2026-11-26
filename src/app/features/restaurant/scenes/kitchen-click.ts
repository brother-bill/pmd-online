import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { isWalkPress, suppressCanvasContextMenu } from '../../../core/scenes/district-kit/click-walk';
import { hideClickWalkMarker, showClickWalkMarker } from '../../../core/scenes/district-kit/click-walk-marker';
import { DISTRICT_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';
import { cellChebyshev } from '../lib/kitchen/kitchen-grid';
import { chefCell, chefMoveSpeed, gridOf } from '../lib/kitchen/kitchen-machine';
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
export interface KitchenClickHost {
    /** The service on screen when a press may walk its chef now, else null (watching, the countdown, a dialog, the layout editor). */
    clickableKitchen(): KitchenLink | null;
    reducedMotion(): boolean;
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

    private readonly onDown = (pointer: Phaser.Input.Pointer, over: readonly unknown[] = []) => {
        if (over.length > 0 || !isWalkPress(pointer, this.scene.game?.canvas)) return;
        const at = this.worldOf(pointer);
        this.press(at.x, at.y);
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

    /** A walk is under way. */
    get walking(): boolean {
        return this.walk.active;
    }

    /** The cell the walk ends on, -1 with none. */
    get goal(): number {
        return this.walk.goal;
    }

    /**
     * A press at world point (x, y) of the room: walk, use, or stroke. False
     * when it did nothing (no service it may act in, off the grid, nothing
     * reachable). Public for the test API's hooks and the spec.
     */
    press(x: number, y: number): boolean {
        const kitchen = this.host.clickableKitchen();
        if (!kitchen) return false;
        const grid = gridOf(kitchen.state);
        const cell = kitchenCellAt(grid, x, y, ROOM_CELL_PX);
        if (cell < 0) return false;
        // A gripped knife: a press on its board is a stroke, and the knife stays in hand.
        if (this.pointer.gripCell >= 0 && cell === this.pointer.gripCell) {
            this.cancel();
            this.downOn = cell;
            this.pointer.work(cell, true);
            return true;
        }
        const target = kitchenClickTarget(grid, cell);
        const at = kitchen.ownChef();
        if (!target || !at) return false;
        const plan = this.walk.start(grid, at, target);
        this.downOn = target.kind === 'station' ? target.cell : -1;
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
        if (!this.walk.active) return null;
        if (this.host.clickableKitchen() !== kitchen) {
            this.cancel();
            return null;
        }
        const at = kitchen.ownChef();
        if (!at) return null;
        const state = kitchen.state;
        const step = Math.floor(chefMoveSpeed(state.appliances, false) * (sprint ? BALANCE.restaurant.chefSprintMult : 1));
        const result = this.walk.steer(at, Math.floor(step / 2), nowMs);
        if (!result) return null;
        if (result.kind === 'walk') return result;
        this.hideMarker();
        const target = result.target;
        if (result.kind === 'arrived') {
            if (target.kind === 'station') this.use(kitchen, target);
            return { kind: 'stop', face: result.face };
        }
        // Held short: a station the chef is in reach of anyway is still used, as the square's walk-ups are.
        const grid = gridOf(state);
        if (target.kind === 'station' && cellChebyshev(grid, chefCell(grid, at), target.cell) <= BALANCE.restaurant.reachCells) {
            this.use(kitchen, target);
        }
        return { kind: 'stop', face: 0 };
    }

    /** Drop the walk (a key, the stick, a dialog): the chef stands where the next move read leaves it. */
    cancel(): void {
        this.walk.cancel();
        this.hideMarker();
    }

    /** A new service, the end of one, or the visit's: nothing walking, pressed or hovered. */
    reset(): void {
        this.cancel();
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
