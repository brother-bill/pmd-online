import { active, applyIqStatSkills, iqBlocksStatus, iqSureHit, iqXpMultiplier } from './iq-skills';
import type { DungeonEntity, EntityStats } from './entity-types';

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
});
