import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import SQUARE from '../../../../../public/maps/square.json';
import { ANIMATED_OBJECTS } from '../../../shared/config/animated-objects.config';
import { DISTRICT_DEPTHS } from '../district-kit/district-plumbing';
import {
    AMBIENT_DEPTH,
    HUB_AMBIENT_PROPS,
    WALKER_FEET_DY,
    ambientPropDepth,
    ambientWalkerDepth,
} from './hub-ambient-props';
import { SQUARE_STATIONS, VISITOR_POINT } from '../../../features/town/scenes/hub-world/square-stations';

/**
 * Where the square's scenery stands (design doc 30 §3.2, ticket A6).
 *
 * The ambient props have no behaviour, so nothing about them can be wrong at
 * runtime in a way that throws — a flower placed inside the Kecleon roof, or
 * a shimmer ring on the grass beside the pond, just looks wrong to whoever
 * walks past. That is a class of bug a playtest catches and a test suite
 * normally does not, so the two things that CAN be checked offline are:
 *
 *  1. the geometry, against the shipped `obstacles` layer — the same fixture
 *     `hub-station-reach.spec.ts` flood-fills, frozen by
 *     `pnpm run emit:map-obstacles hub`. A `ground` prop must be clear of every
 *     collider; a `water` prop must be inside one (the river IS a collider),
 *     which is what keeps the pond's cradle off the bank.
 *  2. the art, against the frozen `objects/manifest.json` — a prop naming a
 *     key that is a still square would mount a sprite that never moves.
 *
 * Station coordinates come from `square-stations.ts`, which doc 32 §6 H4
 * lifted out of the scene when the square was rebased onto `DistrictScene`.
 * They used to be read out of `hub-world.scene.ts` by regex, because the
 * table was a private field on a Phaser class whose constructor is full of DI.
 */

/**
 * How close a prop may stand to a station point. A station is an NPC sprite
 * (32px), its name label above it, and a 56px walk-up radius; scenery inside
 * ~24px would be drawn over the one and under the other.
 */
const MIN_STATION_DISTANCE = 24;

type Collider =
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'circle'; cx: number; cy: number; r: number };

const COLLIDERS = OBSTACLES.colliders as Collider[];
const { mapWidth: MAP_W, mapHeight: MAP_H } = OBSTACLES;
const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

/**
 * Every tree crown and hedge on the painting, as rects — the `canopy` object
 * layer W1 added to `square.json` beside `obstacles` (both were traced from
 * `feature/hub-world/5327.png` at 8px).
 *
 * It exists for exactly one question, and the owner asked it (playtest
 * 2026-09-15): "some flower placements are appearing over tree textures". A
 * collider answers "could a player stand here", which is not the same
 * question — the two beds that were wrong were on tree crowns, and a crown is
 * a collider, but so is a wall the flowers were never near.
 */
const CANOPY = (
    SQUARE.layers.find(layer => layer.name === 'canopy')?.objects ?? []
) as { x: number; y: number; width: number; height: number }[];

/**
 * How much of a bed is judged against the canopy: a quarter of the frame
 * either way from its anchor, i.e. its middle half.
 *
 * Not the whole frame. PMDO pads object frames (`Flowers_Town_1.Flip` is a
 * 32² frame holding a clump about half that), and a full-frame test would
 * refuse a bed planted a perfectly good 20px clear of a tree.
 */
function canopyHalf(frame: number): number {
    return frame / 4;
}

function onCanopy(x: number, y: number, half: number): boolean {
    return CANOPY.some(
        rect =>
            x + half > rect.x &&
            x - half < rect.x + rect.width &&
            y + half > rect.y &&
            y - half < rect.y + rect.height,
    );
}

/** Is this point inside a collider (a building, the rail, the river)? */
function insideCollider(x: number, y: number): boolean {
    return COLLIDERS.some(c =>
        c.kind === 'rect'
            ? x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h
            : (x - c.cx) ** 2 + (y - c.cy) ** 2 < c.r * c.r,
    );
}

/** Every station a prop could stand on top of, the visitor included. */
function stationPoints(): { key: string; x: number; y: number }[] {
    return [
        ...SQUARE_STATIONS.map(station => ({ key: station.key, x: station.x, y: station.y })),
        { key: 'visitor', ...VISITOR_POINT },
    ];
}

