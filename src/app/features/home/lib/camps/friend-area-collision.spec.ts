import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../../core/scenes/district-kit/district-ground-surfaces';
import { bodyFits, campCell, campGroundOf, campReach, type CampGround, type CampPoint } from './camp-layout';

/**
 * Every friend area's collision against its painting (owner playtest
 * 2026-11-21: "you can walk on the lava, and not the actual ground, the
 * hitboxes are flipped", Volcanic Pit).
 *
 * Each committed `public/maps/zone-<slug>.json` names here a few places a
 * walker must never stand (lava, water, a cliff, a tree, a building) and a
 * few it must, read off the painting in `records/review/friend-area-collision/`.
 * A re-cut layer that opens a hazard, closes the ground it was cut around,
 * or flips the two, fails by name. A new map fails the ledger test until it
 * brings its own row.
 *
 * - A `solid` witness must be INSIDE a collider, not merely cut off from the
 *   arrival: a lava pool nobody can reach today is a hole the moment a route
 *   reaches it.
 * - A `ground` witness must be somewhere the walker's own feet box fits AND
 *   that the flood from the arrival reaches: open ground walled off from the
 *   road is as wrong as a wall drawn over it.
 *
 * The geometry is what a visit walks on (`ZoneScene` and
 * `camp-layout.spec.ts` read the same): the `obstacles` layer after its
 * bridges and stepping stones, flooded from the `spawn` marker with the
 * walker's body (`campReach`). The maps re-cut for this review are derived
 * by `scripts/repaint-zone-collision.ts`.
 */

type Witness = readonly [what: string, x: number, y: number];

interface ZoneWitnesses {
    readonly solid: readonly Witness[];
    readonly ground: readonly Witness[];
}

