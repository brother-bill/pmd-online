import { describe, expect, it } from 'vitest';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import { reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { faults, fmt, onGround, stageRun } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts, StagedCast } from '../../../../../testing/stage-walk-audit';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { ColliderSpec, MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { StoryScript } from '../../../story/lib/story-script';
import { poiSolidRects } from './district-poi';
import { lanternWallFootprint } from './landing-lantern-wall';
import { LANDING_POIS } from './landing-pois';
import { LANDING_FESTIVAL_POINT, LANDING_FESTIVAL_WHISCASH, SOUTH_DESCRIPTOR, landingWaterlineAt } from './landing-stations';
import {
    ACT2_FESTIVAL_CAST,
    ACT2_FESTIVAL_CROWD,
    ACT2_FESTIVAL_MARKS,
    ACT2_FESTIVAL_WAVES,
    BLANK_LANTERN_CHOICE,
    playLanternFestival,
} from './act2-festival-cutscene';
import type { Act2LandingContext } from './act2-landing-cutscenes';
import {
    ACT4_FESTIVAL_BANK,
    ACT4_FESTIVAL_FLOATERS,
    ACT4_FESTIVAL_MARKS,
    act4FestivalBank,
    playAct4Festival,
    type Act4FestivalMemory,
} from './act4-festival-cutscene';

/**
 * Every Landing story cast keeps to the Landing's ground, as the square's
 * (`hub-cutscene-ground.spec.ts`), the plots' and the Guild Grounds'
 * (`district-cutscene-ground.spec.ts`) do (owner report 2026-11-06). The
 * Landing is a `DistrictScene`, so its stage stands its cast on the same
 * `StageGround`: `south.json`'s colliders (`south-obstacles.json`, the
 * fixture `district-station-reach.spec.ts` floods), with the lamps, the
 * palms and the pier's rails in it.
 *
 * Two scenes stage a cast here: A2-4b, the Lantern Festival
 * (`act2-festival-cutscene.ts`), and A4-4a, the second one
 * (`act4-festival-cutscene.ts`, registered by its `stage-audit` marker),
 * whose bank stands on A2-4b's marks but for the gang, who gather behind the
 * lantern wall that stands there by then. Nobody in either walks. The crowd, the hero and
 * the Partner are walkers set down on the bank and the pier (`footing:
 * 'ground'`), so each must stand where the player could walk, near the mark
 * the scene gave it (a mark in the sea would be moved, silently, to the
 * nearest sand); Jirachi and Celebi float (`'air'`). Each place an arrival
 * can stand the player is a run, since the stage's ground is read from
 * where the player stands; the cast is judged by `station-reach.ts`'s flood
 * (`stage-walk-audit.ts`).
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };

const FIXTURE = SOUTH_OBSTACLES as ObstacleFixture & { stations: { name: string; x: number; y: number }[] };

function marker(name: string): MapPoint {
    const point = FIXTURE.stations.find(station => station.name === name);
    if (!point) throw new Error(`south.json has no '${name}' point`);
    return { x: point.x, y: point.y };
}

const ANCHORS = new Map(FIXTURE.stations.map(station => [station.name, { x: station.x, y: station.y }]));
const COLLIDERS: ColliderSpec[] = [
    ...FIXTURE.colliders,
    ...poiSolidRects(LANDING_POIS, ANCHORS).map(rect => ({ kind: 'rect' as const, ...rect })),
];
/** …and the lantern wall's foot, which stands from the night of A2-4b on: A4-4a is told with it there. */
const WITH_WALL: ColliderSpec[] = [...COLLIDERS, { kind: 'rect', ...lanternWallFootprint() }];
/** The water every mark is measured from, and Whiscash's and Manaphy's own places on the map. */
const POND = LANDING_FESTIVAL_POINT;
const WHISCASH = marker('pond');
const SPRING = marker('spring');
/** Where the sea starts under the beach, there. */
const waterEdge = (at: StagePoint): number => landingWaterlineAt(at.x);

/** Every arrival: the square's road (`entrance_north`), and the default spawn. */
const ARRIVALS: MapPoint[] = [marker(SOUTH_DESCRIPTOR.spawns!['hub']), SOUTH_DESCRIPTOR.spawnDefault];

function festivalContext({ scene, stage, director }: StageRunParts, player: MapPoint): Act2LandingContext {
    return {
        scene,
        stage,
        director,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: species => species,
        say: async () => ({ [BLANK_LANTERN_CHOICE.id]: 'song' }),
        stationAt: key => (key === 'pond' ? WHISCASH : key === 'spring' ? SPRING : null),
        playerSprite: { x: player.x, y: player.y },
        reducedMotion: () => true,
        restoreCamera: () => undefined,
    };
}

const grid = reachGrid({ mapWidth: FIXTURE.mapWidth, mapHeight: FIXTURE.mapHeight, colliders: COLLIDERS }, ARRIVALS[0]);
const markOf = (id: keyof typeof ACT2_FESTIVAL_MARKS): StagePoint => ({
    x: POND.x + ACT2_FESTIVAL_MARKS[id].x,
    y: POND.y + ACT2_FESTIVAL_MARKS[id].y,
});

async function festivalRun(player: MapPoint, celebiMet: boolean): Promise<StagedCast[]> {
    const ground = stageGround({ width: FIXTURE.mapWidth, height: FIXTURE.mapHeight, colliders: COLLIDERS, home: player });
    return stageRun(ground, parts => playLanternFestival(festivalContext(parts, player), { celebiMet }));
}

/** A save that made every choice A4-4a reads, so its whole bank stands. */
const FULL_MEMORY: Act4FestivalMemory = {
    savings: 'refuse',
    kecleonDinner: true,
    latias: 'stay',
    celebiMet: true,
    lantern: 'song',
    ribbon: true,
};

const act4Grid = reachGrid({ mapWidth: FIXTURE.mapWidth, mapHeight: FIXTURE.mapHeight, colliders: WITH_WALL }, ARRIVALS[0]);

async function act4Run(player: MapPoint, memory: Act4FestivalMemory = FULL_MEMORY): Promise<StagedCast[]> {
    const ground = stageGround({ width: FIXTURE.mapWidth, height: FIXTURE.mapHeight, colliders: WITH_WALL, home: player });
    return stageRun(ground, parts => playAct4Festival(festivalContext(parts, player), memory));
}

const act4MarkOf = (id: keyof typeof ACT4_FESTIVAL_MARKS): StagePoint => ({
    x: POND.x + ACT4_FESTIVAL_MARKS[id].x,
    y: POND.y + ACT4_FESTIVAL_MARKS[id].y,
});

describe('Landing scenes keep to the ground', () => {
    it('stands every arrival point on the ground the flood reaches', () => {
        for (const arrival of ARRIVALS) expect(onGround(grid, arrival), fmt(arrival)).toBe(true);
    });

    it('A2-4b the Lantern Festival: the crowd on the bank, the pair on the pier, nobody walking, from every arrival', async () => {
        const problems: string[] = [];
        for (const arrival of ARRIVALS) {
            const cast = await festivalRun(arrival, true);
            const species = cast.map(actor => actor.species).sort();
            expect(species, `player at ${fmt(arrival)}`).toEqual(
                [
                    ...ACT2_FESTIVAL_CROWD.map(id => ACT2_FESTIVAL_CAST[id].species),
                    'Jirachi',
                    'Celebi',
                    HERO.species,
                    PARTNER.species,
                ].sort(),
            );
            for (const actor of cast) expect(actor.walks, `${actor.species} walked`).toEqual([]);
            problems.push(...faults(grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
        }
        expect(problems).toEqual([]);
    });

    it('sets every walker down where its mark says (the mark is ground already), and the fliers in the air', async () => {
        const cast = await festivalRun(ARRIVALS[0], true);
        // Spawn order within a species is the load order; match each mark to the nearest of its species.
        const unmatched = [...cast];
        const take = (species: string, at: StagePoint): StagedCast => {
            const candidates = unmatched.filter(actor => actor.species === species);
            const best = candidates.reduce((a, b) =>
                Math.hypot(a.spawn.x - at.x, a.spawn.y - at.y) <= Math.hypot(b.spawn.x - at.x, b.spawn.y - at.y) ? a : b,
            );
            unmatched.splice(unmatched.indexOf(best), 1);
            return best;
        };
        const walkers: [string, keyof typeof ACT2_FESTIVAL_MARKS][] = [
            ...ACT2_FESTIVAL_CROWD.map(id => [ACT2_FESTIVAL_CAST[id].species, id] as [string, FestivalMark]),
            [HERO.species, 'hero'],
            [PARTNER.species, 'partner'],
        ];
        for (const [species, id] of walkers) {
            const asked = markOf(id);
            const actor = take(species, asked);
            expect(actor.footing, id).toBe('ground');
            expect(onGround(grid, asked), `${id}'s mark ${fmt(asked)} is not ground`).toBe(true);
            expect(Math.hypot(actor.spawn.x - asked.x, actor.spawn.y - asked.y), `${id} moved off ${fmt(asked)} to ${fmt(actor.spawn)}`).toBeLessThan(1);
        }
        for (const id of ACT2_FESTIVAL_CROWD) {
            // On the bank, north of the sea, either side of the pier.
            expect(markOf(id).y, id).toBeLessThan(waterEdge(markOf(id)));
        }
        // The pair on the pier's boards, out over the water line.
        expect(markOf('hero').y).toBeGreaterThan(waterEdge(markOf('hero')));
        expect(markOf('partner').y).toBeGreaterThan(waterEdge(markOf('partner')));
        expect(take('Jirachi', markOf('jirachi')).footing).toBe('air');
        expect(take('Celebi', markOf('celebi')).footing).toBe('air');
    });

    it('keeps each pair of overhead bubbles at least 140px apart along the bank', () => {
        for (const wave of ACT2_FESTIVAL_WAVES) {
            const [a, b] = wave.bubbles.map(id => markOf(id));
            expect(Math.abs(a.x - b.x), wave.bubbles.join(' + ')).toBeGreaterThanOrEqual(140);
        }
    });

    it('A4-4a the second festival: every remembered choice on the bank, the pair on the pier, nobody walking, from every arrival', async () => {
        const problems: string[] = [];
        for (const arrival of ARRIVALS) {
            const cast = await act4Run(arrival);
            expect(cast.map(actor => actor.species).sort(), `player at ${fmt(arrival)}`).toEqual(
                [
                    ...act4FestivalBank(FULL_MEMORY).map(id => ACT4_FESTIVAL_BANK[id].species),
                    'Celebi',
                    HERO.species,
                    PARTNER.species,
                ].sort(),
            );
            for (const actor of cast) expect(actor.walks, `${actor.species} walked`).toEqual([]);
            problems.push(...faults(act4Grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
        }
        expect(problems).toEqual([]);
    });

    it('A4-4a sets every walker down on its own mark (ground already), and Nib and Celebi in the air', async () => {
        const cast = await act4Run(ARRIVALS[0]);
        const at = (point: StagePoint) => cast.find(actor => Math.hypot(actor.spawn.x - point.x, actor.spawn.y - point.y) < 1);
        for (const id of act4FestivalBank(FULL_MEMORY)) {
            const asked = act4MarkOf(id);
            const actor = at(asked);
            expect(actor?.species, `${id} at ${fmt(asked)}`).toBe(ACT4_FESTIVAL_BANK[id].species);
            if (ACT4_FESTIVAL_FLOATERS.includes(id)) {
                expect(actor?.footing, id).toBe('air');
                continue;
            }
            expect(actor?.footing, id).toBe('ground');
            expect(onGround(act4Grid, asked), `${id}'s mark ${fmt(asked)} is not ground`).toBe(true);
            // On the bank, north of the sea.
            expect(asked.y, id).toBeLessThan(waterEdge(asked));
        }
        expect(at(act4MarkOf('hero'))?.species).toBe(HERO.species);
        expect(at(act4MarkOf('partner'))?.species).toBe(PARTNER.species);
        expect(act4MarkOf('hero').y).toBeGreaterThan(waterEdge(act4MarkOf('hero')));
        expect(at(act4MarkOf('celebi'))?.footing).toBe('air');
    });

    it('floats Whiscash in open water beside the pair, off the pier and the beach', () => {
        const solid = FIXTURE.colliders.some(rect => rect.kind === 'rect'
            && WHISCASH_AT.x >= rect.x && WHISCASH_AT.x < rect.x + rect.w && WHISCASH_AT.y >= rect.y && WHISCASH_AT.y < rect.y + rect.h);
        expect(solid).toBe(true); // The sea is solid ground to nobody.
        expect(WHISCASH_AT.y).toBeGreaterThan(waterEdge(WHISCASH_AT) + 8);
        expect(Math.hypot(WHISCASH_AT.x - markOf('partner').x, WHISCASH_AT.y - markOf('partner').y)).toBeGreaterThan(32);
    });

    it('stages no Celebi for a team that never met it', async () => {
        const cast = await festivalRun(ARRIVALS[0], false);
        expect(cast.map(actor => actor.species)).not.toContain('Celebi');
    });
});

const WHISCASH_AT = LANDING_FESTIVAL_WHISCASH;
type FestivalMark = keyof typeof ACT2_FESTIVAL_MARKS;
