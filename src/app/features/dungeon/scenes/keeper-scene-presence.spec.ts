import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import type { KeeperSceneSpec } from './keeper-scene';
import { keeperAddressees, keeperPresenceFindings, OFFSTAGE_SPEAKERS, type KeeperPresenceInput } from './keeper-scene-presence';
import * as act1 from './keeper-scenes.act1';
import * as act2 from './keeper-scenes.act2';
import * as act3 from './keeper-scenes.act3';
import * as act4 from './keeper-scenes.act4';
import { CHIME_GUEST, CHIME_SKY_TOWER_GUEST } from './story-guests';

/**
 * The presence rule, over every Keeper scene of Acts 1 to 4 (owner
 * playtest 2026-11-29: Chime spoke, and was spoken to, at Latios and at
 * Rayquaza with no Chimecho on the summit). Each row is one scene of the
 * acts' tables; a row fails on the first voice with no body and no reason.
 */

const TABLES: Readonly<Record<string, Readonly<Record<string, KeeperSceneSpec>>>> = {
    'Act 1': act1.ACT1_KEEPER_SCENES,
    'Act 2': act2.ACT2_KEEPER_SCENES,
    'Act 3': act3.ACT3_KEEPER_SCENES,
    'Act 4': act4.ACT4_KEEPER_SCENES,
};

/** The Keepers whose table name is not their species. */
const KEEPER_OF: Readonly<Record<string, { species: string; name?: string }>> = {
    // The chase's boss is the crew's first, Sableye (`story-runs.config.ts`).
    TEAM_RASCAL_CHASE: { species: 'Sableye' },
    CHIME_BELL: { species: 'Chimecho', name: 'Chime' },
    CHIME_LOST_AND_FOUND: { species: 'Chimecho', name: 'Chime' },
};

const isSpecies = (word: string) => getPMDSpecies(word) !== null;

/** `HO_OH_WILD_FIRST` → Ho-Oh: the longest leading run of the name's words that is a species. */
function keeperOf(name: string): { species: string; name?: string } | null {
    if (KEEPER_OF[name]) return KEEPER_OF[name];
    const words = name.split('_').map(word => word.charAt(0) + word.slice(1).toLowerCase());
    for (let n = words.length; n > 0; n--) {
        const species = words.slice(0, n).join('-');
        if (isSpecies(species)) return { species };
    }
    return null;
}

const english = (key: string) => {
    const node = enNode(key);
    return typeof node === 'string' ? node : undefined;
};

const ROWS = Object.entries(TABLES).flatMap(([act, table]) =>
    Object.entries(table).map(([name, spec]) => ({ act, name, spec })),
);

function input(name: string, spec: KeeperSceneSpec): KeeperPresenceInput {
    const keeper = keeperOf(name);
    if (!keeper) throw new Error(`${name}: no Keeper species (add it to KEEPER_OF)`);
    return { name, spec, keeper, english, isSpecies };
}

describe('every Keeper line has its speaker, and whoever it is said to, on stage', () => {
    it('reads every Keeper scene the four acts export, and only those', () => {
        for (const [act, module] of Object.entries({ 'Act 1': act1, 'Act 2': act2, 'Act 3': act3, 'Act 4': act4 })) {
            const table = new Set(Object.values(TABLES[act]));
            const exported = Object.entries(module).filter(([, value]) => typeof value === 'object' && value !== null && 'mood' in value && 'intro' in value);
            for (const [name, spec] of exported) expect(table.has(spec as KeeperSceneSpec), `${act}: ${name} is a Keeper scene outside its table`).toBe(true);
        }
        expect(ROWS.length).toBeGreaterThan(150);
    });

    it.each(ROWS)('$act $name', ({ name, spec }) => {
        expect(keeperPresenceFindings(input(name, spec))).toEqual([]);
    });

    it('marks the narrator offstage by its kind, with a reason', () => {
        expect(OFFSTAGE_SPEAKERS.narrator).toMatch(/\w{3,}/);
    });
});

