import { describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import { buildBossArena } from '../../../shared/lib/dungeon/boss/boss-arena-builder';
import type { PresenceLocation } from '../../../shared/config/scene-registry';

/**
 * The dungeon's own sites read the run's entrants (doc 50 §7a.5) — the
 * wiring half of `run-entrants.spec.ts`, driven through the prototype over a
 * stand-in as `spar-arena-entry.service.spec.ts` does.
 *
 * A party of three: `bea` is building the floor, `ana` is down here with
 * her, and `cat` answered Stay and is on the Guild Grounds.
 */

function standIn(options: { openingFloor: boolean; onBossFloor?: boolean }) {
    const arena = buildBossArena(1);
    return {
        arena,
        scene: Object.assign(Object.create(DungeonScene.prototype) as object, {
            session: {
                selfId: 'bea',
                isActive: () => true,
                peers: () => [
                    { peerId: 'ana', location: 'dungeon' as PresenceLocation, floor: 3 },
                    { peerId: 'cat', location: 'north' as PresenceLocation, floor: 0 },
                ],
            },
            run: { sparring: () => null, onBossFloor: () => options.onBossFloor ?? false },
            dojoArena: undefined,
            bossArena: options.onBossFloor ? arena : undefined,
            openingFloor: options.openingFloor,
            dungeonRenderer: { getDataManager: () => ({ getTileAt: () => ({ type: 1 }) }) },
        }) as unknown as DungeonScene,
    };
}

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
const spawnRanks = (scene: DungeonScene) =>
    proto['mpSpawnAssignments'].call(scene, 10, 10) as Map<string, { x: number; y: number }>;

describe('the dungeon counts the run’s entrants', () => {
    it('gives 2 spawn ranks on a floor after the first, none of them the stayer’s', () => {
        const ranks = spawnRanks(standIn({ openingFloor: false }).scene);
        expect([...ranks.keys()].sort()).toEqual(['ana', 'bea']);
        expect(ranks.get('ana')).toEqual({ x: 10, y: 10 });
    });

    it('gives the boss arena’s walk-in 2 ranks too', () => {
        const { scene } = standIn({ openingFloor: false, onBossFloor: true });
        expect([...spawnRanks(scene).keys()].sort()).toEqual(['ana', 'bea']);
    });

    it('ranks the whole party on the floor the party sets off onto', () => {
        expect(spawnRanks(standIn({ openingFloor: true }).scene).size).toBe(3);
    });

    it('holds a boss formation slot for the two entrants only', () => {
        const { scene } = standIn({ openingFloor: false, onBossFloor: true });
        const bossFloor = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
        const formation = (BossFloor.prototype as unknown as Record<string, () => unknown>)['bossFormation']
            .call(bossFloor) as Map<string, unknown>;
        expect([...formation.keys()].sort()).toEqual(['ana', 'bea']);
    });
});
