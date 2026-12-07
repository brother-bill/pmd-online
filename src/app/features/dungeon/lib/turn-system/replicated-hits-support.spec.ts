import type { ReplicatedHit } from '../../../multiplayer/lib/protocol';
import type { CombatResult } from './combat-resolver';
import type { DungeonEntity } from './entity-types';
import { isSupportHit, replicatedHitsFromResults } from './replicated-hits';

/**
 * The resolver's half of the supporters' EXP share (owner 2026-12-06): which
 * hits HELPED, and so carry `support` to the floor's EXP ledger. The
 * ledger's half is `multiplayer/lib/xp-participants.spec.ts`.
 */
describe('isSupportHit (supporters share EXP, owner 2026-12-06)', () => {
    const onEnemy = (over: Partial<ReplicatedHit>): ReplicatedHit => ({ targetEnemyId: 'enemy-1', damage: 0, ...over });
    const onPeer = (over: Partial<ReplicatedHit>): ReplicatedHit => ({ targetPeerId: 'peer-b', damage: 0, ...over });

    it('a debuff on an enemy helped: a lowered stat or an affliction, with or without damage', () => {
        expect(isSupportHit(onEnemy({ boosts: { atk: -1 } }))).toBe(true);
        expect(isSupportHit(onEnemy({ status: ['paralysis'] }))).toBe(true);
        expect(isSupportHit(onEnemy({ damage: 14, status: ['burn'] }))).toBe(true);
    });

    it('plain damage, a raised stat or a guard on an enemy did not', () => {
        expect(isSupportHit(onEnemy({ damage: 14 }))).toBe(false);
        expect(isSupportHit(onEnemy({ boosts: { atk: 2 } }))).toBe(false);
        expect(isSupportHit(onEnemy({ status: ['reflect'] }))).toBe(false);
    });

    it('healing, curing or buffing a player helped', () => {
        expect(isSupportHit(onPeer({ heal: 20 }))).toBe(true);
        expect(isSupportHit(onPeer({ cured: ['poison'] }))).toBe(true);
        expect(isSupportHit(onPeer({ boosts: { def: 1 } }))).toBe(true);
        expect(isSupportHit(onPeer({ status: ['lightScreen'] }))).toBe(true);
    });

    it('anything that harmed the player is not support (friendly fire, Swagger)', () => {
        expect(isSupportHit(onPeer({ damage: 9 }))).toBe(false);
        expect(isSupportHit(onPeer({ boosts: { atk: 2 }, status: ['confusion'] }))).toBe(false);
        expect(isSupportHit(onPeer({ boosts: { atk: 1, def: -1 } }))).toBe(false);
    });

    it('a miss, an escort, an unknown status and a hit that changed nothing are not', () => {
        expect(isSupportHit(onEnemy({ miss: true, status: ['sleep'] }))).toBe(false);
        expect(isSupportHit({ targetEscortId: 'escort-1', damage: 0, heal: 5 })).toBe(false);
        expect(isSupportHit(onEnemy({ status: ['notAStatus'] }))).toBe(false);
        expect(isSupportHit(onPeer({}))).toBe(false);
    });

    it('the host-resolved serializer marks it; an enemy turn\'s hits never carry it', () => {
        const enemy = { id: 'enemy-1', isAlly: false, isPlayer: false, stats: { hp: 30 } } as unknown as DungeonEntity;
        const lookup = { entityById: (id: string) => (id === enemy.id ? enemy : undefined) };
        const growl = {
            hit: true,
            damage: 0,
            messages: [],
            targetDefeated: false,
            targetId: 'enemy-1',
            boostDeltas: { atk: -1 },
        } as CombatResult;
        expect(replicatedHitsFromResults([growl], lookup, true)[0].support).toBe(true);
        expect(replicatedHitsFromResults([growl], lookup)[0].support).toBeUndefined();
    });
});
