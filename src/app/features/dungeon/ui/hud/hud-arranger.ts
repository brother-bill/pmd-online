import { computed, signal, type Signal } from '@angular/core';
import { GAME_HEIGHT } from '../../../../core/components/phaser-game/game-aspect';
import { HUD_EM_DESIGN_PX, HUD_PIECES, type HudPieceId } from '../../../../core/services/ui-settings/hud-piece-prefs';
import type { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUD_OBSTACLES_MOVED } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { clamp } from '../../../../shared/lib/util/clamp';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { HUD_AWAY_ATTR, HUD_EDGE_ATTR, estimateStoryBoxCovers, liveUiMagnification } from '../../lib/cutscene/scene-covers';
import { HUD_LAYOUT_GAP, layoutHud, type HudLayout, type HudLayoutId, type HudLayoutInput, type HudLayoutPiece } from './hud-layout';

export interface HudArrangerSource {
    readonly host: HTMLElement;
    readonly settings: Pick<UiSettingsService, 'hudPiece'>;
    /** The screen takes the player's layout (`PhoneLayoutService.hudArrangeable`). */
    readonly allowed: Signal<boolean>;
    /** The arrange mode is up (`HudArrangeService`): what it stands on is measured with nothing chosen too. */
    readonly arranging: Signal<boolean>;
}

/** What the arrange mode works from, all of it design px from the HUD's corner. */
export interface HudArrangeView {
    readonly input: HudLayoutInput;
    /** Where the pieces are drawn. */
    readonly boxes: HudLayout['boxes'];
    /** False while the usual layout is up, whatever is chosen. */
    readonly arranged: boolean;
    /** The height all of the requests would take. */
    readonly requestsWant: number;
    /** How much higher the map's piece gets for each px it gets wider. */
    readonly mapRise: number;
    /** One CSS px. */
    readonly realPx: number;
}

/** What the HUD knows and its boxes do not say. */
export interface HudArrangerFacts {
    /** The height the party asks for at its first step (`fitParty`), design px; 0 while it is not known. */
    readonly partyWants: number;
    /** The party panel is folded to its faces, at a width of its own. */
    readonly partyFolded: boolean;
    /** The map is the small one, which the player's size is. */
    readonly smallMap: boolean;
    /** A scripted scene is up. */
    readonly scene: boolean;
}

/** The element whose box a piece is. */
const BOX: Readonly<Record<HudPieceId, string>> = {
    'move-bar': '.bottom-bar', vitals: 'app-dungeon-vitals', minimap: '.map-slot', party: '.side-wrap',
    requests: '.tracker', floor: 'app-dungeon-floor-pill', toolbar: '.toolbar',
};
/** The element that is stood in its place, where that is another one. */
const STOOD: Readonly<Partial<Record<HudPieceId, string>>> = { party: '.party-region', requests: '.requests-slot', 'move-bar': '.bar-slot' };

/** What scrolls in the pieces: a box made taller for a moment loses its scroll. */
const SCROLLS = '.side-panel, .team-scroll, .tracker .body';

/** A floor warning is this wide and high at most, and the level-up panel this high, design px. */
const BANNER = { width: 720, height: 64 } as const;
const LEVEL_UP_HEIGHT = 320;
/** From the party panel's top to its leader's row, and from its side to the level-up panel (`--dhud-leader-top`, `--dhud-side-edge`). */
const LEADER_ROW = 74;
const BESIDE = 12;

const width = (box: NoticeRect): number => box.right - box.left;
const height = (box: NoticeRect): number => box.bottom - box.top;
/** The room a piece keeps for its drop, design px. */
const foot = (el: Element): number => Number.parseFloat(getComputedStyle(el).paddingBottom) || 0;
const px = (value: number): string => `${Math.round(value * 100) / 100}px`;

interface Drawn {
    readonly boxes: HudLayout['boxes'];
    readonly usual: HudLayout['boxes'];
    /** The heights the pieces' content asks for. */
    readonly asks: Readonly<Partial<Record<HudLayoutId, number | undefined>>>;
    readonly middle: NoticeRect;
    readonly height: number;
}

