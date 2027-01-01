/**
 * Where a bottom-docked panel may sit while the touch deck is showing: the
 * story box (hub UI audit 2026-11-06, an iPhone held upright). The box was
 * pinned to the bottom of the screen, on top of the stick and the face
 * buttons, A included, which is the button that reads a line on. In
 * landscape it ran across the translucent deck's corners and over START.
 *
 * `app-touch-controls` measures its controls (their real client rects, never
 * the numbers its stylesheet is authored in) and `storyBandInsets` turns
 * them into four insets from the viewport's edges, published on `:root` as
 * `STORY_INSET_VARS`. styles.scss pads the story box's overlay wrapper by
 * them, and the box caps its width and height to what is left.
 *
 * - **Portrait**: the deck is an opaque panel under the canvas, its
 *   shoulder row (L, !, START, R) on top and the stick and face diamond
 *   resting at the bottom, where thumbs are. The box goes in the band
 *   between them, under the HUD dock (the chat bar) when there is room for
 *   it there, otherwise under the shoulder row alone, covering the chat.
 *   When the deck has no band at all (the portrait fill, and a floor on a
 *   tall phone, shrink it to its controls) the box goes over the canvas,
 *   above the shoulder row and the chat's icon over it.
 * - **Landscape**: the controls float in the corners and along the bottom
 *   edge. The box keeps to the middle column, clear of the stick and L on
 *   the left and the diamond and R on the right (the same inset each side,
 *   so it stays centred), and sits above START and !.
 *
 * The dungeon HUD's bottom bar keeps clear of the same landscape controls
 * by `barBand` (doc 69 §7): the middle column between the stick and the
 * diamond, above START and !, each side measured on its own, since the
 * stick is narrower than the diamond and the bar needs every px of it.
 *
 * "The stick on the left" above is the usual deck. Settings, Swap sides puts
 * the stick under R and the diamond under L, and the bands follow the rects
 * (`deckSides`), never the names.
 *
 * Every number is a CSS px in client coordinates, the page's own (screen
 * space: the overlay wrapper is not zoomed).
 */

