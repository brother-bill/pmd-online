import { describe, expect, it } from 'vitest';
import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import JA from '../../../../../public/i18n/ja.json';
import NORTH_MAP from '../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../public/maps/south.json';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { DistrictObject, TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { ambientNpcInteractable, ambientNpcPlacements } from '../../../features/town/scenes/district/district-props';
import type { DistrictStationDef } from '../../../core/scenes/district-kit/district-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from '../../../features/town/scenes/district/guild-grounds-stations';
import { SOUTH_DESCRIPTOR, SOUTH_STATIONS } from '../../../features/town/scenes/district/landing-stations';
import { TALK_TO_KEY } from '../../../core/scenes/district-kit/district-interactables';
import { getEmoteDef } from '../emotes/emote-registry';
import { getPMDSpriteInfo } from '../../lib/pokemon-data';
import {
    TOWNSFOLK_BY_SPECIES,
    TOWNSFOLK_ROWS,
    townsfolkFor,
    townsfolkKeys,
    townsfolkRowKey,
} from './townsfolk.config';
import type { TownsfolkMap, TownsfolkRow } from './townsfolk.config';

/**
 * The districts' townsfolk, as content (#1887): every one the scene draws
 * has something to answer with, every line exists in all three packs, and
 * the table's rules — literal keys, no registry names baked into a
 * sentence, a service only where PMDO's role names a counter — hold.
 *
 * Where each one can be walked up to is `townsfolk-reach.spec.ts`.
 */

const MAPS: readonly {
    map: TownsfolkMap;
    sceneKey: string;
    npcs: readonly DistrictObject[];
    anchors: ReadonlyMap<string, { x: number; y: number }>;
    stations: readonly DistrictStationDef[];
}[] = [
    { map: 'north', sceneKey: NORTH_DESCRIPTOR.key, ...read(NORTH_MAP), stations: NORTH_STATIONS },
    { map: 'south', sceneKey: SOUTH_DESCRIPTOR.key, ...read(SOUTH_MAP), stations: SOUTH_STATIONS },
];

function read(json: unknown) {
    const map = readDistrictMap(json as TiledMapJson);
    return { npcs: map.npcs, anchors: map.anchors };
}

/** What the scene draws on a map — `mountAmbientNpcs`' own filter. */
function drawn(entry: (typeof MAPS)[number]): DistrictObject[] {
    const stations = entry.stations.map(station => entry.anchors.get(station.anchor) ?? station);
    return ambientNpcPlacements(entry.npcs, stations, {
        hasSprite: species => getPMDSpriteInfo(species).hasSprite,
        minStationDistance: 24,
    });
}

const species = (npc: DistrictObject) => String(npc.props['species']);

/** Every row, with where it came from. */
const ALL_ROWS: readonly [string, TownsfolkRow][] = [
    ...Object.entries(TOWNSFOLK_ROWS),
    ...Object.entries(TOWNSFOLK_BY_SPECIES).map(([name, row]) => [`species:${name}`, row] as [string, TownsfolkRow]),
];

/** Every line a sitter in town says. */
const SITTER_LINES: readonly string[] = [...NORTH_STATIONS, ...SOUTH_STATIONS].flatMap(
    station => station.sitter?.talk?.lines ?? [],
);

function lookup(pack: unknown, key: string): unknown {
    return key
        .split('.')
        .reduce<unknown>(
            (node, part) =>
                node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
            pack,
        );
}

describe('townsfolk.config (#1887)', () => {
    describe('coverage', () => {
        for (const entry of MAPS) {
            it(`answers for every townsfolk drawn on ${entry.map}`, () => {
                const npcs = drawn(entry);
                expect(npcs.length).toBeGreaterThan(0);
                // The object names key the rows, so they must name one each.
                const names = npcs.map(npc => npc.name);
                expect(new Set(names).size).toBe(names.length);
                for (const npc of npcs) {
                    const row = townsfolkFor(entry.map, { name: npc.name, species: species(npc) });
                    expect(row, `${entry.map}:${npc.name} (${species(npc)}) has no row`).not.toBeNull();
                }
            });

            it(`names only placements that are on ${entry.map}, and drawn`, () => {
                // A row for a placement the scene drops is dead content; a row
                // for a name the map lost is a typo the fallback would hide.
                const names = new Set(drawn(entry).map(npc => npc.name));
                for (const key of Object.keys(TOWNSFOLK_ROWS)) {
                    const [map, name] = key.split(':');
                    if (map !== entry.map) continue;
                    expect(names.has(name), key).toBe(true);
                }
            });
        }

        it('keys rows by map, then the placement name', () => {
            expect(townsfolkRowKey('north', 'Swap_Owner')).toBe('north:Swap_Owner');
            for (const key of Object.keys(TOWNSFOLK_ROWS)) {
                expect(key, key).toMatch(/^(north|south):[A-Za-z0-9_]+$/);
            }
        });

        it("falls back to the species, and prefers a placement's own row", () => {
            // The tag pair stands on both maps under the same two names.
            for (const map of ['north', 'south'] as const) {
                expect(townsfolkFor(map, { name: 'NPC_Catch_1', species: 'rattata' })).toBe(
                    TOWNSFOLK_BY_SPECIES['rattata'],
                );
            }
            expect(townsfolkFor('north', { name: 'NPC_Elder', species: 'rattata' })).toBe(
                TOWNSFOLK_ROWS['north:NPC_Elder'],
            );
            expect(townsfolkFor('north', { name: 'Nobody', species: 'Rattata' })).toBe(
                TOWNSFOLK_BY_SPECIES['rattata'],
            );
            expect(townsfolkFor('north', { name: 'Nobody', species: 'mew' })).toBeNull();
        });
    });

    describe('responses', () => {
        it('talks in one to three literal story.townsfolk keys, none shared', () => {
            const seen = new Set<string>();
            for (const [id, row] of ALL_ROWS) {
                if (row.response?.kind !== 'talk') continue;
                expect(row.response.lines.length, id).toBeGreaterThanOrEqual(1);
                expect(row.response.lines.length, id).toBeLessThanOrEqual(3);
                for (const key of row.response.lines) {
                    expect(key, id).toMatch(/^story\.townsfolk\.[A-Za-z0-9_.]+$/);
                    expect(seen.has(key), `${key} is used twice`).toBe(false);
                    seen.add(key);
                }
            }
            for (const key of SITTER_LINES) {
                expect(key).toMatch(/^story\.townsfolk\.yard\./);
                expect(seen.has(key), `${key} is used twice`).toBe(false);
                seen.add(key);
            }
        });

        it('emotes only rows the emote catalogue has', () => {
            for (const [id, row] of ALL_ROWS) {
                if (row.response?.kind === 'emote') expect(getEmoteDef(row.response.emoteId), id).toBeDefined();
            }
        });

        it("sends to a counter only where PMDO's role names one on that map, and always does", () => {
            // `Swap_Owner` → the `swap` anchor. A drawn placement whose role
            // IS a counter's anchor must send there; nothing else may send
            // anywhere. Today none qualifies: the two that would (`shop`,
            // `tutor`) stand on the counter and are not drawn, and the swap
            // stall changed hands. It is Smeargle's Look Studio (`studio`,
            // owner 2026-11-22), and Sableye, PMDO's swap keeper, stands
            // beside it as a plain talker. The music stall is the same case
            // since 2026-12-21: Croagunk's Swap Shop (`swapshop`), with
            // Kricketune a plain talker beside it. A counter whose keeper is
            // another species is no longer the PMDO owner's to send to.
            const role = (name: string) => /^(.+)_Owner$/.exec(name)?.[1]?.toLowerCase() ?? null;
            const handedOver: string[] = [];
            for (const entry of MAPS) {
                for (const npc of drawn(entry)) {
                    const row = townsfolkFor(entry.map, { name: npc.name, species: species(npc) });
                    const roleCounter = entry.stations.find(station => station.anchor === role(npc.name));
                    const otherKeeper = !!roleCounter?.npcName && roleCounter.npcName.toLowerCase() !== species(npc).toLowerCase();
                    if (roleCounter && otherKeeper) handedOver.push(`${entry.map}:${npc.name} → ${roleCounter.key}`);
                    const counter = otherKeeper ? undefined : roleCounter;
                    const response = row?.response;
                    if (counter) {
                        expect(response, npc.name).toEqual({ kind: 'service', station: counter.key });
                    } else {
                        expect(response?.kind, npc.name).not.toBe('service');
                    }
                }
            }
            expect(handedOver).toEqual(['north:Swap_Owner → studio', 'north:Music_Owner → swapshop']);
        });

        it('leaves a townsfolk as scenery only with the reason written down', () => {
            const scenery = ALL_ROWS.filter(([, row]) => row.response === null);
            // Ponyta and Machop behind the juice bar, and Lapras out at sea:
            // `townsfolk-reach.spec.ts` proves none of them can be offered.
            expect(scenery.map(([id]) => id).sort()).toEqual([
                'north:NPC_Carry',
                'north:NPC_Deliver',
                'south:Lapras',
            ]);
            for (const [id, row] of scenery) {
                expect('why' in row && row.why.length > 10, id).toBe(true);
            }
        });
    });

    describe('the packs', () => {
        const keys = [...ALL_ROWS.flatMap(([, row]) => townsfolkKeys(row)), ...SITTER_LINES];

        it('has every line in English, Spanish and Japanese', () => {
            expect(keys.length).toBeGreaterThan(60);
            for (const [lang, pack] of [
                ['en', EN],
                ['es', ES],
                ['ja', JA],
            ] as const) {
                for (const key of keys) {
                    const text = lookup(pack, key);
                    expect(typeof text === 'string' && text.trim().length > 0, `${lang}: ${key}`).toBe(true);
                }
            }
        });

        it('carries no line the table does not say', () => {
            // An orphan row in a pack is a line nobody can hear.
            const flatten = (node: unknown, prefix: string): string[] =>
                node && typeof node === 'object'
                    ? Object.entries(node).flatMap(([part, child]) => flatten(child, `${prefix}.${part}`))
                    : [prefix];
            const used = new Set(keys);
            for (const pack of [EN, ES, JA]) {
                const shipped = flatten(lookup(pack, 'story.townsfolk'), 'story.townsfolk');
                expect(shipped.filter(key => !used.has(key))).toEqual([]);
            }
        });

        it('bakes no species name into a sentence — a line cannot localise one', () => {
            // Every species standing on either map, keeping a counter there
            // or sitting at one: the names a neighbour would reach for.
            const names = new Set<string>();
            for (const entry of MAPS) {
                for (const npc of entry.npcs) names.add(getPMDSpriteInfo(species(npc)).name);
                for (const station of entry.stations) {
                    if (station.npcName) names.add(station.npcName);
                    if (station.sitter) names.add(station.sitter.npcName);
                }
            }
            for (const key of keys) {
                const text = String(lookup(EN, key));
                for (const name of names) {
                    expect(new RegExp(`\\b${name}\\b`, 'i').test(text), `${key} names ${name}`).toBe(false);
                }
            }
        });
    });

    describe('as interactables', () => {
        it('names a townsfolk "Talk to <species>" and speaks with their own face', () => {
            const npc = drawn(MAPS[0]).find(row => row.name === 'NPC_Elder')!;
            const info = getPMDSpriteInfo(species(npc));
            const row = ambientNpcInteractable(NORTH_DESCRIPTOR.key, 'north', npc, info)!;
            expect(row.key).toBe(`npc:${NORTH_DESCRIPTOR.key}:NPC_Elder`);
            expect({ x: row.x, y: row.y }).toEqual({ x: npc.x, y: npc.y });
            expect(row.label).toEqual({ key: TALK_TO_KEY, speciesParams: { name: 'Donphan' } });
            expect(row.response).toEqual({
                kind: 'talk',
                lines: (TOWNSFOLK_ROWS['north:NPC_Elder'].response as { lines: readonly string[] }).lines,
                speaker: { species: 'Donphan', dexNo: 232 },
            });
        });

        it('passes an emote through, and makes nothing of a scenery row', () => {
            const north = drawn(MAPS[0]);
            const pet = north.find(row => row.name === 'Family_Pet')!;
            expect(
                ambientNpcInteractable('S', 'north', pet, getPMDSpriteInfo(species(pet)))?.response,
            ).toEqual({ kind: 'emote', emoteId: 'emoji.heart' });
            const carry = north.find(row => row.name === 'NPC_Carry')!;
            expect(ambientNpcInteractable('S', 'north', carry, getPMDSpriteInfo(species(carry)))).toBeNull();
        });

        it('gives each yard sitter something to say', () => {
            const tables = NORTH_STATIONS.filter(station => station.table);
            expect(tables).toHaveLength(3);
            for (const station of tables) {
                expect(station.sitter?.talk?.lines.length ?? 0, station.key).toBeGreaterThanOrEqual(2);
            }
        });
    });
});
