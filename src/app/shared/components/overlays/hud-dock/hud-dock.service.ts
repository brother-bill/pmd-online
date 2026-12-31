import { Injectable, computed, signal } from '@angular/core';
import type { Signal, TemplateRef } from '@angular/core';

/**
 * Where an item docks: `end` (the default, the bottom-right row, where every
 * item lived until doc 69), `start` (bottom-left: the dungeon's battle log,
 * doc 69 §3 [F]), `float`, or, while a full view has asked for it
 * (`HudDockView`), one of that view's own lanes: `view` over its scene and
 * `beside` next to it. `app-hud-dock` draws neither of the last two; an
 * `app-hud-dock-lane` inside the view does.
 *
 * `float` is out of every row and never measured (owner 2026-12-09: the
 * quick mute's speaker, docked in the row, moved the HUD each time it came
 * or went). It takes no room, so nothing that reads the dock's reaches
 * (the dungeon frame, the hub clock, the home editor, the story box under a
 * portrait phone's dock) moves for it. It stands over the game view instead:
 * on a desktop over the end row (and over the dungeon's bar,
 * `HUD_BAR_BLOCK_SIZE_VAR`), in touch landscape under the row, left of the
 * deck's right-hand column, and on a portrait phone in the canvas strip's
 * bottom-right corner, since the dock itself is under the strip there. Only
 * for something small that comes and goes.
 *
 * `picture` is out of every row and never measured too: a dungeon floor's log
 * on a phone, over the bar on an upright one and under HP on its side, the
 * width there is (owner 2026-12-27).
 */
export type HudDockSide = 'end' | 'start' | 'float' | 'picture' | 'view' | 'beside';

/**
 * A full view (`FullViewComponent`) that keeps the chat usable while it
 * covers the canvas and the dock with it: Whiscash Pond (owner 2026-12-26).
 * It opens one (`HudDockService.openView`) and mounts an `app-hud-dock-lane`
 * for each of its two sides, INSIDE its own surface, so what docks there is
 * in the view's focus trap, its modal dialog and its pad walk.
 */
export interface HudDockView {
    /**
     * No room for a resting panel over the scene (a phone, any touch
     * screen): the chat rests as its icon, and its composer goes `beside`
     * the scene, which gives up the room, so it covers no control of it.
     */
    readonly compact: Signal<boolean>;
    /** Give focus back to the view: the canvas the chat normally hands it to is underneath. */
    readonly focusBack: () => void;
    /**
     * May the emote wheel open over the view now? A view that leaves it out
     * never has the wheel over it, as no dialog does. The wheel closes, and
     * sends nothing, when this turns false while it is up.
     */
    readonly emotes?: Signal<boolean>;
    /**
     * Does the view answer this pad button itself, by the player's bindings?
     * Then it is not the emote wheel's hold there: one press, one thing.
     */
    readonly takesPadButton?: (button: number) => boolean;
}

/**
 * How far, in screen px, what the dock draws reaches into the canvas box from
 * its bottom edge and from its top edge. A part of the dock counts toward the
 * edge it is nearer: the desktop's two bottom corners toward `bottom`, the
 * touch landscape row toward `top`.
 */
export interface HudDockClearance {
    readonly bottom: number;
    readonly top: number;
}

/**
 * The id of the chat's live region, which says each arriving line once. It is
 * outside a full view, whose modal dialog can hide it from a screen reader,
 * so a view the chat docks in takes it in (`FullViewComponent.owns`).
 */
export const CHAT_SAID_ID = 'pmd-chat-said';

/** Nothing docked in the box. */
export const NO_DOCK_CLEARANCE: HudDockClearance = { bottom: 0, top: 0 };

/** One registered dock item: a template rendered by `app-hud-dock`. */
export interface HudDockEntry {
    /** Registration order, the tie-break between two equal `order`s. */
    readonly id: number;
    readonly template: TemplateRef<unknown>;
    /** Lower is nearer the corner; the lowest is the corner item. */
    readonly order: Signal<number>;
    /** The corner it docks to. */
    readonly side: Signal<HudDockSide>;
}

