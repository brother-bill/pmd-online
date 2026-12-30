import { describe, expect, it } from 'vitest';
import { NATURAL_REGEN, FLAT_REGEN, type NaturalRegenRule } from '../turn-system/natural-regen';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { STATUS_META } from '../turn-system/status-engine';
import type { EntityStatus } from '../turn-system/entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { DEFAULT_PMD_STAT_STAGES, statStageMultiplier, unlockedIqSkills } from '../../../../shared/lib/pokemon-data';
import {
    BASE_STATS,
    STAGE_STATS,
    describeStatus,
    rosterStatusSubject,
    speedLevelName,
} from './describe-status';
import type { StatusReport, StatusSubject } from './describe-status';
import { enNode } from '../../../../../testing/en-pack';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import { exclusiveGrants } from '../exclusive/exclusive-bag-hook';
import { applyExclusiveGrant } from '../exclusive/exclusive-grant';
import { createEntityStats, createRosterStats } from '../turn-system/entity-stats-factory';
import { BRICK_TOUGH_MAX_HP } from '../turn-system/iq-skills';

/**
 * The Status panel's model (doc 30 §3.1) — the file that has to be right,
 * because a panel whose whole promise is "here is the number" is worse than
 * no panel at all when the number is stale.
 *
 * Every assertion below compares a row against the SOURCE the engine reads,
 * never against a literal copied out of it: `BALANCE.statusDot.burn`, the
 * item registry's own `held` block, `statStageMultiplier`. That is what makes
 * this suite fail when somebody retunes poison rather than when somebody
 * rewords a sentence.
 */

function subject(over: Partial<StatusSubject> = {}): StatusSubject {
    return {
        speciesName: 'Charmander',
        stats: {
            hp: 30,
            maxHp: 44,
            atk: 12,
            def: 9,
            spAtk: 14,
            spDef: 10,
            speed: 11,
            level: 7,
            travelSpeed: 1,
            types: ['Fire'],
            statStages: { ...DEFAULT_PMD_STAT_STAGES },
        },
        statuses: [],
        ...over,
    };
}

function status(type: StatusType, turnsLeft = 4, data?: EntityStatus['data']): EntityStatus {
    return { type, turnsLeft, ...(data ? { data } : {}) };
}

/** The one row from a family, for a report that should only have one. */
function only(report: StatusReport, source: string) {
    const rows = report.modifiers.filter(row => row.source === source);
    expect(rows).toHaveLength(1);
    return rows[0];
}

describe('describeStatus — the plain stat line', () => {
    it('reports the five combat stats and HP as the entity carries them', () => {
        const report = describeStatus(subject());
        expect(report.speciesName).toBe('Charmander');
        expect(report.level).toBe(7);
        expect(report.hp).toBe(30);
        expect(report.maxHp).toBe(44);
        expect(report.baseStats.map(row => row.stat)).toEqual([...BASE_STATS]);
        expect(report.baseStats.map(row => row.value)).toEqual([12, 9, 14, 10, 11]);
        // Stat names are NESTED log lines, so they translate with the row.
        expect(report.baseStats[0].label).toEqual({ key: 'dungeon.log.stat.name.atk' });
    });
});

describe('describeStatus — stat stages', () => {
    it('gives every stage stat a row, neutral ones included', () => {
        const report = describeStatus(subject());
        expect(report.stages.map(row => row.stat)).toEqual([...STAGE_STATS]);
        expect(report.stages.every(row => row.neutral)).toBe(true);
        expect(report.stages.every(row => row.stage === 0)).toBe(true);
        expect(report.stages.every(row => row.multiplier === 1)).toBe(true);
        expect(report.stagesChanged).toBe(false);
    });

    it('measures a moved stage against the engine own multiplier table', () => {
        const raised = DEFAULT_PMD_STAT_STAGES.atk + 2;
        const dropped = DEFAULT_PMD_STAT_STAGES.evasion - 4;
        const report = describeStatus(
            subject({
                stats: {
                    ...subject().stats,
                    statStages: {
                        ...DEFAULT_PMD_STAT_STAGES,
                        atk: raised,
                        evasion: dropped,
                    },
                },
            }),
        );
        const atk = report.stages.find(row => row.stat === 'atk')!;
        const evasion = report.stages.find(row => row.stat === 'evasion')!;

        expect(atk).toMatchObject({ stage: 2, raw: raised, neutral: false });
        expect(atk.multiplier).toBeCloseTo(statStageMultiplier('atk', raised), 2);
        expect(evasion).toMatchObject({ stage: -4, raw: dropped, neutral: false });
        expect(evasion.multiplier).toBeCloseTo(statStageMultiplier('evasion', dropped), 2);
        expect(report.stagesChanged).toBe(true);
    });

    it('has no stage table at all for a subject that carries none', () => {
        const bare = subject();
        delete bare.stats.statStages;
        const report = describeStatus(bare);
        expect(report.stages).toEqual([]);
        expect(report.stagesChanged).toBe(false);
    });
});

