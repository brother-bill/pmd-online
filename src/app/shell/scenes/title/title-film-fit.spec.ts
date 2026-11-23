import { describe, expect, it, vi } from 'vitest';
import { TitleScene } from './title.scene';
import { TITLE_SCREEN_POSTER_KEY } from '../../../shared/config/title-registry';
import { filmRect } from '../../../shared/lib/video/film-fit';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The title screen's poster and loop sit where the intro's `<video>` sits:
 * contained in the camera by `filmRect`, on black (owner 2026-11-23: the loop
 * was stretched to the camera while the intro kept its bars). The intro's
 * half is `title-video.service.spec.ts`; the browser holds the two boxes
 * equal in `ui-scale-probe.spec.ts`.
 */

interface Placed {
    x: number;
    y: number;
    displayWidth: number;
    displayHeight: number;
    width: number;
    height: number;
    active: boolean;
    setPosition(x: number, y: number): Placed;
    setDisplaySize(w: number, h: number): Placed;
    setSize(w: number, h: number): Placed;
}

function placed(): Placed {
    const o: Placed = {
        x: 0,
        y: 0,
        displayWidth: 0,
        displayHeight: 0,
        width: 0,
        height: 0,
        active: true,
        setPosition(x, y) {
            o.x = x;
            o.y = y;
            return o;
        },
        setDisplaySize(w, h) {
            o.displayWidth = w;
            o.displayHeight = h;
            return o;
        },
        setSize(w, h) {
            o.width = w;
            o.height = h;
            return o;
        },
    };
    return o;
}

function titleAt(width: number, height: number) {
    const camera = { width, height, centerX: width / 2, centerY: height / 2 };
    const poster = placed();
    const bars = placed();
    const title = Object.assign(Object.create(TitleScene.prototype), {
        cameras: { main: camera },
        textures: { exists: (key: string) => key === TITLE_SCREEN_POSTER_KEY },
        add: {
            image: vi.fn(() => poster),
            rectangle: vi.fn((_x: number, _y: number, w: number, h: number) => {
                bars.width = w;
                bars.height = h;
                return bars;
            }),
        },
    }) as TitleScene;
    // Reduced motion: the poster alone, which is all this needs.
    (title as unknown as { drawPicture(c: typeof camera, still: boolean): void }).drawPicture(camera, true);
    return { title, camera, poster, bars };
}

describe('TitleScene: the film contained, the intro\'s rule', () => {
    it.each([
        ['16:9', 1920],
        ['21:9', 2520],
        ['22:9 (the widest game)', 2640],
        ['a phone\'s 2.16:1', 2338],
    ])('at %s the poster is the intro\'s picture, never stretched', (_name, width) => {
        const { poster } = titleAt(width, 1080);
        const rect = filmRect(width, 1080);
        expect(poster.displayWidth).toBe(rect.width);
        expect(poster.displayHeight).toBe(rect.height);
        expect(poster.displayWidth / poster.displayHeight).toBeCloseTo(16 / 9, 9);
        // Drawn at its centre (origin 0.5).
        expect(poster.x).toBe(rect.x + rect.width / 2);
        expect(poster.y).toBe(rect.y + rect.height / 2);
    });

    it('lays black over the whole camera under it, for the bars', () => {
        const { bars } = titleAt(2520, 1080);
        expect([bars.width, bars.height]).toEqual([2520, 1080]);
    });

    it('re-places the poster and the black when the game widens', () => {
        const { title, camera, poster, bars } = titleAt(1920, 1080);
        Object.assign(camera, { width: 2520, centerX: 1260 });
        (title as unknown as { fitFilm(): void }).fitFilm();
        expect([poster.x, poster.displayWidth, poster.displayHeight]).toEqual([1260, 1920, 1080]);
        expect([bars.x, bars.width]).toEqual([1260, 2520]);
    });
});
