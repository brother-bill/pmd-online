/**
 * Where the story box puts its speaker's face (owner, 2026-10-05: "on mobile
 * portrait … when a text dialog takes up too much height, the player
 * portrait ends up disappearing").
 *
 * The box is pinned to the bottom of the screen and the face floats ABOVE
 * it, PMD-style. A tall box (a long line, a choice list, a narrow portrait
 * phone, a large UI-scale preference) lifts its own top edge to the top of
 * the screen and took the face with it, off the edge. So the face has three
 * places to be, tried in this order:
 *
 * - `above` — today's placement, unchanged, whenever the face fits between
 *   the box and the top of the overlay.
 * - `docked` — inside the box, in a column of its own beside the text (on
 *   the right, the side it floats on), the text wrapping in what is left.
 *   The face shrinks through `dockedSizes` before the text column gets
 *   narrower than `minTextWidth`.
 * - `stacked` — inside the box, ABOVE the text, at the smallest size: the
 *   box is too narrow even for the smallest column (a large UI-scale
 *   preference on a portrait phone), and a column of one-word lines is not
 *   text any more.
 *
 * A phone (`UI_PHONE_LAYOUT_QUERY`) skips the rule: its box is the compact
 * one, and the face is `compact` from the first line — docked on the LEFT
 * at `compactSize` (the advance hint owns the bottom-right corner), the
 * speaker's name moved over the text beside it so the face column is no
 * taller than the face. Floating 96px over a box that is
 * already a third of a 320px screen is what put half the canvas under the
 * dialog (owner playtest 2026-10-07).
 *
 * Every number is a design-space px — the units the dialog's own stylesheet
 * is authored in, before the pane's zoom (`--ui-magnification`).
 */
export const STORY_PORTRAIT = {
    /** The face above the box: the reserved 80px frame. */
    size: 80,
    /** How far above the box's border edge that frame's top sits (`top: -96px`). */
    aboveOffset: 96,
    /** Docked sizes, largest first. */
    dockedSizes: [80, 56, 44] as const,
    /** No face is ever drawn smaller than this. */
    minSize: 40,
    /** Gap between the text column and a docked face. */
    dockGap: 12,
    /**
     * The narrowest the text column may get before the face shrinks again:
     * about fifteen characters of the 16px game font, below which a line
     * wraps every couple of words. A 390px portrait phone at the default
     * scale has ~208 for text and face together, so its face docks at 56.
     */
    minTextWidth: 120,
    /** The phone layout's face: the smallest one, beside one line of text and its name. */
    compactSize: 40,
} as const;

export type StoryPortraitMode = 'above' | 'docked' | 'stacked' | 'compact';

/** What the box measured, in design px. */
export interface StoryPortraitRoom {
    /**
     * How far below the overlay's safe top the face's top edge sits when it
     * floats above the box — with the box at the height the WHOLE line
     * gives it, not the height it has eased to so far. Negative = clipped.
     */
    clearanceAbove: number;
    /** Width of the box's content column (text, plus a docked face). */
    contentWidth: number;
    /** Width of the speaker-name label under the face; 0 when there is none. */
    labelWidth: number;
}

export interface StoryPortraitPlacement {
    mode: StoryPortraitMode;
    /** Edge of the face's square frame, design px. */
    size: number;
}

/**
 * The placement rule.
 *
 * `current` is what the box is showing now. A face that has gone inside the
 * box STAYS inside for the rest of that speaker's run of lines — the caller
 * resets `current` to `above` when the speaker changes or the viewport
 * resizes — so lines of one speaker never move the face out and back in.
 * The choice inside (docked or stacked, and the size) depends on width
 * alone, which no line changes.
 */
export function placeStoryPortrait(
    room: StoryPortraitRoom,
    current: StoryPortraitMode = 'above',
): StoryPortraitPlacement {
    if (current === 'above' && room.clearanceAbove >= 0) {
        return { mode: 'above', size: STORY_PORTRAIT.size };
    }
    for (const size of STORY_PORTRAIT.dockedSizes) {
        // The label sits under the face, so the column is the wider of the two.
        const column = Math.max(size, room.labelWidth);
        if (room.contentWidth - column - STORY_PORTRAIT.dockGap >= STORY_PORTRAIT.minTextWidth) {
            return { mode: 'docked', size };
        }
    }
    const smallest = STORY_PORTRAIT.dockedSizes[STORY_PORTRAIT.dockedSizes.length - 1];
    return { mode: 'stacked', size: Math.max(smallest, STORY_PORTRAIT.minSize) };
}

/**
 * A chorus (`StoryLine.chorus`, doc 71 §7: the town saying the Lamp oath):
 * every speaker's face in one row INSIDE the box, over the line, the name
 * tag "Everyone" under the row. Never above the box: a row of a dozen faces
 * floating over it is the tall box this file exists to keep on screen.
 *
 * The row scales before it wraps. The faces take the largest size at which
 * the whole chorus fits ONE row of the box's width; when even the smallest
 * size does not, the row wraps onto more rows at that size (the festival's
 * fourteen on a desktop, a phone held upright, a big UI-size preference at
 * the minimum magnification), and the box's body scrolls what does not fit,
 * as it does for any long line. One row, because the box sits over the very
 * cast saying the line: two rows of the largest faces covered half of a
 * 1080p screen (probe, 2026-12-14). The compact box's (a phone's) smallest
 * face is below `STORY_PORTRAIT.minSize`: a face in a crowd is one of many,
 * and the name tag says who speaks, not the face.
 *
 * Design px, as everything in this file.
 */
export const STORY_CHORUS = {
    /** Face sizes, largest first, in the full box. */
    sizes: [56, 48, 40] as const,
    /** Face sizes, largest first, in the compact box. */
    compactSizes: [40, 32] as const,
    /** Rows the chorus may take before the faces shrink. */
    maxRows: 1,
    /** Space between two faces, across and down. */
    gap: 4,
} as const;

/**
 * How the chorus row is drawn: each face's size, and how many go on a row.
 * A chorus that wraps is spread evenly over its rows (fourteen as 7 and 7,
 * never 13 and a lone face under them), so `perRow` can be fewer than fit.
 */
export interface StoryChorusLayout {
    size: number;
    perRow: number;
}

/** Faces of `size` that fit across `width`. Never under one: a face too wide for the box still gets a row. */
function chorusPerRow(width: number, size: number): number {
    return Math.max(1, Math.floor((width + STORY_CHORUS.gap) / (size + STORY_CHORUS.gap)));
}

/**
 * The chorus row's sizing rule: the largest face at which `count` faces fit
 * one row, else the smallest, wrapping onto rows spread evenly.
 */
export function placeStoryChorus(count: number, contentWidth: number, compact: boolean): StoryChorusLayout {
    const sizes = compact ? STORY_CHORUS.compactSizes : STORY_CHORUS.sizes;
    const faces = Math.max(1, count);
    for (const size of sizes) {
        const fit = chorusPerRow(contentWidth, size);
        if (Math.ceil(faces / fit) <= STORY_CHORUS.maxRows) return { size, perRow: Math.min(fit, faces) };
    }
    const smallest = sizes[sizes.length - 1];
    const rows = Math.ceil(faces / chorusPerRow(contentWidth, smallest));
    return { size: smallest, perRow: Math.ceil(faces / rows) };
}

/** The row's width for `layout`: `perRow` faces and the gaps between them, design px. */
export function storyChorusRowWidth(layout: StoryChorusLayout): number {
    return layout.perRow * (layout.size + STORY_CHORUS.gap) - STORY_CHORUS.gap;
}
