/** A stick past this on any axis is a press (edge-detected). */
export const PAD_STICK_PRESS = 0.5;

/**
 * Press edges on a pad, read once a frame: a button that went down, or a
 * stick pushed past `PAD_STICK_PRESS` on any axis, since the last read.
 *
 * The first read, and `reset`, only take the baseline: whatever is already
 * held when the watching starts is never a press, and neither is a button
 * that stays held (a pad has no auto-repeat of its own, so a held button is
 * one press). The click walk stops on one (`DungeonPointerWalk`), and a
 * buffered action is canceled by one (`BufferedActionCancel`).
 */
export class PadPressEdge {
    private was: { buttons: boolean[]; stick: boolean } | null = null;

    /** Did a button go down, or the stick get pushed, since the last read? */
    pressed(pad: Gamepad | null): boolean {
        const now = padState(pad);
        const was = this.was;
        this.was = now;
        if (!was) return false;
        return (now.stick && !was.stick) || now.buttons.some((down, i) => down && !was.buttons[i]);
    }

    /** Take `pad` as it is now as the baseline: nothing held now is a press. */
    reset(pad: Gamepad | null): void {
        this.was = padState(pad);
    }
}

function padState(pad: Gamepad | null): { buttons: boolean[]; stick: boolean } {
    return {
        buttons: pad ? pad.buttons.map(b => b.pressed) : [],
        stick: pad ? pad.axes.some(axis => Math.abs(axis) > PAD_STICK_PRESS) : false,
    };
}
