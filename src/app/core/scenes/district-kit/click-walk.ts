import { BALANCE } from '../../../shared/config/balance.config';
import type { GroundPoint, StageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { walkUpReach } from './district-map';

/**
 * Click to walk on an outdoor map (owner 2026-11-20): "if the mouse isn't
 * hovering an interactive element, left click / right click should move my
 * pokemon to the place I have my mouse at (the shortest viable path while
 * respecting hitboxes). If clicking on something … your pokemon needs to
 * walk all the way to it before opening their dialogs / menus."
 *
 * This is the path and the steering, and nothing else. The path is
 * `StageGround.route`: A* over the walker's own collision (the obstacle
 * bodies the scene built for the player, tested against the walker's feet
 * box with slack), pulled tight to the fewest straight legs. So a click
 * walk goes where a cutscene's cast goes, and anywhere `station-reach.ts`'s
 * flood says a player can stand. A point nobody can stand on walks to the
 * nearest one that is (`route` ends on `nearest(to)`).
 *
 * The walker asks for a direction each frame (`steer`) only while no key or
 * stick is held; a held one cancels the walk (`HubWorldPlayer.update`). The
 * scene (`DistrictScene`) owns the click, the hit test, the marker and what
 * an arrival does. Phaser-free, so a spec walks it over a map's real
 * collision with a stand-in body.
 */

/** What the walker asks of a click walk each frame (`HubWorldPlayer.autoWalk`). */
export interface WalkerSteer {
    /** A walk is under way. */
    readonly active: boolean;
    /**
     * The direction to walk this frame, magnitude 0..1 of the walker's pace
     * (below 1 only for the last step onto a corner, so it lands on it
     * rather than past it). Null when there is no walk, or it just ended.
     */
    steer(at: GroundPoint, maxStepPx: number, nowMs: number): GroundPoint | null;
    /**
     * The point the walker is walking at now (the next corner, or the end),
     * read with no side effects: the walker shortens a physics step that
     * would carry it past this (`HubWorldPlayer`'s world-step clamp). Null
     * with no walk.
     */
    readonly aim?: GroundPoint | null;
    /** Drop the walk: a key or the stick was pressed, or a dialog took input. */
    cancel(): void;
}

/** Something clicked on, walked up to before it is used. */
export interface ClickWalkTarget {
    /** The walk-up key (`DistrictPromptTarget.key`): a station, an interactable or an exit's prompt. */
    key: string;
    /** Where its `[E]` prompt measures from. */
    point: GroundPoint;
    /** Its own walk-up reach, when nearer than the map's (`DistrictPromptTarget.reachPx`). */
    reachPx?: number;
}

/**
 * How a walk ended.
 * - `arrived`: a ground click, on its spot.
 * - `reached`: a target, in walk-up reach (`BALANCE.walkUpPromptRadiusPx`).
 * - `short`: a target the ground never gets in reach of (behind a wall
 *   nobody can walk round): the walker stopped as near as it could.
 * - `stuck`: something the path did not know about held the walker.
 */
export type ClickWalkEnd = 'arrived' | 'reached' | 'short' | 'stuck';

export interface ClickWalkOptions {
    target?: ClickWalkTarget;
    /** Called once when the walk ends by itself; never on a cancel or a replacement. */
    onEnd?: (end: ClickWalkEnd, at: GroundPoint) => void;
    /** Called once when the walk is cancelled or replaced. */
    onCancel?: () => void;
}

export class ClickWalk implements WalkerSteer {
    private legs: GroundPoint[] = [];
    private goal: GroundPoint | null = null;
    private target: ClickWalkTarget | null = null;
    private onEnd?: ClickWalkOptions['onEnd'];
    private onCancel?: ClickWalkOptions['onCancel'];
    /** The nearest the walker has been to the current leg, and when it got there. */
    private best = Infinity;
    private bestAt = Number.NaN;

    get active(): boolean {
        return this.goal !== null;
    }

    /** Where the walk ends: the spot it will stand on (the marker goes here). */
    get destination(): GroundPoint | null {
        return this.goal;
    }

    /** The corner or end the walk is heading for now (`WalkerSteer.aim`). */
    get aim(): GroundPoint | null {
        return this.goal ? this.legs[0] ?? null : null;
    }

    /** The walk-up key being walked to, or null for a ground click or no walk. */
    get targetKey(): string | null {
        return this.target?.key ?? null;
    }

    /**
     * Walk from `from` toward `to` over `ground`. With a target, `to` is its
     * point, and the walk stops as soon as it is close enough to use it.
     * Replaces any walk under way. Returns the spot the walk ends on.
     */
    start(ground: Pick<StageGround, 'route'>, from: GroundPoint, to: GroundPoint, options: ClickWalkOptions = {}): GroundPoint {
        this.cancel();
        const legs = ground.route(from, to);
        this.legs = legs.length > 0 ? legs : [{ x: from.x, y: from.y }];
        this.goal = this.legs[this.legs.length - 1];
        this.target = options.target ?? null;
        this.onEnd = options.onEnd;
        this.onCancel = options.onCancel;
        this.best = Infinity;
        this.bestAt = Number.NaN;
        return this.goal;
    }

    cancel(): void {
        if (!this.active) return;
        const onCancel = this.onCancel;
        this.clear();
        onCancel?.();
    }

    steer(at: GroundPoint, maxStepPx: number, nowMs: number): GroundPoint | null {
        if (!this.goal) return null;
        const tuning = BALANCE.clickWalk;
        if (this.target && dist(at, this.target.point) <= interactStop(this.target)) return this.end('reached', at);
        // Corners and the end are each met within `arrivePx`; the step onto
        // one is shortened to land on it, so nothing overshoots into a wall.
        while (this.legs.length > 0 && dist(at, this.legs[0]) <= tuning.arrivePx) {
            this.legs.shift();
            this.best = Infinity;
            this.bestAt = Number.NaN;
        }
        const next = this.legs[0];
        if (!next) return this.end(this.finish(at), at);
        const d = dist(at, next);
        // Progress is judged per leg: a body that has not got any nearer to
        // the corner it is walking at for `stuckMs` is being held.
        if (d < this.best - tuning.stuckProgressPx || Number.isNaN(this.bestAt)) {
            this.best = d;
            this.bestAt = nowMs;
        } else if (nowMs - this.bestAt >= tuning.stuckMs) {
            // A target is still used if the walker was held inside its reach.
            return this.end(this.target ? this.finish(at) : 'stuck', at);
        }
        const scale = maxStepPx > 0 ? Math.min(1, d / maxStepPx) : 1;
        return { x: ((next.x - at.x) / d) * scale, y: ((next.y - at.y) / d) * scale };
    }

    /** At the end of the legs: a ground spot is arrived at; a target is in reach or it is not. */
    private finish(at: GroundPoint): ClickWalkEnd {
        if (!this.target) return 'arrived';
        return dist(at, this.target.point) <= walkUpReach(this.target, BALANCE.walkUpPromptRadiusPx) ? 'reached' : 'short';
    }

    private end(end: ClickWalkEnd, at: GroundPoint): null {
        const onEnd = this.onEnd;
        this.clear();
        onEnd?.(end, at);
        return null;
    }

    private clear(): void {
        this.legs = [];
        this.goal = null;
        this.target = null;
        this.onEnd = undefined;
        this.onCancel = undefined;
        this.best = Infinity;
        this.bestAt = Number.NaN;
    }
}

/**
 * How near a target the walk stops: `BALANCE.clickWalk.interactStopPx`, or
 * a few px inside a target's own smaller reach (the square's bulletin
 * board's), so the walk ends where the prompt offers it.
 */
export function interactStop(target: Pick<ClickWalkTarget, 'reachPx'>): number {
    const { interactStopPx, reachMarginPx } = BALANCE.clickWalk;
    const reach = walkUpReach(target, BALANCE.walkUpPromptRadiusPx);
    return Math.min(interactStopPx, Math.max(0, reach - reachMarginPx));
}

function dist(a: GroundPoint, b: GroundPoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The bits of a Phaser pointer a press is judged on. */
export interface WalkPressPointer {
    button: number;
    wasTouch?: boolean;
    /** The element the press landed on (`Pointer.downElement`). */
    downElement?: unknown;
}

/**
 * Is this press one that walks? A left or a right click, or a tap, on the
 * game canvas itself. Anything drawn over the canvas (the HUD, the chat, a
 * dialog, the touch deck) is the press's target instead, and keeps it.
 */
export function isWalkPress(pointer: WalkPressPointer, canvas: unknown): boolean {
    if (!pointer.wasTouch && pointer.button !== 0 && pointer.button !== 2) return false;
    const target = pointer.downElement;
    return target === undefined || target === null || target === canvas;
}

/**
 * May this press walk to bare ground? A finger always may; the mouse only
 * while Settings → Controls says so (`UiSettingsService.mouseWalk`, owner
 * 2026-12-29). The ways out (a road, a door out, a dungeon's stairs) count
 * as ground: a stray click must not leave the map. Somebody or something
 * clicked on is walked up to and used either way.
 */
export function pressWalksGround(pointer: Pick<WalkPressPointer, 'wasTouch'>, mouseWalk: boolean): boolean {
    return pointer.wasTouch === true || mouseWalk;
}

/** A box in world px, edges inclusive. */
export interface ClickBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** One thing a click might mean: its walk-up key and point, and the box it is drawn in, if any. */
export interface ClickCandidate extends ClickWalkTarget {
    box?: ClickBox | null;
    /**
     * How near its point a click means it, when not `pickClickTarget`'s
     * `hitRadiusPx`: a walk-up painted on the map, with no body to hit and a
     * reach sized to its art (the square's bulletin board), is hit across
     * that reach (owner 2026-12-03: a player standing in front of it must not
     * take a click on its art).
     */
    hitRadiusPx?: number;
}

/**
 * What a click at `at` is on: a candidate whose drawn box holds it, or
 * whose point is within `hitRadiusPx` of it (its own, where it has one);
 * the one whose point is nearest the click when several are. Null for bare
 * ground.
 */
export function pickClickTarget(
    at: GroundPoint,
    candidates: readonly ClickCandidate[],
    hitRadiusPx: number = BALANCE.clickWalk.targetHitRadiusPx,
): ClickWalkTarget | null {
    let best: ClickCandidate | null = null;
    let bestD = Infinity;
    for (const candidate of candidates) {
        const d = dist(at, candidate.point);
        const box = candidate.box;
        const inBox = !!box && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
        if (!inBox && d > (candidate.hitRadiusPx ?? hitRadiusPx)) continue;
        if (d < bestD) {
            best = candidate;
            bestD = d;
        }
    }
    return best ? { key: best.key, point: { x: best.point.x, y: best.point.y } } : null;
}

/** Canvases whose context menu is already turned off: a right click walks there. */
const quietCanvases = new WeakSet<object>();

/**
 * A right click walks, so the browser's context menu stays shut over the
 * game canvas. Once per canvas, however many visits ask.
 */
export function suppressCanvasContextMenu(canvas: EventTarget | null | undefined): void {
    if (!canvas || quietCanvases.has(canvas)) return;
    quietCanvases.add(canvas);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
}