describe('describeStatus — the action-speed rule', () => {
    it.each([
        [0.5, 'half', 'story.status.speed.half'],
        [1, 'normal', 'story.status.speed.normal'],
        [2, 'double', 'story.status.speed.double'],
        [3, 'triple', 'story.status.speed.triple'],
        [4, 'quad', 'story.status.speed.quad'],
    ])('level %s reads as %s', (level, name, key) => {
        const report = describeStatus(
            subject({ stats: { ...subject().stats, travelSpeed: level as number } }),
        );
        expect(speedLevelName(level as number)).toBe(name);
        expect(report.speed).toEqual({ level, name, rule: { key } });
    });

    it('says nothing about speed when the subject carries no travel speed', () => {
        const bare = subject();
        delete bare.stats.travelSpeed;
        expect(describeStatus(bare).speed).toBeNull();
    });

    it('sends every speed the turn engine can reach to a rule of its own', () => {
        // The engine's own scale (`stepTravelSpeed`): 0.5, then 1..4.
        const keys = [0.5, 1, 2, 3, 4].map(level => describeStatus(
            subject({ stats: { ...subject().stats, travelSpeed: level } }),
        ).speed!.rule.key);
        expect(new Set(keys).size).toBe(5);
    });
});

describe('describeStatus — held item', () => {
    it('names the stat bonus a band actually carries', () => {
        const report = describeStatus(subject({ heldItem: 'power_band' }));
        const row = only(report, 'item');
        expect(row.name).toBe(getItemDef('power_band')!.name);
        expect(row.effect).toEqual({
            key: 'story.status.item.stat',
            params: {
                stat: { key: 'dungeon.log.stat.name.atk' },
                amount: getItemDef('power_band')!.held!.atk,
            },
        });
    });

    it('gives the Pierce Band one row for the line and one for the growth of its throws', () => {
        const rows = describeStatus(subject({ heldItem: 'pierce_band' })).modifiers.filter(row => row.source === 'item');
        expect(rows.map(row => row.effect)).toEqual([
            { key: 'story.status.item.pierce' },
            {
                key: 'story.status.item.throw-power',
                params: { percent: BALANCE.pierceBandThrowDamagePerLevel * 100, level: BALANCE.pierceBandThrowFromLevel },
            },
        ]);
    });

    it("words the Joy Ribbon's EXP as equal to the damage, never as '+1 XP' (#chat 2026-12-04)", () => {
        expect(getItemDef('joy_ribbon')!.held!.xpFromDamage).toBe(1);
        const row = only(describeStatus(subject({ heldItem: 'joy_ribbon' })), 'item');
        expect(row.effect).toEqual({ key: 'story.status.item.xp' });
    });

    it('gives a status band ONE row per status it blocks', () => {
        const blocked = getItemDef('pecha_scarf')!.held!.immuneStatuses!;
        const rows = describeStatus(subject({ heldItem: 'pecha_scarf' })).modifiers.filter(
            row => row.source === 'item',
        );
        expect(rows).toHaveLength(blocked.length);
        expect(rows.map(row => row.effect.params?.['status'])).toEqual(
            blocked.map(type => ({ key: `dungeon.status.name.${type}` })),
        );
    });

    it('says so when a held item does nothing passively, and when it is stuck', () => {
        const report = describeStatus(
            subject({ heldItem: 'oran_berry', heldItemSticky: true }),
        );
        const keys = report.modifiers
            .filter(row => row.source === 'item')
            .map(row => row.effect.key);
        expect(keys).toEqual(['story.status.item.none', 'story.status.item.sticky']);
    });

    it('says a Klutz holder’s item does nothing, and why, instead of listing its powers (#6486)', () => {
        const klutz = subject({ heldItem: 'power_band', heldItemSticky: true });
        klutz.stats = { ...klutz.stats, ability: 'Klutz' };
        const rows = describeStatus(klutz).modifiers.filter(row => row.source === 'item');
        expect(rows.map(row => row.effect)).toEqual([
            { key: 'story.status.item.klutz', params: { ability: 'Klutz' } },
            { key: 'story.status.item.sticky' },
        ]);
        // Its SECOND ability is enough (Explorers of Sky gives a Pokémon both).
        const second = subject({ heldItem: 'power_band' });
        second.stats = { ...second.stats, ability: 'Run Away', secondAbility: 'Klutz' };
        expect(only(describeStatus(second), 'item').effect.key).toBe('story.status.item.klutz');
    });

    it('has no item rows when nothing is held', () => {
        expect(describeStatus(subject()).modifiers.some(row => row.source === 'item')).toBe(
            false,
        );
    });
});

