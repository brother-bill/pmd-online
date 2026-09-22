import { afterAll, describe, expect, it, vi } from 'vitest';

// Scene modules read Phaser's UMD camera constants at import time.
vi.hoisted(async () => {
    const { phaserModuleMock } = await import('../../../../testing/phaser.mock');
    vi.stubGlobal('Phaser', phaserModuleMock()['default']);
});
afterAll(() => vi.unstubAllGlobals());

import { DungeonScene } from './dungeon.scene';
import { AppEvents } from '../../../shared/events';
import { TrapType, trapObjectKey } from '../../../shared/config/trap-table';

/**
 * A sprung trap gets a sprite on its tile (doc 30 §1.2; the drawing half of
 * the retired `e2e/tests/trap-step.spec.ts`). The engine half — the leader's
 * committed step springs the trap and emits TRAP_TRIGGERED with the tile — is
 * `trap-effects.spec.ts`. This is what the scene does with that event, and
 * what `__pmdTestApi.trapSpriteAt` reads back.
 *
 * The scene is the prototype over a fake (as `shop-resume.spec` does): only
 * the object manager and the bus registration are real concerns here.
 */
function fakeScene() {
    const drawn = new Set<string>();
    const objectManager = {
        createObjectFromConfig: vi.fn((x: number, y: number, _key: string) => {
            drawn.add(`${x},${y}`);
        }),
        hasObjectAt: (x: number, y: number) => drawn.has(`${x},${y}`),
    };
    const handlers = new Map<string, (data: unknown) => void>();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        objectManager,
        // Only the bus registrations are under test; the keyboard is absent
        input: { keyboard: undefined },
        onBus: (event: string, handler: (data: unknown) => void) => handlers.set(event, handler),
    }) as unknown as DungeonScene;
    return { scene, objectManager, handlers };
}

describe('a sprung trap is drawn on its tile (doc 30 §1.2)', () => {
    it('TRAP_TRIGGERED puts the trap’s own sprite on that tile', () => {
        const { scene, objectManager, handlers } = fakeScene();
        (scene as unknown as { setupEventHandlers(): void }).setupEventHandlers();
        expect(scene.trapSpriteAt(2, 1)).toBe(false);

        handlers.get(AppEvents.TRAP_TRIGGERED)!({ x: 2, y: 1, trapType: TrapType.Mud });

        expect(objectManager.createObjectFromConfig).toHaveBeenCalledExactlyOnceWith(
            2,
            1,
            trapObjectKey(TrapType.Mud),
        );
        expect(scene.trapSpriteAt(2, 1)).toBe(true);
    });

    it('springing it again does not stack a second sprite on the tile', () => {
        const { scene, objectManager, handlers } = fakeScene();
        (scene as unknown as { setupEventHandlers(): void }).setupEventHandlers();
        const trigger = handlers.get(AppEvents.TRAP_TRIGGERED)!;

        trigger({ x: 2, y: 1, trapType: TrapType.Mud });
        trigger({ x: 2, y: 1, trapType: TrapType.Mud });

        expect(objectManager.createObjectFromConfig).toHaveBeenCalledOnce();
    });
});
