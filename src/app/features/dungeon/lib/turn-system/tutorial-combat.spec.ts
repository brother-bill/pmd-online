import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TUTORIAL_FLOOR } from '../../../story/config/tutorial.config';
import { calculatePMDDamage, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';

/** Real stats/learnsets and all damage rolls; no changed combat RNG or goldens. */
describe('authored tutorial encounters at starter combat level', () => {
    it.each(['Pikachu', 'Charmander', 'Chikorita', 'Cubone'])(
        'lets %s survive even a critical opening hit from either real enemy moveset', async starter => {
            const defender = createEntityStats(starter, BALANCE.starterLevel);
            for (const enemy of TUTORIAL_FLOOR.enemies) {
                const stats = createEntityStats(enemy.species, enemy.level);
                expect(stats.level).toBe(BALANCE.starterLevel);
                const moves = await getDefaultMoveset(enemy.species, enemy.level);
                const damaging = moves.filter(move => getPMDMove(move)?.category !== 'Status');
                expect(damaging.length).toBeGreaterThan(0);
                for (const move of damaging) {
                    const damage = calculatePMDDamage(enemy.species, starter, move, {
                        attackerLevel: stats.level, defenderLevel: defender.level,
                        isTeamMember: false, isCritical: true,
                    });
                    expect(Math.max(...damage.damageRolls), `${enemy.species} ${move} → ${starter}`)
                        .toBeLessThan(defender.maxHp);
                }
            }
        },
    );
});