describe('describeStatus — statuses', () => {
    it('carries burn damage, its cadence and its damage cut from BALANCE', () => {
        const report = describeStatus(subject({ statuses: [status('burn', 6)] }));
        const row = only(report, 'status');
        expect(row.name).toEqual({ key: 'dungeon.status.name.burn' });
        expect(row.turns).toBe(6);
        expect(row.effect).toEqual({
            key: 'story.status.state.burn',
            params: {
                damage: BALANCE.statusDot.burn.damage,
                turns: BALANCE.statusDot.burn.everyTurns,
                // Two places, as a stage row prints EoS's 256ths.
                scalar: Math.round(BALANCE.burnDamageScalar * 100) / 100,
            },
        });
        // "next turn" holds only while the first beat is the first tick, and
        // "every hit" only while the cut reaches special hits too.
        expect(BALANCE.statusDot.burn.firstTurn).toBe(1);
        const sentence = (enNode('story.status.state') as Record<string, string>)['burn'];
        expect(sentence).toContain('next turn, then every {{turns}} turns');
        expect(sentence).toContain('Every hit it lands');
    });

    for (const type of ['poison', 'badPoison'] as const) {
        it(`carries ${type}'s damage and cadence from BALANCE, under the EoS sentence`, () => {
            const report = describeStatus(subject({ statuses: [status(type, -1)] }));
            const row = only(report, 'status');
            expect(row.effect).toEqual({
                key: `story.status.state.${type}`,
                params: {
                    damage: BALANCE.statusDot[type].damage,
                    turns: BALANCE.statusDot[type].everyTurns,
                },
            });
            // The sentence says "next turn" because the first beat is on the
            // first tick; a retune that moves it has to move the words too.
            expect(BALANCE.statusDot[type].firstTurn).toBe(1);
            const sentence = (enNode('story.status.state') as Record<string, string>)[type];
            expect(sentence).toContain('next turn, then every {{turns}} turns');
            expect(sentence).toContain('No natural healing');
        });
    }

    it('turns the odds statuses into whole percents', () => {
        const report = describeStatus(subject({ statuses: [status('paralysis')] }));
        expect(only(report, 'status').effect.params).toEqual({
            percent: Math.round(BALANCE.paralysisSkipChance * 100),
        });
    });

    it('names the move Disable sealed', () => {
        const report = describeStatus(
            subject({ statuses: [status('disable', 3, { moveName: 'Ember' })] }),
        );
        expect(only(report, 'status').effect.params).toEqual({ move: 'Ember' });
    });

    it('shows no clock for a status that lasts until it is cured', () => {
        // -1 is EntityStatus's "until cured / floor end" — not a countdown.
        const report = describeStatus(subject({ statuses: [status('poison', -1)] }));
        expect(only(report, 'status').turns).toBeUndefined();
    });

    it('describes every status the engine can inflict', () => {
        const all = (Object.keys(STATUS_META) as StatusType[]).map(type => status(type, 2));
        const report = describeStatus(subject({ statuses: all }));
        const rows = report.modifiers.filter(row => row.source === 'status');
        expect(rows).toHaveLength(all.length);
        // No row may reach the panel with an unfilled interpolation slot.
        const states = enNode('story.status.state') as Record<string, string>;
        for (const row of rows) {
            const slug = row.id.replace('status.', '');
            const sentence = states[slug];
            expect(sentence, `no en.json line for ${slug}`).toBeTruthy();
            for (const [, name] of sentence.matchAll(/\{\{(\w+)\}\}/g)) {
                expect(
                    row.effect.params?.[name],
                    `${slug} needs a ${name} param`,
                ).toBeDefined();
            }
        }
    });
});