/**
 * Stands the HUD's pieces where the player put them (doc 116 §8, step 2).
 * With nothing chosen, or on a screen that keeps the usual layout (§5), it
 * touches nothing and the frame's grid lays the HUD out.
 *
 * Otherwise, at every measure: `strip` takes its styles off, so the grid
 * shows where the pieces usually are; `layoutHud` answers from those boxes;
 * and `draw` stands each piece there, out of the grid, so that none slides
 * into the gap another left. It all happens before the browser paints.
 */
export class HudArranger {
    /** The player's layout is on the screen. */
    readonly arranged = signal(false);
    /** The party panel stands on the right half: its tab and the queued move's ring are on its left. */
    readonly partyRight = signal(false);

    /** Something is chosen, and this screen takes it. A bar's width alone is the bar's own (`BarSizer`). */
    readonly chosen = computed(
        () =>
            this.source.allowed() &&
            HUD_PIECES.some(id => {
                const prefs = this.source.settings.hudPiece(id);
                return !!prefs && (!!prefs.place || (id !== 'move-bar' && (prefs.widthEm ?? prefs.heightEm) !== undefined));
            }),
    );

    /** The pieces' own layout is measured: for a player's, or for the mode they make one in. */
    readonly active = computed(() => this.chosen() || (this.source.allowed() && this.source.arranging()));