const WITNESSES: Readonly<Record<string, ZoneWitnesses>> = {
    'aged-chamber-an': {
        solid: [['the rubble in the north-west', 40, 40], ["the sealed chamber's door", 240, 80]],
        ground: [['the tiled floor by the road', 420, 260], ['the south-west floor', 160, 280]],
    },
    'aged-chamber-o': {
        solid: [['the rubble in the north-west', 40, 40], ["the sealed chamber's door", 240, 80]],
        ground: [['the tiled floor by the road', 420, 260], ['the south-west floor', 160, 280]],
    },
    'ancient-ruins': {
        solid: [['the west gate', 130, 240], ['the overgrown west wall', 20, 150]],
        ground: [['the great slabs', 240, 240], ['the east cobbled walk', 400, 230]],
    },
    'beau-plains': {
        solid: [['the sky and the rainbow', 240, 40], ['the south-west flower bed', 30, 300]],
        ground: [['the meadow', 240, 240]],
    },
    'boulder-cave': {
        solid: [['a stalagmite in the west', 85, 110], ['the cave wall', 30, 30]],
        ground: [['the glowing floor by the road', 240, 320], ['the west glowing floor', 60, 170]],
    },
    'bountiful-sea': {
        solid: [['the north-west rock stacks', 100, 80], ['the south-west rocks', 20, 220]],
        ground: [['the shell-patterned floor', 240, 200]],
    },
    crater: {
        solid: [['the glowing vent at the heart', 228, 164], ['the west lava pool', 16, 212]],
        ground: [['the crater floor by the road', 400, 160], ['the red-hot rings', 300, 232]],
    },
    'cryptic-cave': {
        solid: [['the west crystal pillars', 60, 150], ['the north-east crystals', 340, 40]],
        ground: [['the landing by the road', 180, 290]],
    },
    'darkness-ridge': {
        solid: [['the dead trees on the ridge', 200, 30], ['the west thicket', 40, 250]],
        ground: [['the stone clearing', 240, 120]],
    },
    'decrepit-lab': {
        solid: [['the red-domed machine', 240, 190], ['the west tank', 60, 60]],
        ground: [['the tiled floor', 130, 200]],
    },
    'deep-sea-current': {
        solid: [['the glowing hollow at the heart', 230, 130], ['the dark current beyond the ring', 40, 40]],
        ground: [['the sea floor ring', 120, 250]],
    },
    'deep-sea-floor': {
        solid: [['the giant anemone', 240, 170], ['the north-west reef', 40, 40]],
        ground: [['the south-west sea floor', 120, 250]],
    },
    'dragon-cave': {
        solid: [['the cliff over the cave mouth', 230, 80], ['the west boulders', 30, 250]],
        ground: [['the green floor', 230, 240]],
    },
    'echo-cave': {
        solid: [['the stalactites', 60, 100], ['the south-east rocks', 480, 320]],
        ground: [['the round floor', 240, 250]],
    },
    'enclosed-island': {
        solid: [['the sea', 40, 40], ['the sea below the cliff', 320, 280]],
        ground: [['the plateau', 200, 130]],
    },
    'energetic-forest': {
        solid: [['the west sprouts', 100, 170], ['the great trunks', 230, 60]],
        ground: [['the clearing', 240, 250]],
    },
    'final-island': {
        solid: [['the void', 20, 300], ["the stone at the island's heart", 230, 90]],
        ground: [['the grass by the road', 296, 116]],
    },
    'flyaway-forest': {
        solid: [['the sky off the west edge', 20, 150], ['the small stump standing on the great one', 230, 90], ['the west tree', 60, 60]],
        ground: [['the west rings', 104, 156], ['the rings north of the road', 328, 122], ['the rim above the ladder', 230, 220]],
    },
    'frigid-cavern': {
        solid: [['the west ice cliffs', 40, 300], ['the icicles over the cave mouth', 240, 40]],
        ground: [['the west snow floor', 32, 178], ['the east snow floor', 440, 170], ['the snow south of the emblem', 240, 300]],
    },
    'furnace-desert': {
        solid: [['the west sandfall', 35, 60], ['the sinking sand at the heart', 230, 190]],
        ground: [['the open sand', 240, 240]],
    },
    'healing-forest': {
        solid: [['the south-west pond', 80, 280], ['the roots under the great tree', 230, 110]],
        ground: [['the meadow', 240, 220]],
    },
    'ice-floe-beach': {
        solid: [['the open sea', 40, 100], ['the iceberg', 350, 40]],
        ground: [['the great floe', 230, 180]],
    },
    jungle: {
        solid: [["the great tree's pool", 230, 100], ['the south-west flowers', 30, 300]],
        ground: [['the jungle floor', 240, 220]],
    },
    'legendary-island': {
        solid: [["the west volcano's crater", 40, 60], ['the cliffs over the sea', 330, 250]],
        ground: [['the stone causeway', 240, 200]],
    },
    'magnetic-quarry': {
        solid: [['the cave mouth', 230, 170], ['the north-west boulders', 30, 60]],
        ground: [['the quarry floor', 120, 220]],
    },
    'mist-rise-forest': {
        solid: [['the great stump', 240, 150], ['the south-west spring', 60, 270]],
        ground: [['the clearing', 240, 250]],
    },
    'mt-cleft': {
        solid: [['the sky over the peaks', 100, 40], ["the gorge's slope", 380, 280]],
        ground: [['the plateau', 200, 240]],
    },
    'mt-deepgreen': {
        solid: [['the north-west forest', 60, 80], ['the east forest', 440, 250]],
        ground: [['the sandy path', 260, 250]],
    },
    'mt-discipline': {
        solid: [['the shrine', 240, 40], ['the south-west forest', 20, 300]],
        ground: [['the stone arena', 240, 200]],
    },
    'mt-moonview': {
        solid: [['the hollow in the hilltop', 232, 200], ['the night sky', 400, 40]],
        ground: [['the stone slab by the road', 336, 256], ['the terraces', 160, 168]],
    },
    'mushroom-forest': {
        solid: [['the great red mushroom', 240, 60], ['the fallen log', 230, 210]],
        ground: [['the glade', 150, 260]],
    },
    'mystic-lake': {
        solid: [['the south-west coral', 60, 300], ['the north-east coral', 460, 60]],
        ground: [["the lake, the whole of this camp's floor", 240, 250]],
    },
    'overgrown-forest': {
        solid: [['the west trees', 100, 100], ['the south-west ferns', 30, 300]],
        ground: [['the clearing', 240, 230]],
    },
    'peanut-swamp': {
        solid: [['the north pond', 330, 90], ['the north-west bush', 60, 30]],
        ground: [['the west meadow between the ponds', 40, 140], ['the meadow by the road', 260, 190]],
    },
    'poison-swamp': {
        solid: [['the south-east poison pool', 440, 300], ['the coiled pipe at the heart', 230, 150]],
        ground: [['the swamp floor', 288, 142]],
    },
    'power-plant': {
        solid: [['the west generator', 60, 150], ['the turbine', 240, 100]],
        ground: [['the plant floor', 240, 250]],
    },
    'rainbow-peak': {
        solid: [['the clouds', 60, 250], ['the summit spire', 240, 40]],
        ground: [['the stair up the peak', 230, 240]],
    },
    'ravaged-field': {
        solid: [['the north-west crags', 40, 40], ['the south-east crags', 460, 280]],
        ground: [['the sandy track', 240, 200]],
    },
    'rub-a-dub-river': {
        solid: [['the river', 60, 290], ['the west waterfall', 60, 60]],
        ground: [['the deck over the river', 190, 230], ['the south bank', 300, 300]],
    },
    'sacred-field': {
        solid: [['the standing stone', 240, 60], ['the south-west boulders', 20, 300]],
        ground: [['the field', 240, 240]],
    },
    safari: {
        solid: [["the west acacia's crown", 120, 40], ['the east acacia', 440, 200]],
        ground: [['the savanna', 240, 250]],
    },
    'scorched-plains': {
        solid: [['the north-west fire rocks', 40, 100], ['the sky', 230, 40]],
        ground: [['the scorched ground', 230, 200]],
    },
    'seafloor-cave': {
        solid: [['the west crystals', 40, 100], ['the south-east crystals', 330, 300]],
        ground: [['the brick floor', 180, 280]],
    },
    'secretive-forest': {
        solid: [['the stumps at the heart', 230, 140], ['the canopy', 30, 30]],
        ground: [['the glade', 240, 240]],
    },
    'serene-sea': {
        solid: [['the north-west coral mound', 100, 100], ['the south-west coral', 20, 330]],
        ground: [['the sea floor', 220, 200]],
    },
    'shallow-beach': {
        solid: [['the surf', 276, 270], ['the west pineapple house', 60, 105]],
        ground: [['the beach', 300, 140], ['the sand before the north houses', 200, 80], ['the sand before the east house', 464, 176]],
    },
    'sky-blue-plains': {
        solid: [['the sky', 40, 40], ['the lone tree', 230, 215]],
        ground: [['the meadow', 240, 260]],
    },
    'southern-island': {
        solid: [['the sea', 40, 300], ['the standing pillar', 130, 150]],
        ground: [["the island's top", 260, 150]],
    },
    'stratos-lookout': {
        solid: [['the pillars in the clouds', 40, 80], ['the dragon at the summit', 160, 60]],
        ground: [["the path along the dragon's back", 160, 280]],
    },
    'tadpole-pond': {
        solid: [['the stumps on the south shore', 150, 300], ['the north-west wood', 60, 40]],
        ground: [['the path in from the road', 250, 310]],
    },
    'thunder-meadow': {
        solid: [['the fissure', 215, 135], ['the dead tree', 230, 240], ['the storm sky', 230, 40]],
        ground: [['the west meadow', 60, 230], ['the east meadow', 368, 188]],
    },
    'transform-forest': {
        solid: [['the rock in the clearing', 225, 190], ['the roots', 60, 150]],
        ground: [['the clearing', 230, 260]],
    },
    'treasure-sea': {
        solid: [['the wreck', 120, 80], ['the east coral', 460, 100]],
        ground: [['the sandy sea floor', 350, 220]],
    },
    'turtleshell-pond': {
        solid: [['the pond', 140, 170], ['the wood', 240, 20]],
        ground: [['the west lawn', 20, 140], ['the south lawn', 240, 320]],
    },
    'volcanic-pit': {
        solid: [['the west lava sea', 60, 180], ['a lavafall', 80, 60], ['the east lava sea', 400, 180]],
        ground: [
            ['the dark rock floor at the arrival', 150, 282],
            ['the causeway', 240, 280],
            ['the causeway between its spikes', 240, 248],
            ["Groudon's dais", 240, 170],
            // The dais's glowing red seams: each one closed an 8px cell in the
            // middle of the stone until they joined the dais's colors.
            ["the dais's heart, on its glowing seam", 240, 156],
            ["the dais's seams under the eye", 240, 124],
            ["the dais's seam east of its heart", 272, 140],
        ],
    },
    'waterfall-lake': {
        solid: [['the lake', 230, 200], ['the waterfall', 230, 40]],
        ground: [['the west ledge', 70, 50]],
    },
    'wild-plains': {
        solid: [['the rock pile', 230, 230], ['the sky', 230, 40]],
        ground: [['the plain', 120, 250]],
    },
};

