import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gridWalkSpeedPxPerSec } from '../grid-walk';
import { DungeonPlayer } from './dungeon-player';

/**
 * Sprint in a dungeon is PMD's run: the leader (and so every follower,
 * through `isRunning`) walks at `dungeonRunSpeedMultiplier` times the pace
 * while the player's Sprint binding is held. The binding itself is the
 * scene's `HeldInputService` wiring; this pins what the walker does with it.
 */
describe('DungeonPlayer sprint (PMD run)', () => {
    function makePlayer(sprintHeld?: (pad: Gamepad | null) => boolean) {
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            runHeld: false,
            sprintHeld,
        }) as unknown as DungeonPlayer;
        const readRunHeld = (pad: Gamepad | null, uiCaptured: boolean) =>
            (player as unknown as {
                readRunHeld(pad: Gamepad | null, uiCaptured: boolean): void;
            }).readRunHeld(pad, uiCaptured);
        return { player, readRunHeld };
    }

    it('runs while Sprint is held, and walks again when it is let go', () => {
        let held = false;
        const sprint = vi.fn(() => held);
        const { player, readRunHeld } = makePlayer(sprint);
        const pad = { buttons: [] } as unknown as Gamepad;

        readRunHeld(pad, false);
        expect(player.isRunHeld).toBe(false);
        // The pad the frame polled is the one the binding is checked on.
        expect(sprint).toHaveBeenCalledWith(pad);

        held = true;
        readRunHeld(null, false);
        expect(player.isRunHeld).toBe(true);
        expect(gridWalkSpeedPxPerSec(player.isRunHeld)).toBe(
            BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier,
        );

        held = false;
        readRunHeld(null, false);
        expect(gridWalkSpeedPxPerSec(player.isRunHeld)).toBe(BALANCE.dungeonWalkSpeedPxPerSec);
    });

    it('does not run underneath a menu, the move wheel or the chat field', () => {
        const { player, readRunHeld } = makePlayer(() => true);
        readRunHeld(null, true);
        expect(player.isRunHeld).toBe(false);
    });

    it('never runs when nothing wired a binding', () => {
        const { player, readRunHeld } = makePlayer();
        readRunHeld(null, false);
        expect(player.isRunHeld).toBe(false);
    });
});
