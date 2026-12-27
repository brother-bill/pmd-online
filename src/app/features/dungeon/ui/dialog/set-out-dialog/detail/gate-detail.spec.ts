import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../../../shared/config/dungeon-registry';
import { buildsMonsterHouses, monsterHouseChances } from '../../../../lib/dungeon-generator/floor-generation-profile';
import { BALANCE } from '../../../../../../shared/config/balance.config';
import { placementFor } from '../../../../../../shared/config/regions/regions.config';
import { dungeonRow, specialRows, regionRow, type GateRowContext } from '../../dungeon-select-dialog/gate-rows';
import { entryInfo, type GateInfoContext } from '../../dungeon-select-dialog/gate-info';
import { pitOrderInfo } from '../../dungeon-select-dialog/pit-order-info';
import { REGIONS } from '../../../../../../shared/config/regions/regions.config';
import { STORY_QUESTS } from '../../../../../story/config/story-quests';
import { PIT_ENTRY_LEVEL } from '../../../../../../shared/config/pit-config';
import { gateDetail, gateDetailIcon, kickerGlyph } from './gate-detail';

/**
 * The Set Out Exploring detail pane's model (doc 69 §4 [P], ticket G2): what
 * the banner, the at-a-glance line (#6365 item 2), Local wildlife's facts and
 * the Rules section's flags say for each kind of row. Every chip is a word
 * (WCAG 1.4.1), so these assert words.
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
    it('a dungeon: banner words, the at-a-glance line, wildlife facts and the Rules flags', () => {
        const row = dungeonRow(rowContext(false), TINY_WOODS, 0);
        const info = entryInfo(infoContext(), { kind: 'dungeon', row });
        const detail = gateDetail({ t, row, info, storyHere: false, raidClaimed: false });

        expect(detail.kind).toBe('dungeon');
        expect(detail.placeId).toBe(TINY_WOODS.id);
        expect(detail.title).toBe(TINY_WOODS.displayName);
        expect(detail.subtitle).toContain(enInstant('dungeon_select.region.the-hometown-wilds.name'));
        expect(detail.regionId).toBe('the-hometown-wilds');
        expect(detail.kickers.map(k => k.text)).toEqual([enInstant('set_out.detail.kicker.new')]);
        // One line of words: the recommended level, the floors (unknown
        // before the first clear), the level cap (Tiny Woods is far below the
        // cap threshold: none, said in words) and recruiting.
        expect(detail.glance).toBe(
            [
                `Recommended: Lv ${row.recommendedLevel}+`,
                `Floors: ${enInstant('dungeon_select.info.value.floors_hidden')}`,
                enInstant('set_out.detail.tile.cap_none'),
                enInstant('set_out.detail.flag.recruit'),
            ].join(' · '),
        );
        // The rest of the old tiles open Local wildlife.
        expect(detail.wildFacts.map(fact => fact.key)).toEqual(['enemies', 'boss']);
        // Recruiting is on the line, so Rules keeps the rest. Tiny Woods
        // (DL 3) builds no Monster House, so it promises none.
        expect(detail.flags).toEqual([]);
    });

    it('promises a Monster House only where the floor profile can build one (Discord 2026-12-11)', () => {
        const flagsOf = (def: (typeof DUNGEON_REGISTRY)[number]) => {
            const row = dungeonRow(rowContext(false), def, 0);
            return gateDetail({ t, row, info: entryInfo(infoContext(), { kind: 'dungeon', row }), storyHere: false, raidClaimed: false }).flags;
        };
        const firstWithHouses = DUNGEON_REGISTRY.find(def => buildsMonsterHouses(def))!;
        expect(dungeonLevel(firstWithHouses.index)).toBeGreaterThan(BALANCE.floorHazardsByDL[0].maxDL);
        expect(flagsOf(firstWithHouses).map(flag => flag.key)).toEqual(['monster-house']);
        expect(flagsOf(firstWithHouses)[0].text).toBe(enInstant('set_out.detail.flag.monster_house'));
        // Foggy Forest has none in Explorers of Sky, so none here and no chip.
        expect(flagsOf(DUNGEON_REGISTRY.find(def => def.id === 'foggy-forest')!)).toEqual([]);
        for (const def of DUNGEON_REGISTRY) {
            const chance = Math.max(...monsterHouseChances(def));
            expect(flagsOf(def).some(flag => flag.key === 'monster-house'), def.id).toBe(chance > 0);
        }
    });

    it('the at-a-glance line states the floors once they are known, and a story descent in both lengths', () => {
        const glance = (cleared: boolean, ctx = infoContext()) => {
            const row = dungeonRow(rowContext(cleared), TINY_WOODS, 0);
            return gateDetail({ t, row, info: entryInfo(ctx, { kind: 'dungeon', row }), storyHere: false, raidClaimed: false }).glance;
        };
        expect(glance(true)).toContain(
            `Floors: ${enInstant('dungeon_select.info.value.floors', { floors: TINY_WOODS.floors })}`,
        );
        const story = infoContext({ storyDescentFloors: id => (id === TINY_WOODS.id ? 2 : null) });
        expect(glance(true, story)).toContain(
            enInstant('dungeon_select.info.value.floors_story', { story: 2, total: TINY_WOODS.floors + 1 }),
        );
    });

    it('every banner kicker has an icon beside its word', () => {
        const keys = ['story', 'cleared', 'new', 'trials', 'raid', 'raid-claimed', 'region', 'route', 'locked', 'event', 'ongoing'] as const;
        for (const key of keys) expect(kickerGlyph(key), key).toMatch(/\S/);
        // Two states of one place never share an icon.
        expect(kickerGlyph('cleared')).not.toBe(kickerGlyph('new'));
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

    it('states the first-clear cap on the at-a-glance line, and "possible" when only a teammate could bring it', () => {
        expect(CAPPING).toBeDefined();
        const uncleared = dungeonRow(rowContext(false), CAPPING, 0);
        const solo = gateDetail({
            t,
            row: uncleared,
            info: entryInfo(infoContext(), { kind: 'dungeon', row: uncleared }),
            storyHere: false,
            raidClaimed: false,
        });
        const capPart = solo.glance.split(' · ').find(part => part.startsWith(enInstant('set_out.detail.tile.cap')))!;
        expect(capPart).toMatch(/^Team level cap: Lv \d+$/);
        expect(Number(capPart.replace(/\D/g, ''))).toBeGreaterThanOrEqual(BALANCE.firstClearCapMinRecommendedLevel);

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
        expect(maybe.glance).toContain(`${enInstant('set_out.detail.tile.cap_maybe')}: Lv `);
        expect(maybe.partyCapNote).not.toBeNull();
    });

    it('a shut door says why in words, and shows no facts that would spoil it', () => {
        const row = dungeonRow(rowContext(false, false), TINY_WOODS, 0);
        const detail = gateDetail({ t, row, info: null, storyHere: false, raidClaimed: false });
        expect(detail.kind).toBe('locked');
        expect(detail.title).toBe('???');
        expect(detail.glance).toBe('');
        expect(detail.wildFacts).toEqual([]);
        expect(detail.lines[0]).toContain(row.lockLabel);
        expect(detail.kickers.map(k => k.text)).toEqual([enInstant('set_out.detail.kicker.locked')]);
    });

    it('a shut door the game has named (an event is on it) is headed by its name, still locked', () => {
        const row = dungeonRow(rowContext(false, false), TINY_WOODS, 0);
        const detail = gateDetail({ t, row, info: null, storyHere: false, raidClaimed: false, shutName: 'Tiny Woods' });
        expect(detail.kind).toBe('locked');
        expect(detail.title).toBe('Tiny Woods');
        expect(detail.glance).toBe('');
        expect(detail.wildFacts).toEqual([]);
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

    it('the Pit: Trials, only shinies and bosses join; the raid: boss-only recruiting, and claimed in words', () => {
        const [pit, raid] = specialRows(rowContext(true), { pit: true, raid: { name: 'Kyogre Raid', claimed: true } });
        const pitDetail = gateDetail({ t, row: pit, info: entryInfo(infoContext(), { kind: 'pit' }), storyHere: false, raidClaimed: true });
        expect(pitDetail.kickers.map(k => k.key)).toEqual(['trials']);
        // A sentence of a fact is said without its label.
        expect(pitDetail.glance).toBe(
            [
                `Floors: ${enInstant('dungeon_select.info.value.floors_endless')}`,
                enInstant('dungeon_select.info.value.pit_level', { level: PIT_ENTRY_LEVEL }),
                enInstant('set_out.detail.flag.recruit_pit'),
            ].join(' · '),
        );
        expect(pitDetail.wildFacts.map(f => f.key)).toEqual(['boss']);
        expect(pitDetail.flags).toEqual([]);
        // The rule for the copy's moves, then the set picked at the gate (doc 97 §4).
        expect(pitDetail.rules.slice(1, 3)).toEqual([
            enInstant('dungeon_select.info.pit_rule.moves', { level: PIT_ENTRY_LEVEL }),
            enInstant('dungeon_select.info.pit_rule.picked'),
        ]);
        // The rest floors' range, never which floor (doc 97 §1), and what is sold there.
        expect(pitDetail.rules).toContain(
            enInstant('dungeon_select.info.pit_rule.rest', {
                min: BALANCE.pitRest.minGapFloors,
                max: BALANCE.pitRest.maxGapFloors,
                cost: BALANCE.pitRest.relearnCost,
                moves: BALANCE.pitRest.movesPerRun,
            }),
        );
        // A mini boss every ten floors is told of a run in the order of the day alone, and only while they are switched on (doc 103 §7).
        const pitOrder = pitOrderInfo({ parked: null, alike: () => true, today: '2027-01-04', locale: 'en' });
        const rulesOf = (order: typeof pitOrder) => entryInfo({ ...infoContext(), pitOrder: order }, { kind: 'pit' }).rules;
        const miniBoss = 'Every 10 floors a mini boss guards the stairs, on a floor of its own. Each player gets 500 Poké and an item for beating it.';
        expect([rulesOf(pitOrder), rulesOf(null)].map(rules => rules.includes(miniBoss))).toEqual([true, false]);
        const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
        const shippedMini = miniSwitch.enabled;
        try {
            miniSwitch.enabled = false;
            expect(rulesOf(pitOrder)).not.toContain(miniBoss);
        } finally {
            miniSwitch.enabled = shippedMini;
        }
        // Which of the trials' shinies can be registered (doc 103 §7)
        expect(pitDetail.rules).toContain("The shiny legendary on every 100th floor can be registered with the Guild. The others can't.");
        // The restock and the town bag's rule wait for the bag limits (doc 104 §6): how often, never which floor.
        const restock = `one restock in every ${BALANCE.pitRest.restockEveryFloors} floors`;
        const resume = enInstant('dungeon_select.info.pit_rule.resume');
        const bagLimits: { enabled: boolean } = BALANCE.bagLimits;
        const shippedLimits = bagLimits.enabled;
        try {
            for (const on of [false, true]) {
                bagLimits.enabled = on;
                const { rules } = entryInfo(infoContext(), { kind: 'pit' });
                expect([rules.some(rule => rule.includes(restock)), rules.includes(resume)]).toEqual([on, on]);
            }
        } finally {
            bagLimits.enabled = shippedLimits;
        }
        // Off, the gate promises no rest floor.
        const pitRest: { enabled: boolean } = BALANCE.pitRest;
        const shipped = pitRest.enabled;
        try {
            pitRest.enabled = false;
            const off = entryInfo(infoContext(), { kind: 'pit' }).rules;
            expect(off).toEqual(pitDetail.rules.filter(rule => !rule.includes('rest floor')));
            // The restock is on a rest floor, so its line goes too
            expect(off).toHaveLength(pitDetail.rules.length - 2);
        } finally {
            pitRest.enabled = shipped;
        }

        const raidDetail = gateDetail({
            t,
            row: raid,
            info: entryInfo(infoContext({ raidClaimed: true }), { kind: 'raid' }),
            storyHere: false,
            raidClaimed: true,
        });
        expect(raidDetail.kickers.map(k => k.key)).toEqual(['raid', 'raid-claimed']);
        expect(raidDetail.glance.endsWith(` · ${enInstant('set_out.detail.flag.recruit_boss')}`)).toBe(true);
        expect(raidDetail.flags).toEqual([]);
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
        expect(detail.glance).toMatch(/^Recommended: Lv \d+\+ · Floors: /);
        expect(detail.wildFacts.map(tile => tile.key)).toEqual(['enemies', 'boss', 'boss_variant', 'boss_type', 'weak_to']);
        const variant = detail.wildFacts.find(tile => tile.key === 'boss_variant')!;
        expect(variant.value).toBe('Normal type · ✨ Shiny');
        expect(variant.label).toBe(enInstant('dungeon_select.info.label.boss_variant'));
        expect(detail.wildFacts.find(tile => tile.key === 'boss')!.value).toMatch(/^Arceus · Lv \d+$/);
        expect(detail.wildFacts.find(tile => tile.key === 'boss_type')!.value).toBe('Normal');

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
