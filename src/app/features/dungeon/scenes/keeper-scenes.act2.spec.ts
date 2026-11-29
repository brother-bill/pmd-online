import { describe, expect, it } from 'vitest';
import {
    isKeeperDirection,
    keeperCastMember,
    keeperSceneKeys,
    readKeeperConditions,
    resolveKeeperBlock,
    type KeeperBeat,
    type KeeperCondition,
} from './keeper-scene';
import {
    ACT2_KEEPER_SCENES,
    HO_OH_WILD_FIRST,
    CHIME_NORTHERN_RANGE_FLAG,
    HO_OH_FIRST,
    LATIAS_FIRST,
    LATIAS_HOME_CHOICE_ID,
    LATIOS_FIRST,
    TEAM_RASCAL_CHASE,
} from './keeper-scenes.act2';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BOSS_ENCOUNTERS } from '../config/boss-encounters.config';
import { CHIME_GUEST, JIRACHI_GUEST, STORY_GUESTS, storyGuestFor } from './story-guests';

const keysOf = (beats: readonly KeeperBeat[]) => beats.filter(entry => !isKeeperDirection(entry)).map(entry => ('key' in entry ? entry.key : ''));
const directionsOf = (beats: readonly KeeperBeat[]) => beats.filter(isKeeperDirection);

async function holdsFor(
    spec: typeof HO_OH_FIRST,
    state: { choices?: Record<string, string>; cleared?: string[]; flags?: string[]; guests?: string[] },
): Promise<(condition: KeeperCondition) => boolean> {
    return readKeeperConditions(
        spec,
        {
            getChoice: async id => state.choices?.[id] ?? null,
            getStoryFlag: async flag => state.flags?.includes(flag) ?? false,
            hasBeat: async () => false,
            guestWithTeam: flag => state.guests?.includes(flag) ?? false,
        },
        id => state.cleared?.includes(id) ?? false,
    );
}

