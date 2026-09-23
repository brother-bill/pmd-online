/**
 * The Phaser- and three-free half of the `?fishing3d=1` spike (doc 44 §9).
 *
 * THROWAWAY. Everything under `features/fishing-3d-spike/` exists to answer
 * doc 44's questions (does a PMD sprite read in 3D, what does three cost,
 * what frame rate does a phone get) and is deleted or rewritten by ticket
 * F3D-1 if the owner says go. The math here is the part worth keeping, which
 * is why it is separate and has a spec.
 */

/** PMD SpriteCollab row order — the `NNN` in `Idle-Anim_NNN_FFF.png`. */
export const PMD_DIRECTIONS = [
    'down',
    'down-right',
    'right',
    'up-right',
    'up',
    'up-left',
    'left',
    'down-left',
] as const;

export type PmdDirection = (typeof PMD_DIRECTIONS)[number];

const SECTOR = Math.PI / 4;

/** Signed difference a - b folded into (-PI, PI]. */
function angleDelta(a: number, b: number): number {
    let d = (a - b) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d <= -Math.PI) d += 2 * Math.PI;
    return d;
}

/** Screen angle (x right, y DOWN) at the centre of a PMD row. */
function rowAngle(row: number): number {
    return (2 - row) * SECTOR;
}

/**
 * Which of the eight PMD rows shows a Pokemon facing `facing` (world XZ) to a
 * camera looking along `camForward` (world XZ, need not be normalised).
 *
 * The sprite sheets are drawn for a top-down camera: "up" means walking away
 * from the viewer, "down" towards them. So the facing vector is projected
 * into the camera's frame — its component along the camera's right is screen
 * x, its component along the camera's forward is "away", which is screen -y.
 *
 * `previous` adds hysteresis: the current row is kept until the view is
 * `hysteresisRad` past the sector edge, so an orbit that parks on a boundary
 * does not flicker between two rows every frame.
 */
export function pmdDirectionForView(
    facing: { x: number; z: number },
    camForward: { x: number; z: number },
    previous?: number,
    hysteresisRad = 0.09,
): number {
    const len = Math.hypot(camForward.x, camForward.z) || 1;
    const cx = camForward.x / len;
    const cz = camForward.z / len;
    // three's camera right for a forward (cx, 0, cz) is forward x up = (-cz, 0, cx).
    const screenX = facing.x * -cz + facing.z * cx;
    const away = facing.x * cx + facing.z * cz;
    const angle = Math.atan2(-away, screenX);

    if (previous !== undefined && previous >= 0 && previous < 8) {
        if (Math.abs(angleDelta(angle, rowAngle(previous))) <= SECTOR / 2 + hysteresisRad) {
            return previous;
        }
    }
    const row = 2 - Math.round(angle / SECTOR);
    return ((row % 8) + 8) % 8;
}

/**
 * The frame of a PMD animation playing for `elapsedMs`, looping.
 * `durations` are SpriteCollab ticks — 1/60 s each, the unit AnimData.xml
 * and the manifest both use.
 */
export function pmdFrameAt(durations: readonly number[], elapsedMs: number): number {
    if (durations.length === 0) return 0;
    const tickMs = 1000 / 60;
    const total = durations.reduce((sum, d) => sum + d, 0) * tickMs;
    if (total <= 0) return 0;
    let t = ((elapsedMs % total) + total) % total;
    for (let i = 0; i < durations.length; i++) {
        t -= durations[i] * tickMs;
        if (t < 0) return i;
    }
    return durations.length - 1;
}

/**
 * Whole screen pixels per sprite texel for a billboard `distance` away.
 *
 * Pixel art only stays crisp when each texel covers an integer block of
 * pixels. The perspective size of one texel is computed, then rounded — so a
 * zoom changes the sprite's size in whole steps rather than smearing it
 * across fractional ones. Never below 1: a sprite smaller than its own art
 * drops texels, which reads worse than being a little too big.
 */
export function integerTexelScale(
    worldPerTexel: number,
    distance: number,
    fovYRad: number,
    viewportHeightPx: number,
): number {
    const worldPerScreen = 2 * Math.max(distance, 1e-3) * Math.tan(fovYRad / 2);
    const px = (worldPerTexel / worldPerScreen) * viewportHeightPx;
    return Math.max(1, Math.round(px));
}

/**
 * Timing-bar marker position in [0, 1] after `elapsedMs`: a ping-pong sweep,
 * bottom to top in `sweepMs` and back. Linear on purpose — an eased marker
 * spends more time near the ends and makes the window's real width depend
 * on where the zone sits.
 */
export function timingMarker(elapsedMs: number, sweepMs: number): number {
    if (sweepMs <= 0) return 0.5;
    const phase = ((elapsedMs / sweepMs) % 2 + 2) % 2;
    return phase <= 1 ? phase : 2 - phase;
}

/**
 * Half-height of the green zone. The accessibility scale widens the ZONE,
 * not the sweep time, so at a fixed sweep the time window grows by exactly
 * the same factor (doc 44 §4.4). Capped at the whole bar.
 */
export function timingZoneHalf(zoneFraction: number, windowScale: number): number {
    return Math.min(0.5, (zoneFraction * Math.max(windowScale, 0)) / 2);
}

/** Whether a stop at `marker` lands in a zone centred on the bar. */
export function timingHit(marker: number, zoneHalf: number): boolean {
    return Math.abs(marker - 0.5) <= zoneHalf;
}

/** The time window the zone gives, in ms, for one pass of the marker. */
export function timingWindowMs(sweepMs: number, zoneHalf: number): number {
    return sweepMs * 2 * zoneHalf;
}