const MAPS = readdirSync('public/maps')
    .map(file => /^zone-(.+)\.json$/.exec(file)?.[1])
    .filter((slug): slug is string => slug !== undefined)
    .sort();

function ground(slug: string): CampGround {
    const json = JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
    const map = readDistrictMap(json);
    const spawn = map.anchors.get('spawn');
    if (!spawn) throw new Error(`${slug} has no spawn`);
    const surfaces = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const colliders = supportedGroundColliders(map.rawColliders, surfaces, map.supportableWater);
    return campGroundOf({ ...map, colliders }, spawn);
}

function inCollider(g: CampGround, p: CampPoint): boolean {
    return g.colliders.some(c => c.kind === 'rect'
        ? p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h
        : Math.hypot(p.x - c.cx, p.y - c.cy) < c.r);
}

function reached(reach: ReadonlySet<string>, p: CampPoint): boolean {
    const cell = campCell(p);
    return reach.has(`${cell.x},${cell.y}`);
}

/**
 * Every x a walker standing at `y` can stand at, in the open run through `x`.
 * Whole px, the walker's own feet box (`bodyFits`).
 */
function walkableColumn(g: CampGround, x: number, y: number): readonly [number, number] | null {
    if (!bodyFits({ x, y }, g)) return null;
    let low = x;
    let high = x;
    while (bodyFits({ x: low - 1, y }, g)) low--;
    while (bodyFits({ x: high + 1, y }, g)) high++;
    return [low, high];
}