/**
 * The custom property `app-hud-dock` publishes on `#game-container`: how far,
 * in real CSS px, the dock reaches into the game view from the edge it is
 * anchored to (its inset from that edge plus its own height). 0 when the dock
 * is empty or sits outside the canvas box (a portrait phone docks it under
 * the canvas strip).
 *
 * Screen px, because the dock is screen space. A design-space panel (inside
 * `.overlay-wrapper`, which is scaled by `--ui-scale`) reserves it as
 * `calc(var(--hud-dock-block-size, 0px) / var(--ui-scale, 1))`.
 */
export const HUD_DOCK_BLOCK_SIZE_VAR = '--hud-dock-block-size';

/**
 * How far the END corner's row reaches in from the canvas box's RIGHT edge:
 * the distance from that edge to the row's leftmost item, in screen px. `0px`
 * with nothing docked there or the row outside the box. A touch landscape
 * screen docks the row top-right, and the hub clock sits LEFT of it by this
 * rather than under it by the block size (hub audit 2026-11-06: pushed down
 * under a grown chat panel, the clock ran into the deck's R).
 */
export const HUD_DOCK_INLINE_SIZE_VAR = '--hud-dock-inline-size';

/**
 * The same reach for the START (bottom-left) corner's items, and how far
 * they reach in from the left edge (doc 69 §3 [F]: the dungeon log): the
 * lane's measure, or an item's `min-width` floor where that is wider
 * (`hudDockFloorReach`). Screen px like the end corner's; `0px` with nothing
 * docked there. The dungeon HUD keeps its bottom bar right of the second and
 * its team column above the first.
 */
export const HUD_DOCK_START_BLOCK_SIZE_VAR = '--hud-dock-start-block-size';
export const HUD_DOCK_START_INLINE_SIZE_VAR = '--hud-dock-start-inline-size';

/**
 * The other way round: where the dungeon's bottom bar STARTS, in screen px
 * from the canvas box's left edge, published by the dungeon HUD on the same
 * box (owner 2026-11-04: the log "needs a little more space"). The floor's
 * log, docked in the start corner, grows right up to it — so it takes what
 * the bar actually leaves (two move cards leave more than four) and never
 * reaches under it. Unset while the bar is not on screen, and the log keeps
 * its floor measure then.
 *
 * No loop: the bar's own limit reads the start lane's FLOOR reach
 * (HUD_DOCK_START_INLINE_SIZE_VAR, the lane stays at its floor width), never
 * the grown log, so a log that widened cannot squeeze a bar that grows.
 */
export const HUD_BAR_INLINE_START_VAR = '--hud-bar-inline-start';

/**
 * How far the dungeon's bottom bar reaches up from the canvas box's bottom
 * edge, in screen px (its top's distance from that edge), published beside
 * `HUD_BAR_INLINE_START_VAR` and unset with it. The dock's `float` items
 * stand above it on a floor, where the end row is empty and the bar's right
 * end is the corner.
 */
export const HUD_BAR_BLOCK_SIZE_VAR = '--hud-bar-block-size';

/**
 * Where what rides the bar's top edge (Face) starts, screen px from the
 * canvas box's left edge: the end of the room for the log's line over a bar
 * the player made narrow. Unset while the bar is as wide as it wants.
 */
export const HUD_BAR_TOOLS_START_VAR = '--hud-bar-tools-start';

/** `HUD_BAR_BLOCK_SIZE_VAR`'s value: the bar's top from the box's bottom edge, whole px; null off the box. */
export function hudBarBlockSize(
    bar: Pick<DOMRectReadOnly, 'top' | 'bottom' | 'height'>,
    box: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
): number | null {
    if (bar.height <= 0 || bar.top >= box.bottom || bar.bottom <= box.top) return null;
    return Math.ceil(box.bottom - Math.max(bar.top, box.top));
}

/**
 * Where the dungeon's party column would END if nothing held it short: its
 * natural foot, in screen px from the canvas box's top edge, published by the
 * dungeon HUD on the same box (owner 2026-12-06: the log "should be taller
 * when the screen has room"). The floor's log, docked in the start corner
 * under that column, grows up to it and no further, so a taller log never
 * takes a teammate's HP. Unset off a floor (and the log takes its share of
 * the box then).
 *
 * No loop: it is the column's CONTENT height (`scrollHeight`), which the
 * column's own cap (it stops above the log's reach) cannot change.
 */
export const HUD_PARTY_BLOCK_END_VAR = '--hud-party-block-end';