describe('describeStatus — weather', () => {
    it('has no weather row on a clear floor', () => {
        expect(describeStatus(subject(), null).modifiers.some(r => r.source === 'weather')).toBe(
            false,
        );
    });

    it('prints the chip a damaging weather costs, from BALANCE', () => {
        const report = describeStatus(subject(), 'sandstorm');
        const row = only(report, 'weather');
        expect(row.effect).toEqual({
            key: 'story.status.weather.sandstorm',
            params: {
                damage: BALANCE.damagingWeatherDamage,
                turns: BALANCE.damagingWeatherTickEvery,
            },
        });
    });

    it('adds the immunity line only for a type line the chip actually spares', () => {
        const rock = subject({ stats: { ...subject().stats, types: ['Rock'] } });
        const keys = (s: StatusSubject, w: 'sandstorm' | 'hail') =>
            describeStatus(s, w)
                .modifiers.filter(row => row.source === 'weather')
                .map(row => row.effect.key);
        expect(keys(rock, 'sandstorm')).toContain('story.status.weather.immune');
        // Rock is not Ice — hail still bites.
        expect(keys(rock, 'hail')).not.toContain('story.status.weather.immune');
        // And a non-chipping weather never claims an immunity at all.
        expect(
            describeStatus(rock, 'cloudy')
                .modifiers.filter(row => row.source === 'weather')
                .map(row => row.effect.key),
        ).toEqual(['story.status.weather.cloudy']);
    });

    it('says what a storm does to the healing of whoever it hurts, and of nobody else', () => {
        const strong = (over: Partial<StatusSubject> = {}, types = ['Fire']) =>
            subject({ stats: { ...subject().stats, maxHp: 281, types }, heldItem: null, ...over });
        const healing = (who: StatusSubject, rule: NaturalRegenRule) =>
            describeStatus(who, 'sandstorm', rule)
                .modifiers.filter(row => row.id === 'weather.sandstorm.healing')
                .map(row => row.effect.key);
        const slow = { ...NATURAL_REGEN, storm: 'slow' } as const;
        const none = { ...NATURAL_REGEN, storm: 'none' } as const;
        expect(healing(strong(), slow)).toEqual(['story.status.weather.slowHealing']);
        expect(healing(strong(), none)).toEqual(['story.status.weather.noHealing']);
        for (const rule of [slow, none]) {
            expect(healing(strong({}, ['Rock']), rule)).toEqual([]);
            expect(healing(strong({ heldItem: 'weather_band' }), rule)).toEqual([]);
        }
        // The Pit and dojo bouts heal at the flat rate in and out of a storm.
        expect(healing(strong(), FLAT_REGEN)).toEqual([]);
    });

    it('carries the EoS-only scalars the damage calc applies', () => {
        expect(only(describeStatus(subject(), 'fog'), 'weather').effect.params).toEqual({
            scalar: BALANCE.fogElectricScalar,
        });
        expect(only(describeStatus(subject(), 'cloudy'), 'weather').effect.params).toEqual({
            scalar: BALANCE.cloudyNonNormalScalar,
        });
    });
});