    private readonly arrangeView = signal<HudArrangeView | null>(null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    /** Null while the arrange mode is down, or this screen takes no layout. */
    readonly view = this.arrangeView.asReadonly();

    private drawn: Drawn | null = null;
    private measured: HudArrangeView | null = null;
    private carried: { readonly id: HudPieceId; readonly dx: number; readonly dy: number } | null = null;
    private said = '';
    private requestsWant = 0;
    private undo: (() => void)[] = [];
    private marked: Element[] = [];
    private scrolled: (readonly [Element, number])[] = [];

    constructor(private readonly source: HudArrangerSource) {}

    /** The usual layout back on the screen, to be measured. */
    strip(): void {
        this.lift(null);
        this.scrolled = [];
        if (this.undo.length === 0) return;
        this.scrolled = Array.from(this.source.host.querySelectorAll(SCROLLS), el => [el, el.scrollTop] as const).filter(([, top]) => top > 0);
        for (const undo of this.undo) undo();
        this.undo = [];
    }

    /** After `strip`, and after whatever else measures the usual layout: true where the player's is up. */
    draw(facts: HudArrangerFacts): boolean {
        const frame = this.source.host.querySelector<HTMLElement>('.hud-frame');
        const marks = new Map<Element, { edge: string; away: boolean }>();
        this.measured = null;
        this.drawn = this.active() && frame && frame.offsetWidth > 0 ? this.stand(frame, facts, marks) : null;
        this.arrangeView.set(this.source.arranging() ? this.measured : null);
        this.lift(this.carried);
        for (const el of [...this.marked, ...marks.keys()]) {
            const mark = marks.get(el);
            if (mark) el.setAttribute(HUD_EDGE_ATTR, mark.edge);
            else el.removeAttribute(HUD_EDGE_ATTR);
            el.toggleAttribute(HUD_AWAY_ATTR, mark?.away ?? false);
        }
        this.marked = [...marks.keys()];
        for (const [el, top] of this.scrolled) el.scrollTop = top;
        this.arranged.set(this.drawn !== null);
        const party = this.drawn?.boxes.party;
        this.partyRight.set(!!party && party.left + party.right > 2 * center(this.drawn!.middle));
        this.say();
        return this.drawn !== null;
    }

    /** A piece follows the player's hand by this much, design px, until it is let go (null). Nothing is measured for it. */
    carry(id: HudPieceId, by: { readonly dx: number; readonly dy: number } | null): void {
        this.lift(null);
        this.carried = by && { id, ...by };
        this.lift(this.carried);
    }

    private lifted: HTMLElement | null = null;
    private lift(to: { readonly id: HudPieceId; readonly dx: number; readonly dy: number } | null): void {
        for (const name of ['transform', 'z-index']) this.lifted?.style.removeProperty(name);
        this.lifted = to && this.source.host.querySelector<HTMLElement>(STOOD[to.id] ?? BOX[to.id]);
        if (!to || !this.lifted) return;
        this.lifted.style.setProperty('transform', `translate(${px(to.dx)}, ${px(to.dy)})`);
        this.lifted.style.setProperty('z-index', '2');
    }

    /** More to watch for a change of size while the player's layout is up: its pieces, which their regions no longer hold, and the log. */
    watched(): Element[] {
        if (!this.active()) return [];
        const { host } = this.source;
        return [
            ...Object.values(BOX).flatMap(selector => Array.from(host.querySelectorAll(selector))),
            ...Array.from(host.querySelectorAll('.objectives')),
            ...Array.from(host.ownerDocument.querySelectorAll('.chat-panel')),
        ];
    }

    /** How far the bar stands from its usual place, design px: under 0 to its left. */
    barShift(): number {
        const [is, was] = [this.drawn?.boxes['move-bar'], this.drawn?.usual['move-bar']];
        return is && was ? is.left - was.left : 0;
    }

    /** The map's usual width, design px: what the frame's own columns are reckoned with. */
    usualMapWidth(): number {
        const map = this.drawn?.usual.minimap;
        return map ? width(map) : 0;
    }

    /** How far down the pieces over the leader's columns reach from the top, design px: what an arena is stood under. */
    topFoot(): number {
        const { boxes, middle, height: screen } = this.drawn!;
        const over = HUD_PIECES.filter(id => id !== 'move-bar' && id !== 'toolbar').flatMap(id => {
            const box = boxes[id];
            const counts = box && box.top + box.bottom < screen && (id === 'vitals' || (box.left < middle.right && middle.left < box.right));
            return counts ? [box.bottom] : [];
        });
        return Math.max(0, ...over);
    }

    /**
     * Where the lowest piece over the log would end at the height its content
     * asks for, design px: the log in its corner grows up to there. Not where
     * it is drawn: a log that grew into the room a squeezed piece gave up would
     * keep it.
     */
    footOverLog(): number {
        const { boxes, asks } = this.drawn!;
        const log = boxes.log;
        if (!log) return 0;
        const over = HUD_PIECES.filter(id => id !== 'move-bar' && id !== 'toolbar').flatMap(id => {
            const box = boxes[id];
            return box && box.top < log.top && box.left < log.right && log.left < box.right ? [Math.max(box.bottom, box.top + (asks[id] ?? 0))] : [];
        });
        return Math.max(0, ...over);
    }

    /** A panel that floats (the log, the chat's box) watches the pieces' sizes, and a piece that only moved has none to tell. */
    private say(): void {
        const now = this.drawn ? Object.values(this.drawn.boxes).flatMap(box => [box.left, box.top, box.right, box.bottom]).map(Math.round).join() : '';
        if (now === this.said) return;
        this.said = now;
        this.source.host.ownerDocument.defaultView?.dispatchEvent(new Event(HUD_OBSTACLES_MOVED));
    }

    private set(el: HTMLElement, styles: Readonly<Record<string, string>>): void {
        for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value);
        this.undo.push(() => {
            for (const name of Object.keys(styles)) el.style.removeProperty(name);
        });
    }

