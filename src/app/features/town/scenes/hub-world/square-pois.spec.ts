import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../../testing/fixtures/hub-obstacles.json';
import NORTH from '../../../../../../public/maps/north.json';
import SOUTH from '../../../../../../public/maps/south.json';
import SQUARE from '../../../../../../public/maps/square.json';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { DAILY_VISITOR_PERSONAS } from '../../../../shared/config/town/daily-visitor';
import { getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { TALK_TO_KEY, isInteractableKey, pickTalkLine } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { pickSpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { WALKER_FEET_DY } from '../../../../core/scenes/district-kit/district-plumbing';
import { NORTH_STATIONS } from '../district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../district/landing-stations';
import type { ChatterConditions } from '../../../../shared/config/town/hub-chatter';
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
import { OLD_WELL_ART, OLD_WELL_POINT } from './square-old-well';
import { squareV5Layout } from './square-layout';
import { parseSquareV5Contract } from './square-v5-contract';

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

/**
 * Every row as it stands on a late save, when the whole cast is there: the
 * cultivator's students arrive with Act 1, Pecharunt with Act 4's epilogue.
 */
const ROWS: DistrictInteractable[] = [
    ...SQUARE_TOWNSFOLK.map(row => townsfolkInteractable(row, townsfolkLineSet(row,
        conditions({ beats: new Set(['act1.guild-induction', 'act1.complete', 'act4.epilogue.complete']) })))),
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
    if (townsfolk?.response.kind === 'talk') {
        for (const set of townsfolk.response.sets) {
            keys.push(...set.lines);
            if (set.choice) {
                keys.push(...set.choice.options.flatMap(option => [option.label, option.reply]));
                if (set.choice.legacy) keys.push(set.choice.legacy.line);
            }
        }
    }
    else if (row.response.kind === 'talk') keys.push(...row.response.lines);
    // The same speaker may reuse a pool in two progression sets.
    return [...new Set(keys)];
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

        it('keeps every unrelated neighbour distinct from the intentional cultivator group', () => {
            const group = SQUARE_TOWNSFOLK.filter(row => row.id.startsWith('cultivator'));
            expect(group.length).toBe(4);
            expect(group.every(row => row.species === 'Psyduck')).toBe(true);
            const species = SQUARE_TOWNSFOLK.filter(row => !row.id.startsWith('cultivator'))
                .map(row => row.species.toLowerCase());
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
            // The neighbours who arrive later in the story, and the beat they arrive with.
            const arriveLater: Record<string, string> = {
                'cultivator-student-a': 'act1.complete',
                'cultivator-student-b': 'act1.complete',
                'cultivator-student-shiny': 'act1.complete',
                pecharunt: 'act4.epilogue.complete',
            };
            for (const row of SQUARE_TOWNSFOLK) {
                if (row.response.kind !== 'talk') continue;
                const sets = row.response.sets;
                const fallback = sets.findIndex(set => !set.requires);
                const arrives = arriveLater[row.id];
                if (arrives) {
                    expect(fallback, row.id).toBe(-1);
                    expect(townsfolkPresent(row, conditions()), row.id).toBe(false);
                    expect(townsfolkPresent(row, conditions({ beats: new Set([arrives]) })), row.id).toBe(true);
                } else expect(fallback, row.id).toBe(sets.length - 1);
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
                speaker: { species: 'Psyduck', dexNo: 54, variant: { shiny: true } },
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
                // Retain a real prompt area for all existing neighbours and
                // the fully populated late-story group, not a single sliver.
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

        it("never answers for Kangaskhan's storage, the bulletin board or the gate", () => {
            // Owner 2026-10-21: "the psyducks are too close to the kangaskhan
            // storage so often times i talk to them by mistake instead of the
            // storage". The strip in front of the counter is the only ground
            // that reaches the storage, so a townsfolk taking ANY of it is a
            // walk-up that names the wrong thing. The same holds for the
            // board and the gate, the other two stops on every run's loop.
            const before = offeredGround(STATIONS);
            const after = offeredGround(ALL);
            for (const key of ['storage', 'board', 'gate']) {
                expect(after.get(key), key).toBe(before.get(key));
            }
        });
    });
});

// The cultivator's group is intentional; progression uses the actual chatter
// matcher, so neither missing cast nor a closed gate invents new residents.
describe('cultivator Psyduck progression (#2010)', () => {
    const group = () => SQUARE_TOWNSFOLK.filter(row => row.id.startsWith('cultivator'));
    it('has one teacher, two midpoint students and one late shiny student', () => {
        expect(group().map(row => row.id)).toEqual([
            'cultivator', 'cultivator-student-a', 'cultivator-student-b', 'cultivator-student-shiny',
        ]);
        expect(group().every(row => row.species === 'Psyduck' && row.dexNo === 54)).toBe(true);
    });
    it('stands alone initially, gathers two students at induction, then a shiny group after Act 1', () => {
        const count = (beats: string[]) => group().filter(row => townsfolkPresent(row, conditions({ beats: new Set(beats) }))).length;
        expect(count([])).toBe(1);
        expect(count(['act1.guild-induction'])).toBe(3);
        expect(count(['act1.complete'])).toBe(4);
        expect(count(['act1.guild-induction', 'act1.complete'])).toBe(4);
        expect(group().filter(row => townsfolkPresent(row, null)).length).toBe(1);
    });
    it('cycles twelve cultivation aphorisms and changes to teaching after Act 1', () => {
        const leader = group().find(row => row.id === 'cultivator');
        expect(leader).toBeDefined();
        const initial = townsfolkLineSet(leader!, conditions());
        const middle = townsfolkLineSet(leader!, conditions({ beats: new Set(['act1.guild-induction']) }));
        const final = townsfolkLineSet(leader!, conditions({ beats: new Set(['act1.complete']) }));
        expect(initial?.lines.length).toBe(12);
        expect(new Set(initial?.lines).size).toBe(12);
        expect(middle?.lines).toEqual(initial?.lines);
        expect(final?.lines.length).toBe(12);
        expect(final?.lines).not.toEqual(initial?.lines);
        expect([initial?.pick, middle?.pick, final?.pick]).toEqual(['cycle', 'cycle', 'cycle']);
    });
    // What `square-cultivator.spec.ts` read off the live square at the
    // `initial` and `induction` stages until 2026-10-22: the e2e keeps one
    // stage (`complete`, every body drawn and spoken to), and which lines the
    // earlier stages open with is the line table's, not the browser's.
    it('opens with the first saying before Act 1 ends, the first teaching after, and each student its own pair', () => {
        const at = (beats: string[]) => conditions({ beats: new Set(beats) });
        const first = (id: string, beats: string[]) => {
            const row = group().find(candidate => candidate.id === id)!;
            const set = townsfolkLineSet(row, at(beats));
            return set ? pickTalkLine({ kind: 'talk', lines: set.lines, pick: set.pick }, { key: id, talks: 0, day: '2026-10-22' }) : null;
        };
        const induction = ['act1.guild-induction', 'square.charter'];
        expect(first('cultivator', [])).toBe('story.square.townsfolk.cultivator.1');
        expect(first('cultivator', induction)).toBe('story.square.townsfolk.cultivator.1');
        expect(first('cultivator', [...induction, 'act1.complete'])).toBe('story.square.townsfolk.cultivator.13');
        for (const id of ['cultivator-student-a', 'cultivator-student-b']) {
            const row = group().find(candidate => candidate.id === id)!;
            expect(townsfolkLineSet(row, at(induction))?.lines, id)
                .toEqual([`story.square.townsfolk.${id}.1`, `story.square.townsfolk.${id}.2`]);
            expect(townsfolkLineSet(row, at([...induction, 'act1.complete']))?.lines, id)
                .toEqual([`story.square.townsfolk.${id}.3`, `story.square.townsfolk.${id}.4`]);
        }
    });
    it('uses the verified normal shiny coat, not the manifest’s mislabeled cutscene coat', () => {
        const student = group().find(row => row.id === 'cultivator-student-shiny');
        expect(student).toBeDefined();
        const set = townsfolkLineSet(student!, conditions({ beats: new Set(['act1.complete']) }));
        const coat = townsfolkLook(student!, set).variant;
        expect(coat).toEqual({ shiny: true, variantId: '0000/0001' });
        // Metadata copied from real0054 CDNmanifest2026-10-14. The named
        // Cutscene variant's shiny flag must not override the selected coat.
        expect(pickSpriteVariant([
            { id: '0000', name: '0000', path: '0000', is_shiny: false },
            { id: '0001', name: 'Cutscene', path: '0001', is_shiny: true },
            { id: '0000/0001', name: 'Shiny', path: '0000_0001', is_shiny: true },
        ], coat)?.id).toBe('0000/0001');
        expect(townsfolkPresent(student!, conditions())).toBe(false);
        const late = conditions({ beats: new Set(['act1.complete']) });
        expect(group().filter(row => townsfolkLook(row, townsfolkLineSet(row, late)).variant.shiny)
            .map(row => row.id)).toEqual(['cultivator-student-shiny']);
    });
    it('speaks with the face of the coat it is drawn in (owner, 2026-10-23: the blue Psyduck had the yellow face)', () => {
        const late = conditions({ beats: new Set(['act1.complete']) });
        const speaker = (id: string) => {
            const row = group().find(candidate => candidate.id === id)!;
            const response = townsfolkInteractable(row, townsfolkLineSet(row, late)).response;
            return response.kind === 'talk' ? response.speaker : undefined;
        };
        expect(speaker('cultivator-student-shiny')).toEqual({
            species: 'Psyduck', dexNo: 54, variant: { shiny: true, variantId: '0000/0001' },
        });
        // A plain coat names none, so its talk is the base face as before.
        expect(speaker('cultivator-student-a')).toEqual({ species: 'Psyduck', dexNo: 54 });
    });
});

it('keeps the cultivation audience nearby and facing its teacher', () => {
    const rows = SQUARE_TOWNSFOLK.filter(row => row.id.startsWith('cultivator'));
    const teacher = rows.find(row => row.id === 'cultivator')!;
    const facing = { up: [0, -1], 'up-right': [1, -1], right: [1, 0], 'down-right': [1, 1],
        down: [0, 1], 'down-left': [-1, 1], left: [-1, 0], 'up-left': [-1, -1] };
    for (const student of rows.filter(row => row !== teacher)) {
        const dx = teacher.x - student.x, dy = teacher.y - student.y;
        expect(Math.hypot(dx, dy), student.id).toBeLessThanOrEqual(80);
        const vector = facing[student.facing];
        expect(vector[0] * dx + vector[1] * dy, student.id).toBeGreaterThan(0);
    }
    for (const row of rows) {
        for (const neighbour of SQUARE_TOWNSFOLK.filter(other => other !== row)) {
            expect(Math.hypot(row.x - neighbour.x, row.y - neighbour.y), `${row.id} / ${neighbour.id}`)
                .toBeGreaterThanOrEqual(24);
        }
    }
});

describe('the Anthony neighbour', () => {
    it('has a real explicit no/yes question and ordinary want/grudge cycle', () => {
        const row = SQUARE_TOWNSFOLK.find(row => row.id === 'anthony-hater')!;
        const response = townsfolkInteractable(row).response;
        expect(response.kind).toBe('talk');
        if (response.kind !== 'talk') throw new Error('Anthony neighbour is not talkable');
        expect(response.lines).toHaveLength(3);
        expect(response.choice?.prompt).toBe(response.lines[0]);
        expect(response.choice?.options.map(option => option.key)).toEqual(['no', 'yes']);
        expect(response.choice?.legacy?.id).toBe('awakening-anthony');
        expect(response.choice?.id).not.toBe('awakening-anthony');
    });
});

it('keeps the requested yes/no replies distinct and the new neighbour reachable', () => {
    const row = SQUARE_TOWNSFOLK.find(row => row.id === 'anthony-hater')!;
    const def = townsfolkInteractable(row);
    expect(offeredGround(ALL).get(def.key)).toBeGreaterThan(0);
    const pack = readPack('en');
    expect(lookup(pack, 'story.square.townsfolk.anthony-hater.reply.yes')).toBe('AKHTOOP.');
    expect(lookup(pack, 'story.square.townsfolk.anthony-hater.reply.no')).toBe('Best of luck.');
    expect(lookup(pack, 'story.act1.awakening')).toBeUndefined();
});

// Doc 71 §10, A4-7e: after the epilogue Pecharunt stays in the square, small
// and sulky, holding a lantern wrong. The lantern wall is at the Landing (doc 71 §21),
// so it stands by the Old Well, and the lantern is in its lines.
describe('Pecharunt after the epilogue (A4-7e)', () => {
    const row = SQUARE_TOWNSFOLK.find(candidate => candidate.id === 'pecharunt')!;

    it('is not in the square before the epilogue is complete, and is after', () => {
        expect(row).toMatchObject({ species: 'Pecharunt', dexNo: 1025 });
        expect(townsfolkPresent(row, null)).toBe(false);
        expect(townsfolkPresent(row, conditions())).toBe(false);
        // Act 4 played, its epilogue not yet: still not there.
        expect(townsfolkPresent(row, conditions({ beats: new Set(['act4.pecharunt', 'act4.farewell', 'act4.return']) }))).toBe(false);
        expect(townsfolkPresent(row, conditions({ beats: new Set(['act4.epilogue.complete']) }))).toBe(true);
    });

    it('cycles its lines, every one about the lantern it holds', () => {
        const set = townsfolkLineSet(row, conditions({ beats: new Set(['act4.epilogue.complete']) }));
        expect(set?.pick).toBe('cycle');
        expect(set?.lines).toEqual([1, 2, 3].map(n => `story.square.townsfolk.pecharunt.${n}`));
        const pack = readPack('en');
        // Every line opens on what Pecharunt does with it, so any one talk
        // shows the lantern held wrong, not only the first.
        for (const key of set!.lines) expect(lookup(pack, key), key).toMatch(/^\((?:.*lantern|not letting go of it)/);
        expect(townsfolkInteractable(row, set).response).toMatchObject({ speaker: { species: 'Pecharunt', dexNo: 1025 } });
    });

    it('stands on the verge near the Old Well', () => {
        expect(REACH.standable(row)).toBe(false);
        expect(Math.hypot(row.x - OLD_WELL_POINT.x, row.y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(40);
    });

    it('stands beside the Old Well on the live square, clear of its art', () => {
        // v5 carries the row across (`rosterTownsfolk`); the well is drawn there.
        const v5 = squareV5Layout(parseSquareV5Contract(LIVE).contract!, path => path);
        const there = v5.townsfolk(SQUARE_TOWNSFOLK).find(candidate => candidate.id === 'pecharunt')!;
        expect(Math.hypot(there.x - OLD_WELL_POINT.x, there.y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(40);
        // East of the art's box (42 wide, centred on the point), feet on the grass.
        expect(there.x).toBeGreaterThan(OLD_WELL_POINT.x + OLD_WELL_ART.w / 2);
    });
});
