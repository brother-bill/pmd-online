import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import { onLandingPier } from '../../../../../testing/landing-pier';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import OBJECTS_MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { poiPlacementProblems } from '../../../../../testing/poi-placement';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { townsfolkFor } from '../../../../shared/config/town/townsfolk.config';
import type { TownsfolkMap } from '../../../../shared/config/town/townsfolk.config';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictObject, MapPoint, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { ambientNpcInteractable, ambientNpcPlacements } from './district-props';
import { sitterInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable, InteractableResponse } from '../../../../core/scenes/district-kit/district-interactables';
import { poiInspectInteractable, poiNpcPoint, poiPropPoint, resolvePoiAnchor } from './district-poi';
import type { DistrictPoi } from './district-poi';
import { stationSitterPoint } from '../../../../core/scenes/district-kit/district-stations';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { SOUTH_DESCRIPTOR, SOUTH_STATIONS } from './landing-stations';
import { GUILD_GROUNDS_POIS, GUILD_GROUNDS_POI_TOWNSFOLK } from './guild-grounds-pois';
import { LANDING_POIS, LANDING_POI_TOWNSFOLK } from './landing-pois';
import { GuildGroundsScene } from './guild-grounds.scene';
import { LandingScene } from './landing.scene';

/**
 * The Guild Grounds' and the Landing's points of interest, measured against
 * the shipped obstacle layers (#1887).
 *
 * `poi-placement.ts` is the judge every map's rows answer to — on the map,
 * on the ground, reachable, offered, and costing no counter its best spot or
 * its lane — and here it judges these rows with everything else the scene
 * registers competing for the prompt: the stations, the yard's sitters and
 * every townsfolk `mountAmbientNpcs` draws and makes talkable.
 *
 * On top of that, what the placement judge does not know about:
 *
 * - **No second body.** Nothing a spot stands up or lays down comes within
 *   `BALANCE.ambientNpcSpacingPx` of a drawn townsfolk (the spacing the
 *   ambient townsfolk keep from each other), and a spot that is built
 *   around one of them references its `townsfolk.config.ts` row rather than
 *   spawning a copy.
 * - **The townsfolk keep their ground.** Every talker is still offered from
 *   the same best spot with the spots registered, and on the Landing the
 *   pier stays the pond's, plank for plank.
 * - **Content.** Every key has an English row (es and ja come with the
 *   translation pass), and every prop names a sheet the objects manifest has.
 */

interface District {
    map: TownsfolkMap;
    descriptor: DistrictDescriptor;
    fixture: ObstacleFixture;
    npcs: readonly DistrictObject[];
    stations: readonly DistrictStationDef[];
    pois: readonly DistrictPoi[];
    townsfolkRefs: Readonly<Record<string, readonly string[]>>;
    /** The scene, whose `districtPois()` has to hand these rows over. */
    scene: object;
}

const DISTRICTS: readonly District[] = [
    {
        map: 'north',
        descriptor: NORTH_DESCRIPTOR,
        fixture: NORTH_OBSTACLES as ObstacleFixture,
        npcs: readDistrictMap(NORTH_MAP as unknown as TiledMapJson).npcs,
        stations: NORTH_STATIONS,
        pois: GUILD_GROUNDS_POIS,
        townsfolkRefs: GUILD_GROUNDS_POI_TOWNSFOLK,
        scene: GuildGroundsScene.prototype,
    },
    {
        map: 'south',
        descriptor: SOUTH_DESCRIPTOR,
        fixture: SOUTH_OBSTACLES as ObstacleFixture,
        npcs: readDistrictMap(SOUTH_MAP as unknown as TiledMapJson).npcs,
        stations: SOUTH_STATIONS,
        pois: LANDING_POIS,
        townsfolkRefs: LANDING_POI_TOWNSFOLK,
        scene: LandingScene.prototype,
    },
];

/**
 * How far a referenced townsfolk may stand from the spot built around them:
 * a couple of walk-up radii, so the reference names somebody in view, not
 * somebody on the other side of the map. The furthest today is the picnic
 * family's grandmother, 125px from the blanket.
 */
const TOWNSFOLK_REFERENCE_PX = 128;

