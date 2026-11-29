import { describe, expect, it } from 'vitest';
import { DEOXYS_PHASES, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { isReplicatedEnemyId } from '../turn-system/entity-types';
import { createEntityStats, getBossMoveset } from '../turn-system/entity-stats-factory';
import {
    BOSS_FORME_TINTS,
    bossFloorPhases,
    bossFormeForm,
    bossFormeId,
    bossFormeOf,
    drawsForme,
    isLaterBossFormeId,
} from './boss-phases';

describe('a phases boss (owner R82)', () => {
    it('fights Meteor Cave\'s Deoxys as Defense, then Attack, then Speed, and recruits the Normal Forme', () => {
        const boss = getDungeonById('meteor-cave')?.boss;
        expect(boss?.script).toBe('phases');
        expect(boss?.phases).toEqual(['Deoxys-Defense', 'Deoxys-Attack', 'Deoxys-Speed']);
        expect(bossFloorPhases(boss, false)).toBe(DEOXYS_PHASES);
        // The recruit, the scenes and the portrait read the species: Normal Forme.
        expect(boss?.species).toBe('Deoxys');
    });

    it('has no phases for any other boss, a swarm, or a story crew', () => {
        const boss = getDungeonById('meteor-cave')?.boss;
        expect(bossFloorPhases(boss, true)).toBeNull();
        expect(bossFloorPhases(boss && { ...boss, count: 2 }, false)).toBeNull();
        expect(bossFloorPhases(getDungeonById('tiny-woods')?.boss, false)).toBeNull();
        expect(bossFloorPhases({ species: 'X', dexNo: 1, script: 'phases' }, false)).toBeNull();
    });

    it('keeps the first forme on spawnBosses\' own id, names later ones apart, and keeps them all replicated', () => {
        expect(bossFormeId(0, 0)).toBe('boss-0');
        expect(bossFormeId(0, 1)).toBe('boss-0-forme-1');
        expect(bossFormeId(0, 2)).toBe('boss-0-forme-2');
        expect(bossFormeOf('boss-0')).toEqual({ slot: 0, forme: 0 });
        expect(bossFormeOf('boss-0-forme-2')).toEqual({ slot: 0, forme: 2 });
        expect(bossFormeOf('enemy-3')).toBeNull();
        expect(isLaterBossFormeId('boss-0')).toBe(false);
        expect(isLaterBossFormeId('boss-0-forme-1')).toBe(true);
        expect(isLaterBossFormeId('enemy-0-forme-1')).toBe(false);
        for (const forme of [0, 1, 2]) expect(isReplicatedEnemyId(bossFormeId(0, forme))).toBe(true);
    });

    it('builds each forme from its own dex entry: stats by name, and a kit', async () => {
        const [defense, attack, speed] = DEOXYS_PHASES.map(name => createEntityStats(name, 40));
        // Deoxys's formes trade one stat for another (base 160/70/50 Def, 180/70/150 Atk, 50/180/150 Spe…).
        expect(defense.def).toBeGreaterThan(attack.def);
        expect(attack.atk).toBeGreaterThan(defense.atk);
        expect(speed.speed).toBeGreaterThan(defense.speed);
        expect(new Set([defense.maxHp, attack.maxHp, speed.maxHp]).size).toBe(1);
        for (const name of DEOXYS_PHASES) {
            const moves = await getBossMoveset(name, 40);
            expect(moves.length).toBeGreaterThan(0);
        }
    });

    it('asks the loader and the portrait for each forme\'s SpriteCollab form, and the base forme for none', () => {
        expect(DEOXYS_PHASES.map(bossFormeForm)).toEqual(['0002', '0001', '0003']);
        expect(bossFormeForm('Deoxys')).toBeNull();
        expect(bossFormeForm('Bidoof')).toBeNull();
        for (const name of DEOXYS_PHASES) expect(BOSS_FORME_TINTS[name]).toBeTypeOf('number');
    });

    it('tells a forme drawn in its own art from one that fell back to the base sprite', () => {
        expect(drawsForme('0002', '0002')).toBe(true);
        expect(drawsForme('0002', '0002/0001')).toBe(true);
        expect(drawsForme('0002', '0000')).toBe(false);
        expect(drawsForme('0002', undefined)).toBe(false);
        expect(drawsForme(null, '0000')).toBe(true);
    });
});
