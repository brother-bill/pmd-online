/**
 * The interact input, edge-triggered from the moment a map is arrived on.
 *
 * Why this exists (owner 2026-09-23, prod): leaving the Stadium put the
 * player straight back inside it. The press that LEFT the room was still
 * down when the Guild Grounds came up, the arrival point was inside the
 * door's walk-up radius, and the district read that press a second time:
 *
 * - a pad or the touch deck's Ⓧ is polled, and the poll started every visit
 *   believing the button was UP — so a button still held on the poll's first
 *   frame read as a fresh press;
 * - a key is event-driven, and Phaser emits `keydown-E` for every OS
 *   auto-repeat of a key it has no `Key` object for — so an E held past the
 *   repeat delay fired the door again.
 *
 * Both reproduced in `e2e/tests/stadium-exit.spec.ts` on the build before
 * this existed. The window is wider than it looks: the stations only start
 * listening once `onDistrictCreate` has awaited a sheet per keeper (~1.3s
 * after the walker appears on a desktop), so it is a press held over the
 * whole load, not one caught on a lucky frame.
 *
 * The rule is the same for both, and it belongs to every arrival rather than
 * to one door: nothing triggers a station until the input has been seen UP
 * on this map. A pad starts "held" and arms on its first released poll; a
 * key ignores repeats, because a repeat is by definition a key that went
 * down before now. A fresh press after that is exactly as it was.
 *
 * "Or the player has left the zone" adds nothing on top: a held input that
 * walks out of one radius and into another is still not a press.
 *
 * Phaser-free on purpose, so the spec can drive it frame by frame — and so
 * it is not the district's alone: the yes/no prompts hold their confirm
 * input to the same rule (`confirm-grace.ts`, owner 2026-09-23, a Reviver
 * Seed spent by an attack press still held when the question opened).
 */
export class InteractEdge {
    /** Last pad poll — true until one is seen released, see the header. */
    private padDown = true;

    /** A pad/touch poll; true only on the frame a real press lands. */
    pad(pressed: boolean): boolean {
        const edge = pressed && !this.padDown;
        this.padDown = pressed;
        return edge;
    }

    /** A keydown; false for an auto-repeat of a key held from before. */
    key(event: { repeat?: boolean } | undefined): boolean {
        return !event?.repeat;
    }
}