describe("Act 2's Keeper scenes (doc 68 §2.3, §2.4)", () => {
    it('Ho-Oh hears the beasts only when all three were met', async () => {
        const two = await holdsFor(HO_OH_FIRST, { cleared: ['lightning-field', 'deep-dark-crater'] });
        expect(keysOf(resolveKeeperBlock(HO_OH_FIRST.intro, two))).not.toContain('story.keeper.ho-oh.first.beasts.1');
        const three = await holdsFor(HO_OH_FIRST, { cleared: ['lightning-field', 'deep-dark-crater', 'northwind-field'] });
        expect(keysOf(resolveKeeperBlock(HO_OH_FIRST.intro, three))).toContain('story.keeper.ho-oh.first.beasts.1');
    });

    it("Ho-Oh hears Suicune's message whenever Suicune was met, once and only once (R34)", async () => {
        const said = async (cleared: string[]) =>
            keysOf(resolveKeeperBlock(HO_OH_FIRST.intro, await holdsFor(HO_OH_FIRST, { cleared })));
        const suicuneOnly = await said(['northwind-field']);
        expect(suicuneOnly).toContain('story.keeper.ho-oh.first.suicune.1');
        expect(suicuneOnly).not.toContain('story.keeper.ho-oh.first.beasts.1');
        expect(suicuneOnly.filter(key => key === 'story.keeper.ho-oh.first.beasts.3')).toHaveLength(1);
        const all = await said(['lightning-field', 'deep-dark-crater', 'northwind-field']);
        expect(all).toContain('story.keeper.ho-oh.first.beasts.1');
        expect(all).not.toContain('story.keeper.ho-oh.first.suicune.1');
        expect(all.filter(key => key === 'story.keeper.ho-oh.first.beasts.3')).toHaveLength(1);
        const noSuicune = await said(['lightning-field', 'deep-dark-crater']);
        expect(noSuicune).not.toContain('story.keeper.ho-oh.first.suicune.1');
        expect(noSuicune).not.toContain('story.keeper.ho-oh.first.beasts.3');
    });

    it('Raikou interrupts Ho-Oh when told to go, entering and leaving as a cast member', async () => {
        const go = await holdsFor(HO_OH_FIRST, { choices: { 'raikou-wait': 'go' } });
        const intro = resolveKeeperBlock(HO_OH_FIRST.intro, go);
        expect(directionsOf(intro)).toEqual([{ fire: 'lit' }, { enter: 'raikou' }, { leave: 'raikou' }]);
        expect(keeperCastMember(HO_OH_FIRST, 'cast:raikou')?.species).toBe('Raikou');
        const wait = await holdsFor(HO_OH_FIRST, { choices: { 'raikou-wait': 'forever' } });
        expect(directionsOf(resolveKeeperBlock(HO_OH_FIRST.intro, wait))).toEqual([{ fire: 'lit' }]);
    });

    it("lights Ho-Oh's fire before its first word, keeps it through the challenge, and lets it go out in the outro (owner R15)", () => {
        expect(HO_OH_FIRST.intro[0]).toEqual({ fire: 'lit' });
        const outs = [...HO_OH_FIRST.intro, ...HO_OH_FIRST.challenge].filter(entry => 'fire' in entry && entry.fire === 'out');
        expect(outs).toEqual([]);
        // Burning as the outro opens; out the moment the narrator says Ho-Oh lets it go, before "It is only ash now".
        const outro = HO_OH_FIRST.outro;
        expect(outro[0]).toEqual({ fire: 'lit' });
        const goesOut = outro.findIndex(entry => 'fire' in entry && entry.fire === 'out');
        expect(outro[goesOut - 1]).toEqual({ who: 'narrator', key: 'story.keeper.ho-oh.first.outro.1' });
        expect(outro[goesOut + 1]).toEqual({ who: 'keeper', key: 'story.keeper.ho-oh.first.outro.2', emotion: 'Sad' });
        // The off-story scene's partner says it too: "It's a fire. On a mountain."
        expect(HO_OH_WILD_FIRST.intro[0]).toEqual({ fire: 'lit' });
    });

    it("says why Ho-Oh lets its fire go out before it does, and what that means for the team after (owner playtest 2026-11-29)", () => {
        const keys = HO_OH_FIRST.outro.flatMap(entry => ('key' in entry ? [entry.key] : []));
        const at = (key: string) => keys.indexOf(`story.keeper.ho-oh.first.outro.${key}`);
        // The decision, in order, all before the narrator's "it lets the fire go out".
        const decision = ['decide.1', 'decide.2', 'decide.3', 'decide.4', 'decide.5'].map(at);
        expect(decision.every(index => index >= 0)).toBe(true);
        expect([...decision].sort((a, b) => a - b)).toEqual(decision);
        expect(Math.max(...decision)).toBeLessThan(at('1'));
        // What it means: said once the fire is out, before the bell is found in the ash.
        expect(at('onward.1')).toBeGreaterThan(at('2'));
        expect(at('onward.2')).toBeGreaterThan(at('onward.1'));
        expect(at('onward.2')).toBeLessThan(at('3'));
    });

    it('plays each shore legendary\'s title-film set piece on its first word and its challenge, in every scene it has (owner R12)', () => {
        const looks = { KYOGRE: 'sea', GROUDON: 'magma', RAYQUAZA: 'storm' } as const;
        const scenes = Object.entries(ACT2_KEEPER_SCENES).filter(([name]) => Object.keys(looks).some(prefix => name.startsWith(`${prefix}_`)));
        expect(scenes.map(([name]) => name).sort()).toEqual(
            ['GROUDON', 'KYOGRE', 'RAYQUAZA'].flatMap(p => [`${p}_FIRST`, `${p}_REVISIT`, `${p}_WILD_FIRST`, `${p}_WILD_REVISIT`]).sort(),
        );
        for (const [name, spec] of scenes) {
            const look = looks[name.split('_')[0] as keyof typeof looks];
            const rings = (block: readonly unknown[]) => block.filter(entry => typeof entry === 'object' && entry !== null && 'rings' in entry);
            expect(rings(spec.intro), name).toEqual([{ rings: look }]);
            expect(rings(spec.challenge), name).toEqual([{ rings: look }]);
            // Before the Keeper's first line, so the look is its entrance.
            const firstKeeperLine = spec.intro.findIndex(entry => 'who' in entry && entry.who === 'keeper');
            expect(spec.intro.findIndex(entry => 'rings' in entry), name).toBeLessThan(firstKeeperLine);
        }
    });

    it('asks the faraway-ember choice after the fight, not before', () => {
        expect(HO_OH_FIRST.choice).toBeUndefined();
        expect(HO_OH_FIRST.outroChoice?.id).toBe('faraway-ember');
        expect(keeperSceneKeys(HO_OH_FIRST)).toEqual(expect.arrayContaining(['story.keeper.ho-oh.first.ember.ask', 'story.keeper.ho-oh.first.ember.leave.1']));
    });

    it('Latias is in plain sight, and her choice is latias-home', () => {
        expect(LATIAS_FIRST.mood).toBe('calm');
        expect(LATIAS_FIRST.outroChoice?.id).toBe(LATIAS_HOME_CHOICE_ID);
        expect(LATIAS_FIRST.outroChoice?.options).toEqual(['stay', 'come']);
    });

    it('Latios varies by latias-home, in a grey arena', async () => {
        expect(LATIOS_FIRST.wash).toBe('graypatch');
        const came = await holdsFor(LATIOS_FIRST, { choices: { [LATIAS_HOME_CHOICE_ID]: 'come' } });
        const stayed = await holdsFor(LATIOS_FIRST, { choices: { [LATIAS_HOME_CHOICE_ID]: 'stay' } });
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.intro, came))).toContain('story.keeper.latios.first.come.1');
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.intro, stayed))).toContain('story.keeper.latios.first.stay.1');
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.intro, stayed))).not.toContain('story.keeper.latios.first.come.1');
    });

    it("thanks Chime after Latios only while Chime is on the summit to hear it", async () => {
        const withChime = await holdsFor(LATIOS_FIRST, { flags: [CHIME_NORTHERN_RANGE_FLAG], guests: [CHIME_NORTHERN_RANGE_FLAG] });
        // It joined, then fainted on the way: the flag is set, and nobody is there to thank.
        const fainted = await holdsFor(LATIOS_FIRST, { flags: [CHIME_NORTHERN_RANGE_FLAG] });
        const without = await holdsFor(LATIOS_FIRST, {});
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.after ?? [], withChime))).toEqual(['story.keeper.latios.first.after.chime']);
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.after ?? [], fainted))).toEqual([]);
        expect(keysOf(resolveKeeperBlock(LATIOS_FIRST.after ?? [], without))).toEqual([]);
    });

    it('Team Rascal escape one by one, Sableye first, and the report choice is the Partner\'s', async () => {
        const holds = await holdsFor(TEAM_RASCAL_CHASE, {});
        expect(directionsOf(resolveKeeperBlock(TEAM_RASCAL_CHASE.outro, holds))).toEqual([
            { leave: 'keeper' },
            { leave: 'zangoose' },
            { leave: 'nib' },
        ]);
        expect(TEAM_RASCAL_CHASE.cast?.every(member => member.present)).toBe(true);
        expect(TEAM_RASCAL_CHASE.outroChoice).toMatchObject({ id: 'rascal-report', asker: 'partner', options: ['report', 'let'] });
    });

    it('names every key under story.*', () => {
        for (const [name, spec] of Object.entries(ACT2_KEEPER_SCENES)) {
            for (const key of keeperSceneKeys(spec)) expect(key.startsWith('story.'), `${name}: ${key}`).toBe(true);
        }
    });
});