    private stand(frame: HTMLElement, facts: HudArrangerFacts, marks: Map<Element, { edge: string; away: boolean }>): Drawn | null {
        const { host } = this.source;
        const view = host.getBoundingClientRect();
        const scale = view.width / host.clientWidth || 1;
        const inBox = (r: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>): NoticeRect => ({
            left: (r.left - view.left) / scale, top: (r.top - view.top) / scale, right: (r.right - view.left) / scale, bottom: (r.bottom - view.top) / scale,
        });
        const boxOf = (el: Element): NoticeRect => inBox(el.getBoundingClientRect());
        const find = (selector: string) => frame.querySelector<HTMLElement>(selector);

        const box = { width: view.width / scale, height: view.height / scale };
        const inner = boxOf(frame);
        const notch = this.notch(view, scale);
        const edges = {
            left: Math.max(inner.left, notch.left + inner.left),
            top: Math.max(inner.top, notch.top + inner.top),
            right: box.width - inner.right + notch.right,
            bottom: box.height - inner.bottom + notch.bottom,
        };

        // Where everything usually is, before a size changes the grid.
        const at: Partial<Record<HudPieceId, { readonly el: HTMLElement; readonly usual: NoticeRect }>> = {};
        for (const id of HUD_PIECES) {
            const el = find(BOX[id]);
            const usual = el && boxOf(el);
            if (el && usual && width(usual) >= 1 && height(usual) >= 1) at[id] = { el, usual };
        }
        const bar = find(STOOD['move-bar']!);
        const banner = find('.banner-slot');
        // The party panel at the height it asks for, as far as its usual room goes: its cards get smaller to fit
        // (`party-fit.ts`), and the room small cards leave is still the panel's.
        const column = find('.party-region');
        if (at.party && column) {
            const { el, usual } = at.party;
            const room = boxOf(column).bottom - foot(column);
            at.party = { el, usual: { ...usual, bottom: Math.max(usual.bottom, Math.min(usual.top + facts.partyWants, room)) } };
        }
        const body = find('.side-body');
        const tab = body && at.party ? width(at.party.usual) - body.offsetWidth : 0;
        const [barSlot, bannerAt] = [bar && boxOf(bar), banner && boxOf(banner)];
        const canvas = find('.minimap-canvas');
        const map = canvas && at.minimap ? { canvas: boxOf(canvas), plate: boxOf(find('.minimap-plate') ?? canvas) } : null;

        const pieces: Partial<Record<HudLayoutId, HudLayoutPiece>> = {};
        for (const id of HUD_PIECES) {
            const piece = at[id];
            if (!piece) continue;
            pieces[id] = { usual: piece.usual, place: this.source.settings.hudPiece(id)?.place, ...this.sized(id, piece, facts, map) };
        }
        const log = Array.from(host.ownerDocument.querySelectorAll('.chat-panel'), boxOf).find(r => width(r) >= 1 && height(r) >= 1);
        if (log) pieces.log = { usual: log, fixed: true };

        // The leader stands in the middle of what the bar leaves (`hud-bar-framing.ts`).
        const barTop = (this.source.settings.hudPiece('toolbar')?.place ? at['move-bar']?.usual : barSlot)?.top ?? box.height;
        const reach = (1.5 * DungeonConfig.TILE.TILE_SIZE * BALANCE.dungeonZoom.base * box.height) / GAME_HEIGHT;
        const [x, y] = [box.width / 2, Math.max(box.height * 0.6, barTop) / 2];
        const middle = { left: x - reach, right: x + reach, top: y - reach, bottom: y + reach };

        const input: HudLayoutInput = { box, edges, middle, pieces, story: facts.scene ? this.story(inBox) : undefined };
        const layout = layoutHud(input);
        this.measured = {
            input, boxes: layout.boxes, arranged: layout.arranged, requestsWant: this.requestsWant,
            mapRise: map ? height(map.canvas) / width(map.canvas) : 0, realPx: 1 / scale,
        };
        if (!layout.arranged) {
            // What was sized to be measured goes back too.
            for (const undo of this.undo) undo();
            this.undo = [];
            return null;
        }

        const { boxes } = layout;
        const usual: Partial<Record<HudLayoutId, NoticeRect>> = {};
        for (const id of HUD_PIECES) if (at[id]) usual[id] = at[id].usual;
        const out = (spot: { left: number; top: number }) => ({
            position: 'absolute', 'grid-area': 'auto', 'margin-top': '0', translate: 'none', left: px(spot.left - inner.left), top: px(spot.top - inner.top),
        });
        for (const id of HUD_PIECES) {
            const piece = at[id];
            const to = boxes[id];
            if (!piece || !to) continue;
            const el = STOOD[id] ? find(STOOD[id])! : piece.el;
            // A piece in its usual place stays up through a scene, as it always has.
            const stayed = Math.abs(to.left - piece.usual.left) <= 1 && Math.abs(to.top - piece.usual.top) <= 1;
            marks.set(el, { edge: to.top <= box.height - to.bottom + 1 ? 'top' : 'bottom', away: layout.away.includes(id) && !stayed });
            switch (id) {
                case 'move-bar':
                    // Along its own row: what the bar may take of it, and what rides on it, stay as they are.
                    if (Math.abs(to.left - piece.usual.left) > 1) this.set(el, { translate: `${px(to.left - piece.usual.left)} 0` });
                    break;
                case 'toolbar': {
                    const moved = (boxes['move-bar']?.right ?? 0) - (usual['move-bar']?.right ?? 0);
                    if (Math.abs(to.left - piece.usual.left - moved) <= 1 && Math.abs(to.top - piece.usual.top) <= 1) break;
                    // A bar that is moved along holds what stands in it, and keeps only its foot when this leaves it.
                    const holds = barSlot && Math.abs(moved) > 1 ? { left: barSlot.left + moved, bottom: barSlot.bottom } : inner;
                    this.set(el, { ...out(to), left: px(to.left - holds.left), top: 'auto', bottom: px(holds.bottom - to.bottom) });
                    break;
                }
                case 'party':
                    // Less than the player chose where there is not the room for it
                    if (body && Math.abs(width(to) - width(piece.usual)) > 1) this.set(body, { width: px(width(to) - tab) });
                    this.set(el, { ...out(to), height: px(height(to) + foot(el)), 'max-height': 'none' });
                    break;
                case 'requests':
                    this.set(el, { ...out(to), width: px(width(to)), 'max-width': 'none', 'max-height': px(height(to)) });
                    break;
                case 'minimap':
                    this.set(el, { ...out(to), 'max-height': 'none' });
                    if (canvas && map) this.set(canvas, mapSize(to, piece.usual, map));
                    break;
                default:
                    this.set(el, { ...out(to), width: 'max-content' });
            }
        }
        if (banner && bannerAt) this.set(banner, { ...out({ left: bannerAt.left, top: bannerTop(bannerAt, Object.values(boxes), middle) }), width: px(width(bannerAt)), 'z-index': '1' });
        this.standBesideParty(boxes.party, box);
        return { boxes, usual, middle, height: box.height, asks: Object.fromEntries(HUD_PIECES.map(id => [id, pieces[id]?.fullHeight])) };
    }

