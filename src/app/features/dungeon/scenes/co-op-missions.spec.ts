import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';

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
        const sprites = new Map([[mission.id, { warpAway, destroy: vi.fn() }]]);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            trans: { instant: (key: string) => key },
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

describe('co-op find-item ownership and transfer', () => {
    const findMission: Mission = {
        ...mission,
        id: 'daily-find-berry',
        type: 'find-item',
        target: 'oran_berry',
    };

    beforeEach(() => TestBed.configureTestingModule({}));

    function findSetup(owned: boolean, selfId: string) {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        const doc = owned
            ? {
                  id: findMission.id,
                  status: 'accepted',
                  progress: {},
                  acceptedAt: '2026-09-25T00:00:00.000Z',
              }
            : null;
        const updateMissionProgress = vi.fn().mockResolvedValue(undefined);
        const adoptMissionItem = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            trans: { instant: (key: string) => key },
            activeMissions: [{ mission: findMission, doc, ownerPeerIds: ['owner'] }],
            foundMissionItems: new Set<string>(),
            sharedMissionsDone: new Set<string>(),
            dungeonTurnStore: store,
            session: { selfId },
            floorSync: { adoptMissionItem },
            saveService: { updateMissionProgress },
        }) as DungeonScene;
        return { scene, store, doc, updateMissionProgress, adoptMissionItem };
    }

    it('removes a helper’s optimistic bag copy and transfers the one item to its owner', () => {
        const helper = findSetup(false, 'helper');
        helper.store.addToInventory('oran_berry', 1);
        call(
            helper.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'owner',
            'oran_berry',
            1,
        );
        expect(helper.store.looseCount('oran_berry')).toBe(0);
        expect(helper.updateMissionProgress).not.toHaveBeenCalled();

        const owner = findSetup(true, 'owner');
        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'owner',
            'oran_berry',
            1,
        );
        expect(owner.store.looseCount('oran_berry')).toBe(1);
        expect(owner.updateMissionProgress).toHaveBeenCalledWith(findMission.id, { found: true });
    });

    it('credits only the exact objective when compatible jobs want the same item', () => {
        const h = findSetup(true, 'owner');
        const otherDoc = {
            id: 'daily-find-berry-2',
            status: 'accepted',
            progress: {},
            acceptedAt: '2026-09-25T00:01:00.000Z',
        };
        Object.assign(h.scene, {
            activeMissions: [
                { mission: findMission, doc: h.doc, ownerPeerIds: ['owner'] },
                {
                    mission: { ...findMission, id: otherDoc.id },
                    doc: otherDoc,
                    ownerPeerIds: ['owner'],
                },
            ],
        });
        h.store.addToInventory('oran_berry', 1);

        call(
            h.scene,
            'settleMissionItemClaim',
            findMission.id,
            'owner',
            'owner',
            'oran_berry',
            1,
        );

        expect(h.updateMissionProgress).toHaveBeenCalledWith(findMission.id, { found: true });
        expect(otherDoc.progress).toEqual({});
        expect(h.store.looseCount('oran_berry')).toBe(1);
    });

    it('keeps the helper copy, then transfers it once when the owner rejoins', () => {
        const helper = findSetup(false, 'helper');
        helper.store.addToInventory('oran_berry', 1);
        call(
            helper.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'helper',
            'oran_berry',
            1,
            true,
        );
        expect(helper.store.looseCount('oran_berry')).toBe(1);
        expect(helper.adoptMissionItem).not.toHaveBeenCalled();
        call(
            helper.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'new-owner',
            'oran_berry',
            1,
            false,
        );
        expect(helper.store.looseCount('oran_berry')).toBe(0);

        const owner = findSetup(true, 'new-owner');
        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'helper',
            'oran_berry',
            1,
            true,
        );
        expect(owner.adoptMissionItem).toHaveBeenCalledExactlyOnceWith(findMission.id);
        expect(owner.store.looseCount('oran_berry')).toBe(0);
        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'new-owner',
            'oran_berry',
            1,
            false,
        );
        expect(owner.store.looseCount('oran_berry')).toBe(1);
        // Snapshot replay must neither mint a second copy nor write progress twice.
        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'new-owner',
            'oran_berry',
            1,
            false,
        );
        expect(owner.store.looseCount('oran_berry')).toBe(1);
        expect(owner.updateMissionProgress).toHaveBeenCalledOnce();
    });

    it('replays a copy when the selected recipient missed the claim before disconnecting', () => {
        const owner = findSetup(true, 'new-owner');
        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'old-owner',
            'oran_berry',
            1,
            false,
            true,
        );
        expect(owner.adoptMissionItem).toHaveBeenCalledExactlyOnceWith(findMission.id);
        expect(owner.store.looseCount('oran_berry')).toBe(0);

        call(
            owner.scene,
            'settleMissionItemClaim',
            findMission.id,
            'helper',
            'new-owner',
            'oran_berry',
            1,
            false,
            false,
        );
        expect(owner.store.looseCount('oran_berry')).toBe(1);
        expect(owner.updateMissionProgress).toHaveBeenCalledOnce();
    });
});