/** A client rect, `DOMRect`'s edges. */
export interface DeckRect {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** The deck's controls as laid out, one rect each; null when not drawn. */
export interface TouchDeckControls {
    readonly orientation: 'portrait' | 'landscape';
    readonly viewport: { readonly width: number; readonly height: number };
    readonly shoulderL: DeckRect | null;
    readonly report: DeckRect | null;
    readonly start: DeckRect | null;
    readonly shoulderR: DeckRect | null;
    /** The stick's base where it RESTS, not where a finger has planted it. */
    readonly stick: DeckRect | null;
    /** The face-button diamond (Y, X, B, A). */
    readonly faces: DeckRect | null;
}

/** Distances from each viewport edge the panel must keep inside, px. */
export interface StoryInsets {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}

/** The custom properties `StoryInsets` is published as, on `:root`. */
export const STORY_INSET_VARS = {
    top: '--pmd-story-inset-top',
    right: '--pmd-story-inset-right',
    bottom: '--pmd-story-inset-bottom',
    left: '--pmd-story-inset-left',
} as const satisfies Record<keyof StoryInsets, string>;

export const TOUCH_DECK_BAND = {
    /** Between the box and whatever it sits under or beside. */
    gap: 8,
    /**
     * The shortest band, inset to inset, a box is put in: the compact box
     * showing one line (~66px on a phone), plus what the pane adds around it
     * inside the band, the 12px margin under it and the dialog container's
     * 6px ring clearance above and below (24 design px, ~31 on a phone at
     * its 1.3 magnification). A longer line grows the box to the band and
     * scrolls past it, as the compact box does at its height cap; a band
     * shorter than one line is not used, and the next placement is tried.
     */
    minBandHeight: 100,
} as const;

function present(rects: readonly (DeckRect | null | undefined)[]): DeckRect[] {
    return rects.filter((r): r is DeckRect => !!r && r.right > r.left && r.bottom > r.top);
}

/** START and ! on a screen on its side, where they stand at its foot: a layout on trial has them along the top. */
function atFoot(deck: TouchDeckControls): DeckRect[] {
    return present([deck.report, deck.start]).filter(r => r.top > deck.viewport.height / 2);
}

/**
 * What stands at each edge of a deck on its side: L or R, and the cluster
 * under it. The stick is on the left and the face buttons on the right, or
 * the other way round (Settings, Swap sides), so each is asked where it is.
 */
export function deckSides(deck: TouchDeckControls): { readonly left: DeckRect[]; readonly right: DeckRect[] } {
    const clusters = present([deck.stick, deck.faces]);
    const onLeft = (r: DeckRect): boolean => r.left + r.right < deck.viewport.width;
    return {
        left: [...present([deck.shoulderL]), ...clusters.filter(onLeft)],
        right: [...present([deck.shoulderR]), ...clusters.filter(r => !onLeft(r))],
    };
}

/**
 * The insets for `deck`, or null when it draws nothing to keep clear of.
 * `above`: other panels the box should sit under when there is room (the
 * HUD dock, which in portrait hangs under the shoulder row).
 */
export function storyBandInsets(deck: TouchDeckControls, above: readonly (DeckRect | null)[] = []): StoryInsets | null {
    const { width, height } = deck.viewport;
    const { gap, minBandHeight } = TOUCH_DECK_BAND;
    if (deck.orientation === 'landscape') {
        const { left, right } = deckSides(deck);
        const bottom = atFoot(deck);
        if (left.length + right.length + bottom.length === 0) return null;
        const side = Math.max(
            0,
            ...left.map(r => r.right + gap),
            ...right.map(r => width - r.left + gap),
        );
        const floor = Math.min(height, ...bottom.map(r => r.top));
        // Under the HUD dock along the top, when it reaches into the column.
        const ceiling = Math.max(
            0,
            ...present(above)
                .filter(r => r.bottom < floor && r.right > side && r.left < width - side)
                .map(r => r.bottom + gap),
        );
        return { top: ceiling, right: side, bottom: height - floor, left: side };
    }
    const row = present([deck.shoulderL, deck.report, deck.start, deck.shoulderR]);
    const thumbs = present([deck.stick, deck.faces]);
    if (row.length + thumbs.length === 0) return null;
    const rowTop = Math.min(height, ...row.map(r => r.top));
    const rowBottom = Math.max(0, ...row.map(r => r.bottom));
    const floor = Math.min(height, ...thumbs.map(r => r.top));
    const underRow = rowBottom + gap;
    const underDock = Math.max(underRow, ...present(above).filter(r => r.top >= rowTop && r.bottom < floor).map(r => r.bottom + gap));
    for (const top of [underDock, underRow]) {
        if (floor - top >= minBandHeight) return { top, right: 0, bottom: height - floor, left: 0 };
    }
    // No band in the deck: over the canvas, above the shoulder row. Above the
    // chat's icon too, where that stands between the two (a tall phone held
    // upright, upright-layout.ts): half of it was under the box. The floor's
    // log there is a band of its own, and the box may stand on it.
    const icons = present(above).filter(r => r.bottom <= rowTop + 1 && r.bottom - r.top < minBandHeight);
    return { top: 0, right: 0, bottom: height - Math.min(rowTop, floor, ...icons.map(r => r.top)), left: 0 };
}

/** Which of the deck's controls step aside for what is drawn over them. */
export interface CoveredControls {
    /** L and R, which stand level and go together. */
    readonly shoulders: boolean;
    readonly stick: boolean;
    readonly faces: boolean;
    /** START and the ! beside it. */
    readonly foot: boolean;
}

/** The dark halo drawn outside a landscape control's own box, px (touch-controls.component.ts). */
const CONTROL_HALO = 2;

/**
 * The controls that `covers` (`TouchDeckYieldService.cover`) reach, halo
 * included. The deck is painted over the HUD, so a control left there would
 * sit on the panel's own buttons and take their taps. Upright the deck has a
 * band of its own, and the open log is the one thing drawn over it: it stops
 * short of the stick and the face buttons, and L, !, START and R go together,
 * level as they stand. The log's own button stays, over the panel it closes.
 */
export function coveredControls(deck: TouchDeckControls | null, covers: readonly DeckRect[]): CoveredControls {
    const reached = (...rects: (DeckRect | null)[]): boolean =>
        present(rects).some(r =>
            covers.some(
                c =>
                    c.left < r.right + CONTROL_HALO &&
                    c.right > r.left - CONTROL_HALO &&
                    c.top < r.bottom + CONTROL_HALO &&
                    c.bottom > r.top - CONTROL_HALO,
            ),
        );
    if (deck?.orientation === 'portrait') {
        const row = reached(deck.shoulderL, deck.report, deck.start, deck.shoulderR);
        return { shoulders: row, stick: false, faces: false, foot: row };
    }
    return {
        shoulders: reached(deck?.shoulderL ?? null, deck?.shoulderR ?? null),
        stick: reached(deck?.stick ?? null),
        faces: reached(deck?.faces ?? null),
        foot: reached(deck?.report ?? null, deck?.start ?? null),
    };
}

/** The custom property `dockRoom` is published as, on `:root`. */
export const DOCK_ROOM_VAR = '--pmd-touch-dock-room';

/**
 * How tall the HUD dock may grow from its top edge before it reaches one of
 * the deck's controls, px; null with no dock, or no control below its top
 * edge within its width.
 *
 * On a touch screen the dock hangs from the top in both orientations (under
 * the shoulder row upright, the screen's top edge sideways), and its resting
 * chat log is the one thing in it that grows downward (owner 2026-11-10: the
 * log taller). Upright the first control under it is the stick or the face
 * diamond; sideways it is R, which stands over the diamond in the dock's
 * corner. The chat panel caps itself at this (chat-widget.component.ts,
 * `--pmd-touch-dock-room`), keeping `TOUCH_DECK_BAND.gap` clear.
 */
export function dockRoom(deck: TouchDeckControls, dock: DeckRect | null): number | null {
    if (!dock || dock.right <= dock.left || dock.bottom <= dock.top) return null;
    const below = present([deck.shoulderL, deck.report, deck.start, deck.shoulderR, deck.stick, deck.faces]).filter(
        r => r.top >= dock.top && r.right > dock.left && r.left < dock.right,
    );
    if (below.length === 0) return null;
    return Math.max(0, Math.min(...below.map(r => r.top)) - TOUCH_DECK_BAND.gap - dock.top);
}

/**
 * The same room under the dock's START lane, on `:root`: `dockRoom` with the
 * lane's rect (`HudDockService.startBounds`). On a touch screen on its side
 * the floor's log docks there, along the top-left (owner 2026-12-09), and the
 * first control under it is L or the stick, not the end row's R.
 */
export const START_ROOM_VAR = '--pmd-touch-start-room';

/**
 * Write `room` onto `root` as `name` (`DOCK_ROOM_VAR` by default, or
 * `START_ROOM_VAR` or `THUMB_ROOM_VAR`; null clears it), only when it changed.
 */
export function publishDockRoom(root: HTMLElement, room: number | null, name: string = DOCK_ROOM_VAR): void {
    const value = room === null ? '' : `${Math.floor(room)}px`;
    if (root.style.getPropertyValue(name) === value) return;
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
}

/** The custom property `thumbRoom` is published as, on `:root`. */
export const THUMB_ROOM_VAR = '--pmd-touch-thumb-room';

/**
 * How far up from the screen's foot a panel drawn over an upright deck must
 * stop to leave the stick and the face buttons free, px; null sideways, or
 * with neither drawn. The open log stands on it (chat-log-sheet.component.ts).
 */
export function thumbRoom(deck: TouchDeckControls): number | null {
    if (deck.orientation !== 'portrait') return null;
    const thumbs = present([deck.stick, deck.faces]);
    if (thumbs.length === 0) return null;
    return Math.max(0, deck.viewport.height - Math.min(...thumbs.map(r => r.top)) + TOUCH_DECK_BAND.gap);
}

/** The custom property `endBand` is published as, on `:root`. */
export const END_BAND_VAR = '--pmd-touch-end-band';

/**
 * How far in from the screen's right edge the landscape deck's END column
 * (R over the face diamond, or over the stick with the sides swapped) reaches, plus `TOUCH_DECK_BAND.gap`, px; null
 * upright or with neither drawn. The HUD dock stands left of it on a phone
 * on its side off a floor (hud-dock.component.ts): on an 844x300 screen R
 * is at the top of the column, where the dock's corner was.
 */
export function endBand(deck: TouchDeckControls): number | null {
    if (deck.orientation !== 'landscape') return null;
    const column = deckSides(deck).right;
    if (column.length === 0) return null;
    return Math.max(0, deck.viewport.width - Math.min(...column.map(r => r.left)) + TOUCH_DECK_BAND.gap);
}

/** Write `band` onto `root` as `END_BAND_VAR` (null clears it), only when it changed. */
export function publishEndBand(root: HTMLElement, band: number | null): void {
    const value = band === null ? '' : `${Math.ceil(band)}px`;
    if (root.style.getPropertyValue(END_BAND_VAR) === value) return;
    if (value) root.style.setProperty(END_BAND_VAR, value);
    else root.style.removeProperty(END_BAND_VAR);
}

/** Write `insets` onto `root` (null clears them). Only what changed is written. */
export function publishStoryInsets(root: HTMLElement, insets: StoryInsets | null): void {
    for (const edge of Object.keys(STORY_INSET_VARS) as (keyof StoryInsets)[]) {
        const name = STORY_INSET_VARS[edge];
        const value = insets ? `${Math.ceil(insets[edge])}px` : '';
        if (root.style.getPropertyValue(name) === value) continue;
        if (value) root.style.setProperty(name, value);
        else root.style.removeProperty(name);
    }
}

/** The insets published on `root`, or null while none are (no deck on screen). */
export function readStoryInsets(root: HTMLElement): StoryInsets | null {
    const read = (edge: keyof StoryInsets) => parseFloat(root.style.getPropertyValue(STORY_INSET_VARS[edge]));
    const insets = { top: read('top'), right: read('right'), bottom: read('bottom'), left: read('left') };
    return Object.values(insets).every(Number.isFinite) ? insets : null;
}

/** Distances from three viewport edges the dungeon's bottom bar keeps inside, px. */
export interface BarBand {
    readonly left: number;
    readonly right: number;
    readonly bottom: number;
    /**
     * From the viewport's TOP: how far down a panel in the left or right
     * half may run before L and R, which stand level.
     */
    readonly shoulderRoom: number;
    /** From the viewport's top: how far down the edge lane left of L may run, to the cluster under L. */
    readonly edgeRoom: number;
    /** How wide that lane is, from the viewport's left edge to L. */
    readonly edgeLane: number;
}

/** The custom properties `BarBand` is published as, on `:root`. */
export const BAR_BAND_VARS = {
    left: '--pmd-touch-bar-left',
    right: '--pmd-touch-bar-right',
    bottom: '--pmd-touch-bar-bottom',
    shoulderRoom: '--pmd-touch-shoulder-room',
    edgeRoom: '--pmd-touch-edge-room',
    edgeLane: '--pmd-touch-edge-lane',
} as const satisfies Record<keyof BarBand, string>;

/**
 * Where the dungeon HUD's bottom bar may sit on a screen on its side (doc 69
 * §7, phone landscape): right of L and the stick's resting base, left of R
 * and the face diamond, and above START and !, each `TOUCH_DECK_BAND.gap`
 * clear. Unlike `storyBandInsets` the two sides are NOT evened out: the
 * stick is ~110px wide and the diamond ~150, and at 640x360 the quick-slot
 * row of four 44px cells and its two 44px arrows needs the 318px between
 * them, where the evened-out column leaves 276. The bar centers itself in
 * what is left (dungeon-hud-overlay.component.ts). Null upright, or with
 * none of those controls drawn.
 */
export function barBand(deck: TouchDeckControls): BarBand | null {
    if (deck.orientation !== 'landscape') return null;
    const { width, height } = deck.viewport;
    const { gap } = TOUCH_DECK_BAND;
    const { left, right } = deckSides(deck);
    const bottom = atFoot(deck);
    if (left.length + right.length + bottom.length === 0) return null;
    return {
        left: Math.max(0, ...left.map(r => r.right + gap)),
        right: Math.max(0, ...right.map(r => width - r.left + gap)),
        bottom: Math.max(0, ...bottom.map(r => height - r.top + gap)),
        shoulderRoom: Math.max(0, Math.min(height, ...present([deck.shoulderL, deck.shoulderR]).map(r => r.top)) - gap),
        edgeRoom: Math.max(0, Math.min(height, ...left.filter(r => r !== deck.shoulderL).map(r => r.top)) - gap),
        edgeLane: Math.max(0, Math.min(width, ...present([deck.shoulderL]).map(r => r.left))),
    };
}

/** Write `band` onto `root` as `BAR_BAND_VARS` (null clears them). Only what changed is written. */
export function publishBarBand(root: HTMLElement, band: BarBand | null): void {
    for (const edge of Object.keys(BAR_BAND_VARS) as (keyof BarBand)[]) {
        const name = BAR_BAND_VARS[edge];
        // An inset rounds up and a room down: either way clear of the deck.
        const round = edge === 'shoulderRoom' || edge === 'edgeRoom' || edge === 'edgeLane' ? Math.floor : Math.ceil;
        const value = band ? `${round(band[edge])}px` : '';
        if (root.style.getPropertyValue(name) === value) continue;
        if (value) root.style.setProperty(name, value);
        else root.style.removeProperty(name);
    }
}
