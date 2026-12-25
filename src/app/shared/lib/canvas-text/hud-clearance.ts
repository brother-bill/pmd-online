/**
 * Canvas lines a DOM readout must never sit on (owner 2026-11-06: in the
 * square on an iPhone the hub clock covered what the characters were saying).
 *
 * The DOM HUD is stacked over the canvas, so no z-index can put a readout
 * UNDER a speech bubble the game draws: the bubble is canvas pixels. What
 * the readout can do is step aside, and for that it has to know where the
 * bubbles are on screen. A bubble claims clearance for its box while it
 * lives (`createSpeechBubble` does it for every bubble, chatter and chat
 * alike), and a readout asks `clearanceBoxes(game)` once a rendered frame
 * (`onRenderedFrame`) whether any of them overlaps it.
 *
 * Claims are kept per game (a WeakMap on the `Phaser.Game`), never in a
 * process-wide set: a second game, or a spec's fake scene, is a different
 * screen with different bubbles (the sprite refcount rule, CLAUDE.md
 * "Specs share module singletons").
 */

/** A box in viewport CSS px, as `getBoundingClientRect` reports one. */
export interface ScreenBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** A box in world px, in the claiming scene's main camera. */
export interface WorldBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** The camera facts the world → screen conversion reads. */
interface CameraLike {
    x?: number;
    y?: number;
    zoom?: number;
    worldView?: { x: number; y: number };
}

interface SceneLike {
    game?: unknown;
    sys?: { game?: unknown; isActive?(): boolean; isVisible?(): boolean };
    cameras?: { main?: CameraLike };
}

interface GameLike {
    canvas?: { getBoundingClientRect(): { left: number; top: number } };
    scale?: { displayScale?: { x?: number; y?: number } };
    events?: {
        on(event: string, fn: () => void): unknown;
        off(event: string, fn: () => void): unknown;
    };
}

/**
 * What a claim is for: a `line` somebody is saying (the readout leaves until
 * it is gone), or a `sight`, a picture that hangs there for the whole visit
 * (the Guild's banner in the hall), which a readout takes another place for.
 */
export type ClearanceKind = 'line' | 'sight';

interface Claim {
    scene: SceneLike;
    kind: ClearanceKind;
    box: () => WorldBox | null;
}

/** `Phaser.Core.Events.POST_RENDER`, by value: this module imports no Phaser. */
const POST_RENDER = 'postrender';

const claims = new WeakMap<object, Set<Claim>>();

function gameOfScene(scene: SceneLike): unknown {
    return scene.game ?? scene.sys?.game;
}

/**
 * Keep DOM readouts off `box` (world px, read live each frame) while the
 * claim stands. Returns the release; releasing twice is harmless.
 */
export function claimHudClearance(scene: unknown, box: () => WorldBox | null, kind: ClearanceKind = 'line'): () => void {
    const game = gameOfScene(scene as SceneLike);
    if (!game || typeof game !== 'object') return () => undefined;
    const claim: Claim = { scene: scene as SceneLike, kind, box };
    let set = claims.get(game);
    if (!set) {
        set = new Set();
        claims.set(game, set);
    }
    set.add(claim);
    return () => void claims.get(game)?.delete(claim);
}

/** How many claims stand on `game` — for specs and the test API. */
export function hudClearanceCount(game: unknown): number {
    return game && typeof game === 'object' ? (claims.get(game)?.size ?? 0) : 0;
}

/**
 * Every box claimed for `kind` on `game` that is on screen now, in viewport CSS px.
 * A claim on a scene that is asleep or hidden is not on screen.
 */
export function clearanceBoxes(game: unknown, kind: ClearanceKind = 'line'): ScreenBox[] {
    if (!game || typeof game !== 'object') return [];
    const set = claims.get(game);
    if (!set || set.size === 0) return [];
    const g = game as GameLike;
    const sx = g.scale?.displayScale?.x;
    const sy = g.scale?.displayScale?.y ?? sx;
    if (!sx || !sy || !Number.isFinite(sx) || !Number.isFinite(sy)) return [];
    const canvas = g.canvas?.getBoundingClientRect();
    if (!canvas) return [];
    const boxes: ScreenBox[] = [];
    for (const { scene, kind: claimed, box } of set) {
        if (claimed !== kind) continue;
        if (scene.sys?.isActive?.() === false || scene.sys?.isVisible?.() === false) continue;
        const camera = scene.cameras?.main;
        const view = camera?.worldView;
        const zoom = camera?.zoom;
        if (!view || !zoom) continue;
        const world = box();
        if (!world) continue;
        // World px → game px through the camera, then game px → CSS px by
        // the canvas's display scale (`cssPxPerGamePx`'s 1 / displayScale).
        const gx = (camera.x ?? 0) + (world.left - view.x) * zoom;
        const gy = (camera.y ?? 0) + (world.top - view.y) * zoom;
        const left = canvas.left + gx / sx;
        const top = canvas.top + gy / sy;
        boxes.push({ left, top, right: left + (world.width * zoom) / sx, bottom: top + (world.height * zoom) / sy });
    }
    return boxes;
}

/** Do two boxes share any area? Touching edges do not. */
export function boxesOverlap(a: ScreenBox, b: ScreenBox): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Run `fn` after every frame `game` renders. Returns the unsubscribe. */
export function onRenderedFrame(game: unknown, fn: () => void): () => void {
    const events = (game as GameLike | null | undefined)?.events;
    if (!events) return () => undefined;
    events.on(POST_RENDER, fn);
    return () => void events.off(POST_RENDER, fn);
}
