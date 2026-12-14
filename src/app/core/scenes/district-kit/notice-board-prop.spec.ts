import { describe, expect, it, vi } from 'vitest';

import { ambientPropDepth } from '../hub-props/hub-ambient-props';
import {
    NOTICE_BOARD_FEET,
    NOTICE_BOARD_KEY,
    NOTICE_BOARD_PX,
    mountNoticeBoard,
    preloadNoticeBoard,
    type NoticeBoardScene,
} from './notice-board-prop';

/**
 * The notice board prop (W1): the square's bulletin board, shared so a
 * region map's board (doc 68 §5) stands the same way. These are the numbers
 * the square drew its board with before the move, unchanged.
 */

function fakeScene(loaded: boolean) {
    const image = {
        setOrigin: vi.fn(() => image),
        setDisplaySize: vi.fn(() => image),
        setDepth: vi.fn(() => image),
    };
    const add = { image: vi.fn(() => image) };
    const scene = { add, textures: { exists: (key: string) => loaded && key === NOTICE_BOARD_KEY } };
    return { scene: scene as unknown as NoticeBoardScene, add, image };
}

describe('the notice board prop', () => {
    it('loads the objects sheet under its own key', () => {
        const load = { image: vi.fn() };
        preloadNoticeBoard({ load: load as never, assetUrl: path => `https://cdn/${path}` });
        expect(load.image).toHaveBeenCalledExactlyOnceWith('Mission_Board.None', 'https://cdn/objects/Mission_Board.None.png');
    });

    it('stands feet-anchored on the point, at two tiles, sorted by its row', () => {
        const { scene, add, image } = fakeScene(true);
        expect(mountNoticeBoard(scene, { x: 320, y: 410 })).toBe(image);
        expect(add.image).toHaveBeenCalledExactlyOnceWith(320, 410, NOTICE_BOARD_KEY);
        expect(NOTICE_BOARD_FEET).toBe(54 / 72);
        expect(image.setOrigin).toHaveBeenCalledWith(0.5, NOTICE_BOARD_FEET);
        expect(NOTICE_BOARD_PX).toBe(40);
        expect(image.setDisplaySize).toHaveBeenCalledWith(40, 40);
        expect(image.setDepth).toHaveBeenCalledWith(ambientPropDepth(410));
        // North of a walker it draws under them, south of one over them.
        expect(ambientPropDepth(400)).toBeLessThan(ambientPropDepth(410));
    });

    it('stands nothing when the sheet never loaded', () => {
        const { scene, add } = fakeScene(false);
        expect(mountNoticeBoard(scene, { x: 1, y: 2 })).toBeNull();
        expect(add.image).not.toHaveBeenCalled();
    });
});
