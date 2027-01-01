import Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { ClubScene } from './club.scene';

/**
 * A walk-up in the Stadium answers a press, not a key held from before.
 * Phaser emits `keydown-E` and `keydown-ENTER` for every repeat (it filters
 * only keys it holds a `Key` for, and a new scene's SPACE lets one through),
 * so a key held on the way to the star started her song on arrival, and the
 * Enter that answered the barkeep asked him again.
 */
function club() {
    const keyboard = new Phaser.Events.EventEmitter();
    const act = vi.fn();
    const scene = Object.assign(Object.create(ClubScene.prototype) as object, {
        input: { keyboard },
        canInteract: () => true,
        nearestTarget: { act },
    }) as unknown as { installInteractKeys(): void };
    scene.installInteractKeys();
    return { press: (key: string, repeat: boolean) => keyboard.emit(`keydown-${key}`, { repeat }), act };
}

describe('ClubScene: a held interact key is one press', () => {
    it.each(['E', 'SPACE', 'ENTER'])('%s: its repeats use nothing, a new press does', key => {
        const { press, act } = club();
        for (let i = 0; i < 4; i++) press(key, true);
        expect(act).not.toHaveBeenCalled();
        press(key, false);
        expect(act).toHaveBeenCalledOnce();
    });
});
