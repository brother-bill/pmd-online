import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import NORTH from '../../../../../public/maps/north.json';
import SOUTH from '../../../../../public/maps/south.json';
import SQUARE from '../../../../../public/maps/square.json';
import { mapReach } from '../../../../testing/station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { DAILY_VISITOR_PERSONAS } from '../../../shared/config/daily-visitor';
import { getEmoteDef } from '../../../shared/config/emote-registry';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { TALK_TO_KEY, isInteractableKey, pickTalkLine } from '../district/district-interactables';
import type { DistrictInteractable } from '../district/district-interactables';
import { WALKER_FEET_DY } from '../district/district-plumbing';
import { NORTH_STATIONS } from '../district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../district/landing-stations';
import type { ChatterConditions } from '../../../shared/config/hub-chatter';
import {
    SQUARE_POIS,
    SQUARE_TOWNSFOLK,
    poiInteractable,
    sameTownsfolkLook,
    townsfolkInteractable,
    townsfolkLineSet,
    townsfolkLook,
    townsfolkPresent,
    townsfolkSpriteId,
} from './square-pois';
import type { SquareTownsfolk } from './square-pois';
import { HUB_DESCRIPTOR, SQUARE_STATIONS, VISITOR_POINT } from './square-stations';

/**
 * The square's townsfolk and landmarks (#1887): each one can be walked up
 * to, none of them crowds a counter, and every one is its own.
 *
 * The geometry runs on the same flood `hub-station-reach.spec.ts` uses —
 * the shipped `obstacles` layer, frozen by `pnpm run emit:map-obstacles hub`
 * — and asks the walk-up prompt's own question (`promptAt`, the scene's
 * `nearestWithin`) of the whole square at once: stations, the daily
 * visitor's spot and every row in `square-pois.ts`.
 */

const REACH: MapReach = mapReach(OBSTACLES as ObstacleFixture, HUB_DESCRIPTOR.spawnDefault);

const STATIONS: PromptTarget[] = [
    ...SQUARE_STATIONS.map(station => ({ key: station.key, x: station.x, y: station.y })),
    { key: 'visitor', ...VISITOR_POINT },
];

const ROWS: DistrictInteractable[] = [
    ...SQUARE_TOWNSFOLK.map(row => townsfolkInteractable(row)),
    ...SQUARE_POIS.map(poiInteractable),
];

const ALL: PromptTarget[] = [...STATIONS, ...ROWS.map(row => ({ key: row.key, x: row.x, y: row.y }))];

/** Every standable sprite position on the square, at the flood's 2px. */
const GROUND: { x: number; y: number }[] = (() => {
    const points: { x: number; y: number }[] = [];
    for (let y = 0; y < OBSTACLES.mapHeight; y += 2) {
        for (let x = 0; x < OBSTACLES.mapWidth; x += 2) {
            if (REACH.standable({ x, y })) points.push({ x, y });
        }
    }
    return points;
})();

