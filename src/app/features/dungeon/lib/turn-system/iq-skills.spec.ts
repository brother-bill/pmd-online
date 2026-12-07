import {
    active,
    iqNoCharger,
    NO_CHARGER_EXTRA_PP,
    applyIqStatSkills,
    iqBlocksStatus,
    iqSureHit,
    iqXpMultiplier,
    iqStatusDurationBonus,
    iqHealMultiplier,
    iqQuickHealer,
    iqMoneyMultiplier,
    iqBlocksCrit,
    iqAccuracyPenalty,
    iqPpSaver,
    resolveIqCounter,
    iqIntimidator,
    iqExtraStrikeChance,
    applyPracticeSwingerOnMiss,
    tickPracticeSwinger,
    iqCritBonus,
    iqHitAndRunner,
    iqAccuracyMultiplier,
    iqBellyDrainScale,
    iqSurvivalist,
    iqFastFriendBonus,
    iqNatureGifter,
    iqTrapSeer,
    iqTrapBuster,
    iqMapSurveyor,
    iqStairSensor,
    iqTeamMapSurveyor,
    iqTeamStairSensor,
    iqAcuteSniffer,
    iqMultitalentBonus,
    iqEfficiencyExpert,
    iqExpGoGetter,
    iqWeakTypePicker,
    iqErraticPlayer,
    iqThrowDamageMultiplier,
    iqPierceHurler,
    iqGapProber,
    iqTrapAvoider,
    iqLavaEvader,
    iqHouseAvoider,
    iqCheerleader,
    iqBodyguard,
    iqNontraitor,
    iqDedicatedTraveler,
    iqWaryFighter,
    iqBellyCapMultiplier,
    applyDeepBreatherOnEntry,
    hagglerActiveFor,
} from './iq-skills';
import { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityStats } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';

function ent(iq: number, iqGroup: string, maxHp = 30): DungeonEntity {
    return { id: 'e', speciesName: 'e', stats: { iq, iqGroup, hp: maxHp, maxHp } } as unknown as DungeonEntity;
}

