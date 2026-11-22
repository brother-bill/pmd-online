import { describe, expect, it } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import { DEFAULT_BODY, mapReach, reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { HUB_CAST, HUB_CHATTER } from '../../../../shared/config/town/hub-chatter';
import { SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import type { SquareLayout } from './square-layout';
import { SQUARE_STUDIO_KEY, SQUARE_TOWNSFOLK, townsfolkInteractable } from './square-pois';
import type { SquareTownsfolk } from './square-pois';
import { parseSquareV5Contract } from './square-v5-contract';
import { SQUARE_V5_TOWNSFOLK_SPOTS, v5ObjectDepth, v5TownsfolkSpots } from './square-v5-layout';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';

/**
 * Smeargle's look studio (owner playtest 2026-11-21: "smeargle in the town
 * square, is infront of his booth/shop, although maybe he doesn't belong
 * there, he just stands there and says random things"). On v5, the square
 * every player stands in, he stands BEHIND the counter in front of the
 * south-east round house, facing the plaza; `[E]` across it is his greeting
 * and then the player's own card in Edit look (`HubWorldScene.visitStudio`,
 * which the e2e `smeargle-studio.spec.ts` presses in a browser); his old
 * lines are his idle chatter.
 */

const { contract } = parseSquareV5Contract(LIVE);
const CONTRACT = contract!;
const V5 = squareV5Layout(CONTRACT, path => path);
const GROUND = V5.v4!.contract;
const COUNTER = CONTRACT.objects.find(object => object.id === 'counter-lampkeepers')!;
/** The counter's collider in the live contract: its whole front and sides. */
const COUNTER_COLLIDER = { x: 728, y: 480, w: 64, h: 24 };

const FIXTURE: ObstacleFixture = {
    source: 'feature/hub-world/square-v5/square-v5.json',
    mapWidth: CONTRACT.size.width,
    mapHeight: CONTRACT.size.height,
    colliders: GROUND.colliders.map(rect => ({ kind: 'rect' as const, ...rect })),
};
const REACH = mapReach(FIXTURE, V5.descriptor.spawnDefault);
const GRID = reachGrid(FIXTURE, V5.descriptor.spawnDefault);

const smeargleOn = (layout: SquareLayout): SquareTownsfolk =>
    layout.townsfolk(SQUARE_TOWNSFOLK).find(row => row.id === 'smeargle')!;

/** Everything the square's walk-up prompt picks between: the counters, the visitor, the landmarks and every townsfolk. */
function promptTargets(layout: SquareLayout): PromptTarget[] {
    return [
        ...layout.stations.map(station => ({ key: station.key, x: station.x, y: station.y })),
        { key: 'visitor', ...layout.visitorPoint },
        ...layout.pois.map(poi => ({ key: `poi:${poi.id}`, x: poi.x, y: poi.y })),
        ...layout.townsfolk(SQUARE_TOWNSFOLK).map(row => ({ key: townsfolkInteractable(row).key, x: row.x, y: row.y })),
    ];
}

describe("Smeargle's look studio on square v5 (the live contract)", () => {
    it('stands him behind the counter, on its centre line, facing the plaza', () => {
        expect(COUNTER).toMatchObject({ x: 731, y: 483, footY: 504 });
        expect(GROUND.colliders).toContainEqual(COUNTER_COLLIDER);
        const smeargle = smeargleOn(V5);
        expect(smeargle).toMatchObject({ x: 760, y: 479, facing: 'down' });
        // 5 px above the counter's top edge (its sheet's first opaque row is 484)…
        expect(smeargle.y).toBe(484 - 5);
        // …centred on its opaque columns, 732..787…
        expect(Math.abs(smeargle.x - (732 + 787) / 2)).toBeLessThanOrEqual(0.5);
        // …and between the round house's front (472) and the counter's foot row.
        expect(smeargle.y).toBeGreaterThan(472);
        expect(smeargle.y).toBeLessThan(COUNTER.footY);
    });

    it('nobody can walk round to him: his spot is inside the counter, not standable', () => {
        const smeargle = smeargleOn(V5);
        expect(GRID.blocked(smeargle.x + DEFAULT_BODY.dx, smeargle.y + DEFAULT_BODY.dy)).toBe(true);
        expect(REACH.standable(smeargle)).toBe(false);
        for (let y = 472; y <= 480; y++) expect(REACH.standable({ x: smeargle.x, y }), `behind the counter at y ${y}`).toBe(false);
    });

    it('the counter draws over his legs, and he draws over the round house', () => {
        const smeargle = smeargleOn(V5);
        const house = CONTRACT.objects.find(object => object.id === 'guild-ampharos')!;
        expect(v5ObjectDepth(COUNTER)).toBeGreaterThan(districtPropDepth(smeargle.y));
        expect(v5ObjectDepth(house)).toBeLessThan(districtPropDepth(smeargle.y));
    });

    it('the studio is offered from the plaza in front of the counter', () => {
        const smeargle = smeargleOn(V5);
        const targets = promptTargets(V5);
        const key = townsfolkInteractable(smeargle).key;
        expect(key).toBe(SQUARE_STUDIO_KEY);
        // Square in front of the counter, where a walker coming up stops.
        const front = { x: smeargle.x, y: COUNTER.footY };
        expect(REACH.standable(front)).toBe(true);
        expect(REACH.promptAt(front, targets)).toBe(SQUARE_STUDIO_KEY);
        expect(REACH.promptSpot(SQUARE_STUDIO_KEY, targets)).not.toBeNull();
        // Walking up to it from the south arrives there, stopped by the counter.
        const up = REACH.walk({ x: smeargle.x, y: COUNTER.footY + 40 }, { x: smeargle.x, y: smeargle.y });
        expect(up.arrived).toBe(false);
        expect(REACH.promptAt(up.end, targets)).toBe(SQUARE_STUDIO_KEY);
    });

    it('takes no counter keeper\'s prompt: every station is still offered somewhere', () => {
        const targets = promptTargets(V5);
        for (const station of V5.stations) {
            expect(REACH.promptSpot(station.key, targets), station.key).not.toBeNull();
        }
    });

    it('holds only while the counter is where the spot expects it', () => {
        expect(v5TownsfolkSpots(CONTRACT)).toEqual([{ id: 'smeargle', x: 760, y: 479, facing: 'down' }]);
        const moved = { ...CONTRACT, objects: CONTRACT.objects.map(o => (o.id === COUNTER.id ? { ...o, x: o.x + 8 } : o)) };
        expect(v5TownsfolkSpots(moved)).toEqual([]);
        // …and then he is carried across from the shipped square as everyone else is.
        const elsewhere = smeargleOn(squareV5Layout(moved, path => path));
        expect(elsewhere).not.toMatchObject({ x: 760, y: 479 });
        expect(SQUARE_V5_TOWNSFOLK_SPOTS.map(spot => spot.id)).toEqual(['smeargle']);
    });
});

describe("Smeargle's look studio: the row", () => {
    const row = SQUARE_TOWNSFOLK.find(r => r.id === 'smeargle')!;

    it('keeps his shipped-square spot, where that painting draws no counter', () => {
        expect(smeargleOn(SQUARE_LAYOUT)).toMatchObject({ x: 752, y: 474, facing: 'left' });
    });

    it("the walk-up names his studio, not a talk, and he speaks with his own face", () => {
        const def = townsfolkInteractable(row);
        expect(def.key).toBe(SQUARE_STUDIO_KEY);
        expect(def.label).toEqual({ key: 'story.square.studio.prompt', speciesParams: { name: 'Smeargle' } });
        expect(def.response).toMatchObject({
            kind: 'talk',
            lines: ['story.square.townsfolk.smeargle.1', 'story.square.townsfolk.smeargle.2', 'story.square.townsfolk.smeargle.3'],
            speaker: { species: 'Smeargle', dexNo: 235 },
        });
    });

    it('every other townsfolk still says "Talk to <species>"', () => {
        for (const other of SQUARE_TOWNSFOLK.filter(r => r.id !== 'smeargle')) {
            expect(other.prompt, other.id).toBeUndefined();
            expect(townsfolkInteractable(other).label.key, other.id).toBe('story.town.talkTo');
        }
    });

    it('his idle lines are the studio cast\'s chatter, each one said alone', () => {
        expect(row.cast).toBe('studio');
        expect(HUB_CAST.find(member => member.id === 'studio')).toEqual({ id: 'studio', species: 'Smeargle', keyBase: 'story.cast.studio' });
        const lines = HUB_CHATTER.filter(entry => entry.speakers.includes('studio'));
        expect(lines.map(entry => entry.id)).toEqual(['smeargle-brushstrokes', 'smeargle-xatu', 'smeargle-dusk', 'smeargle-studio']);
        for (const entry of lines) expect(entry.speakers, entry.id).toEqual(['studio']);
        // Only Smeargle carries a cast: a second one would need its own studio.
        expect(SQUARE_TOWNSFOLK.filter(r => r.cast).map(r => r.id)).toEqual(['smeargle']);
    });
});
