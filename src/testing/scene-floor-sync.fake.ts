import { vi } from 'vitest';

/**
 * The floor-sync calls a boss floor's party scene makes (`scene-sync.ts`),
 * for a stand-in scene that is not syncing a floor: nobody to wait for, so
 * the stand-in leads its own scene, as a solo player does. A spec that
 * stages a party passes the parts it needs over this (`currentHostId`,
 * `floorHostCandidates`, …).
 */
export function sceneFloorSync<T extends object>(over: T = {} as T) {
    return {
        isSyncing: () => false,
        isHosting: () => false,
        scene: () => null,
        hostAnnounceScenePhase: vi.fn(() => false),
        partySpeaksScene: () => true,
        currentHostId: (): string | null => null,
        sharedEnemyRoster: () => null,
        resync: vi.fn(async () => true),
        ...over,
    };
}
