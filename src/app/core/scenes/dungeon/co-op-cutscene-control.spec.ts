import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';

function invoke(scene: DungeonScene, method: string): void {
    (DungeonScene.prototype as unknown as Record<string, (this: DungeonScene) => void>)[method]
        .call(scene);
}

function harness(initiallyLocked = false) {
    let blocking = true;
    const setCutsceneActive = vi.fn();
    const refreshLeaderSwitchLock = vi.fn();
    const player = { turnLocked: initiallyLocked };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        _cutsceneActive: false,
        remoteCutscenePreviousTurnLock: null,
        sharedCutscenes: { blocking: () => blocking },
        player,
        dungeonTurnStore: { setCutsceneActive },
        refreshLeaderSwitchLock,
    }) as DungeonScene;
    return {
        scene,
        player,
        setCutsceneActive,
        refreshLeaderSwitchLock,
        setBlocking(value: boolean): void {
            blocking = value;
        },
    };
}

describe('co-op cutscene control pre-lock', () => {
    it('locks on host state before the local script starts and restores on cancellation', () => {
        const h = harness(false);
        invoke(h.scene, 'syncSharedCutsceneControlLock');
        expect(h.player.turnLocked).toBe(true);
        expect(h.setCutsceneActive).toHaveBeenLastCalledWith(true);

        h.setBlocking(false);
        invoke(h.scene, 'syncSharedCutsceneControlLock');
        expect(h.player.turnLocked).toBe(false);
        expect(h.setCutsceneActive).toHaveBeenLastCalledWith(false);
        expect(h.refreshLeaderSwitchLock).toHaveBeenCalledTimes(2);
    });

    it('restores an existing engine lock rather than opening controls', () => {
        const h = harness(true);
        invoke(h.scene, 'syncSharedCutsceneControlLock');
        h.setBlocking(false);
        invoke(h.scene, 'syncSharedCutsceneControlLock');
        expect(h.player.turnLocked).toBe(true);
    });
});