    /** The level-up panel is beside the leader's row, on the side of the party panel that faces the middle. */
    private standBesideParty(party: NoticeRect | undefined, box: { width: number; height: number }): void {
        if (!party) return;
        const onRight = party.left + party.right > box.width;
        this.set(this.source.host, {
            '--dhud-side-edge': px(onRight ? party.left - BESIDE : party.right + BESIDE),
            '--dhud-levelup-shift': onRight ? '-100%' : '0',
            '--dhud-leader-top': px(Math.max(0, Math.min(party.top + LEADER_ROW, box.height - LEVEL_UP_HEIGHT))),
        });
    }

    /** The size the player chose, held to what the piece can be, with the height its content then has. */
    private sized(
        id: HudPieceId,
        { el, usual }: { readonly el: HTMLElement; readonly usual: NoticeRect },
        facts: HudArrangerFacts,
        map: MapBoxes | null,
    ): Partial<HudLayoutPiece> {
        if (id !== 'minimap' && id !== 'party' && id !== 'requests') return {};
        const range = BALANCE.hudPieces[id];
        const { widthEm, heightEm, place } = this.source.settings.hudPiece(id) ?? {};
        const least = { width: range.least, height: range.height };
        const wide = widthEm === undefined ? null : clamp(widthEm * HUD_EM_DESIGN_PX, range.least, range.most);
        if (id === 'minimap') {
            const size = wide !== null && facts.smallMap && map ? { width: wide, height: height(usual) + ((wide - width(usual)) * height(map.canvas)) / width(map.canvas) } : undefined;
            return { least, size, keepsShape: true };
        }
        const resized = wide !== null && !(id === 'party' && facts.partyFolded);
        if (resized) {
            const inside = id === 'party' ? el.querySelector<HTMLElement>('.side-body') : el.closest<HTMLElement>('.requests-slot');
            const tab = id === 'party' && inside ? width(usual) - inside.offsetWidth : 0;
            if (inside) this.set(inside, { width: px(wide - tab) });
        }
        const list = el.querySelector(id === 'party' ? '.team-scroll' : '.body');
        const panel = id === 'party' ? el.querySelector<HTMLElement>('.side-panel') : null;
        const over = (box: Element | null) => (box ? Math.max(0, box.scrollHeight - box.clientHeight) : 0);
        const asks = Math.max(el.offsetHeight + over(list) + over(panel), id === 'party' ? facts.partyWants : 0);
        if (id === 'requests') this.requestsWant = asks;
        if (id === 'requests' && heightEm !== undefined) {
            return { least, size: { width: wide ?? width(usual), height: Math.min(asks, Math.max(range.height, heightEm * HUD_EM_DESIGN_PX)) } };
        }
        const moved = id === 'party' && place !== undefined;
        return { least, fullHeight: asks, size: resized || moved ? { width: resized ? wide : width(usual), height: asks } : undefined };
    }

