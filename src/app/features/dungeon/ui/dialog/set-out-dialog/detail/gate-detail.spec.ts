import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../../../../shared/config/balance.config';
import { placementFor } from '../../../../../../shared/config/regions/regions.config';
import { dungeonRow, specialRows, regionRow, type GateRowContext } from '../../dungeon-select-dialog/gate-rows';
import { entryInfo, type GateInfoContext } from '../../dungeon-select-dialog/gate-info';
import { REGIONS } from '../../../../../../shared/config/regions/regions.config';
import { STORY_QUESTS } from '../../../../../story/config/story-quests';
import { dungeonBeatHomes, gateDetail, gateDetailIcon } from './gate-detail';

/**
 * The Set Out Exploring detail pane's model (doc 69 §4 [P], ticket G2): what
 * the banner, the fact tiles and the flag chips say for each kind of row.
 * Every chip is a word (WCAG 1.4.1), so these assert words.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const TINY_WOODS = DUNGEON_REGISTRY[0];
const CAPPING = DUNGEON_REGISTRY.find(def => placementFor(def.id)?.regionId === 'the-sunless-span')!;

function rowContext(cleared: boolean, unlocked = true): GateRowContext {
    return {
        t,
        isUnlocked: () => unlocked,
        isCleared: () => cleared,
        isRegionArrived: () => true,
        whyDungeonLocked: () => ({ kind: 'rank', tier: 2 }) as never,
        whyRegionLocked: () => null,
        whyThreadLocked: () => null,
        missionCount: () => 0,
        isExpanded: (_, open) => open,
    };
}

function infoContext(overrides: Partial<GateInfoContext> = {}): GateInfoContext {
    return {
        t,
        onlineParty: false,
        party: [{ id: 'a', species: 'Piplup', level: 90, partySlot: 0, moves: ['Bubble'] } as never],
        onlineEntrants: [],
        raidClaimed: false,
        raidBoss: 'Kyogre',
        raidName: 'Kyogre Raid',
        storyQuestsFor: () => [],
        ...overrides,
    };
}

describe('gateDetail', () => {
    it('a dungeon: banner words, the fact tiles and the default flags', () => {
        const row = dungeonRow(rowContext(false), TINY_WOODS, 0);
        const info = entryInfo(infoContext(), { kind: 'dungeon', row });
        const detail = gateDetail({ t, row, info, storyHere: false, raidClaimed: false });

        expect(detail.kind).toBe('dungeon');
        expect(detail.title).toBe(TINY_WOODS.displayName);
        expect(detail.subtitle).toContain(enInstant('dungeon_select.region.the-hometown-wilds.name'));
        expect(detail.regionId).toBe('the-hometown-wilds');
        expect(detail.kickers.map(k => k.text)).toEqual([enInstant('set_out.detail.kicker.new')]);
        // The old pane's facts, as tiles, plus the level-cap tile.
        expect(detail.tiles.map(tile => tile.key)).toEqual(['recommended', 'enemies', 'floors', 'boss', 'cap']);
        // Tiny Woods is recommended far below the cap threshold: no cap, said in words.
        const cap = detail.tiles.find(tile => tile.key === 'cap')!;
        expect(cap.value).toBe(enInstant('set_out.detail.tile.cap_none'));
        expect(detail.flags.map(flag => flag.key)).toEqual(['recruit', 'monster-house']);
        expect(detail.flags[1].text).toBe(enInstant('set_out.detail.flag.monster_house'));
    });

    it("an Act 1 place says why to go before it is cleared, and what changed in town after (owner playtest 2026-11-29)", () => {
        const detail = (cleared: boolean, def = TINY_WOODS) => {
            const row = dungeonRow(rowContext(cleared), def, 0);
            return gateDetail({ t, row, info: entryInfo(infoContext(), { kind: 'dungeon', row }), storyHere: false, raidClaimed: false });
        };
        expect(detail(false).lead).toEqual({
            kind: 'why',
            heading: enInstant('set_out.detail.lead.why'),
            text: enInstant('story.act1.lead.tiny-woods.why'),
        });
        expect(detail(true).lead).toEqual({
            kind: 'after',
            heading: enInstant('set_out.detail.lead.after'),
            text: enInstant('story.act1.lead.tiny-woods.after'),
        });
        // Past Act 1's ten places there is no line, rather than an empty one.
        expect(detail(false, CAPPING).lead).toBeUndefined();
    });

    it('a story descent says both lengths on the Floors tile, the full depth only once cleared (D16)', () => {
        const ctx = infoContext({ storyDescentFloors: id => (id === TINY_WOODS.id ? 2 : null) });
        const floors = (cleared: boolean) =>
            entryInfo(ctx, { kind: 'dungeon', row: dungeonRow(rowContext(cleared), TINY_WOODS, 0) }).facts.find(
                fact => fact.key === 'floors',
            )!.value;
        expect(floors(true)).toBe(
            enInstant('dungeon_select.info.value.floors_story', { story: 2, total: TINY_WOODS.floors + 1 }),
        );
        expect(floors(false)).toBe(enInstant('dungeon_select.info.value.floors_story_hidden', { story: 2 }));
        expect(floors(false)).not.toContain(String(TINY_WOODS.floors + 1));
    });

    it('a dungeon holding an unplayed beat gets the Story kicker and flag', () => {
        const row = dungeonRow(rowContext(true), TINY_WOODS, 0);
        const info = entryInfo(infoContext(), { kind: 'dungeon', row });
        const detail = gateDetail({ t, row, info, storyHere: true, raidClaimed: false });
        expect(detail.kickers.map(k => k.key)).toEqual(['story', 'cleared']);
        expect(detail.flags.map(flag => flag.key)).toContain('story');
        expect(detail.flags.find(flag => flag.key === 'story')!.text).toBe(enInstant('set_out.detail.flag.story'));
    });

    it("a place its act does not need says so, beside the side quest taken there (owner 2026-11-10)", () => {
        // Deep Dark Crater: one of Act 1's three optional places, home of the
        // Legendary Beasts arc's Growlithe quest (doc 05 §3, not a doc 68 beat).
        const crater = DUNGEON_REGISTRY.find(def => def.id === 'deep-dark-crater')!;
        const quest = STORY_QUESTS.find(entry => entry.id === 'beasts-crater-rescue')!;
        const row = dungeonRow(rowContext(false), crater, 1);
        const info = entryInfo(infoContext({ storyQuestsFor: id => (id === crater.id ? [quest] : []) }), { kind: 'dungeon', row });
        const detail = gateDetail({ t, row, info, storyHere: false, sideTripOfAct: 1, raidClaimed: false });
        expect(detail.storyQuests).toEqual([quest]);
        expect(detail.flags.find(flag => flag.key === 'side-trip')!.text).toBe(
            'A side trip: Act 1 can finish without it',
        );
        // A required place (or any other tab) carries no such flag.
        const elsewhere = gateDetail({ t, row, info, storyHere: false, sideTripOfAct: null, raidClaimed: false });
        expect(elsewhere.flags.map(flag => flag.key)).not.toContain('side-trip');
    });

    it('states the first-clear cap on its tile, and "possible" when only a teammate could bring it', () => {
        expect(CAPPING).toBeDefined();
        const uncleared = dungeonRow(rowContext(false), CAPPING, 0);
        const solo = gateDetail({
            t,
            row: uncleared,
            info: entryInfo(infoContext(), { kind: 'dungeon', row: uncleared }),
            storyHere: false,
            raidClaimed: false,
        });
        const cap = solo.tiles.find(tile => tile.key === 'cap')!;
        expect(cap.label).toBe(enInstant('set_out.detail.tile.cap'));
        expect(Number(cap.value.replace(/\D/g, ''))).toBeGreaterThanOrEqual(BALANCE.firstClearCapMinRecommendedLevel);

        // Online, after your own clear: the run MAY be capped by a teammate.
        const cleared = dungeonRow(rowContext(true), CAPPING, 0);
        const online = infoContext({
            onlineParty: true,
            onlineEntrants: [{ id: 'self', species: 'Piplup', level: 90, name: '', slot: 'You' }],
        });
        const maybe = gateDetail({
            t,
            row: cleared,
            info: entryInfo(online, { kind: 'dungeon', row: cleared }),
            storyHere: false,
            raidClaimed: false,
        });
        expect(maybe.tiles.find(tile => tile.key === 'cap')!.label).toBe(enInstant('set_out.detail.tile.cap_maybe'));
        expect(maybe.partyCapNote).not.toBeNull();
    });

    it('a shut door says why in words, and shows no facts that would spoil it', () => {
        const row = dungeonRow(rowContext(false, false), TINY_WOODS, 0);
        const detail = gateDetail({ t, row, info: null, storyHere: false, raidClaimed: false });
        expect(detail.kind).toBe('locked');
        expect(detail.title).toBe('???');
        expect(detail.tiles).toEqual([]);
        expect(detail.lines[0]).toContain(row.lockLabel);
        expect(detail.kickers.map(k => k.text)).toEqual([enInstant('set_out.detail.kicker.locked')]);
    });

    it('a shut door the game has named (an event is on it) is headed by its name, still locked', () => {
        const row = dungeonRow(rowContext(false, false), TINY_WOODS, 0);
        const detail = gateDetail({ t, row, info: null, storyHere: false, raidClaimed: false, shutName: 'Tiny Woods' });
        expect(detail.kind).toBe('locked');
        expect(detail.title).toBe('Tiny Woods');
        expect(detail.tiles).toEqual([]);
        expect(detail.lines[0]).toContain(row.lockLabel);
    });

    it('a region row describes its group and says how to fold it', () => {
        const region = REGIONS[0];
        const row = regionRow(rowContext(false), region, true, true);
        const detail = gateDetail({ t, row, info: null, storyHere: false, raidClaimed: false });
        expect(detail.kind).toBe('group');
        expect(detail.regionId).toBe(region.id);
        expect(detail.foldHint).toBe(true);
    });

    it('the Pit: Trials, no recruiting; the raid: boss-only recruiting, and claimed in words', () => {
        const [pit, raid] = specialRows(rowContext(true), { pit: true, raid: { name: 'Kyogre Raid', claimed: true } });
        const pitDetail = gateDetail({ t, row: pit, info: entryInfo(infoContext(), { kind: 'pit' }), storyHere: false, raidClaimed: true });
        expect(pitDetail.kickers.map(k => k.key)).toEqual(['trials']);
        expect(pitDetail.flags.map(f => f.key)).toEqual(['recruit-none']);
        expect(pitDetail.rules.length).toBeGreaterThan(0);

        const raidDetail = gateDetail({
            t,
            row: raid,
            info: entryInfo(infoContext({ raidClaimed: true }), { kind: 'raid' }),
            storyHere: false,
            raidClaimed: true,
        });
        expect(raidDetail.kickers.map(k => k.key)).toEqual(['raid', 'raid-claimed']);
        expect(raidDetail.flags.map(f => f.text)).toEqual([enInstant('set_out.detail.flag.recruit_boss')]);
    });

    it('the raid names its boss’s forme and coat: base Arceus, Normal type, shiny (owner 2026-11-04)', () => {
        const [, raid] = specialRows(rowContext(true), { pit: true, raid: { name: 'Arceus Raid', claimed: false } });
        const detail = gateDetail({
            t,
            row: raid,
            info: entryInfo(infoContext({ raidBoss: 'Arceus', raidName: 'Arceus Raid' }), { kind: 'raid' }),
            storyHere: false,
            raidClaimed: false,
        });
        expect(detail.tiles.map(tile => tile.key)).toEqual(['recommended', 'enemies', 'floors', 'boss', 'boss_variant', 'boss_type', 'weak_to']);
        const variant = detail.tiles.find(tile => tile.key === 'boss_variant')!;
        expect(variant.value).toBe('Normal type · ✨ Shiny');
        expect(variant.label).toBe(enInstant('dungeon_select.info.label.boss_variant'));
        expect(detail.tiles.find(tile => tile.key === 'boss')!.value).toMatch(/^Arceus · Lv \d+$/);
        expect(detail.tiles.find(tile => tile.key === 'boss_type')!.value).toBe('Normal');

        // A raid boss with one forme still states its coat.
        const kyogre = entryInfo(infoContext(), { kind: 'raid' }).facts.find(fact => fact.key === 'boss_variant')!;
        expect(kyogre.value).toBe('✨ Shiny');
    });

    it('a cleared dungeon names its boss’s forme, never a coat it only rolls for; unseen, nothing', () => {
        const hidden = DUNGEON_REGISTRY.find(def => def.boss.species === 'Arceus')!;
        const facts = (cleared: boolean) => entryInfo(infoContext(), { kind: 'dungeon', row: dungeonRow(rowContext(cleared), hidden, 0) }).facts;
        expect(facts(true).find(fact => fact.key === 'boss_variant')!.value).toBe('Normal type');
        expect(facts(false).some(fact => fact.key === 'boss_variant')).toBe(false);
        // A single-forme boss gets no tile at all.
        const plain = entryInfo(infoContext(), { kind: 'dungeon', row: dungeonRow(rowContext(true), TINY_WOODS, 0) }).facts;
        expect(plain.some(fact => fact.key === 'boss_variant')).toBe(false);
    });
});

describe('gateDetailIcon', () => {
    it('the Pit and the Raid have their own; a place shows its region; anything else none', () => {
        expect(gateDetailIcon({ kind: 'pit', regionId: null })).toBe('pit');
        expect(gateDetailIcon({ kind: 'raid', regionId: null })).toBe('raid');
        expect(gateDetailIcon({ kind: 'dungeon', regionId: 'the-hometown-wilds' })).toBe('the-hometown-wilds');
        expect(gateDetailIcon({ kind: 'group', regionId: null })).toBeNull();
        expect(gateDetailIcon({ kind: 'group', regionId: 'not-a-region' })).toBeNull();
    });
});

describe('dungeonBeatHomes', () => {
    it('maps boss- and floor-homed beats to their dungeon, and ignores the rest', () => {
        const homes = dungeonBeatHomes([
            {
                beats: [
                    { id: 'a', home: { kind: 'boss', dungeonId: 'tiny-woods' } },
                    { id: 'b', home: { kind: 'floor', dungeonId: 'tiny-woods' } },
                    { id: 'c', home: { kind: 'hub' } },
                    { id: 'd', home: { kind: 'boss', dungeonId: 'thunderwave-cave' } },
                ],
            },
        ]);
        expect(homes.get('tiny-woods')).toEqual(['a', 'b']);
        expect(homes.get('thunderwave-cave')).toEqual(['d']);
        expect(homes.size).toBe(2);
    });
});
