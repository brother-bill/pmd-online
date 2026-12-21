/**
 * Playback intent for the animated `objects/` strips (design doc 30 §3.2, A6).
 *
 * 22 of the 114 sheets in `objects/manifest.json` are animated strips; the
 * rest are single squares (the 30 traps, the `Tile_*` set, stairs, most
 * furniture). The dump carries NO timing — `frame_ms` is null for the whole
 * category — so the rate is the game's call, and this is where it is made.
 *
 * What is deliberately NOT here: the frame count. That lives in the manifest
 * and is read at load time, so a re-cut sheet (a sway given two more frames)
 * plays correctly without a code change and cannot disagree with a number
 * typed next to it. `animated-objects.config.spec.ts` holds the frozen
 * manifest against this table in both directions: every key here is a real
 * animated sheet, and every animated sheet has an entry here.
 *
 * A sheet with ONE frame is not in this table and must not be — `Campfire`
 * reads like it should animate and does not (the dump gives it a single
 * 32×32 square), which is exactly the kind of assumption the spec catches.
 */

/** How one strip plays. `loop: false` runs the strip once and stops. */
export interface AnimatedObject {
    /** Frames per second. No sheet carries its own, so every one states it. */
    fps: number;
    /** Ambient props loop; one-shots (a diary opening) do not. */
    loop: boolean;
    /**
     * The strip plays when its piece is USED, never by itself: a placed
     * piece holds frame 0 (the shut diary), runs the strip forward when its
     * verb is taken (the book opens), holds the last frame while it is in
     * use, and runs it backward when the use ends (the book shuts). Both
     * views play it from the same rule (`usedStripFrame`, `animated-prop.ts`).
     */
    onUse?: true;
}

/**
 * Every animated strip in `objects/manifest.json`, keyed by manifest key.
 *
 * Rates are chosen per family, not globally: a flower sway at 12 fps looks
 * like it is being shaken, and `Updraft`'s 25 frames at 6 fps would take
 * four seconds to cycle.
 */
export const ANIMATED_OBJECTS: Record<string, AnimatedObject> = {
    // Town flowers — a slow sway. 1 and 2 are 10-frame strips, 3–5 are 4.
    'Flowers_Town_1.Flip': { fps: 6, loop: true },
    'Flowers_Town_2.Flip': { fps: 6, loop: true },
    'Flowers_Town_3.Flip': { fps: 4, loop: true },
    'Flowers_Town_4.Flip': { fps: 4, loop: true },
    'Flowers_Town_5.Flip': { fps: 4, loop: true },
    // Tropical flowers — the same sway, all 4-frame strips.
    'Flowers_Tropical_1.Flip': { fps: 4, loop: true },
    'Flowers_Tropical_2.Flip': { fps: 4, loop: true },
    'Flowers_Tropical_3.Flip': { fps: 4, loop: true },
    'Flowers_Tropical_4.Flip': { fps: 4, loop: true },
    'Flowers_Tropical_5.Flip': { fps: 4, loop: true },
    // The assembly signpost's lamp, and its winter twin (the square's post,
    // and the `winter_assembly` yard piece).
    'Assembly.Flip': { fps: 4, loop: true },
    'Assembly_Snow.Flip': { fps: 4, loop: true },
    // Water: the pond's shimmer ring.
    'Sea_Cradle.None': { fps: 6, loop: true },
    // Wind: 25 frames of a gust, fast enough to read as air moving.
    'Updraft.None': { fps: 15, loop: true },
    // The pulsing signal tile (the Trigger trap, the floor swatch and the
    // `tile_signal` piece draw it).
    'Tile_Signal.None': { fps: 8, loop: true },
    // The iron stove (doc 42 §6): only the fire behind the bars moves, the
    // body is pixel-identical in all four frames. The home `stove` row and
    // the café's stove station both play it.
    'Stove_Iron.4': { fps: 6, loop: true },
    // Warp columns. Not mounted yet — A5 owns dungeon entry/exit VFX — but
    // the rate belongs with the rest of the category, not in that ticket.
    'Portal.6': { fps: 8, loop: true },
    'Portal_Small.None': { fps: 8, loop: true },
    // Diaries open and close ONCE per interaction, so these never loop.
    // The two diary rows (`diary_green`, `diary_purple`, doc 30 A6) draw the
    // OPENING strip and play it when the diary is read, forward as the Team
    // Log opens and backward as it closes. The Closing strips are that strip
    // reversed (Purple pixel for pixel; Green's first two frames differ by a
    // few pixels), so neither view loads a second sheet for the close. They
    // stay rated here because the manifest lists them as animated.
    'Diary_Green_Opening.Flip': { fps: 8, loop: false, onUse: true },
    'Diary_Green_Closing.Flip': { fps: 8, loop: false },
    'Diary_Purple_Opening.Flip': { fps: 8, loop: false, onUse: true },
    'Diary_Purple_Closing.Flip': { fps: 8, loop: false },
};

/** The rate a strip plays at, or undefined when it is a still square. */
export function animatedObject(sheetKey: string): AnimatedObject | undefined {
    return ANIMATED_OBJECTS[sheetKey];
}

/**
 * Phaser `repeat` for a strip: -1 loops forever, 0 plays once.
 * It is part of the animation key, so a looping and a one-shot registration
 * of the same sheet at the same fps stay two different animations.
 */
export function animatedObjectRepeat(spec: AnimatedObject): number {
    return spec.loop ? -1 : 0;
}
