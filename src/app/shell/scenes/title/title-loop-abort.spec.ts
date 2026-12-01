import { describe, expect, it, vi } from 'vitest';
import { TitleScene } from './title.scene';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Leaving the title screen stops the loop's download. Phaser's destroy only
 * takes `src` off the element, which does not end a fetch, so a player who
 * pressed Start in the loop's first seconds went on downloading the rest of
 * the 4.9 MB film behind the main menu (docs/launch-readiness.md).
 */
function titleWithLoop(element: HTMLVideoElement | null) {
    return Object.assign(Object.create(TitleScene.prototype), {
        input: { keyboard: { removeAllListeners: vi.fn() }, off: vi.fn() },
        loopElement: element,
    }) as TitleScene;
}

describe('TitleScene: leaving stops the loop download', () => {
    it('takes src off and reruns the load algorithm on shutdown', () => {
        const element = document.createElement('video');
        element.setAttribute('src', 'https://assets.example/video/title-screen.mp4');
        vi.spyOn(element, 'pause').mockImplementation(() => undefined);
        const load = vi.spyOn(element, 'load').mockImplementation(() => undefined);

        titleWithLoop(element).onShutdown();

        expect(element.hasAttribute('src')).toBe(false);
        expect(load).toHaveBeenCalledOnce();
    });

    it('shuts down cleanly when there was no loop (reduced motion, no poster, a refused codec)', () => {
        expect(() => titleWithLoop(null).onShutdown()).not.toThrow();
    });
});