    /** What a tablet's notch and home bar take of the picture, design px (`--dhud-notch-*`, dungeon-bar-layouts). */
    private notch(view: DOMRect, scale: number): NoticeRect {
        const style = getComputedStyle(this.source.host);
        const { clientWidth, clientHeight } = this.source.host.ownerDocument.documentElement;
        const beside = { left: view.left, top: view.top, right: clientWidth - view.right, bottom: clientHeight - view.bottom };
        const takes = (side: keyof NoticeRect) =>
            Math.max(0, (Number.parseFloat(style.getPropertyValue(`--dhud-notch-${side}`)) || 0) - Math.max(0, beside[side])) / scale;
        return { left: takes('left'), top: takes('top'), right: takes('right'), bottom: takes('bottom') };
    }

    /** Where a scripted scene's story box and its speaker's face stand. */
    private story(inBox: (r: NoticeRect) => NoticeRect): NoticeRect[] {
        const doc = this.source.host.ownerDocument;
        const { clientWidth, clientHeight } = doc.documentElement;
        return estimateStoryBoxCovers(clientWidth, clientHeight, liveUiMagnification(doc) ?? 1).map(r =>
            inBox({ left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height }),
        );
    }
}

interface MapBoxes {
    readonly canvas: NoticeRect;
    readonly plate: NoticeRect;
}

const center = (box: NoticeRect): number => (box.left + box.right) / 2;

/** The map's drawing in `to`, with its plate round it and the Specs' line under it. */
function mapSize(to: NoticeRect, usual: NoticeRect, { canvas, plate }: MapBoxes): Record<string, string> {
    const shape = width(canvas) / height(canvas);
    const across = width(to) - (width(plate) - width(canvas));
    const down = (height(to) - (height(usual) - height(canvas))) * shape;
    return { width: px(Math.max(1, Math.min(across, down))), height: 'auto', 'max-width': 'none', 'max-height': 'none' };
}

/** A floor warning stands where it always did, or under what the player put there. Over the leader it never goes: it is brief, and may cover a piece. */
function bannerTop(slot: NoticeRect, pieces: readonly NoticeRect[], middle: NoticeRect): number {
    const half = Math.min(width(slot), BANNER.width) / 2;
    let { top } = slot;
    for (const piece of [...pieces].sort((a, b) => a.top - b.top)) {
        const inWay = piece.left < center(slot) + half && center(slot) - half < piece.right && piece.top < top + BANNER.height && top < piece.bottom;
        if (inWay) top = piece.bottom + HUD_LAYOUT_GAP;
    }
    return top + BANNER.height <= middle.top ? top : slot.top;
}
