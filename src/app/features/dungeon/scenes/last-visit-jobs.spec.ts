import { describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';

/**
 * The scene object is reused, and a Save & leave ends a visit without
 * settling its jobs. A Pit run resumed next loads none of its own, so it went
 * on with the last dungeon's: an Oran Berry picked up in the Pit marked a
 * Tiny Woods job found, and the way out of the Pit paid it.
 */
const JOB: Mission = {
    id: 'daily-1', kind: 'daily', type: 'find-item', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Azurill', target: 'oran_berry', difficulty: 1, reward: { money: 100, rp: 1 },
};

const method = (name: string) => (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

function afterSaveAndLeave() {
    const updateMissionProgress = vi.fn(async () => undefined);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        activeMissions: [{ mission: JOB, doc: { id: JOB.id, status: 'accepted', progress: {} } }],
        sharedMissionsDone: new Set(['a-teammate-s']),
        foundMissionItems: new Set(['daily-0']),
        megaHintsShown: new Set(),
        session: { isActive: () => false },
        saveService: { updateMissionProgress },
        dungeonTurnStore: { addMessage: () => undefined, setMissionObjectives: () => undefined },
        requestLeaveOffer: { queue: () => undefined },
        trans: { instant: (key: string) => key },
    });
    return { scene, updateMissionProgress, pickUp: () => method('onItemPickedUp').call(scene, { x: 1, y: 1, itemKey: 'oran_berry', count: 1 }) };
}

describe('the jobs of the visit before', () => {
    it('are paid on the visit they belong to', () => {
        const at = afterSaveAndLeave();
        at.pickUp();
        expect(at.updateMissionProgress).toHaveBeenCalledExactlyOnceWith(JOB.id, { found: true });
    });

    it('are gone on the next: what is picked up there finds nothing, and no job is left to settle', () => {
        const at = afterSaveAndLeave();
        method('onInit').call(at.scene);
        at.pickUp();
        expect(at.updateMissionProgress).not.toHaveBeenCalled();
        expect(at.scene).toMatchObject({ activeMissions: [], sharedMissionsDone: new Set(), foundMissionItems: new Set() });
    });
});
