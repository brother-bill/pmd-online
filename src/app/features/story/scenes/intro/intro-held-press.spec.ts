import Phaser from 'phaser';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
import { setVirtualButton, setVirtualPadEnabled } from '../../../../shared/lib/input/virtual-pad';
import { IntroScene } from './intro.scene';

/**
 * The film starts on a press (the loading screen's "press anything"), and
 * that press is often still down when it does. Its repeats, or a button
 * still held on the first frame, do not skip the film it started.
 */
function film() {
    const keyboard = new Phaser.Events.EventEmitter();
    const leave = vi.fn(async () => undefined);
    const scene = Object.assign(Object.create(IntroScene.prototype) as object, {
        cameras: { main: { setBackgroundColor: vi.fn() } },
        video: { reveal: vi.fn(), onEnded: vi.fn(), onError: vi.fn(), onSkip: vi.fn() },
        input: { keyboard, on: vi.fn() },
        time: { delayedCall: vi.fn() },
        holdCanvasTouches: vi.fn(),
        leave,
    }) as unknown as { onCreate(): void; onUpdate(): void };
    scene.onCreate();
    return { scene, leave, key: (name: string, repeat: boolean) => keyboard.emit('keydown', { key: name, repeat }) };
}

// The touch deck's pad: `activeGamepad` hands it out like any other.
beforeEach(() => setVirtualPadEnabled(true));
afterEach(() => setVirtualPadEnabled(false));

describe('IntroScene: the press that started the film, still held', () => {
    it.each(['Enter', ' ', 'Escape'])('the repeats of %j do not skip, a new press does', name => {
        const { leave, key } = film();
        key(name, true);
        key(name, true);
        expect(leave).not.toHaveBeenCalled();
        key(name, false);
        expect(leave).toHaveBeenCalledExactlyOnceWith('skip');
    });

    it.each([['A', LibGamepadButton.A], ['START', LibGamepadButton.START]])('a pad %s still down does not skip until it is let go and pressed', (_name, button) => {
        const { scene, leave } = film();
        setVirtualButton(button, true);
        scene.onUpdate();
        scene.onUpdate();
        expect(leave).not.toHaveBeenCalled();
        setVirtualButton(button, false);
        scene.onUpdate();
        setVirtualButton(button, true);
        scene.onUpdate();
        expect(leave).toHaveBeenCalledExactlyOnceWith('skip');
    });
});
