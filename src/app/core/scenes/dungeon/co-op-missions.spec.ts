import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';

const mission: Mission = {
    id: 'daily-coop-delivery', kind: 'daily', type: 'deliver-item',
    dungeonId: 'tiny-woods', targetFloor: 1, client: 'Caterpie',
    target: 'oran-berry', difficulty: 1, reward: { money: 100, rp: 10 },
};

function call(scene: DungeonScene, method: string, ...args: unknown[]) {
    return (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method]
        .apply(scene, args);
}

describe('co-op mission completion on the physical floor', () => {
    beforeEach(() => TestBed.configureTestingModule({}));

    function setup(owned: boolean) {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        const clearMissionClient = vi.fn();
        const warpAway = vi.fn();
        const completeMission = vi.fn().mockResolvedValue(undefined);
        const tiles = new Map([[mission.id, { x: 4, y: 7 }]]);
        const sprites = new Map([[mission.id, { warpAway }]]);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            activeMissions: [{ mission, doc: owned ? { id: mission.id, status: 'accepted' } : null }],
            sharedMissionsDone: new Set<string>(),
            missionClientTiles: tiles,
            missionClientSprites: sprites,
            dungeonState: { clearMissionClient },
            dungeonTurnStore: store,
            saveService: { completeMission },
        }) as DungeonScene;
        return { scene, store, tiles, sprites, clearMissionClient, warpAway, completeMission };
    }

    for (const owned of [true, false]) {
        it(`removes a completed delivery NPC once and ${owned ? 'credits its owner' : 'does not credit a helper'}`, () => {
            const h = setup(owned);
            call(h.scene, 'settleMissionCompletion', mission.id);
            call(h.scene, 'settleMissionCompletion', mission.id);
            expect(h.clearMissionClient).toHaveBeenCalledExactlyOnceWith(4, 7);
            expect(h.warpAway).toHaveBeenCalledTimes(1);
            expect(h.tiles.size).toBe(0);
            expect(h.sprites.size).toBe(0);
            expect(h.completeMission).toHaveBeenCalledTimes(owned ? 1 : 0);
            if (owned) expect(h.completeMission).toHaveBeenCalledWith(mission.id, { reached: true });
            expect(h.store.missionObjectives()).toEqual([expect.objectContaining({ done: true })]);
        });
    }

    it('does not touch a tile or ledger for a mission outside the run', () => {
        const h = setup(true);
        call(h.scene, 'settleMissionCompletion', 'another-job');
        expect(h.clearMissionClient).not.toHaveBeenCalled();
        expect(h.completeMission).not.toHaveBeenCalled();
    });

    it('forgets client coordinates when rebuilding onto a different floor', async () => {
        const h = setup(false);
        h.store.jumpToFloor(2);
        Object.assign(h.scene, { spawnEscortClients: vi.fn().mockResolvedValue(undefined) });
        await call(h.scene, 'spawnMissionObjectives');
        call(h.scene, 'settleMissionCompletion', mission.id);
        expect(h.clearMissionClient).not.toHaveBeenCalled();
    });
});
