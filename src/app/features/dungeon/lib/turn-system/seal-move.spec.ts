import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { FLOOR_SEED, SHEET, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import { BALANCE } from '../../../../shared/config/balance.config';
import { resolvePartyStrike } from './party-strike-resolver';

/**
 * A seal on a TEAMMATE's body in a party (doc 88 §8 EX-6b): its strike hit
 * somebody whose bag item seals, the floor host resolved it, and the owner
 * has to hear which move went. The seal itself is
 * `exclusive-counter-status.verified.spec.ts` and `trap-effects.spec.ts`; the
 * wire is `parse-combat.spec.ts`.
 */
describe('a sealed move in a party strike', () => {
    const tuning = BALANCE.exclusiveItems as { counterStatusChance: number };
    const chance = tuning.counterStatusChance;
    afterEach(() => {
        tuning.counterStatusChance = chance;
    });

    function resolve(alreadySealed?: string[]) {
        const world = partyStrikeWorld(SHEET);
        const struck = world.enemies[0];
        struck.stats.maxHp = struck.stats.hp = 500;
        struck.stats.exclusiveGrant = { mechanics: ['victory_belt'] };
        world.mirror.stats.sealedMoves = alreadySealed;
        const { self } = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Quick Attack', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
            { localPeerId: 'aaa-host' },
        );
        return { self, mirror: world.mirror };
    }

    it('goes back to the attacker\'s owner, naming only what this strike sealed', () => {
        tuning.counterStatusChance = 1;
        const first = resolve();
        expect(first.self.sealed).toHaveLength(1);
        expect(SHEET.moves).toContain(first.self.sealed![0]);
        const second = resolve(['Thunder Shock', 'Double Kick']);
        expect(second.self.sealed).toHaveLength(1);
        expect(['Quick Attack', 'Take Down']).toContain(second.self.sealed![0]);
        // The host's mirror remembers, so its next seal picks another move.
        expect(second.mirror.stats.sealedMoves).toHaveLength(3);
    });

    it('is absent when nothing was sealed', () => {
        tuning.counterStatusChance = 0;
        expect(resolve().self.sealed).toBeUndefined();
    });
});