describe('hub ambient props (doc 30 §3.2, A6)', () => {
    it('decorates the square without emptying it', () => {
        expect(HUB_AMBIENT_PROPS.length).toBeGreaterThanOrEqual(9);
        expect(AMBIENT_DEPTH).toBeLessThan(40); // under the station NPCs
    });

    it('mounts only animated sheets, each with a declared rate', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            const sheet = SHEETS.get(prop.sheet);
            expect(sheet, `${prop.sheet} is not a manifest key`).toBeDefined();
            expect(sheet!.frames_per_row, `${prop.sheet} is a still square`).toBeGreaterThan(1);
            expect(ANIMATED_OBJECTS[prop.sheet], prop.sheet).toBeDefined();
        }
    });

    it('stands every prop on the map', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            expect(prop.x, prop.sheet).toBeGreaterThan(0);
            expect(prop.y, prop.sheet).toBeGreaterThan(0);
            expect(prop.x, prop.sheet).toBeLessThan(MAP_W);
            expect(prop.y, prop.sheet).toBeLessThan(MAP_H);
        }
    });

    it('keeps ground props out of the buildings and water props in the water', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            const inside = insideCollider(prop.x, prop.y);
            expect(inside, `${prop.sheet} at ${prop.x},${prop.y} is ${prop.over}`).toBe(
                prop.over === 'water',
            );
        }
    });

    it('never stands close enough to a station to cover it', () => {
        const stations = stationPoints();
        // Twelve: eleven after doc 32 §3 moved eight stations onto the Guild
        // Grounds (H2), three onto the Landing (H3) and the wares counter onto
        // the plot (H4), plus Chansey's register, which the owner's 2026-09-15
        // playtest sent back to the gate end of the square. H4 re-homed the
        // beds those moves left beside nothing and that correction brought two
        // of them back — which is what the distance rule below judges.
        // Twelve since doc 30 §1.3.4 stood Xatu in the south-east plaza,
        // thirteen while the wares were back off the plot with Sudowoodo
        // (owner 2026-10-13), and twelve again since his stall went out to
        // the player's base (owner playtest 2026-11-21). Thirteen since the
        // Lampkeepers' Guild's stairs down into its hall became a station of
        // their own (doc 87 §3, #6236). Fourteen since Croagunk's Swap Shop
        // opened on the Guild Grounds (#7092).
        expect(stations).toHaveLength(14); // Meowth now runs the casino in the Play Yard.
        expect(stations.map(s => s.key)).toContain('gate');
        // An exemption that names a station which no longer exists is an
        // exemption that silently stopped applying to anything.
        const keys = new Set(stations.map(s => s.key));
        for (const prop of HUB_AMBIENT_PROPS) {
            if (prop.marks) expect(keys, `${prop.sheet} marks ${prop.marks}`).toContain(prop.marks);
        }

        for (const prop of HUB_AMBIENT_PROPS) {
            for (const station of stations) {
                // The declared exemption: a prop that IS a station's marker.
                if (prop.marks === station.key) continue;
                const distance = Math.hypot(prop.x - station.x, prop.y - station.y);
                expect(
                    distance,
                    `${prop.sheet} at ${prop.x},${prop.y} is ${Math.round(distance)}px from ${station.key}`,
                ).toBeGreaterThanOrEqual(MIN_STATION_DISTANCE);
            }
        }
    });

    it('plants every bed on grass, never on a tree canopy', () => {
        // Owner playtest 2026-09-15: "Some flower placements are appearing
        // over tree textures." Two were — `Flowers_Town_4` at (460,400) sat
        // on the big tree west of the crossroads and `Flowers_Town_1` at
        // (90,370) under the south-west one — and neither could be caught by
        // anything the suite measured, because a flower on a tree is not a
        // flower in a wall.
        expect(CANOPY.length, 'square.json ships a canopy layer').toBeGreaterThan(100);
        for (const prop of HUB_AMBIENT_PROPS) {
            if (prop.over !== 'ground') continue;
            const sheet = SHEETS.get(prop.sheet);
            const half = canopyHalf(sheet?.frame_width ?? 16);
            expect(
                onCanopy(prop.x, prop.y, half),
                `${prop.sheet} at ${prop.x},${prop.y} is drawn over a tree`,
            ).toBe(false);
        }
    });

    describe('scenery sorts against the walker by its row (W1)', () => {
        // "I am appearing underneath flowers around the kecleon shop" (owner
        // playtest 2026-09-15). Every bed drew at a flat 25 and the leader at
        // DISTRICT_DEPTHS.player, so the square's flowers were in front of
        // them everywhere, including where the player was standing below the
        // bed. The yard has sorted by row since D2; this is the same rule.
        it('puts the walker in front of what is above them, behind what is below', () => {
            const bedFeet = 400;
            const bed = ambientPropDepth(bedFeet);
            expect(ambientWalkerDepth(bedFeet + 16), 'standing below the bed').toBeGreaterThan(bed);
            expect(ambientWalkerDepth(bedFeet - 16), 'standing above the bed').toBeLessThan(bed);
            // Feet level with the bed's reads as standing in front of it.
            expect(ambientWalkerDepth(bedFeet)).toBeGreaterThan(bed);
        });

        it('keeps the whole band clear of the layers either side of it', () => {
            // A map's worth of rows must not reach the next band up, or a
            // flower at the bottom of the square outranks the art that draws
            // over the player (cliffs, hut tops).
            const lowest = ambientWalkerDepth(MAP_H);
            expect(ambientPropDepth(0)).toBeGreaterThan(DISTRICT_DEPTHS.prop);
            expect(lowest).toBeLessThan(AMBIENT_DEPTH + 1);
            expect(lowest).toBeLessThan(DISTRICT_DEPTHS.above);
        });

        it('measures the walker from its feet, not its middle', () => {
            // `HubWorldPlayer`'s 16×16 body sits at offset (8,16) on a 32²
            // frame, so the leader's feet are a whole tile below `sprite.y` —
            // sorting on the sprite's own y would put them behind a bed they
            // have already walked past.
            expect(WALKER_FEET_DY).toBe(16);
            expect(ambientWalkerDepth(300 + WALKER_FEET_DY)).toBeGreaterThan(
                ambientWalkerDepth(300),
            );
        });
    });

    it('keeps the beds apart, so no two props overlap each other', () => {
        for (let i = 0; i < HUB_AMBIENT_PROPS.length; i++) {
            for (let j = i + 1; j < HUB_AMBIENT_PROPS.length; j++) {
                const a = HUB_AMBIENT_PROPS[i];
                const b = HUB_AMBIENT_PROPS[j];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(distance, `${a.sheet} and ${b.sheet} overlap`).toBeGreaterThanOrEqual(32);
            }
        }
    });
});
