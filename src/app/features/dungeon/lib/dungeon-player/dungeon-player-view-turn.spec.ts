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