describe('iq-skills — wired effects', () => {
    it('active() gates on both IQ requirement and group membership', () => {
        expect(active(ent(100, 'C'), 'Brick Tough')).toBe(true); // CEH, req 100
        expect(active(ent(99, 'C'), 'Brick Tough')).toBe(false);
        expect(active(ent(999, 'A'), 'Brick Tough')).toBe(false); // wrong group
        // missing iq/group → inactive
        expect(active({ stats: {} } as unknown as DungeonEntity, 'Brick Tough')).toBe(false);
    });

    it('Brick Tough adds +10 max HP once, only for CEH at IQ≥100', () => {
        const s = { iq: 100, iqGroup: 'C', hp: 20, maxHp: 20 } as EntityStats;
        applyIqStatSkills(s);
        expect(s.maxHp).toBe(30);
        expect(s.hp).toBe(30);
        // wrong group → unchanged
        const s2 = { iq: 999, iqGroup: 'A', hp: 20, maxHp: 20 } as EntityStats;
        applyIqStatSkills(s2);
        expect(s2.maxHp).toBe(20);
    });

    it('Nonsleeper (ABC, req 160) blocks sleep/yawn only', () => {
        expect(iqBlocksStatus(ent(160, 'B'), 'sleep')).toBe(true);
        expect(iqBlocksStatus(ent(160, 'B'), 'yawn')).toBe(true);
        expect(iqBlocksStatus(ent(160, 'B'), 'burn')).toBe(false);
        expect(iqBlocksStatus(ent(159, 'B'), 'sleep')).toBe(false);
        expect(iqBlocksStatus(ent(999, 'E'), 'sleep')).toBe(false); // E not in ABC
    });

    it('Sure-Hit Attacker (EJ, req 500) makes attacks never miss', () => {
        expect(iqSureHit(ent(500, 'E'))).toBe(true);
        expect(iqSureHit(ent(500, 'J'))).toBe(true);
        expect(iqSureHit(ent(499, 'E'))).toBe(false);
        expect(iqSureHit(ent(999, 'C'))).toBe(false); // C not in EJ
    });

    it('Exp. Elite (FG, req 320) grants +10% EXP; Go-Getter does not', () => {
        expect(iqXpMultiplier(ent(320, 'F'))).toBeCloseTo(1.1, 5);
        expect(iqXpMultiplier(ent(319, 'F'))).toBe(1);
        // Go-Getter (CGI) is an AI skill, not an XP boost
        expect(iqXpMultiplier(ent(999, 'C'))).toBe(1);
    });

    it('Self-Curer (DFGHI, req 70) removes an extra status turn per tick', () => {
        expect(iqStatusDurationBonus(ent(70, 'D'))).toBe(1);
        expect(iqStatusDurationBonus(ent(69, 'D'))).toBe(0);
        expect(iqStatusDurationBonus(ent(999, 'A'))).toBe(0); // A not in DFGHI
    });

    it('Wise Healer (BEH, req 175) boosts healing by 15%', () => {
        expect(iqHealMultiplier(ent(175, 'E'))).toBeCloseTo(1.15, 5);
        expect(iqHealMultiplier(ent(174, 'E'))).toBe(1);
        expect(iqHealMultiplier(ent(999, 'D'))).toBe(1); // D not in BEH
    });

    it('Quick Healer (EGHI, req 290) doubles natural regen', () => {
        expect(iqQuickHealer(ent(290, 'E'))).toBe(true);
        expect(iqQuickHealer(ent(289, 'E'))).toBe(false);
        expect(iqQuickHealer(ent(999, 'A'))).toBe(false); // A not in EGHI
    });

    it('Coin Watcher (ABH, req 150) grants +20% money', () => {
        expect(iqMoneyMultiplier(ent(150, 'A'))).toBeCloseTo(1.2, 5);
        expect(iqMoneyMultiplier(ent(149, 'A'))).toBe(1);
        expect(iqMoneyMultiplier(ent(999, 'C'))).toBe(1); // C not in ABH
    });

    it('Critical Dodger (DGH, req 440) blocks incoming crits', () => {
        expect(iqBlocksCrit(ent(440, 'D'))).toBe(true);
        expect(iqBlocksCrit(ent(439, 'D'))).toBe(false);
        expect(iqBlocksCrit(ent(999, 'C'))).toBe(false); // C not in DGH
    });

    it('Quick Dodger (DGHI, req 540) shaves 10% off incoming accuracy', () => {
        expect(iqAccuracyPenalty(ent(540, 'G'))).toBeCloseTo(0.9, 5); // G ∉ CDJ, so no Concentrator
        expect(iqAccuracyPenalty(ent(539, 'G'))).toBe(1);
        expect(iqAccuracyPenalty(ent(999, 'B'))).toBe(1); // B has no evasion IQ skills
    });

    it('Clutch Performer (CD, req 360) adds ×0.6 evasion at low HP, stacking w/ Concentrator', () => {
        // A C-group mon at 360 IQ also has Concentrator (CDJ, 185 → evasion ×1.15),
        // so its low-HP incoming accuracy is the product 0.6 × 1.15.
        const low = ent(360, 'C', 40);
        low.stats.hp = 10; // exactly 25% of 40 → Clutch active
        expect(iqAccuracyPenalty(low)).toBeCloseTo(0.6 * 1.15, 5);
        const high = ent(360, 'C', 40);
        high.stats.hp = 11; // above the threshold → Clutch inactive, Concentrator alone
        expect(iqAccuracyPenalty(high)).toBeCloseTo(1.15, 5);
        expect(iqAccuracyPenalty(ent(999, 'B', 40))).toBe(1); // B: no evasion IQ skills
    });

    it('PP Saver (ADFGIJ, req 55) is a gate for the no-PP roll', () => {
        expect(iqPpSaver(ent(55, 'A'))).toBe(true);
        expect(iqPpSaver(ent(54, 'A'))).toBe(false);
        expect(iqPpSaver(ent(999, 'C'))).toBe(false); // C not in ADFGIJ
    });

    it('Aggressor (CI, req 220) / Defender (EJ, req 230) trade offense↔defense ±20%', () => {
        const agg = { iq: 220, iqGroup: 'C', hp: 30, maxHp: 30, atk: 100, spAtk: 100, def: 100, spDef: 100 } as EntityStats;
        applyIqStatSkills(agg);
        expect([agg.atk, agg.spAtk, agg.def, agg.spDef]).toEqual([120, 120, 80, 80]);
        const def = { iq: 230, iqGroup: 'E', hp: 30, maxHp: 30, atk: 100, spAtk: 100, def: 100, spDef: 100 } as EntityStats;
        applyIqStatSkills(def);
        expect([def.atk, def.spAtk, def.def, def.spDef]).toEqual([80, 80, 120, 120]);
    });

    it('Counter Basher (C, req 280) / Counter Hitter (DE, req 330) reflect physical damage', () => {
        const mk = (id: string, iq: number, group: string): DungeonEntity =>
            ({ id, speciesName: id, stats: { iq, iqGroup: group, hp: 30, maxHp: 30 } }) as unknown as DungeonEntity;
        const run = (def: DungeonEntity, atk: DungeonEntity, physical: boolean, roll: number) => {
            const rec: number[] = [];
            resolveIqCounter(def, physical, 12, { rng: () => roll, dealRecoil: (_e, a) => rec.push(a), addMessage: () => {} }, atk);
            return rec;
        };
        // Counter Basher → full damage back on a proc'd physical hit.
        expect(run(mk('def', 280, 'C'), mk('atk', 0, 'X'), true, 0.05)).toEqual([12]);
        // Counter Hitter → a quarter of the damage back.
        expect(run(mk('def', 330, 'D'), mk('atk', 0, 'X'), true, 0.05)).toEqual([3]);
        // Roll above 12% → no counter.
        expect(run(mk('def', 280, 'C'), mk('atk', 0, 'X'), true, 0.5)).toEqual([]);
        // Special (non-physical) hit → no counter.
        expect(run(mk('def', 280, 'C'), mk('atk', 0, 'X'), false, 0.05)).toEqual([]);
        // No skill (wrong group) → no counter.
        expect(run(mk('def', 999, 'A'), mk('atk', 0, 'X'), true, 0.05)).toEqual([]);
    });

    it('Intimidator (CEIJ, req 560) gates on the skill; caller rolls the chance', () => {
        expect(iqIntimidator(ent(560, 'C'))).toBe(true);
        expect(iqIntimidator(ent(559, 'C'))).toBe(false);
        expect(iqIntimidator(ent(999, 'A'))).toBe(false); // A not in CEIJ
    });

    it('Extra Striker (CDI, req 520) → 0.33; Quick Striker (DG, req 750) → 1; else 0', () => {
        expect(iqExtraStrikeChance(ent(520, 'C'))).toBeCloseTo(0.33, 5);
        expect(iqExtraStrikeChance(ent(519, 'C'))).toBe(0);
        // Quick Striker supersedes (always attacks twice).
        expect(iqExtraStrikeChance(ent(750, 'D'))).toBe(1);
        // A holder of neither draws no extra attack (and no RNG).
        expect(iqExtraStrikeChance(ent(999, 'A'))).toBe(0);
    });

    it('Practice Swinger (CDGIJ, req 195) pumps atk/spAtk on miss, undone after 2 ticks', () => {
        const e = ent(195, 'C');
        e.stats.statStages = { atk: 10, spAtk: 10, def: 10, spDef: 10, accuracy: 10, evasion: 10, speed: 1 };
        applyPracticeSwingerOnMiss(e);
        expect([e.stats.statStages.atk, e.stats.statStages.spAtk]).toEqual([11, 11]);
        expect(e.stats.practiceSwinger).toEqual({ atk: 1, spAtk: 1, turns: 2 });
        // Re-missing while buffed does not stack.
        applyPracticeSwingerOnMiss(e);
        expect([e.stats.statStages.atk, e.stats.statStages.spAtk]).toEqual([11, 11]);
        // First tick decrements; second tick undoes exactly the applied delta.
        tickPracticeSwinger(e);
        expect(e.stats.practiceSwinger?.turns).toBe(1);
        tickPracticeSwinger(e);
        expect(e.stats.practiceSwinger).toBeUndefined();
        expect([e.stats.statStages.atk, e.stats.statStages.spAtk]).toEqual([10, 10]);
        // Wrong group → no boost at all.
        const wrong = ent(999, 'A');
        wrong.stats.statStages = { atk: 10, spAtk: 10, def: 10, spDef: 10, accuracy: 10, evasion: 10, speed: 1 };
        applyPracticeSwingerOnMiss(wrong);
        expect(wrong.stats.practiceSwinger).toBeUndefined();
    });

    it('Sharp Shooter (DFI, 260) → +0.15 crit; Type-Advantage Master (ABCF, 105) → +0.15 super-eff', () => {
        expect(iqCritBonus(ent(260, 'D'))).toBeCloseTo(0.15, 5);
        expect(iqCritBonus(ent(259, 'D'))).toBe(0);
        // Type-Advantage Master: Water→Fire is super-effective in PMD.
        expect(iqCritBonus(ent(105, 'A'), 'Water', ['Fire'])).toBeCloseTo(0.15, 5);
        // ...but Water→Grass is not, so no bonus.
        expect(iqCritBonus(ent(105, 'A'), 'Water', ['Grass'])).toBe(0);
        expect(iqCritBonus(ent(999, 'H'))).toBe(0); // neither skill
    });

    it('Hit-and-Runner (FGJ, 270) gates on the skill', () => {
        expect(iqHitAndRunner(ent(270, 'F'))).toBe(true);
        expect(iqHitAndRunner(ent(269, 'F'))).toBe(false);
        expect(iqHitAndRunner(ent(999, 'A'))).toBe(false); // A not in FGJ
    });

    it('Concentrator (CDJ, 185): attacker accuracy ×1.25, own evasion ×1.15 (easier to hit)', () => {
        expect(iqAccuracyMultiplier(ent(185, 'C'))).toBeCloseTo(1.25, 5);
        expect(iqAccuracyMultiplier(ent(184, 'C'))).toBe(1);
        expect(iqAccuracyPenalty(ent(185, 'D'))).toBeCloseTo(1.15, 5);
        expect(iqAccuracyMultiplier(ent(999, 'A'))).toBe(1); // A not in CDJ
    });

    it('non-combat predicates gate on the right group + IQ (guards skill-name typos)', () => {
        // Energy Saver (EJ, 250) → the belly drain scaled by its knob, else 1.
        expect(iqBellyDrainScale(ent(250, 'E'))).toBe(BALANCE.energySaverBellyDrainScale);
        expect(iqBellyDrainScale(ent(249, 'E'))).toBe(1);
        expect(iqBellyDrainScale(ent(999, 'A'))).toBe(1); // A not in EJ
        // Survivalist (ACEI, 140).
        expect(iqSurvivalist(ent(140, 'A'))).toBe(true);
        expect(iqSurvivalist(ent(999, 'B'))).toBe(false); // B not in ACEI
        // Fast Friend (BH, 550) → +0.05 recruit.
        expect(iqFastFriendBonus(ent(550, 'B'))).toBeCloseTo(0.05, 5);
        expect(iqFastFriendBonus(ent(999, 'A'))).toBe(0); // A not in BH
        // Nature Gifter (BH, 900).
        expect(iqNatureGifter(ent(900, 'H'))).toBe(true);
        // Traps: Trap Seer (BDG, 600), Trap Buster (ABFH, 420).
        expect(iqTrapSeer(ent(600, 'B'))).toBe(true);
        expect(iqTrapBuster(ent(420, 'A'))).toBe(true);
        // Map: Map Surveyor (AGJ, 580), Stair Sensor (ADFGJ, 480), Acute Sniffer (AG, 50).
        expect(iqMapSurveyor(ent(580, 'G'))).toBe(true);
        expect(iqStairSensor(ent(480, 'D'))).toBe(true);
        expect(iqAcuteSniffer(ent(50, 'G'))).toBe(true);
        // Multitalent (AFJ, 310) → +5 max PP.
        expect(iqMultitalentBonus(ent(310, 'F'))).toBe(5);
        expect(iqMultitalentBonus(ent(999, 'B'))).toBe(0); // B not in AFJ
        // Ally-AI: Efficiency Expert (EH, 10), Exp. Go-Getter (CGI, 200),
        // Weak-Type Picker (FJ, 125), Erratic Player (CG, 340).
        expect(iqEfficiencyExpert(ent(10, 'H'))).toBe(true);
        expect(iqExpGoGetter(ent(200, 'G'))).toBe(true);
        expect(iqWeakTypePicker(ent(125, 'J'))).toBe(true);
        expect(iqErraticPlayer(ent(340, 'C'))).toBe(true);
        expect(iqErraticPlayer(ent(339, 'C'))).toBe(false);
        // Throwing: Power Pitcher (CEI, 130), Pierce Hurler (ABCF, 850), Gap Prober (BDFJ, 170).
        expect(iqThrowDamageMultiplier(ent(130, 'C'))).toBeCloseTo(1.5, 5);
        expect(iqThrowDamageMultiplier(ent(129, 'C'))).toBe(1);
        expect(iqPierceHurler(ent(850, 'A'))).toBe(true);
        expect(iqGapProber(ent(170, 'B'))).toBe(true);
        expect(iqGapProber(ent(999, 'A'))).toBe(false); // A not in BDFJ
        // Ally pathing: Trap Avoider (DG, 240), Lava Evader (all, 300), House Avoider (all, 800).
        expect(iqTrapAvoider(ent(240, 'D'))).toBe(true);
        expect(iqTrapAvoider(ent(999, 'A'))).toBe(false); // A not in DG
        expect(iqLavaEvader(ent(300, 'A'))).toBe(true);
        expect(iqHouseAvoider(ent(800, 'A'))).toBe(true);
        // Cheerleader (BE, 30) aura; Absolute Mover (J, 990) wall-break.
        expect(iqCheerleader(ent(30, 'B'))).toBe(true);
        expect(iqCheerleader(ent(29, 'B'))).toBe(false);
        expect(iqCheerleader(ent(999, 'A'))).toBe(false); // A not in BE
        expect(active(ent(990, 'J'), 'Absolute Mover')).toBe(true);
        expect(active(ent(999, 'A'), 'Absolute Mover')).toBe(false); // A not in J
        // Protection/behaviour: Bodyguard (BEH, 65), Nontraitor (all, 40),
        // Dedicated Traveler (ABD, 1), Wary Fighter (EFHJ, 180).
        expect(iqBodyguard(ent(65, 'B'))).toBe(true);
        expect(iqBodyguard(ent(999, 'A'))).toBe(false); // A not in BEH
        expect(iqNontraitor(ent(40, 'F'))).toBe(true);
        expect(iqDedicatedTraveler(ent(1, 'D'))).toBe(true);
        expect(iqWaryFighter(ent(180, 'E'))).toBe(true);
        expect(iqWaryFighter(ent(999, 'A'))).toBe(false); // A not in EFHJ
    });

    it('Survivalist (ACEI, 140) raises the belly cap by 10%', () => {
        expect(iqBellyCapMultiplier(ent(140, 'A'))).toBeCloseTo(1.1, 5);
        expect(iqBellyCapMultiplier(ent(999, 'B'))).toBe(1); // B not in ACEI
    });

    it('Deep Breather (BEHI, 190) restores +1 PP to one not-full move on entry', () => {
        const tracker = new PPTracker();
        const breather = { ...ent(190, 'B'), id: 'db' } as DungeonEntity;
        tracker.initEntity('db', ['Tackle', 'Growl']);
        tracker.deductPP('db', 'Tackle');
        tracker.deductPP('db', 'Tackle');
        const before = tracker.getMoveSlotsForEntity('db')!;
        const messages = applyDeepBreatherOnEntry(tracker, [breather]);
        expect(messages).toHaveLength(1);
        const tackle = tracker.getMoveSlotsForEntity('db')!.find(s => s.name === 'Tackle')!;
        // Growl was full, so the random pick can only be Tackle
        expect(tackle.currentPp).toBe(before.find(s => s.name === 'Tackle')!.currentPp + 1);

        // Still 1 below max → restores again; once fully topped → no-op
        expect(applyDeepBreatherOnEntry(tracker, [breather])).toHaveLength(1);
        expect(applyDeepBreatherOnEntry(tracker, [breather])).toHaveLength(0);
        // No skill → untouched
        const noSkill = { ...ent(999, 'A'), id: 'ns' } as DungeonEntity;
        tracker.initEntity('ns', ['Tackle']);
        tracker.deductPP('ns', 'Tackle');
        expect(applyDeepBreatherOnEntry(tracker, [noSkill])).toHaveLength(0);
    });

    it('Haggler (AB, 350) gates hub Kecleon pricing at the roster level', () => {
        // Dex 10 (Caterpie) is authored group A — in Haggler's AB
        expect(hagglerActiveFor(350, 10, [])).toBe(true);
        expect(hagglerActiveFor(349, 10, [])).toBe(false);
        // Dex 4 (Charmander) is authored group C — never unlocks Haggler
        expect(hagglerActiveFor(999, 4, [])).toBe(false);
        expect(hagglerActiveFor(undefined, 10, [])).toBe(false);
    });

    it('Time Tripper (I, 950) grants a permanent +1 travel-speed level at build', () => {
        const s = { iq: 950, iqGroup: 'I', hp: 30, maxHp: 30, travelSpeed: 1 } as EntityStats;
        applyIqStatSkills(s);
        expect(s.travelSpeed).toBe(2);
        // Wrong group → unchanged.
        const s2 = { iq: 999, iqGroup: 'A', hp: 30, maxHp: 30, travelSpeed: 1 } as EntityStats;
        applyIqStatSkills(s2);
        expect(s2.travelSpeed).toBe(1);
    });

    it('Absolute Mover (J, 990) sets breaksWalls, never the Ghost phasing flag', () => {
        const s = {
            iq: 990,
            iqGroup: 'J',
            hp: 30,
            maxHp: 30,
            traversal: { walls: false, water: false, lava: false, burnsOnLava: true },
        } as unknown as EntityStats;
        applyIqStatSkills(s);
        expect(s.traversal).toEqual({
            walls: false,
            breaksWalls: true,
            water: false,
            lava: false,
            burnsOnLava: true,
        });
        // Wrong group → walls stay blocked.
        const s2 = {
            iq: 999,
            iqGroup: 'A',
            hp: 30,
            maxHp: 30,
            traversal: { walls: false, water: false, lava: false, burnsOnLava: true },
        } as unknown as EntityStats;
        applyIqStatSkills(s2);
        expect(s2.traversal!.walls).toBe(false);
        expect(s2.traversal!.breaksWalls).toBeUndefined();
    });

    it('All-Terrain Hiker (AFHI, req 400) flips water/lava traversal, not walls', () => {
        const s = {
            iq: 400,
            iqGroup: 'A',
            hp: 30,
            maxHp: 30,
            traversal: { walls: false, water: false, lava: false },
        } as unknown as EntityStats;
        applyIqStatSkills(s);
        expect(s.traversal).toEqual({ walls: false, water: true, lava: true });
        // wrong group → traversal untouched
        const s2 = {
            iq: 999,
            iqGroup: 'C',
            hp: 30,
            maxHp: 30,
            traversal: { walls: false, water: false, lava: false },
        } as unknown as EntityStats;
        applyIqStatSkills(s2);
        expect(s2.traversal).toEqual({ walls: false, water: false, lava: false });
    });
});

