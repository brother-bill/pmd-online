import Phaser from 'phaser';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { setVirtualButton, setVirtualPadEnabled } from '../../../shared/lib/input/virtual-pad';
import { TitleScene } from './title.scene';

/**
 * The press that skips the intro film is often still down when the title
 * comes up. Its repeats, or a button still held on the first frame, are not
 * "Press START": the title waits for a press of its own.
 */
function title() {
    const keyboard = new Phaser.Events.EventEmitter();
    const fire = vi.fn();
    const scene = Object.assign(Object.create(TitleScene.prototype) as object, {
        input: { keyboard },
        confirm: { fire },
        promptText: () => '',
    }) as unknown as { listenForStart(): void; onUpdate(): void };
    scene.listenForStart();
    return { scene, fire, key: (name: string, repeat: boolean) => keyboard.emit('keydown', { key: name, repeat }) };
}

// The touch deck's pad: `activeGamepad` hands it out like any other.
beforeEach(() => setVirtualPadEnabled(true));
afterEach(() => setVirtualPadEnabled(false));

describe('TitleScene: a press held since the film', () => {
    it.each(['Enter', ' '])('the repeats of %j do not start, a new press does', name => {
        const { fire, key } = title();
        key(name, true);
        key(name, true);
        expect(fire).not.toHaveBeenCalled();
        key(name, false);
        expect(fire).toHaveBeenCalledOnce();
    });

    it.each([['A', LibGamepadButton.A], ['START', LibGamepadButton.START]])('a pad %s still down does not start until it is let go and pressed', (_name, button) => {
        const { scene, fire } = title();
        setVirtualButton(button, true);
        scene.onUpdate();
        scene.onUpdate();
        expect(fire).not.toHaveBeenCalled();
        setVirtualButton(button, false);
        scene.onUpdate();
        setVirtualButton(button, true);
        scene.onUpdate();
        expect(fire).toHaveBeenCalledOnce();
    });
});
