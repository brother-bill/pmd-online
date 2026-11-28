/**
 * Who stands in the link preview's square, where, and the rules a spot has
 * to keep (see README.md in this folder).
 *
 * Points are square-v5 WORLD px, the frame `square-v5.json` (the live
 * contract on the CDN) is drawn in: a ghost's `(x, y)` is its sprite's
 * center, and its feet are the walker's body box, 16x16 centered on
 * `(x, y + 8)` (`walkerBodyBox`, `src/app/shared/class/walker-body.ts`).
 * Nothing here is Phaser or the page; `placementProblems` is pure, so the
 * crowd is checked against the contract before a browser is launched.
 */

/**
 * The map rect the plaza shot keeps, at `PLAZA_ZOOM` screen px per art px:
 * exactly 1200x630 once drawn. The forest edge and the hedges fill the upper
 * third (behind the logo), the three lit houses the middle, the cross of the
 * plaza and its lamps the bottom.
 */
export const PLAZA_FRAME = { x: 204, y: 80, width: 600, height: 315 };
export const PLAZA_ZOOM = 2;

/** The hour the square is pinned to: lamps and windows lit, the night tint on. */
export const NIGHT_HOUR = 21.5;

/**
 * How much room each body takes, as a radius in world px, for the
 * no-overlap rule between two members of the crowd (the sprites' own frames
 * differ by species, from Pichu's to Lugia's).
 */
export const SIZE_RADIUS = { small: 12, medium: 15, large: 22 };

/**
 * The player's own walker, parked out of the frame on the south road. Every
 * station and every ghost within the walk-up radius of the walker puts an
 * `[E]` over it, so the walker cannot stand in the crowd; the one in front
 * of the medallion is a ghost like the rest.
 */
export const WALKER = { species: 'Pikachu', x: 504, y: 620, size: 'small' };

/**
 * The crowd: starters, fan favorites and two legendaries (Suicune and Mew),
 * facing every way, on the road, the plaza and the lawns in front of the
 * houses. `dir` is a `Direction8`.
 */
export const CROWD = [
    // the west road
    { species: 'Charmander', x: 236, y: 312, dir: 'right', size: 'small' },
    { species: 'Bulbasaur', x: 268, y: 320, dir: 'down-right', size: 'small' },
    { species: 'Squirtle', x: 316, y: 306, dir: 'down', size: 'small' },
    { species: 'Eevee', x: 352, y: 322, dir: 'right', size: 'small' },
    { species: 'Riolu', x: 400, y: 304, dir: 'down-right', size: 'small' },
    // the plaza
    { species: 'Pikachu', x: 504, y: 336, dir: 'down', size: 'small' },
    { species: 'Lucario', x: 460, y: 306, dir: 'down-right', size: 'medium' },
    { species: 'Gengar', x: 548, y: 306, dir: 'down-left', size: 'medium' },
    { species: 'Suicune', x: 446, y: 346, dir: 'right', size: 'large' },
    { species: 'Snorlax', x: 562, y: 348, dir: 'down-left', size: 'large' },
    { species: 'Mew', x: 446, y: 268, dir: 'down-right', size: 'small' },
    // the east road
    { species: 'Chikorita', x: 612, y: 312, dir: 'left', size: 'small' },
    { species: 'Cyndaquil', x: 648, y: 322, dir: 'down', size: 'small' },
    { species: 'Totodile', x: 684, y: 306, dir: 'down-left', size: 'small' },
    { species: 'Gardevoir', x: 724, y: 314, dir: 'down', size: 'medium' },
    { species: 'Piplup', x: 764, y: 322, dir: 'left', size: 'small' },
    // the lawns
    { species: 'Mudkip', x: 316, y: 350, dir: 'up-right', size: 'small' },
    { species: 'Torchic', x: 358, y: 352, dir: 'up-left', size: 'small' },
    { species: 'Treecko', x: 652, y: 348, dir: 'up', size: 'small' },
    { species: 'Umbreon', x: 756, y: 348, dir: 'left', size: 'small' },
];

/** How close a body may stand to a station point (a door, a counter, a sign). */
export const STATION_CLEARANCE = 36;

function bodyBox(point) {
    return { x: point.x - 8, y: point.y, width: 16, height: 16 };
}

function intersects(a, b) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Every rule a crowd breaks on `contract` (`square-v5.json`): a body box on
 * a collider, a body at a station's door or counter, two bodies overlapping,
 * or a body outside `frame`. An empty list is a crowd that may be shot.
 *
 * `standing` are the bodies the square puts up itself (its townsfolk,
 * `__pmdTestApi.squareTownsfolk()`), which nobody in the crowd may overlap
 * either; they are read off the live scene, so the capture checks twice.
 */
export function placementProblems(contract, crowd, { frame = PLAZA_FRAME, standing = [] } = {}) {
    const problems = [];
    const colliders = (contract.colliders ?? []).map(([x, y, width, height]) => ({ x, y, width, height }));
    const stations = Object.entries(contract.stations ?? {}).map(([id, point]) => ({ id, x: point.x, y: point.y }));
    crowd.forEach((member, i) => {
        const name = member.species;
        const box = bodyBox(member);
        if (colliders.some(rect => intersects(box, rect))) problems.push(`${name} stands on a collider at ${member.x},${member.y}`);
        for (const station of stations) {
            if (Math.hypot(member.x - station.x, member.y - station.y) < STATION_CLEARANCE) {
                problems.push(`${name} stands at the ${station.id} station`);
            }
        }
        const r = SIZE_RADIUS[member.size] ?? SIZE_RADIUS.medium;
        if (member.x - r < frame.x || member.x + r > frame.x + frame.width || member.y - 2 * r < frame.y || member.y + 16 > frame.y + frame.height) {
            problems.push(`${name} is outside the frame`);
        }
        for (const other of [...crowd.slice(i + 1), ...standing]) {
            const gap = Math.hypot(member.x - other.x, member.y - other.y);
            const need = r + (SIZE_RADIUS[other.size] ?? SIZE_RADIUS.medium);
            if (gap < need) problems.push(`${name} and ${other.species ?? other.id} overlap (${gap.toFixed(1)} < ${need})`);
        }
    });
    return problems;
}

/**
 * The screen rect (canvas px) of a map rect under a camera, from
 * `__pmdTestApi.cameraFrame()`'s `worldView` and `zoom`. Rounded, because a
 * crop has to land on whole pixels; `exact` says whether it already did.
 */
export function screenRect(frame, worldView, zoom) {
    const x = (frame.x - worldView.x) * zoom;
    const y = (frame.y - worldView.y) * zoom;
    const rect = { x: Math.round(x), y: Math.round(y), width: Math.round(frame.width * zoom), height: Math.round(frame.height * zoom) };
    return { ...rect, exact: Math.abs(rect.x - x) < 0.01 && Math.abs(rect.y - y) < 0.01 };
}