describe('describeStatus — ability and IQ', () => {
    it('prints the ability own PMD description', () => {
        const report = describeStatus(
            subject({ stats: { ...subject().stats, ability: 'Blaze' } }),
        );
        const row = only(report, 'ability');
        expect(row.name).toBe('Blaze');
        expect(row.effect.key).toBe('story.status.ability.desc');
        expect(String(row.effect.params?.['desc']).length).toBeGreaterThan(0);
    });

    it('says an unmodelled ability has no battle effect rather than inventing one', () => {
        const report = describeStatus(
            subject({ stats: { ...subject().stats, ability: 'Not An Ability' } }),
        );
        expect(only(report, 'ability').effect).toEqual({ key: 'story.status.ability.unknown' });
    });

    it('reports IQ points with the group, and only the skills that move a number', () => {
        // Group A at 800 IQ clears every build-time stat skill's requirement.
        const report = describeStatus(
            subject({ stats: { ...subject().stats, iq: 800, iqGroup: 'A' } }),
        );
        const rows = report.modifiers.filter(row => row.source === 'iq');
        expect(rows[0].effect).toEqual({
            key: 'story.status.iq.points',
            params: { iq: 800, group: 'A' },
        });
        // Whatever group A actually unlocks, every row is one of the six
        // build-time skills — never a combat hook with nothing to print.
        const named = rows.slice(1).map(row => row.name);
        expect(named.length).toBeGreaterThan(0);
        for (const name of named) {
            expect([
                'Brick Tough',
                'Aggressor',
                'Defender',
                'Time Tripper',
                'All-Terrain Hiker',
                'Absolute Mover',
            ]).toContain(name);
        }
    });

    it('says nothing about IQ for a Pokemon that has none', () => {
        expect(describeStatus(subject()).modifiers.some(row => row.source === 'iq')).toBe(false);
    });

    it('lists EVERY unlocked IQ skill with its effect line, read-only (owner 2026-12-06)', () => {
        const report = describeStatus(subject({ stats: { ...subject().stats, iq: 800, iqGroup: 'A' } }));
        const expected = unlockedIqSkills(800, 'A');
        expect(report.iqSkills).toEqual(expected.map(skill => ({ name: skill.name, effect: skill.effect, on: true })));
        // The whole list, not only the stat skills the modifiers keep.
        const statRows = report.modifiers.filter(row => row.source === 'iq' && row.id !== 'iq.points');
        expect(report.iqSkills!.length).toBeGreaterThan(statRows.length);
        expect(report.iqSkills!.every(skill => skill.effect.length > 0)).toBe(true);
    });

    it('has an empty skill list at low IQ, and no list at all without an IQ group', () => {
        const low = describeStatus(subject({ stats: { ...subject().stats, iq: 0, iqGroup: 'A' } }));
        expect(low.iqSkills).toEqual(unlockedIqSkills(0, 'A').map(s => ({ name: s.name, effect: s.effect, on: true })));
        expect(describeStatus(subject()).iqSkills).toBeNull();
    });
});

describe('IQ skills switched off (owner 2026-12-10)', () => {
    // Charmander (dex 4) is IQ group C: Brick Tough at 100 IQ, Aggressor at 220.
    const charmander = { species: 'Charmander', dexNo: 4, level: 20, iq: 999 };

    it('still lists a switched-off skill, marked off, and every other one on', () => {
        const report = describeStatus(rosterStatusSubject({ ...charmander, iqSkillsOff: ['Brick Tough'] }));
        const rows = report.iqSkills!;
        expect(rows.find(row => row.name === 'Brick Tough')).toMatchObject({ on: false });
        expect(rows.filter(row => !row.on).map(row => row.name)).toEqual(['Brick Tough']);
        expect(rows.length).toBe(unlockedIqSkills(999, 'C').length);
    });

    it('drops a switched-off stat skill from the modifiers, and from the numbers', () => {
        const on = describeStatus(rosterStatusSubject(charmander));
        const off = describeStatus(rosterStatusSubject({ ...charmander, iqSkillsOff: ['Brick Tough'] }));
        const names = (report: typeof on) => report.modifiers.filter(row => row.source === 'iq').map(row => row.name);
        expect(names(on)).toContain('Brick Tough');
        expect(names(off)).not.toContain('Brick Tough');
        expect(off.maxHp).toBe(on.maxHp - 10);
    });
});

