import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import {
    COLUMN_FADE_MS,
    COLUMN_FLASH_FRAME,
    COLUMN_FLASH_MS,
    COLUMN_FPS,
    COLUMN_HOLD_MS,
    COLUMN_LIFT_TILES,
    COLUMN_VFX,
    type ColumnEvent,
} from '../../../../shared/config/column-vfx.config';
import { BEAM_HOLD_MS } from '../../config/beam-vfx.config';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import type { GridPosition } from '../../../../shared/types/grid';

/** The `AppEvents.PLAY_BEAM` payload, named so handlers can spell it. */
export type PlayBeamEvent = EventMap[typeof AppEvents.PLAY_BEAM];

/**
 * Columns of light (doc 30 §3.3, ticket A5) — the ONE emitter.
 *
 * A column is an ordinary `PLAY_BEAM` drawn straight down onto a tile, so it
 * replays on a peer through the same channel a Hyper Beam does and needs no
 * second event, no second renderer and no sprite of ours on their client.
 * That is the whole reason arrivals are modelled as beams rather than as a
 * bespoke tween: the geometry is two tiles and a key, which fits on the wire.
 *
 * Nothing here touches Phaser — `emitColumn` is callable from the turn
 * engine, from an item handler and from an Angular dialog alike, which is
 * where most of these sites actually live.
 */

/** Lift a tile into the source end of its column shaft. */
export function columnSource(tile: GridPosition): GridPosition {
    return { x: tile.x, y: tile.y - COLUMN_LIFT_TILES };
}

/**
 * Fill in a `PLAY_BEAM` payload's optional geometry (see event-types.ts):
 * a missing `to` anchors on the scene's own player, a missing `from` is the
 * column shaft above `to`. Returns null when neither the payload nor the
 * scene can name a tile — a beam with nowhere to land is skipped, never
 * drawn at the origin.
 */
export function resolveBeamGeometry(
    data: Pick<PlayBeamEvent, 'from' | 'to' | 'column'>,
    playerTile?: () => GridPosition | null | undefined,
): { from: GridPosition; to: GridPosition } | null {
    const to = data.to ?? playerTile?.() ?? null;
    if (!to) return null;
    const from = data.from ?? (data.column ? columnSource(to) : null);
    if (!from) return null;
    return { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
}

/**
 * The bolt (or whatever `StatusMeta.beam` names) that plays as a status
 * lands, straight down onto its victim — doc 30 §3.3's `Lightning_RSE` for
 * paralysis. A no-op for the statuses that arrive quietly.
 *
 * It lives here, next to the columns, rather than inside `StatusEngine.apply`
 * for one hard reason: that module must stay free of `EventBus`, which pulls
 * the real Phaser bundle in and cannot boot under jsdom, and almost every
 * spec in the suite imports it transitively. So the three callers that
 * actually apply statuses — the turn engine, the trap handler, the item
 * handler — each reach for this after a successful apply.
 */
export function emitStatusBeam(beamKey: string | undefined, at: GridPosition): void {
    if (!beamKey) return;
    EventBus.emit(AppEvents.PLAY_BEAM, {
        key: beamKey,
        from: columnSource(at),
        to: { x: at.x, y: at.y },
        column: true,
        holdMs: BEAM_HOLD_MS,
    });
}

export interface ColumnOptions {
    /**
     * The tile the column lands on. Omit to anchor on the receiving scene's
     * own player — what a dialog (the Luminous Spring) has to do, since it
     * knows the roster and not the map.
     */
    at?: GridPosition;
    /** Test seam; defaults to the app's reduced-motion opt-out. */
    reducedMotion?: boolean;
}

/**
 * Play the column for `event`. Returns the payload that was emitted, so a
 * spec can assert the colour without standing up an EventBus listener.
 *
 * Under reduced motion the 14-frame rise collapses to one still frame held
 * for a moment (`COLUMN_FLASH_*`) — the event still fires, because the
 * column is how several of these sites SAY something happened.
 */
export function emitColumn(event: ColumnEvent, opts: ColumnOptions = {}): PlayBeamEvent {
    const spec = COLUMN_VFX[event];
    const reduced = opts.reducedMotion ?? prefersReducedMotion();
    const payload: PlayBeamEvent = {
        key: spec.key,
        column: true,
        ...(opts.at ? { to: { x: opts.at.x, y: opts.at.y }, from: columnSource(opts.at) } : {}),
        fps: COLUMN_FPS,
        holdMs: reduced ? COLUMN_FLASH_MS : COLUMN_HOLD_MS,
        ...(reduced ? { flashFrame: COLUMN_FLASH_FRAME } : {}),
    };
    EventBus.emit(AppEvents.PLAY_BEAM, payload);
    return payload;
}

/** The narrow slice of a Phaser sprite the fade needs — specs fake it. */
export interface ColumnFadeTarget {
    alpha: number;
}

/**
 * The one tween the fade needs, spelled concretely so a real
 * `Phaser.Scene` satisfies it structurally (a `Record<string, unknown>`
 * config does not — Phaser's own overload is narrower than that).
 */
export interface ColumnFadeScene {
    tweens: {
        add(config: { targets: object; alpha: number; duration: number; ease: string }): unknown;
    };
}

/**
 * Ride the sprite's own alpha with the column: 0→1 on an arrival, 1→0 on a
 * departure (doc 30 §3.3). Reduced motion sets the END state immediately —
 * a fade IS motion, and a player who asked for less of it still has to be
 * able to see who is standing there.
 *
 * Returns whether a tween was started, which is what specs assert on.
 */
export function fadeSpriteForColumn(
    scene: ColumnFadeScene | null | undefined,
    sprite: ColumnFadeTarget | null | undefined,
    event: ColumnEvent,
    opts: { reducedMotion?: boolean; durationMs?: number } = {},
): boolean {
    if (!sprite) return false;
    const arriving = COLUMN_VFX[event].direction === 'arrival';
    const end = arriving ? 1 : 0;
    if (opts.reducedMotion ?? prefersReducedMotion()) {
        sprite.alpha = end;
        return false;
    }
    sprite.alpha = arriving ? 0 : 1;
    if (!scene) {
        sprite.alpha = end;
        return false;
    }
    scene.tweens.add({
        targets: sprite,
        alpha: end,
        duration: opts.durationMs ?? COLUMN_FADE_MS,
        ease: 'Linear',
    });
    return true;
}
