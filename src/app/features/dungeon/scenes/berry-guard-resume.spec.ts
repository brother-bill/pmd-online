import { describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { PmdRunPartyMember, PmdRunStoryGuest } from '../../../core/services/database/database.service';
import type { EntityStatus } from '../lib/turn-system/entity-types';
import { StatusEngine } from '../lib/turn-system/status-engine';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { entrySaveVitals } from '../lib/run-resume/resumed-vitals';
import { DungeonScene } from './dungeon.scene';

/**
 * A cure berry's guard across a park (owner, 2026-12-23; doc 07 §6), through
 * the scene's own quicksave read and resume write.
 */

const GUEST_ID = 'story-guest-tyranitar';

function body(id: string, statuses: EntityStatus[] = []) {
    return { id, speciesName: 'Rattata', stats: { hp: 20, maxHp: 30, level: 9 }, moves: ['Tackle'], statuses };
}

interface VitalsScene {
    snapshotPartyVitals(): PmdRunPartyMember[];
    applySavedVitals(): void;
}

function sceneWith(leader: ReturnType<typeof body>, allies: ReturnType<typeof body>[], saved: unknown = null) {
    const engine = { statusEngine: new StatusEngine(() => 0), getPpSnapshot: () => [5], setPpRestore: vi.fn() };
    const proto = DungeonScene.prototype as unknown as VitalsScene;
    const scene = {
        leaderEntry: { id: 'lead' },
        playerAdapter: leader,
        entityGrid: { getAllAllies: () => allies },
        allyRoster: new Map([['mate', {}]]),
        pendingVitalsRestore: saved,
        turnEngine: Object.assign(engine, { restoreBerryGuards: TurnEngine.prototype.restoreBerryGuards }),
    };
    return {
        snapshot: () => proto.snapshotPartyVitals.call(scene as never),
        apply: () => proto.applySavedVitals.call(scene as never),
    };
}

const guard = (type: 'poisonGuard' | 'lumGuard', turnsLeft: number): EntityStatus => ({ type, turnsLeft });
const held = (entity: ReturnType<typeof body>) => entity.statuses.map(({ type, turnsLeft }) => ({ type, turnsLeft }));

describe('a parked run keeps the berry guards', () => {
    const parked = () => sceneWith(
        body('player', [guard('poisonGuard', 61), { type: 'burn', turnsLeft: -1 }]),
        [body('mate', [guard('lumGuard', 7)])],
    ).snapshot();
    const guest: PmdRunStoryGuest = { id: GUEST_ID, level: 9, hp: 9, maxHp: 30, moves: ['Tackle'], pp: [], guards: { lumGuard: 3 } };

    it('saves each member\'s turns left, and no field for a member with none', () => {
        expect(parked().map(member => member.guards)).toEqual([{ poisonGuard: 61 }, { lumGuard: 7 }]);
        expect(sceneWith(body('player'), []).snapshot()[0]).not.toHaveProperty('guards');
    });

    it('puts them back on the leader, the partner and the story guest', () => {
        const [leader, mate, tyranitar] = [body('player'), body('mate'), body(GUEST_ID)];
        sceneWith(leader, [mate, tyranitar], { party: parked(), rescued: false, storyGuest: guest }).apply();
        expect(held(leader)).toEqual([guard('poisonGuard', 61)]);
        expect(held(mate)).toEqual([guard('lumGuard', 7)]);
        expect(held(tyranitar)).toEqual([guard('lumGuard', 3)]);
    });

    it('a rescued team fainted, so it comes back without them', () => {
        const [leader, tyranitar] = [body('player'), body(GUEST_ID)];
        sceneWith(leader, [tyranitar], { party: parked(), rescued: true, storyGuest: guest }).apply();
        expect(held(leader)).toEqual([]);
        expect(held(tyranitar)).toEqual([]);
    });

    it('the entry save, written before the floor stands, carries them, and a rescued one does not', () => {
        expect(entrySaveVitals({ party: parked(), rescued: false, storyGuest: guest }, 4)).toMatchObject({ party: [{ guards: { poisonGuard: 61 } }, {}], storyGuest: { guards: { lumGuard: 3 } } });
        const rescued = entrySaveVitals({ party: parked(), rescued: true, storyGuest: guest }, 4);
        expect([...rescued.party, rescued.storyGuest].some(member => 'guards' in member!)).toBe(false);
    });
});