/**
 * Volcanic Pit's climb, held to the numbers the browser walk leans on
 * (`e2e/tests/friend-area-collision.spec.ts`; operator run 2026-11-22: the
 * walker, left up to 20px off the causeway by `walkTo`'s arrival band, met
 * a spike's cell at y 272 and never climbed).
 *
 * The stone causeway runs north from the floor between two rows of the
 * dais's cream spikes, 32px of stone (x 224 to 256), so a 16px feet box
 * climbs it only from x 232 to 248. Above it the dark rock and the dais
 * open out again, and nothing on the dais stops a walker short of its rim.
 */
describe('Volcanic Pit: the causeway climbs onto the dais', () => {
    const g = ground('volcanic-pit');

    it.each([
        // y, the open run of x through the causeway's line (x 240)
        [282, [104, 376]],
        [272, [112, 368]],
        [271, [232, 248]],
        [240, [232, 248]],
        [233, [232, 248]],
        [232, [184, 296]],
        [200, [200, 280]],
        [168, [192, 288]],
        [150, [192, 288]],
    ] as const)('at y %i the walker stands from x %j', (y, column) => {
        expect(walkableColumn(g, 240, y)).toEqual(column);
    });

    it('lets a walker on the causeway line walk north from the floor to the dais\'s top', () => {
        let y = 282;
        while (bodyFits({ x: 240, y: y - 1 }, g)) y--;
        // The one notch left open at the top of the rim, x 232 to 248.
        expect(y).toBe(96);
    });

    it('stops every walker a feet box off the line at a spike, below the dais', () => {
        // Where the operator's walker stood: the spike's cell, x 256 to 272,
        // ends at y 272.
        for (const x of [224, 231, 249, 256]) {
            let y = 282;
            while (bodyFits({ x, y: y - 1 }, g)) y--;
            expect(y, `x ${x}`).toBe(272);
        }
    });
});

describe('friend-area collision matches the painting (owner playtest 2026-11-21)', () => {
    it('witnesses every committed zone map, and nothing else', () => {
        expect(MAPS.length).toBeGreaterThan(50);
        expect(Object.keys(WITNESSES).sort()).toEqual(MAPS);
    });

    describe.each(MAPS)('%s', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const witnesses = WITNESSES[slug] ?? { solid: [], ground: [] };

        it('names at least one hazard and one piece of ground', () => {
            expect(witnesses.solid.length).toBeGreaterThan(0);
            expect(witnesses.ground.length).toBeGreaterThan(0);
        });

        it.each(witnesses.solid)('%s is solid', (_what, x, y) => {
            expect(inCollider(g, { x, y })).toBe(true);
        });

        it.each(witnesses.ground)('%s is ground the walker reaches', (_what, x, y) => {
            expect(bodyFits({ x, y }, g)).toBe(true);
            expect(reached(reach, { x, y })).toBe(true);
        });

        it('lands the walker on open ground', () => {
            expect(bodyFits(campCell(g.spawn), g)).toBe(true);
            expect(reach.size).toBeGreaterThan(40);
        });

        it('connects the arrival to every exit', () => {
            expect(g.exits.length).toBeGreaterThan(0);
            for (const exit of g.exits) {
                const touches = [...reach].some(id => {
                    const [x, y] = id.split(',').map(Number);
                    return x + 8 > exit.x && x - 8 < exit.x + exit.w && y + 16 > exit.y && y < exit.y + exit.h;
                });
                expect(touches, `${exit.x},${exit.y}`).toBe(true);
            }
        });
    });
});