describe('rosterStatusSubject — the town leader', () => {
    const entry = { species: 'Bulbasaur', dexNo: 1, level: 20, iq: 0, heldItem: 'power_band' };

    it('builds the stats it would enter a dungeon with, vitamins included', () => {
        const plain = rosterStatusSubject(entry);
        const dosed = rosterStatusSubject({ ...entry, statBoosts: { atk: 5, maxHp: 7 } });
        expect(dosed.stats.atk).toBe(plain.stats.atk + 5);
        expect(dosed.stats.maxHp).toBe(plain.stats.maxHp + 7);
        expect(dosed.stats.hp).toBe(dosed.stats.maxHp);
    });

    it('shows base stats, the ability and the held item — and no dungeon-only rows', () => {
        const report = describeStatus(rosterStatusSubject(entry));
        expect(report.stages).toEqual([]);
        expect(report.speed).toBeNull();
        expect(report.modifiers.some(row => row.source === 'status')).toBe(false);
        expect(report.modifiers.some(row => row.source === 'weather')).toBe(false);
        expect(only(report, 'item').name).toBe(getItemDef('power_band')!.name);
        expect(report.baseStats).toHaveLength(BASE_STATS.length);
    });

    /**
     * The team desk's card and the Status panel both show THIS report, so
     * this is the number both of them print (owner, 2026-12-03: the desk
     * left out vitamins and IQ, and a Calcium changed nothing there).
     */
    it('reports the createRosterStats number, and marks how much of it came from vitamins', () => {
        // Charmander's IQ group is C, and C has Brick Tough at 100 IQ.
        const dosed = {
            species: 'Charmander',
            dexNo: 4,
            level: 15,
            iq: 100,
            statBoosts: { spAtk: 2, maxHp: 3 },
        };
        const roster = createRosterStats({ ...dosed, xp: 0 });
        const plain = createEntityStats(dosed.species, dosed.level);
        const report = describeStatus(rosterStatusSubject(dosed));

        const spAtk = report.baseStats.find(row => row.stat === 'spAtk')!;
        expect(spAtk.value).toBe(roster.spAtk);
        expect(spAtk.value).toBe(plain.spAtk + 2);
        expect(spAtk.vitaminBoost).toBe(2);
        for (const row of report.baseStats) {
            expect(row.value, row.stat).toBe(roster[row.stat]);
            if (row.stat !== 'spAtk') expect(row.vitaminBoost, row.stat).toBe(0);
        }
        // The IQ stat skill is in the numbers AND named in the rows.
        expect(report.modifiers.some(row => row.id === 'iq.Brick Tough')).toBe(true);
        expect(report.maxHp).toBe(roster.maxHp);
        expect(report.maxHp).toBe(plain.maxHp + 3 + BRICK_TOUGH_MAX_HP);
        expect(report.maxHpVitaminBoost).toBe(3);
    });

    /**
     * A Pokémon kept in a forme in town shows the body it would enter a
     * dungeon in: the forme's stats, types and ability, built the way the
     * dungeon builds it (`createRosterStats` over `entryFormeSpecies`).
     */
    describe('a Meloetta kept in a forme', () => {
        const meloetta = { species: 'Meloetta', dexNo: 648, level: 30, iq: 0, moves: ['Relic Song', 'Psychic'] };

        it('shows Pirouette stats and types for a Pirouette choice', () => {
            const kept = rosterStatusSubject({ ...meloetta, forme: 'Pirouette' });
            const pirouette = createRosterStats({ ...meloetta, xp: 0 }, 'Meloetta-Pirouette');
            expect(kept.stats.types).toEqual(pirouette.types);
            expect(kept.stats.types).toContain('Fighting');
            expect(kept.stats.atk).toBe(pirouette.atk);
            expect(kept.stats.spAtk).toBe(pirouette.spAtk);
            expect(kept.stats.ability).toBe(pirouette.ability);
            // The name stays the species: the forme is a body, not a rename.
            expect(kept.speciesName).toBe('Meloetta');
            const report = describeStatus(kept);
            for (const row of report.baseStats) expect(row.value, row.stat).toBe(pirouette[row.stat]);
        });

        it('shows the base for no choice, an Aria choice, or a Pirouette that forgot Relic Song', () => {
            const aria = createRosterStats({ ...meloetta, xp: 0 });
            expect(aria.types).not.toContain('Fighting');
            for (const entry of [
                meloetta,
                { ...meloetta, forme: 'Aria' },
                { ...meloetta, moves: ['Psychic'], forme: 'Pirouette' },
            ]) {
                const shown = rosterStatusSubject(entry);
                expect(shown.stats.types).toEqual(aria.types);
                expect(shown.stats.atk).toBe(aria.atk);
                expect(shown.stats.spAtk).toBe(aria.spAtk);
            }
        });
    });

    /**
     * The bag's exclusive items (#3845's report: "do nothing"): in town the
     * numbers left them out and nothing named them.
     */
    describe('the exclusive items in the bag', () => {
        const charmander = { id: 'mon-1', species: 'Charmander', dexNo: 4, level: 20 };
        const bag = (...rows: { itemId: string; qty: number; stickyQty?: number }[]) => ({ rows, bindings: [] });

        it('counts them in the town numbers exactly as the dungeon puts them on the body, and lists each', () => {
            const plain = describeStatus(rosterStatusSubject(charmander));
            const rows = ['fiery_heart', 'heat_armlet', 'flame_bangle'].map(itemId => ({ itemId, qty: 2 }));
            const report = describeStatus(rosterStatusSubject(charmander, bag(...rows)));

            const body = createRosterStats({ ...charmander, xp: 0 });
            const team = [{ id: 'body', species: 'Charmander', rosterId: 'mon-1' }];
            applyExclusiveGrant(body, exclusiveGrants(rows.map(row => ({ item: row.itemId })), team).get('body')!);
            for (const row of report.baseStats) expect(row.value, row.stat).toBe(body[row.stat]);
            expect([report.hp, report.maxHp]).toEqual([body.hp, body.maxHp]);
            expect(report.maxHp).toBe(plain.maxHp + 10);

            const stat = (name: string, amount: number) => logLine('story.status.item.stat', { stat: statLabel(name), amount });
            expect(report.bagItems).toEqual([
                { itemId: 'fiery_heart', stats: [stat('atk', 5), stat('spAtk', 5)], effect: null },
                { itemId: 'flame_bangle', stats: [], effect: 'Water damage heals instead.' },
                { itemId: 'heat_armlet', stats: [stat('maxHp', 10)], effect: null },
            ]);
        });

        it('leaves out an item for somebody else, a sticky copy and an ordinary item', () => {
            const plain = describeStatus(rosterStatusSubject(charmander));
            const report = describeStatus(
                rosterStatusSubject(
                    charmander,
                    bag({ itemId: 'grass_silk', qty: 1 }, { itemId: 'fiery_heart', qty: 1, stickyQty: 1 }, { itemId: 'oran_berry', qty: 3 }),
                ),
            );
            expect(report.bagItems).toEqual([]);
            expect(report.baseStats).toEqual(plain.baseStats);
        });

        it('gives an egg item to the Pokémon that hatched with it, and not to its twin', () => {
            const elekid = { id: 'hatched', species: 'Elekid', dexNo: 239, level: 5 };
            const eggBag = {
                rows: [{ itemId: 'yellow_jewel', qty: 1 }],
                bindings: [{ itemId: 'yellow_jewel', rosterId: 'hatched' }],
            };
            const listed = (id: string) =>
                describeStatus(rosterStatusSubject({ ...elekid, id }, eggBag)).bagItems.map(row => row.itemId);
            expect(listed('hatched')).toEqual(['yellow_jewel']);
            expect(listed('recruited')).toEqual([]);
        });
    });

    it('marks nothing for a subject whose boosts it was not told', () => {
        const report = describeStatus(subject());
        expect(report.maxHpVitaminBoost).toBe(0);
        expect(report.baseStats.every(row => row.vitaminBoost === 0)).toBe(true);
        // A malformed save value is no mark, never a negative or a fraction.
        const odd = describeStatus(
            subject({ statBoosts: { atk: -1, def: 1.5, spDef: Number.NaN } }),
        );
        const boost = (stat: string) => odd.baseStats.find(row => row.stat === stat)!.vitaminBoost;
        expect([boost('atk'), boost('def'), boost('spDef')]).toEqual([0, 1, 0]);
    });
});
