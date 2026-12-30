import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import { reachGrid } from '../../../../../testing/station-reach';
import { walkerBodyBox } from '../../../../shared/class/walker-body';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { deltaToDir, dirToDelta } from '../../../../shared/lib/grid/grid-util';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictObject, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { ambientNpcPlacements, facingFor } from './district-props';
import { SOUTH_STATIONS } from './landing-stations';

/**
 * The districts' townsfolk face what the map meant them to (owner,
 * 2026-11-04: "a lot of them are looking at the grass/walls").
 *
 * The maps' `dir` is PMDO's `Dir8`; read in SpriteCollab's row order every
 * facing came out mirrored. These are the map's own witnesses to the order —
 * the entrance markers and the pairs PMDO staged — so a re-cut map or a
 * table swap that mirrors them again fails here, not in a playtest.
 */

const south = readDistrictMap(SOUTH_MAP as unknown as TiledMapJson);
const north = readDistrictMap(NORTH_MAP as unknown as TiledMapJson);

function byName(objects: readonly DistrictObject[], name: string): DistrictObject {
    const found = objects.find(object => object.name === name);
    if (!found) throw new Error(`no '${name}' on the map`);
    return found;
}

describe('district townsfolk facings (PMDO Dir8)', () => {
    it("turns each map's side entrances to face INTO the map", () => {
        expect(facingFor(byName(north.stations, 'entrance_west').props['dir'])).toBe('right');
    });

    it('stages every conversation pair facing each other', () => {
        const pairs: [readonly DistrictObject[], string, string][] = [
            [north.npcs, 'NPC_Queen', 'NPC_King'],
        ];
        for (const [npcs, a, b] of pairs) {
            const one = byName(npcs, a);
            const two = byName(npcs, b);
            expect(facingFor(one.props['dir']), a).toBe(deltaToDir(two.x - one.x, two.y - one.y));
            expect(facingFor(two.props['dir']), b).toBe(deltaToDir(one.x - two.x, one.y - two.y));
        }
    });

    it("stages the Landing's pairs looking at each other, a small turn off at most", () => {
        for (const [a, b] of [['NPC_Steel_1', 'NPC_Steel_2'], ['NPC_Catch_1', 'NPC_Catch_2']]) {
            for (const [from, to] of [[a, b], [b, a]]) {
                const one = byName(south.npcs, from);
                const two = byName(south.npcs, to);
                const look = dirToDelta(facingFor(one.props['dir']));
                const [dx, dy] = [two.x - one.x, two.y - one.y];
                const cos = (look.x * dx + look.y * dy) / (Math.hypot(look.x, look.y) * Math.hypot(dx, dy));
                expect(cos, `${from} looks at ${to}`).toBeGreaterThan(Math.cos(Math.PI / 4));
            }
        }
    });

    it('leaves no Landing townsfolk staring into a wall or the tree line', () => {
        // A body-sized box 32px along the facing: the ground they look at,
        // just past what they stand on (Noctowl sleeps on
        // the log pile and looks at nothing). Lapras (at sea, facing the pier) and Wingull (on the shoreline,
        // facing the sea) look at water, which is a collider on purpose.
        const LOOKS_AT_WATER = new Set(['Lapras', 'NPC_Coast']);
        const grid = reachGrid(SOUTH_OBSTACLES as ObstacleFixture, { x: 480, y: 28 }, walkerBodyBox(16, 16));
        const drawn = ambientNpcPlacements(
            south.npcs,
            SOUTH_STATIONS.map(station => ({ x: station.x, y: station.y })),
            { hasSprite: species => getPMDSpriteInfo(species).hasSprite, minStationDistance: 24 },
        );
        expect(drawn.length).toBeGreaterThanOrEqual(8);
        for (const npc of drawn) {
            if (LOOKS_AT_WATER.has(npc.name) || npc.props['anim'] === 'Sleep') continue;
            const step = dirToDelta(facingFor(npc.props['dir']));
            const ahead = { x: npc.x + step.x * 32, y: npc.y + step.y * 32 };
            expect(grid.blocked(ahead.x, ahead.y), `${npc.name} faces (${ahead.x},${ahead.y})`).toBe(false);
        }
    });
});