/**
 * No-Charger (CF, IQ 570) was on the wiki's inert list with the note "no
 * 2-turn charge-move system". Charge moves shipped; the note went stale and
 * the skill stayed switched off. `ability-behaviour.spec.ts` covers what it
 * does to a cast — this pins who has it.
 */
describe('No-Charger (doc 30 §1.5 — the note that went stale)', () => {
    const holder = (iq: number, iqGroup: string) =>
        ({ stats: { iq, iqGroup } }) as unknown as DungeonEntity;

    it('unlocks for its own groups at its own threshold and nowhere else', () => {
        expect(iqNoCharger(holder(570, 'C'))).toBe(true);
        expect(iqNoCharger(holder(570, 'F'))).toBe(true);
        expect(iqNoCharger(holder(569, 'C'))).toBe(false);
        expect(iqNoCharger(holder(999, 'A'))).toBe(false);
        // A wild enemy carries no IQ at all and must never pick it up.
        expect(iqNoCharger({ stats: {} } as unknown as DungeonEntity)).toBe(false);
    });

    it('charges a second PP, which is the other half of its description', () => {
        expect(NO_CHARGER_EXTRA_PP).toBe(1);
    });
});

/**
 * #5821: Map Surveyor and Stair Sensor were the leader's alone, so a free
 * leader switch made them a menu trip. Floor entry now reads the local team.
 */