describe('story guests (doc 68 §1.1)', () => {
    const due = (beat: string) => beat === 'act2.latios';
    const none = () => false;

    it('Chime joins on floor 1 of Northern Range, solo, while Latios is due', () => {
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 1, solo: true, beatDue: due, carried: none })).toEqual({ guest: CHIME_GUEST, mode: 'join' });
    });

    it('carries through the stairs, and stays gone once it fainted', () => {
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 3, solo: true, beatDue: due, carried: id => id === CHIME_GUEST.id })?.mode).toBe('carry');
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 3, solo: true, beatDue: due, carried: none })).toBeNull();
    });

    it('never comes in a party, elsewhere, or once Latios is met', () => {
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 1, solo: false, beatDue: due, carried: none })).toBeNull();
        expect(storyGuestFor({ dungeonId: 'mt-faraway', floor: 1, solo: true, beatDue: () => true, carried: none })).toBeNull();
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 1, solo: true, beatDue: () => false, carried: none })).toBeNull();
    });

    // Owner playtest 2026-11-29: Chime spoke, and was spoken to, at Latios
    // with no Chimecho on the summit, because the carry stopped at the boss floor.
    it('walks into the Keeper\'s room with the team, by the carry, and never joins there', () => {
        const carried = (id: string) => id === CHIME_GUEST.id;
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 18, bossFloor: true, solo: true, beatDue: due, carried })).toEqual({ guest: CHIME_GUEST, mode: 'carry' });
        expect(storyGuestFor({ dungeonId: 'northern-range', floor: 18, bossFloor: true, solo: true, beatDue: due, carried: none })).toBeNull();
    });

    it('stays out of the Keeper\'s room when the guest IS its Keeper (Jirachi, home at Wish Cave)', () => {
        const carried = (id: string) => id === JIRACHI_GUEST.id;
        const jirachiDue = (beat: string) => beat === JIRACHI_GUEST.beat;
        expect(storyGuestFor({ dungeonId: 'wish-cave', floor: 4, solo: true, beatDue: jirachiDue, carried })?.mode).toBe('carry');
        expect(storyGuestFor({ dungeonId: 'wish-cave', floor: 9, bossFloor: true, solo: true, beatDue: jirachiDue, carried })).toBeNull();
    });

    it.each(STORY_GUESTS.map(guest => ({ name: guest.name, dungeonId: guest.dungeonId, guest })))(
        '$name at $dungeonId: a guest that walks in is its Keeper scene\'s guest cast member; one that does not is the Keeper',
        ({ guest }) => {
            const keeperSpecies = getDungeonById(guest.dungeonId)?.boss.species;
            // The scene the guest's own beat plays there (a story Keeper row).
            const story = BOSS_ENCOUNTERS[guest.dungeonId]?.story;
            expect(story?.beat).toBe(guest.beat);
            const spec = story?.first;
            if (guest.keeperRoom === 'is-the-keeper') {
                expect(keeperSpecies).toBe(guest.species);
                return;
            }
            expect(keeperSpecies).not.toBe(guest.species);
            expect(spec?.cast?.find(member => member.guest === guest.flag)).toMatchObject({ species: guest.species });
        },
    );
});
