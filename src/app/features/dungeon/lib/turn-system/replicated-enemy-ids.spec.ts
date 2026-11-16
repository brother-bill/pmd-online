import { describe, expect, it } from 'vitest';
import { isReplicatedEnemyId } from './entity-types';

/**
 * MP kill replication (doc 10 §2) is gated on this predicate: an id it fails
 * to recognise dies on the killer's screen and lives forever on everyone
 * else's. Outlaws were exactly that bug — a mission target is an EnemyEntity,
 * but its `outlaw-` id fell outside the old `enemy-`/`boss-` check.
 */
describe('isReplicatedEnemyId', () => {
    it('covers every hostile spawner id shape', () => {
        for (const id of [
            'enemy-3', // floor spawn
            'enemy-mh2-1700000000', // monster house wave
            'enemy-r5-1700000000', // reinforcement
            'boss-0', // boss arena
            'outlaw-mission-42', // mission outlaw
        ]) {
            expect(isReplicatedEnemyId(id), id).toBe(true);
        }
    });

    it('excludes the player, allies, peers and protected escorts', () => {
        for (const id of ['player', 'ally-1', 'peer-abc123', 'escort-mission-42']) {
            expect(isReplicatedEnemyId(id), id).toBe(false);
        }
    });
});