describe('Map Surveyor and Stair Sensor work from any team member (#5821)', () => {
    const none = ent(0, 'B'); // B has neither skill
    const surveyor = ent(580, 'G');
    const sensor = ent(480, 'D'); // D has Stair Sensor, not Map Surveyor

    it('a partner carries them for a leader without them', () => {
        expect(iqTeamMapSurveyor([none, surveyor])).toBe(true);
        expect(iqTeamStairSensor([none, sensor])).toBe(true);
        expect(iqTeamMapSurveyor([none, sensor])).toBe(false);
    });

    it('the leader still carries them alone', () => {
        expect(iqTeamMapSurveyor([surveyor])).toBe(true);
        expect(iqTeamStairSensor([sensor])).toBe(true);
    });

    it('a team without them gets nothing', () => {
        expect(iqTeamMapSurveyor([none, ent(999, 'B')])).toBe(false);
        expect(iqTeamStairSensor([none, ent(999, 'B')])).toBe(false);
        expect(iqTeamMapSurveyor([])).toBe(false);
    });

    it("a fainted member and a teammate's Pokémon do not count", () => {
        const fainted = { ...surveyor, stats: { ...surveyor.stats, hp: 0 } } as DungeonEntity;
        expect(iqTeamMapSurveyor([none, fainted])).toBe(false);
        const peer = { ...sensor, isRemotePeer: true } as DungeonEntity;
        expect(iqTeamStairSensor([none, peer])).toBe(false);
    });
});