describe("Chime is on stage where it speaks or is spoken to (the owner's report)", () => {
    const latios = act2.LATIOS_FIRST;
    const rayquaza = act2.RAYQUAZA_FIRST;

    it('is each scene\'s story guest by the flag its run sets, the live ally, never a body the stage spawns', () => {
        expect(latios.cast?.find(member => member.id === 'chime')).toMatchObject({ species: 'Chimecho', guest: CHIME_GUEST.flag });
        expect(rayquaza.cast?.find(member => member.id === 'chime')).toMatchObject({ species: 'Chimecho', guest: CHIME_SKY_TOWER_GUEST.flag });
        for (const spec of [latios, rayquaza]) expect(spec.cast?.find(member => member.id === 'chime')?.present).toBeUndefined();
    });

    it('reads "(to Chime)" and "…, Chime." as said to Chime', () => {
        const lines = (spec: KeeperSceneSpec) => [spec.intro, spec.outro, spec.after ?? []].flat().flatMap(entry => ('when' in entry ? [...entry.lines, ...(entry.otherwise ?? [])] : [entry]));
        const latiosLine = lines(latios).find(entry => 'key' in entry && entry.key === 'story.keeper.latios.first.after.chime');
        const heroLine = lines(rayquaza).find(entry => 'key' in entry && entry.key === 'story.keeper.rayquaza.first.after.chime.3');
        expect(latiosLine && 'who' in latiosLine ? keeperAddressees(input('LATIOS_FIRST', latios), latiosLine) : null).toEqual(['cast:chime']);
        expect(heroLine && 'who' in heroLine ? keeperAddressees(input('RAYQUAZA_FIRST', rayquaza), heroLine) : null).toEqual(['cast:chime']);
    });

    it('fails the scenes as they were: Chime named by its join flag alone, with no body', () => {
        // Latios before the fix: Pikachu's line to Chime under the join flag, and no Chime in the cast.
        const before: KeeperSceneSpec = {
            ...latios,
            cast: latios.cast?.filter(member => member.id !== 'chime'),
            after: [{ when: { flag: CHIME_GUEST.flag }, lines: [{ who: 'partner', key: 'story.keeper.latios.first.after.chime' }] }],
        };
        expect(keeperPresenceFindings(input('LATIOS_FIRST', before))).toEqual([
            'LATIOS_FIRST after: story.keeper.latios.first.after.chime: said to Chime, who is not in this scene',
        ]);
        // Rayquaza before the fix: a cast member never staged, speaking under the join flag.
        const chime = rayquaza.cast!.find(member => member.id === 'chime')!;
        const unstaged: KeeperSceneSpec = {
            ...rayquaza,
            cast: rayquaza.cast!.map(member => (member === chime ? { ...chime, guest: undefined } : member)),
            intro: [{ when: { flag: CHIME_SKY_TOWER_GUEST.flag }, lines: [{ who: 'cast:chime', key: 'story.keeper.rayquaza.first.chime.2' }] }],
            after: [],
        };
        expect(keeperPresenceFindings(input('RAYQUAZA_FIRST', unstaged))).toEqual([
            'RAYQUAZA_FIRST intro: story.keeper.rayquaza.first.chime.2: said by cast:chime, who is not on stage',
        ]);
    });

    it('holds a line to a cast member who has left, and an offstage mark that is not needed', () => {
        const left: KeeperSceneSpec = {
            ...latios,
            after: [{ who: 'partner', key: 'story.keeper.latios.first.after.chime', offstage: 'a stale reason' }],
        };
        // Chime with the team: the mark is not needed. Not with it: the mark covers it.
        expect(keeperPresenceFindings(input('LATIOS_FIRST', left))).toEqual([
            'LATIOS_FIRST after: story.keeper.latios.first.after.chime: marked offstage ("a stale reason"), but whoever says and hears it is on stage',
        ]);
        const unmarked: KeeperSceneSpec = { ...latios, after: [{ who: 'partner', key: 'story.keeper.latios.first.after.chime' }] };
        expect(keeperPresenceFindings(input('LATIOS_FIRST', unmarked))).toEqual([
            'LATIOS_FIRST after: story.keeper.latios.first.after.chime: said to cast:chime, who is not on stage (act2.chime-guest.northern-range not with the team)',
        ]);
    });

    it('holds a cast line after that member has left, and an entrance of a guest', () => {
        const spec: KeeperSceneSpec = {
            ...latios,
            outro: [{ leave: 'latias' }, { who: 'cast:latias', key: 'story.keeper.latios.first.outro.come.1' }, { enter: 'chime' }],
            after: [],
        };
        expect(keeperPresenceFindings(input('LATIOS_FIRST', spec))).toEqual([
            'LATIOS_FIRST outro: story.keeper.latios.first.outro.come.1: said by cast:latias, who is not on stage',
            'LATIOS_FIRST outro: { enter: chime }: a story guest walks in with the team: never entered',
        ]);
    });
});