/** Everything one district registers besides its spots, laid out as the scene does. */
function layout(district: District) {
    const marker = (name: string): MapPoint => {
        const point = district.fixture.stations?.find(station => station.name === name);
        if (!point) throw new Error(`${district.map}.json no longer has a '${name}' point`);
        return { x: point.x, y: point.y };
    };
    const sceneKey = district.descriptor.key;
    const stations: PromptTarget[] = district.stations.map(station => ({
        key: station.key,
        ...marker(station.anchor),
    }));
    const seats: MapPoint[] = [];
    const sitters: DistrictInteractable[] = [];
    for (const station of district.stations) {
        const seat = stationSitterPoint(station, marker(station.anchor));
        if (!seat) continue;
        seats.push(seat);
        const row = sitterInteractable(sceneKey, station, seat);
        if (row) sitters.push(row);
    }
    const drawn = ambientNpcPlacements(district.npcs, stations, {
        hasSprite: species => getPMDSpriteInfo(species).hasSprite,
        minStationDistance: 24,
    });
    const talkers: DistrictInteractable[] = [...sitters];
    for (const npc of drawn) {
        const row = ambientNpcInteractable(sceneKey, district.map, npc, getPMDSpriteInfo(String(npc.props['species'])));
        if (row) talkers.push(row);
    }
    // Every body the scene draws that is not a keeper: the map's townsfolk
    // and the sitters at the yard's tables.
    const bodies: { name: string; point: MapPoint }[] = [
        ...drawn.map(npc => ({ name: npc.name, point: { x: npc.x, y: npc.y } })),
        ...seats.map((point, index) => ({ name: `sitter ${index}`, point })),
    ];
    const anchors = new Map(
        (district.fixture.stations ?? []).map(station => [station.name, { x: station.x, y: station.y }]),
    );
    const spawn = marker(district.descriptor.spawns!['hub']);
    return { stations, talkers, drawn, bodies, anchors, spawn, sceneKey };
}

/** Every point a row puts something at: its props, its townsfolk, its own spot. */
function standing(poi: DistrictPoi, at: MapPoint): { what: string; point: MapPoint }[] {
    return [
        ...(poi.inspect ? [{ what: 'inspect', point: at }] : []),
        ...(poi.props ?? []).map((prop, index) => ({
            what: `prop ${index} (${prop.sheet})`,
            point: poiPropPoint(at, prop),
        })),
        ...(poi.npcs ?? []).map((npc, index) => ({
            what: `npc ${npc.id ?? index} (${npc.species})`,
            point: poiNpcPoint(at, npc),
        })),
    ];
}

/** Every i18n key a row can show. */
function rowKeys(poi: DistrictPoi): string[] {
    const responseKeys = (response: InteractableResponse): string[] =>
        response.kind === 'talk' ? [...response.lines] : [];
    return [
        ...(poi.inspect ? [poi.inspect.label.key, ...responseKeys(poi.inspect.response)] : []),
        ...(poi.npcs ?? []).flatMap(npc => responseKeys(npc.response)),
    ];
}

function lookup(pack: unknown, key: string): unknown {
    let node = pack;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return node;
}

const SHEETS = new Set(OBJECTS_MANIFEST.sheets.flatMap(sheet => [sheet.key, sheet.name]));