/**
 * Where the dungeon's party column (its panel and the collapse tab) ENDS, in
 * screen px from the canvas box's left edge, and where HP / Belly and the
 * floor pill START, both published by the dungeon HUD on the same box while
 * a floor is up. A touch screen on its side docks the floor's log between
 * the two, along the top (owner 2026-12-09: top-right, by the minimap, read
 * as broken), so the dock's start lane begins right of the first and stops
 * short of the second. Unset off a floor.
 */
export const HUD_PARTY_INLINE_END_VAR = '--hud-party-inline-end';
export const HUD_PILL_INLINE_START_VAR = '--hud-pill-inline-start';

/**
 * How far in from the canvas's right edge the requests and the map reach, px,
 * on a phone on its side: the log's two lines under HP and Belly stop there.
 */
export const HUD_SIDE_LOG_END_VAR = '--hud-side-log-end';

/**
 * Where HP / Belly and the floor pill END, in screen px from the canvas box's
 * top edge (the same publisher). When the gap between the party column and
 * the pill is too narrow for the log (the party panel open on a 740x360
 * phone leaves under 100px), the lane drops under the pill's row instead of
 * running over it.
 */
export const HUD_PILL_BLOCK_END_VAR = '--hud-pill-block-end';

/**
 * The right edge of a HUD piece for `HUD_PARTY_INLINE_END_VAR`: its distance
 * from the box's left edge, rounded up to whole px (a px past it is on the
 * safe side); null when it is not drawn or not in the box.
 */
export function hudInlineEnd(
    piece: Pick<DOMRectReadOnly, 'left' | 'right' | 'width'>,
    box: Pick<DOMRectReadOnly, 'left' | 'right'>,
): number | null {
    if (piece.width <= 0 || piece.left >= box.right || piece.right <= box.left) return null;
    return Math.max(0, Math.ceil(piece.right - box.left));
}

/**
 * The bottom edge of a HUD piece for `HUD_PILL_BLOCK_END_VAR`: its distance
 * from the box's top edge, rounded up to whole px; null when it is not drawn
 * or not in the box.
 */
export function hudBlockEnd(
    piece: Pick<DOMRectReadOnly, 'top' | 'bottom' | 'height'>,
    box: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
): number | null {
    if (piece.height <= 0 || piece.top >= box.bottom || piece.bottom <= box.top) return null;
    return Math.max(0, Math.ceil(piece.bottom - box.top));
}

/**
 * The column's natural foot for `HUD_PARTY_BLOCK_END_VAR`. `rect` is the
 * party panel's rendered box (screen px, after the overlay's scale), and
 * `layout` its own layout-px sizes, which give the scale and how much
 * content it holds past a clipped foot. Null when it is not on screen.
 */
export function hudPartyBlockEnd(
    rect: Pick<DOMRectReadOnly, 'top' | 'height'>,
    layout: { offsetHeight: number; clientHeight: number; scrollHeight: number },
    box: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
): number | null {
    if (rect.height <= 0 || layout.offsetHeight <= 0 || rect.top >= box.bottom) return null;
    const scale = rect.height / layout.offsetHeight;
    const natural = layout.scrollHeight + (layout.offsetHeight - layout.clientHeight);
    return Math.ceil(rect.top - box.top + Math.max(natural, layout.offsetHeight) * scale);
}

/**
 * The bar's start for `HUD_BAR_INLINE_START_VAR`: its left edge's distance
 * from the box's left edge, floored to whole px (a px short of the bar is
 * on the safe side); null when it does not sit in the box at all.
 */
export function hudBarInlineStart(
    bar: Pick<DOMRectReadOnly, 'left' | 'right' | 'width'>,
    box: Pick<DOMRectReadOnly, 'left' | 'right'>,
): number | null {
    if (bar.width <= 0 || bar.left >= box.right || bar.right <= box.left) return null;
    return Math.max(0, Math.floor(bar.left - box.left));
}

/**
 * How far in from the screen's left edge the start lane reaches while it
 * hangs from the TOP left (a touch screen on its side with its touch buttons
 * up, owner 2026-12-23), px, safe area included; on `:root`, and unset
 * everywhere else. What else belongs in that corner stands right of it: the
 * gathering line, the scene replay banner, the 3D views' camera row and the
 * café's ticket. On `:root` because the banners are not in the canvas box.
 */
