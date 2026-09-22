/**
 * The walking Pokémon's Arcade body — where its feet are, on ANY frame size.
 *
 * ## The bug this exists to kill
 *
 * `HubWorldPlayer` used to say `setSize(16,16); setOffset(8,16)` in two
 * places. Both numbers are texture-space, and both only work on a 32×32
 * frame: Arcade puts the body at
 *
 *     body.x = sprite.x + scaleX * (offset.x - sprite.displayOriginX)
 *
 * (`Body.updateFromGameObject`, re-run EVERY frame), and `displayOriginX` is
 * half the frame — 16 on a 32px frame, where `offset.x = 8` lands the 16×16
 * box centred on `sprite.x`. PMDO frames are per-species AND per-animation:
 * Articuno's Walk frame is 88×88, so the same offset put its collider
 * `88/2 - 16 = 28px` LEFT of the sprite and 28px above its feet. That is one
 * bug wearing two hats — the player could not reach Kecleon (the walk-up
 * prompt measures from `sprite.x/y`, `district.scene.ts`, while the body that
 * decides where you can stand was a body-width away), and walls "nobody was
 * touching" stopped them, because the displaced box met scenery the sprite
 * was clear of.
 *
 * ## The invariant
 *
 * The feet box is `WALKER_BODY_PX` square, its TOP edge at `sprite.y` and its
 * centre on `sprite.x` — the same box the 32×32 case always had, now derived
 * rather than assumed. Everything downstream already models the walker that
 * way and none of it had to change: `WALKER_FEET_DY` (district-plumbing) sorts
 * a walker by `sprite.y + 16`, `SWAP_BODY_PX` (keeper-swap) overlaps two 16px
 * footprints, and `station-reach.ts` floods with a 16×16 box centred at
 * `(x, y + 8)`.
 *
 * Deriving the box from the frame rather than measuring the FOOTPRINT from it
 * is the same call `WALKER_FEET_DY` documents: a frame grows because some
 * attack animation needed the room, so a measured footprint would change
 * under a player mid-stride — and "can I stand here" would depend on which
 * animation was showing.
 *
 * Free of Phaser on purpose: every rule below is arithmetic on numbers, so
 * `walker-body.spec.ts` drives it without a game and `station-reach.ts` can
 * flood a map with the box the game will really use.
 */

/** The walker's Arcade body: a 16×16 feet box, whatever the sprite. */
export const WALKER_BODY_PX = 16;

/** Sprite position → body CENTRE, on any frame. The box's top is `sprite.y`. */
export const WALKER_BODY_DY = WALKER_BODY_PX / 2;

/** Default Phaser origin for `scene.add.sprite` — centred in the frame. */
const DEFAULT_ORIGIN = 0.5;

/** What this module needs off a sprite; Phaser's `Sprite` satisfies it. */
export interface WalkerFrame {
    displayOriginX: number;
    displayOriginY: number;
}

/** The `body.setOffset` a frame with this display origin needs. */
export function walkerBodyOffset(frame: WalkerFrame): { x: number; y: number } {
    // body.x = sprite.x + scale * (offset.x - displayOriginX), and we want the
    // box centred on sprite.x → offset.x = displayOriginX - half the box.
    // Vertically we want its TOP at sprite.y → offset.y = displayOriginY.
    // Scale cancels: the body's width scales with it (`Body.setSize`).
    return { x: frame.displayOriginX - WALKER_BODY_DY, y: frame.displayOriginY };
}

/** Where the body's centre lands relative to the sprite, for a frame. */
export interface WalkerBodyBox {
    /** Body centre minus sprite position, in px. */
    dx: number;
    dy: number;
    /** Half the box, in px — Arcade's own `halfWidth`/`halfHeight`. */
    halfWidth: number;
    halfHeight: number;
}

/**
 * The box a frame of this size actually produces, worked forward from
 * Arcade's own formula — NOT restated from the invariant above.
 *
 * That is the whole point of it existing: feed it the biggest and the
 * smallest frame in the roster and the answers have to be identical, which is
 * the regression `station-reach`'s largest-frame run and `walker-body.spec`
 * both assert. A body that went back to being frame-relative would move `dx`
 * and every one of those goes red.
 */
export function walkerBodyBox(
    frameWidth: number,
    frameHeight: number,
    origin = DEFAULT_ORIGIN,
): WalkerBodyBox {
    const frame = {
        displayOriginX: frameWidth * origin,
        displayOriginY: frameHeight * origin,
    };
    const offset = walkerBodyOffset(frame);
    return {
        dx: offset.x - frame.displayOriginX + WALKER_BODY_DY,
        dy: offset.y - frame.displayOriginY + WALKER_BODY_DY,
        halfWidth: WALKER_BODY_DY,
        halfHeight: WALKER_BODY_DY,
    };
}

/** The Arcade surface `fitWalkerBody` drives. */
export interface WalkerBody {
    setSize(width: number, height: number, center?: boolean): unknown;
    setOffset(x: number, y: number): unknown;
}

/**
 * Point a walker's body at its feet, for the frame it is showing NOW.
 *
 * Called on creation and once per update: a PMD sprite's frame size changes
 * with its ANIMATION (`AnimData.xml` gives Idle, Walk and every attack their
 * own `FrameWidth`), so a one-shot fit at creation would be stale the first
 * time the leader swung at something — and at creation the sprite is still on
 * Phaser's `__MISSING` frame anyway, because the atlas lands later.
 *
 * `state` is the caller's memo; the fit is skipped when nothing moved, since
 * `setOffset` runs per walker per frame and Arcade re-reads the offset every
 * step regardless.
 */
export function fitWalkerBody(
    frame: WalkerFrame,
    body: WalkerBody,
    state?: { x: number; y: number },
): { x: number; y: number } {
    const offset = walkerBodyOffset(frame);
    if (state && state.x === offset.x && state.y === offset.y) return offset;
    // `center: false` — the centred default would overwrite the offset with a
    // frame-centred one, which is the frame-relative body this file replaces.
    body.setSize(WALKER_BODY_PX, WALKER_BODY_PX, false);
    body.setOffset(offset.x, offset.y);
    return offset;
}
