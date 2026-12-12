import { describe, expect, it } from 'vitest';
import { active, applyIqStatSkills, hagglerActiveFor, iqGapProber, iqItemCatcher } from './iq-skills';
import { combatSheetOf } from './combat-sheet';
import { createRosterStats, setIqSkillsOff } from './entity-stats-factory';
import type { DungeonEntity, EntityStats } from './entity-types';
import { IQ_SKILLS, normalizeIqSkillsOff } from '../../../../shared/lib/pokemon-data';

/**
 * IQ skills switched off per Pokémon (owner 2026-12-10, Discord: Gap Prober
 * stops items passed to a teammate, Item Catcher stops items thrown to you).
 * A switched-off skill is still learned and does nothing in a dungeon. The
 * one gate is `active()`, so these pin that gate and the three ways a
 * switched-off list reaches it: a roster entry's dungeon body, a body's
 * build-time stat skills, and the combat sheet a teammate's mirror reads.
 */

function body(stats: Partial<EntityStats>): DungeonEntity {
    return {
        id: 'e',
        speciesName: 'Pikachu',
        moves: [],
        stats: { hp: 30, maxHp: 30, level: 20, atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, ...stats },
    } as unknown as DungeonEntity;
}

/** Charmander (dex 4) is IQ group C: Brick Tough at 100 IQ, Aggressor at 220. */
const CHARMANDER = { species: 'Charmander', dexNo: 4, level: 20, xp: 0 };

describe('IQ skills switched off', () => {
    it('makes a learned skill inactive and leaves every other one on', () => {
        // Pikachu's group D learns Gap Prober at 170 and Item Catcher at 1.
        const on = body({ iq: 999, iqGroup: 'D' });
        expect(iqGapProber(on)).toBe(true);
        expect(iqItemCatcher(on)).toBe(true);

        const off = body({ iq: 999, iqGroup: 'D', iqSkillsOff: ['Gap Prober', 'Item Catcher'] });
        expect(iqGapProber(off)).toBe(false);
        expect(iqItemCatcher(off)).toBe(false);
        for (const skill of IQ_SKILLS) {
            if (skill.name === 'Gap Prober' || skill.name === 'Item Catcher') continue;
            expect(active(off, skill.name), skill.name).toBe(active(on, skill.name));
        }
    });

    it('builds a roster member with every skill on when nothing is switched off', () => {
        const stats = createRosterStats({ ...CHARMANDER, iq: 999 });
        expect('iqSkillsOff' in stats).toBe(false);
        const plain = createRosterStats({ ...CHARMANDER, iq: 0 });
        // Brick Tough's +10 HP is in, and Aggressor's trade.
        expect(stats.maxHp).toBe(plain.maxHp + 10);
        expect(stats.atk).toBeGreaterThan(plain.atk);
    });

    it('adds no Brick Tough HP and no Aggressor trade to a body built with them off', () => {
        const all = createRosterStats({ ...CHARMANDER, iq: 999 });
        const off = createRosterStats({ ...CHARMANDER, iq: 999, iqSkillsOff: ['Brick Tough', 'Aggressor'] });
        const plain = createRosterStats({ ...CHARMANDER, iq: 0 });
        expect(off.iqSkillsOff).toEqual(['Brick Tough', 'Aggressor']);
        expect(off.maxHp).toBe(plain.maxHp);
        expect(off.atk).toBe(plain.atk);
        expect(off.def).toBe(plain.def);
        expect(all.maxHp).toBe(plain.maxHp + 10);
    });

    it('reads a saved list through the IQ table: unknown names dropped, each once, in table order', () => {
        expect(normalizeIqSkillsOff(['Item Catcher', 'Not A Skill', 'Gap Prober', 'Item Catcher', 7])).toEqual(
            IQ_SKILLS.filter(s => s.name === 'Item Catcher' || s.name === 'Gap Prober').map(s => s.name),
        );
        expect(normalizeIqSkillsOff(undefined)).toEqual([]);
        expect(normalizeIqSkillsOff('Gap Prober')).toEqual([]);

        // A list of nothing known sets no key at all, and clears a stale one.
        const stats = { iqSkillsOff: ['Gap Prober'] } as EntityStats;
        setIqSkillsOff(stats, ['Nope']);
        expect('iqSkillsOff' in stats).toBe(false);
    });

    it('applies the switch to the build-time stat skills when called on bare stats', () => {
        const stats = { iq: 100, iqGroup: 'C', hp: 20, maxHp: 20, iqSkillsOff: ['Brick Tough'] } as EntityStats;
        applyIqStatSkills(stats);
        expect(stats.maxHp).toBe(20);
    });

    it('leaves a switched-off skill out of the combat sheet a teammate mirrors (multiplayer)', () => {
        const sheet = combatSheetOf(body({ iq: 999, iqGroup: 'D', iqSkillsOff: ['Gap Prober'] }));
        expect(sheet.iqSkills).not.toContain('Gap Prober');
        expect(sheet.iqSkills).toContain('Item Catcher');
        // The mirror resolves with exactly that list.
        const mirror = body({ iqSkills: sheet.iqSkills });
        expect(iqGapProber(mirror)).toBe(false);
        expect(iqItemCatcher(mirror)).toBe(true);
    });

    it('takes the discount away at the Kecleon counter when Haggler is off', () => {
        // Caterpie (dex 10) is group A, which learns Haggler at 350.
        expect(hagglerActiveFor(999, 10, [])).toBe(true);
        expect(hagglerActiveFor(999, 10, [], ['Haggler'])).toBe(false);
        expect(hagglerActiveFor(999, 10, [], ['Gap Prober'])).toBe(true);
    });
});
