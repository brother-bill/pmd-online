import { afterEach, describe, expect, it } from 'vitest';
import { setVirtualPadEnabled, setVirtualStick } from '../../../../shared/lib/input/virtual-pad';
import { DungeonPlayer } from './dungeon-player';

/**
 * Giratina's turned arena (doc 70 §14 item 11, `inverted-arena.ts`): while
 * the view is turned, the direction pressed turns with it, so "up" walks up
 * the SCREEN. The arena turns the camera clockwise, so a press is turned
 * back counter-clockwise onto the board: at 90° the screen's up is the
 * board's west, at 180° it is the board's south. The keyboard and the pad
 * (the touch deck is the virtual pad) both go through it; a click walk aims
 * at the camera's world point, which already undoes the turn.
 */

interface Step { dx: number; dy: number }
interface Reads {
    readKeyboardDirection(): Step;
    readGamepadDirection(): Step;
    readRawDirection(): Step;
}

function makePlayer(held: 'up' | 'right' | 'down' | 'left' | null) {
    const keys = { up: {}, down: {}, left: {}, right: {} };
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        cursors: keys,
        wasd: undefined,
        // The field's initializer, which a stand-in built off the prototype skips.
        viewQuarterTurns: 0,
        keyTaps: { isDown: (key?: object) => !!held && key === keys[held] },
    }) as unknown as DungeonPlayer;
    return { player, reads: player as unknown as Reads };
}

describe('DungeonPlayer under a turned view', () => {
    afterEach(() => setVirtualPadEnabled(false));

    it('reads every key as pressed on an unturned view', () => {
        const { player, reads } = makePlayer('up');
        expect(player.viewTurns).toBe(0);
        expect(reads.readKeyboardDirection()).toEqual({ dx: 0, dy: -1 });
        player.setViewQuarterTurns(0);
        expect(reads.readKeyboardDirection()).toEqual({ dx: 0, dy: -1 });
    });

    it.each([
        // [turns, key held, the step on the board]
        [1, 'up', { dx: -1, dy: 0 }],
        [1, 'right', { dx: 0, dy: -1 }],
        [1, 'down', { dx: 1, dy: 0 }],
        [1, 'left', { dx: 0, dy: 1 }],
        [2, 'up', { dx: 0, dy: 1 }],
        [2, 'right', { dx: -1, dy: 0 }],
        [3, 'up', { dx: 1, dy: 0 }],
    ] as const)('at %s quarter turns, %s on the keyboard steps %o on the board', (turns, key, step) => {
        const { player, reads } = makePlayer(key);
        player.setViewQuarterTurns(turns);
        expect(reads.readKeyboardDirection()).toEqual(step);
        expect(reads.readRawDirection()).toEqual(step);
    });

    it('turns the pad and the touch deck the same way', () => {
        const { player, reads } = makePlayer(null);
        setVirtualPadEnabled(true);
        setVirtualStick(0, -1);
        expect(reads.readGamepadDirection()).toEqual({ dx: 0, dy: -1 });
        player.setViewQuarterTurns(1);
        expect(reads.readGamepadDirection()).toEqual({ dx: -1, dy: 0 });
        player.setViewQuarterTurns(2);
        expect(reads.readGamepadDirection()).toEqual({ dx: 0, dy: 1 });
        // The pad wins over the keyboard in the raw read, turned all the same.
        expect(reads.readRawDirection()).toEqual({ dx: 0, dy: 1 });
    });

    it('turns a diagonal as a diagonal', () => {
        const { player, reads } = makePlayer(null);
        setVirtualPadEnabled(true);
        setVirtualStick(1, -1);
        player.setViewQuarterTurns(1);
        expect(reads.readGamepadDirection()).toEqual({ dx: -1, dy: -1 });
    });

    it('wraps the count into a whole turn, and turns back to as pressed at 0', () => {
        const { player, reads } = makePlayer('up');
        player.setViewQuarterTurns(5);
        expect(player.viewTurns).toBe(1);
        player.setViewQuarterTurns(-1);
        expect(player.viewTurns).toBe(3);
        expect(reads.readKeyboardDirection()).toEqual({ dx: 1, dy: 0 });
        player.setViewQuarterTurns(0);
        expect(reads.readKeyboardDirection()).toEqual({ dx: 0, dy: -1 });
    });

    it('holds still when nothing is pressed, whatever the turn', () => {
        const { player, reads } = makePlayer(null);
        player.setViewQuarterTurns(2);
        expect(reads.readRawDirection()).toEqual({ dx: 0, dy: 0 });
    });
});

describe('DungeonPlayer\'s Face grid look', () => {
    function gridPlayer(rotationLocked: boolean) {
        const lines: number[][] = [];
        const styles: number[][] = [];
        const grid = {
            clear: () => { lines.length = 0; return grid; },
            lineStyle: (...style: number[]) => styles.push(style),
            lineBetween: (...line: number[]) => lines.push(line),
            beginPath: () => undefined, moveTo: () => undefined, lineTo: () => undefined, strokePath: () => undefined,
        };
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            gridLook: null, rotationLocked, rotationGrid: grid, TILE_SIZE: 24,
        }) as unknown as DungeonPlayer;
        return { player, lines, styles };
    }
    const LOOK = { color: 0xffffff, alpha: 0.35, tiles: { left: 4, top: 3, right: 5, bottom: 3 } };

    it('rules only the look\'s tiles, in its color, and goes back to the usual grid', () => {
        const { player, lines, styles } = gridPlayer(true);
        player.setRotationGridLook(LOOK);
        expect(styles).toEqual([[1, 0xffffff, 0.35]]);
        // Two tiles by one: three uprights and two across.
        expect(lines).toEqual([
            [96, 72, 96, 96], [120, 72, 120, 96], [144, 72, 144, 96],
            [96, 72, 144, 72], [96, 96, 144, 96],
        ]);
        player.setRotationGridLook(LOOK);
        expect(styles).toHaveLength(1);
        player.setRotationGridLook(null);
        expect(styles[1]).toEqual([1, 0xff0000, 0.2]);
        expect(lines).toEqual([]);
    });

    it('draws nothing while no Face hold is up', () => {
        const { player, styles } = gridPlayer(false);
        player.setRotationGridLook(LOOK);
        expect(styles).toEqual([]);
    });
});