for (const district of DISTRICTS) {
    describe(`${district.map}: points of interest (#1887)`, () => {
        const { stations, talkers, drawn, bodies, anchors, spawn, sceneKey } = layout(district);
        const placed = district.pois.map(poi => ({ poi, at: resolvePoiAnchor(poi, anchors) }));
        // The floods are the slow part, so each runs once, at collection
        // time, as `townsfolk-reach.spec.ts` lays its town out.
        const reach = mapReach(district.fixture, spawn);
        const before: PromptTarget[] = [...stations, ...talkers];
        const after: PromptTarget[] = [
            ...before,
            ...placed.flatMap(({ poi, at }) => {
                const row = at ? poiInspectInteractable(sceneKey, poi, at) : null;
                return row ? [row] : [];
            }),
        ];
        const problems = poiPlacementProblems(district.pois, {
            map: sceneKey,
            fixture: district.fixture,
            spawn,
            stations,
            anchors,
            interactables: talkers.map(row => ({ key: row.key, x: row.x, y: row.y })),
        });

        it('is what the scene mounts, four to eight spots of it', () => {
            const scene = district.scene as { districtPois(): readonly DistrictPoi[] };
            expect(scene.districtPois()).toBe(district.pois);
            expect(district.pois.length).toBeGreaterThanOrEqual(4);
            expect(district.pois.length).toBeLessThanOrEqual(8);
        });

        it('passes the placement judge with the whole town registered', () => {
            expect(problems).toEqual([]);
        });

        it(`puts nothing within ${BALANCE.ambientNpcSpacingPx}px of a drawn townsfolk`, () => {
            for (const { poi, at } of placed) {
                expect(at, poi.id).not.toBeNull();
                for (const { what, point } of standing(poi, at!)) {
                    for (const body of bodies) {
                        expect(
                            chebyshev(point, body.point),
                            `${poi.id} ${what} at (${point.x},${point.y}) is on ${body.name}`,
                        ).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
                    }
                }
            }
        });

        it('never spawns a second of a species the map already draws', () => {
            const species = new Set(drawn.map(npc => String(npc.props['species']).toLowerCase()));
            for (const { poi } of placed) {
                for (const npc of poi.npcs ?? []) {
                    expect(species.has(npc.species.toLowerCase()), `${poi.id}: ${npc.species}`).toBe(false);
                }
            }
        });

        it('references only talkable townsfolk, standing in view of the spot', () => {
            for (const [id, rows] of Object.entries(district.townsfolkRefs)) {
                const spot = placed.find(row => row.poi.id === id);
                expect(spot, `${id} is not a spot on this map`).toBeDefined();
                for (const rowKey of rows) {
                    const [map, name] = rowKey.split(':');
                    expect(map, rowKey).toBe(district.map);
                    const npc = drawn.find(placement => placement.name === name);
                    expect(npc, `${rowKey} is not drawn`).toBeDefined();
                    const row = townsfolkFor(district.map, { name, species: String(npc!.props['species']) });
                    expect(row?.response, `${rowKey} is scenery`).toBeTruthy();
                    expect(
                        Math.hypot(npc!.x - spot!.at!.x, npc!.y - spot!.at!.y),
                        `${rowKey} from ${id}`,
                    ).toBeLessThanOrEqual(TOWNSFOLK_REFERENCE_PX);
                }
            }
        });

        // Each a sweep of the whole flood: also taken once, here.
        const bestSpots = talkers.map(row => ({
            key: row.key,
            before: reach.promptSpot(row.key, before),
            after: reach.promptSpot(row.key, after),
        }));

        it('leaves every townsfolk and sitter its best spot', () => {
            for (const row of bestSpots) expect(row.after, row.key).toEqual(row.before);
        });

        if (district.map === 'south') {
            it('keeps the pier the pond is fished from', () => {
                // `townsfolk-reach.spec.ts`'s check, with the spots added:
                // every spot on the deck that named the pond still does.
                let onDeck = 0;
                for (let y = 400; y <= 640; y += 2) {
                    for (let x = 280; x <= 680; x += 2) {
                        const spot = { x, y };
                        if (!onLandingPier(spot)) continue;
                        if (!reach.standable(spot) || reach.promptAt(spot, before) !== 'pond') continue;
                        onDeck++;
                        expect(reach.promptAt(spot, after), `(${x},${y})`).toBe('pond');
                    }
                }
                expect(onDeck).toBeGreaterThan(0);
            });
        }

        it('has an English row for every key it shows, and no empty translation', () => {
            // es and ja arrive with the translation pass, not with the row
            // (owner, 2026-11-18): until then the pack falls back to English.
            // A translation that IS there must not be empty.
            for (const { poi } of placed) {
                for (const key of rowKeys(poi)) {
                    const english = lookup(EN, key);
                    expect(typeof english === 'string' && english.length > 0, `en: ${key}`).toBe(true);
                    for (const [lang, pack] of [
                        ['es', ES],
                        ['ja', JA],
                    ] as const) {
                        const text = lookup(pack, key);
                        if (text === undefined) continue;
                        expect(typeof text === 'string' && text.length > 0, `${lang}: ${key}`).toBe(true);
                    }
                }
            }
        });

        it('draws its props from sheets the objects manifest has', () => {
            for (const { poi } of placed) {
                for (const prop of poi.props ?? []) {
                    expect(SHEETS.has(prop.sheet), `${poi.id}: ${prop.sheet}`).toBe(true);
                }
            }
        });
    });
}