export const HUD_DOCK_TOP_START_VAR = '--hud-dock-top-start';

/**
 * The bottom-right HUD dock's registry (#3112).
 *
 * The chat pill, the house's Decorate/Residents buttons and the walk's
 * "3D view" button each used to place themselves in the same corner,
 * by three different rules in three different coordinate spaces, and they
 * overlapped. Now each declares its button where its logic lives, with
 * `<ng-template appHudDockItem [dockOrder]="n">`, and the ONE dock mounted
 * in `phaser-game.component.html` lays them out.
 *
 * Orders in use, so a new item picks a free slot rather than guessing:
 * 0 the chat (the start lane, or the row under an upright canvas), 1 the
 * emote wheel's button beside its icon (over a full view only), 10 the "3D view" button a room
 * (`Home3dWalkHostComponent`) or a camp (`Camp3dWalkHostComponent`) shows
 * while its 3D view is down after a failure; a room and its camp are never
 * up at once — 20 the house's Decorate (the walked 3D
 * camp has it in its row at the top left), 21 its Residents, 30 the square's Friends
 * (`HubMenuComponent`). Out of the row (`float`): 40 the quick mute's
 * speaker, while muted (`MuteShortcutComponent`).
 */
@Injectable({ providedIn: 'root' })
export class HudDockService {
    private nextId = 0;
    private readonly entries = signal<readonly HudDockEntry[]>([]);

    /** Corner first: ascending `order`, then registration order. */
    readonly items = computed(() =>
        [...this.entries()].sort((a, b) => a.order() - b.order() || a.id - b.id),
    );

    /** The bottom-right corner's items, corner first. */
    readonly endItems = computed(() => this.items().filter(item => item.side() === 'end'));

    /** The bottom-left corner's items, corner first. */
    readonly startItems = computed(() => this.items().filter(item => item.side() === 'start'));

    /** The items out of every row (`float`), lowest order nearest the corner. */
    readonly floatItems = computed(() => this.items().filter(item => item.side() === 'float'));

    /** The floor's log on the picture of a phone held upright (`picture`). */
    readonly pictureItems = computed(() => this.items().filter(item => item.side() === 'picture'));

    private readonly openedView = signal<HudDockView | null>(null);

    /** The full view that offers the chat a place over it, or null: everything docks round the canvas. */
    readonly view = this.openedView.asReadonly();

    /** Offer the chat a place in a full view, until the returned function is called. */
    openView(view: HudDockView): () => void {
        this.openedView.set(view);
        return () => this.openedView.update(open => (open === view ? null : open));
    }

    /** What `HUD_DOCK_BLOCK_SIZE_VAR` holds, for a reader in TypeScript. */
    readonly blockSize = signal(0);

    /**
     * The dock's client rect, null while it draws nothing. On a portrait
     * phone it hangs under the deck's shoulder row, and the story box is
     * placed under it (`touch-deck-band.ts`).
     */
    readonly bounds = signal<{ left: number; top: number; right: number; bottom: number } | null>(null);

    /**
     * The start lane's client rect, null while nothing is docked there. On a
     * touch screen on its side, its buttons up, it holds the chat along the
     * top-left, and the deck caps the chat at the room under it (`dockRoom` with this
     * rect, touch-deck-band.ts): the end row's own room stops at R, which is
     * on the other side of the screen.
     */
    readonly startBounds = signal<{ left: number; top: number; right: number; bottom: number } | null>(null);

    /**
     * How far the dock's items reach in from the canvas box's bottom and top
     * edges, either corner (`hudDockClearance`). What a panel that is not in
     * the dock stands clear of: the 3D views' one-time hint sits above it on
     * a desktop and under it in touch landscape. Both 0 while nothing docked
     * is in the box (a portrait phone docks under the canvas strip).
     */
    readonly clearance = signal<HudDockClearance>(NO_DOCK_CLEARANCE);

    /** Adds `template` to the dock; the returned function takes it out again. */
    register(
        template: TemplateRef<unknown>,
        order: Signal<number>,
        side: Signal<HudDockSide> = signal<HudDockSide>('end'),
    ): () => void {
        const entry: HudDockEntry = { id: this.nextId++, template, order, side };
        this.entries.update(list => [...list, entry]);
        return () => this.entries.update(list => list.filter(item => item !== entry));
    }
}