/** How many standable spots the prompt names each key from. */
function offeredGround(targets: readonly PromptTarget[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const point of GROUND) {
        const key = REACH.promptAt(point, targets);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

function readPack(lang: string): Record<string, unknown> {
    return JSON.parse(
        readFileSync(join(process.cwd(), `public/i18n/${lang}.json`), 'utf8'),
    ) as Record<string, unknown>;
}

function lookup(pack: Record<string, unknown>, key: string): unknown {
    return key
        .split('.')
        .reduce<unknown>(
            (node, part) =>
                node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
            pack,
        );
}

/**
 * Every i18n key a row can show: its prompt name and its lines — for a
 * townsfolk, the lines of EVERY set, not only the one that plays today.
 */
function rowKeys(row: DistrictInteractable): string[] {
    const keys = row.label.key === TALK_TO_KEY ? [] : [row.label.key];
    const townsfolk = SQUARE_TOWNSFOLK.find(t => townsfolkInteractable(t).key === row.key);
    if (townsfolk?.response.kind === 'talk') keys.push(...townsfolk.response.sets.flatMap(set => set.lines));
    else if (row.response.kind === 'talk') keys.push(...row.response.lines);
    return keys;
}

/** The empty save's conditions, with whatever a case overrides. */
function conditions(over: Partial<ChatterConditions> = {}): ChatterConditions {
    return {
        rankTier: 1,
        beats: new Set(),
        choices: {},
        standing: {},
        weekday: 5,
        visitor: null,
        partySize: 2,
        partySpecies: new Set(['Pikachu', 'Eevee']),
        hasCast: true,
        ...over,
    };
}

/** A made-up neighbour: one choice-gated set, with a coat of its own, over the fallback. */
const GATED: SquareTownsfolk = {
    id: 'psyduck',
    species: 'Psyduck',
    dexNo: 54,
    x: 0,
    y: 0,
    facing: 'down',
    response: {
        kind: 'talk',
        sets: [
            {
                requires: { choice: { id: 'act1.awakening', is: 'calm' } },
                lines: ['story.square.townsfolk.psyduck.3', 'story.square.townsfolk.psyduck.4'],
                pick: 'daily',
                sprite: { variant: { shiny: true } },
            },
            { lines: ['story.square.townsfolk.psyduck.1', 'story.square.townsfolk.psyduck.2'] },
        ],
    },
};

/** `GATED`'s two sets, gated first. */
const [GATED_SET, FALLBACK_SET] = GATED.response.kind === 'talk' ? GATED.response.sets : [];

function speciesOnMap(map: { layers: { name: string; objects?: unknown[] }[] }): string[] {
    const npcs = map.layers.find(layer => layer.name === 'NPCs')?.objects ?? [];
    return (npcs as { properties?: { name: string; value: unknown }[] }[])
        .map(npc => npc.properties?.find(prop => prop.name === 'species')?.value)
        .filter((species): species is string => typeof species === 'string');
}

describe('square townsfolk and points of interest (#1887)', () => {
    describe('content', () => {
        it('is dense: eight townsfolk and seven landmarks, in every quarter of the square', () => {
            expect(SQUARE_TOWNSFOLK.length).toBeGreaterThanOrEqual(8);
            expect(SQUARE_POIS.length).toBeGreaterThanOrEqual(7);
            // Quarters split at the crossroads stone, the square's middle.
            const centre = SQUARE_POIS.find(poi => poi.id === 'crossroads')!;
            const quarters = new Map<string, number>();
            for (const row of [...SQUARE_TOWNSFOLK, ...SQUARE_POIS]) {
                if (row === centre) continue;
                const quarter = `${row.y < centre.y ? 'N' : 'S'}${row.x < centre.x ? 'W' : 'E'}`;
                quarters.set(quarter, (quarters.get(quarter) ?? 0) + 1);
            }
            for (const quarter of ['NW', 'NE', 'SW', 'SE']) {
                expect(quarters.get(quarter) ?? 0, quarter).toBeGreaterThanOrEqual(3);
            }
        });

        it('namespaces every key under the square, never as a station', () => {
            const keys = ROWS.map(row => row.key);
            expect(new Set(keys).size).toBe(keys.length);
            for (const key of keys) {
                expect(isInteractableKey(key), key).toBe(true);
                expect(key.split(':')[1], key).toBe(HUB_DESCRIPTOR.key);
                expect(STATIONS.some(station => station.key === key)).toBe(false);
            }
        });

        it('casts species nobody else in town plays', () => {
            const species = SQUARE_TOWNSFOLK.map(row => row.species.toLowerCase());
            expect(new Set(species).size).toBe(species.length);
            const taken = new Set(
                [
                    ...[...SQUARE_STATIONS, ...NORTH_STATIONS, ...SOUTH_STATIONS].flatMap(station => [
                        station.npcName,
                        station.sitter?.npcName,
                    ]),
                    ...DAILY_VISITOR_PERSONAS.map(persona => persona.species),
                    ...speciesOnMap(NORTH),
                    ...speciesOnMap(SOUTH),
                ]
                    .filter((name): name is string => !!name)
                    .map(name => name.toLowerCase()),
            );
            for (const name of species) expect(taken.has(name), name).toBe(false);
        });

        it('loads a real sprite for every townsfolk, by its own dex number', () => {
            for (const row of SQUARE_TOWNSFOLK) {
                const info = getPMDSpriteInfo(row.species);
                expect(info.hasSprite, row.species).toBe(true);
                expect(townsfolkSpriteId(row), row.species).toBe(info.spriteId);
            }
        });

        it('gives every row its own lines, in all three packs', () => {
            const packs = ['en', 'es', 'ja'].map(lang => [lang, readPack(lang)] as const);
            const seen = new Set<string>();
            for (const row of ROWS) {
                for (const key of rowKeys(row)) {
                    expect(seen.has(key), `${key} is used twice`).toBe(false);
                    seen.add(key);
                    for (const [lang, pack] of packs) {
                        const text = lookup(pack, key);
                        expect(typeof text === 'string' && text.trim().length > 0, `${lang}: ${key}`).toBe(
                            true,
                        );
                    }
                }
            }
        });

        it('keys every townsfolk line story.square.townsfolk.<id>.<n>', () => {
            for (const row of SQUARE_TOWNSFOLK) {
                if (row.response.kind !== 'talk') continue;
                for (const key of row.response.sets.flatMap(set => set.lines)) {
                    expect(key, row.id).toMatch(new RegExp(`^story\\.square\\.townsfolk\\.${row.id}\\.\\d+$`));
                }
            }
        });

        it('ends every talk on its fallback set: a set after one could never play', () => {
            for (const row of SQUARE_TOWNSFOLK) {
                if (row.response.kind !== 'talk') continue;
                const sets = row.response.sets;
                // Today every neighbour is always there. One who arrives only
                // with the story (no fallback at all) is a content decision for
                // the ticket that adds them, and loosens this line.
                expect(sets.findIndex(set => !set.requires), row.id).toBe(sets.length - 1);
            }
        });

        it('says something on every walk-up: two lines or more, or a known emote', () => {
            for (const row of SQUARE_TOWNSFOLK) {
                if (row.response.kind !== 'talk') continue;
                for (const set of row.response.sets) expect(set.lines.length, row.id).toBeGreaterThanOrEqual(2);
            }
            for (const row of ROWS) {
                const response = row.response;
                if (response.kind === 'talk') {
                    expect(response.lines.length, row.key).toBeGreaterThanOrEqual(2);
                } else {
                    expect(response.kind, row.key).toBe('emote');
                    if (response.kind === 'emote') expect(getEmoteDef(response.emoteId), row.key).toBeDefined();
                }
            }
        });
    });

    describe('as interactables', () => {
        it('names a townsfolk "Talk to <species>" and speaks with their own face', () => {
            const lotad = SQUARE_TOWNSFOLK.find(row => row.id === 'lotad')!;
            const row = townsfolkInteractable(lotad);
            expect(row.key).toBe(`npc:${HUB_DESCRIPTOR.key}:lotad`);
            expect(row.label).toEqual({ key: TALK_TO_KEY, speciesParams: { name: 'Lotad' } });
            expect(row.response).toMatchObject({ kind: 'talk', speaker: { species: 'Lotad', dexNo: 270 } });
        });

        it('passes an emote townsfolk through untouched', () => {
            const jigglypuff = SQUARE_TOWNSFOLK.find(row => row.id === 'jigglypuff')!;
            expect(townsfolkInteractable(jigglypuff).response).toEqual({ kind: 'emote', emoteId: 'emoji.note' });
        });

        it('names a landmark by its own key and narrates it with no face', () => {
            const crossroads = SQUARE_POIS.find(row => row.id === 'crossroads')!;
            const row = poiInteractable(crossroads);
            expect(row.key).toBe(`poi:${HUB_DESCRIPTOR.key}:crossroads`);
            expect(row.label).toEqual({ key: 'story.square.poi.crossroads.name' });
            expect(row.response).toEqual({
                kind: 'talk',
                lines: crossroads.lines,
                faceSpeaker: false,
            });
        });

        it('picks lines deterministically: in order per visit, by day for the gossips', () => {
            const crossroads = poiInteractable(SQUARE_POIS.find(row => row.id === 'crossroads')!);
            if (crossroads.response.kind !== 'talk') throw new Error('crossroads is a talk');
            const at = (talks: number) =>
                pickTalkLine(crossroads.response as never, { key: crossroads.key, talks, day: '2026-10-12' });
            expect([at(0), at(1), at(2)]).toEqual([
                'story.square.poi.crossroads.1',
                'story.square.poi.crossroads.2',
                'story.square.poi.crossroads.1',
            ]);

            const pachirisu = townsfolkInteractable(SQUARE_TOWNSFOLK.find(row => row.id === 'pachirisu')!);
            if (pachirisu.response.kind !== 'talk') throw new Error('pachirisu is a talk');
            expect(pachirisu.response.pick).toBe('daily');
            const today = (talks: number, day: string) =>
                pickTalkLine(pachirisu.response as never, { key: pachirisu.key, talks, day });
            expect(today(0, '2026-10-12')).toBe(today(5, '2026-10-12'));
        });
    });

    describe('line sets that follow the story', () => {
        it('picks the gated set while its choice is recorded, the fallback otherwise', () => {
            expect(townsfolkLineSet(GATED, conditions({ choices: { 'act1.awakening': 'calm' } }))).toBe(GATED_SET);
            expect(townsfolkLineSet(GATED, conditions({ choices: { 'act1.awakening': 'brave' } }))).toBe(FALLBACK_SET);
            expect(townsfolkLineSet(GATED, conditions())).toBe(FALLBACK_SET);
            // An unreadable save knows no choice: only the fallback holds.
            expect(townsfolkLineSet(GATED, null)).toBe(FALLBACK_SET);
        });

        it('takes the first set that holds, in order', () => {
            const row: SquareTownsfolk = {
                ...GATED,
                response: {
                    kind: 'talk',
                    sets: [
                        { requires: { beats: ['act1.lugia'] }, lines: ['a.1', 'a.2'] },
                        { requires: { minRankTier: 2 }, lines: ['b.1', 'b.2'] },
                        { lines: ['c.1', 'c.2'] },
                    ],
                },
            };
            const both = conditions({ beats: new Set(['act1.lugia']), rankTier: 3 });
            expect(townsfolkLineSet(row, both)?.lines).toEqual(['a.1', 'a.2']);
            expect(townsfolkLineSet(row, conditions({ rankTier: 3 }))?.lines).toEqual(['b.1', 'b.2']);
            expect(townsfolkLineSet(row, conditions())?.lines).toEqual(['c.1', 'c.2']);
        });

        it('stands nobody up whose every set is gated and none holds', () => {
            const arrivesLater: SquareTownsfolk = {
                ...GATED,
                response: { kind: 'talk', sets: [{ requires: { beats: ['act1.lugia'] }, lines: ['a.1', 'a.2'] }] },
            };
            expect(townsfolkPresent(arrivesLater, conditions())).toBe(false);
            expect(townsfolkPresent(arrivesLater, null)).toBe(false);
            expect(townsfolkPresent(arrivesLater, conditions({ beats: new Set(['act1.lugia']) }))).toBe(true);
            // An emote townsfolk has no sets, and is always there.
            expect(townsfolkPresent(SQUARE_TOWNSFOLK.find(row => row.id === 'jigglypuff')!, null)).toBe(true);
        });

        it("speaks the picked set's lines and pick, with the face of its look", () => {
            const gated = townsfolkInteractable(GATED, GATED_SET);
            expect(gated.response).toEqual({
                kind: 'talk',
                lines: ['story.square.townsfolk.psyduck.3', 'story.square.townsfolk.psyduck.4'],
                pick: 'daily',
                speaker: { species: 'Psyduck', dexNo: 54 },
            });
            // With no set named, the fallback: what plays when nothing is known.
            const fallback = townsfolkInteractable(GATED);
            expect(fallback.response).toEqual({
                kind: 'talk',
                lines: ['story.square.townsfolk.psyduck.1', 'story.square.townsfolk.psyduck.2'],
                speaker: { species: 'Psyduck', dexNo: 54 },
            });
            expect(gated.key).toBe(fallback.key);
        });

        it("overrides the row's sprite field by field, and tells a changed look apart", () => {
            expect(townsfolkLook(GATED, FALLBACK_SET)).toEqual({ species: 'Psyduck', dexNo: 54, variant: {} });
            expect(townsfolkLook(GATED, GATED_SET)).toEqual({ species: 'Psyduck', dexNo: 54, variant: { shiny: true } });
            expect(sameTownsfolkLook(townsfolkLook(GATED, GATED_SET), townsfolkLook(GATED, FALLBACK_SET))).toBe(false);
            expect(sameTownsfolkLook(townsfolkLook(GATED, FALLBACK_SET), townsfolkLook(GATED, null))).toBe(true);

            const golduck = { lines: ['x.1', 'x.2'], sprite: { species: 'Golduck', dexNo: 55 } };
            expect(townsfolkLook(GATED, golduck)).toEqual({ species: 'Golduck', dexNo: 55, variant: {} });
            expect(townsfolkSpriteId(townsfolkLook(GATED, golduck))).toBe('0055');
            const row = townsfolkInteractable(GATED, golduck);
            expect(row.label).toEqual({ key: TALK_TO_KEY, speciesParams: { name: 'Golduck' } });
            expect(row.response).toMatchObject({ speaker: { species: 'Golduck', dexNo: 55 } });
        });
    });

    describe('on the map', () => {
        it('offers every row somewhere a player can walk to', () => {
            const ground = offeredGround(ALL);
            for (const row of ROWS) {
                // More than a sliver: the least today is Lotad, offered from
                // the bridge's north half only (59 spots of the flood's 2px).
                expect(ground.get(row.key) ?? 0, row.key).toBeGreaterThanOrEqual(40);
                const spot = REACH.promptSpot(row.key, ALL);
                expect(spot, `${row.key} is never offered`).not.toBeNull();
                // Close enough that the prompt reads as being ABOUT the thing:
                // the furthest today is the mailbox, 43px over its hedge.
                expect(Math.hypot(spot!.x - row.x, spot!.y - row.y), row.key).toBeLessThanOrEqual(48);
            }
        });

        it('stands every townsfolk off the road, so nobody is walked through', () => {
            for (const row of SQUARE_TOWNSFOLK) {
                expect(REACH.standable(row), row.id).toBe(false);
            }
        });

        it('stands no townsfolk with their feet on a tree crown or a hedge', () => {
            // The `canopy` layer is every crown and hedge the painting draws
            // (`hub-ambient-props.spec.ts`). Judged at the FEET, the row the
            // sprite stands on and sorts by: Jigglypuff's body overlaps the
            // lone tree's trunk, which is what standing under a tree looks like.
            const canopy = (SQUARE.layers.find(layer => layer.name === 'canopy')?.objects ?? []) as {
                x: number;
                y: number;
                width: number;
                height: number;
            }[];
            expect(canopy.length).toBeGreaterThan(0);
            for (const row of SQUARE_TOWNSFOLK) {
                const feet = { x: row.x, y: row.y + WALKER_FEET_DY };
                const on = canopy.some(
                    rect =>
                        feet.x >= rect.x &&
                        feet.x <= rect.x + rect.width &&
                        feet.y >= rect.y &&
                        feet.y <= rect.y + rect.height,
                );
                expect(on, row.id).toBe(false);
            }
        });

        it('keeps clear of every counter and of the visitor', () => {
            // A keeper is a 32px sprite with a label over it; 40px keeps a
            // neighbour from being drawn into either. The closest today is
            // the crossroads stone, 42px from the visitor on its rim.
            for (const row of ROWS) {
                for (const station of STATIONS) {
                    expect(
                        Math.hypot(row.x - station.x, row.y - station.y),
                        `${row.key} ↔ ${station.key}`,
                    ).toBeGreaterThanOrEqual(40);
                }
            }
        });

        it("takes no counter's best spot, and leaves every counter most of its ground", () => {
            const before = offeredGround(STATIONS);
            const after = offeredGround(ALL);
            for (const station of STATIONS) {
                expect(REACH.promptSpot(station.key, ALL), station.key).toEqual(
                    REACH.promptSpot(station.key, STATIONS),
                );
                // Measured when placed: the guild and the visitor keep the
                // least, 80%, with the crossroads stone between them.
                const kept = (after.get(station.key) ?? 0) / (before.get(station.key) ?? 1);
                expect(kept, station.key).toBeGreaterThanOrEqual(0.7);
            }
            // The Kecleon brothers split one alcove to the pixel
            // (`hub-station-reach.spec.ts`); nothing here may move that line.
            expect(after.get('shop')).toBe(before.get('shop'));
            expect(after.get('tmshop')).toBe(before.get('tmshop'));
        });
    });
});
