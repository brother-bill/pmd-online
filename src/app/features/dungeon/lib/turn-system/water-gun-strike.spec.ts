import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import {
    FLOOR_SEED, PEER_ID, makeEnemy, partyStrikeWorld,
} from '../../../../../testing/party-strike.harness';
import { withSeededRng } from '../../../../shared/lib/util/rng';
import { resolveFloorWeatherSetter } from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { partyStrikeSeed, resolvePartyStrike } from './party-strike-resolver';
import { withoutSides } from '../../../../../testing/log-text';

describe('reported Water Gun critical hit: local and co-op host parity', () => {
    it('can log and apply a 1-damage crit in sun on both paths', () => {
        const groudon = makeEnemy('groudon', 'Groudon', { x: 5, y: 5 }, 34);
        groudon.stats.ability = 'Drought';
        expect(resolveFloorWeatherSetter([groudon])).toBe('sun');

        const attacker = makeEnemy(`peer-${PEER_ID}`, 'Wartortle', { x: 2, y: 2 }, 17);
        attacker.isPlayer = true;
        attacker.direction = 'right';
        attacker.moves = ['Water Gun'];
        attacker.stats.ability = 'Torrent';
        attacker.stats.gender = 'M';
        const sheet = combatSheetOf(attacker);
        let oneDamageCrits = 0;

        // Replay a fixed set of host streams locally. Both accuracy/crit and
        // variance must agree, including the actual HP loss and replicated hit.
        for (let seq = 1; seq <= 64; seq++) {
            const world = () => {
                const result = partyStrikeWorld(sheet);
                const target = makeEnemy('enemy-0', 'Kingdra', { x: 3, y: 2 }, 16);
                result.enemies[0] = target;
                target.stats.ability = 'Swift Swim';
                target.stats.hp = target.stats.maxHp = 52;
                return { ...result, ctx: { ...result.ctx, getWeather: () => 'sunny' }, target };
            };
            const local = world();
            const hits = withSeededRng(partyStrikeSeed(FLOOR_SEED, PEER_ID, seq), () =>
                CombatResolver.resolve(attacker, { type: 'attack', moveName: 'Water Gun' }, local.ctx));
            const host = world();
            expect(host.mirror.isAlly).toBe(true);
            expect(host.mirror.stats.level).toBe(17);
            const outcome = resolvePartyStrike(host.ctx, host.mirror,
                { moveName: 'Water Gun', direction: 'right' }, { floorSeed: FLOOR_SEED, seq });
            expect(outcome.strikes[0].hits[0].damage).toBe(hits[0].damage);
            expect(host.target.stats.hp).toBe(local.target.stats.hp);
            // The same lines; only the attacker's side differs, by viewpoint:
            // on the host the mirrored teammate is a peer (doc 69 §5.1).
            expect(outcome.log.map(withoutSides)).toEqual(local.hostLog.map(withoutSides));
            if (hits[0].damage === 1 && local.hostLog.some(line => line.key === 'dungeon.log.combat.critical')) {
                expect(host.target.stats.hp).toBe(51);
                expect(outcome.strikes[0].hits[0].crit).toBe(true);
                oneDamageCrits++;
            }
        }
        expect(oneDamageCrits).toBeGreaterThan(0);
    });
});
