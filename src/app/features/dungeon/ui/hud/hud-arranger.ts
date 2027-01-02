import { computed, signal, type Signal } from '@angular/core';
import { GAME_HEIGHT } from '../../../../core/components/phaser-game/game-aspect';
import { HUD_EM_DESIGN_PX, HUD_PIECES, type HudPieceId } from '../../../../core/services/ui-settings/hud-piece-prefs';
import type { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUD_DOCK_START_BLOCK_SIZE_VAR } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { HUD_OBSTACLES_MOVED } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import type { PanelFrame } from '../../../../shared/lib/floating-panel/panel-geometry';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import type { LogPiece, LogStand } from '../../services/phone-layout/phone-layout.service';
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
    /** What the player hid that may be out of sight: in no other piece's way, even while it is back for a moment. */
    readonly hidden?: Signal<ReadonlySet<HudLayoutId>>;
    /** The log's side of it, which the chat widget draws; null where it is not a piece the player may move. */
    readonly log?: Signal<LogPiece | null>;
}

/** What the arrange mode needs for the log, whose place is the chat's own (`ChatLayout`, client px). */
export interface HudArrangeLog {
    readonly frame: PanelFrame;
    /** The HUD's corner on the screen and its scale: client px = corner + design px * scale. */
    readonly left: number;
    readonly top: number;
    readonly scale: number;
    /** What the buttons on its top edge stand over it, design px: they are part of the piece. */
    readonly head: number;
    /** Its usual size, as last seen in its dock: what its percent is of. */
    readonly usual: { readonly width: number; readonly height: number };
    /** It is folded, and opens to this height, client px. */
    readonly opensTo: number | null;
    /** It is the one line over the bar, which nowhere else is so low. */
    readonly line: boolean;
    /** It rests on the bar, in its dock, and is sized there: how narrow it can be, and how far its buttons stand out past its end, design px. */
    readonly onBar: { readonly least: number; readonly past: number } | null;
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
    /** Its width is the folded panel's own. */
    readonly partyFolded: boolean;
    /** The width of the bar's moves, and how narrow and how wide they can be. Null where the bar has no size of its own. */
    readonly moves: HudArrangerFacts['moves'];
    /** Null where the log is not the player's to move, or not on the screen. */
    readonly log: HudArrangeLog | null;
    /** The pieces that are hidden. Their boxes are where they would stand. */
    readonly hidden: readonly HudLayoutId[];
    /** The moves are off the bar: how wide they would be. Null while they are on it. */
    readonly hiddenMoves: number | null;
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
    /** What the bar's moves take and can take (`BarSizer`), design px. */
    readonly moves: { readonly width: number; readonly least: number; readonly most: number } | null;
    /** How wide the moves would be that the player took off the bar; null while they are on it. */
    readonly hiddenMoves?: number | null;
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

interface Carried {
    readonly id: HudLayoutId;
    readonly dx: number;
    readonly dy: number;
}

/** A log at rest in its dock or its corner, design px, up from the HUD's foot. */
interface RestingLog {
    readonly left: number;
    readonly right: number;
    readonly foot: number;
    readonly top: number;
    /** Its panel's top, without the buttons over it: what the party panel's column stops at. */
    readonly reach: number;
}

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
    /** Where the log stands by the rules, for the chat widget, where it has a place of its own. */
    logStand: LogStand | null = null;
    /** The tiles round the leader, client px, while the player's layout is up. */
    middle: NoticeRect | null = null;
    private logUsual: HudArrangeLog['usual'] | null = null;
    private scale = 1;
    /** Where the log last rested under the player's layout: the pieces keep to that while its chat is open. */
    private rested: RestingLog | null = null;

    private carried: Carried | null = null;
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
        if (this.undo.length > 0) {
            this.scrolled = Array.from(this.source.host.querySelectorAll(SCROLLS), el => [el, el.scrollTop] as const).filter(([, top]) => top > 0);
            for (const undo of this.undo) undo();
            this.undo = [];
        }
        this.holdColumn();
    }

    /** The party panel's usual column stops over the log, and an open chat is a taller one: it is measured as over the resting log. */
    private holdColumn(): void {
        const { host, log } = this.source;
        const column = host.querySelector<HTMLElement>('.party-region');
        if (!this.rested || !column || !this.active() || !log?.()?.composing()) return;
        const scale = host.getBoundingClientRect().width / host.clientWidth || 1;
        this.set(column, { [HUD_DOCK_START_BLOCK_SIZE_VAR]: px(Math.ceil(this.rested.reach * scale)), '--dhud-corner-log': px(this.rested.reach) });
    }

    /** After `strip`, and after whatever else measures the usual layout: true where the player's is up. */
    draw(facts: HudArrangerFacts): boolean {
        const frame = this.source.host.querySelector<HTMLElement>('.hud-frame');
        const marks = new Map<Element, { edge: string; away: boolean }>();
        this.measured = null;
        this.logStand = null;
        this.middle = null;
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
    carry(id: HudLayoutId, by: { readonly dx: number; readonly dy: number } | null): void {
        this.lift(null);
        this.carried = by && { id, ...by };
        this.lift(this.carried);
    }

    private lifted: HTMLElement | null = null;
    private lift(to: Carried | null): void {
        for (const name of ['transform', 'z-index']) this.lifted?.style.removeProperty(name);
        // The log is drawn on the screen itself, in CSS px.
        const [root, selector, scale] = to?.id === 'log'
            ? [this.source.host.ownerDocument, '.chat-panel', this.scale] as const
            : [this.source.host, to && (STOOD[to.id] ?? BOX[to.id]), 1] as const;
        this.lifted = selector ? root.querySelector<HTMLElement>(selector) : null;
        if (!to || !this.lifted) return;
        this.lifted.style.setProperty('transform', `translate(${px(to.dx * scale)}, ${px(to.dy * scale)})`);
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

    /** The pieces the player has not hidden, as they are drawn. */
    private inSight(): HudPieceId[] {
        return HUD_PIECES.filter(id => !this.source.hidden?.().has(id));
    }

    /** How far down the pieces over the leader's columns reach from the top, design px: what an arena is stood under. */
    topFoot(): number {
        const { boxes, middle, height: screen } = this.drawn!;
        const over = this.inSight().filter(id => id !== 'move-bar' && id !== 'toolbar').flatMap(id => {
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
     * keep it. A hidden party panel that is `back` counts: the log makes room for it.
     */
    footOverLog(back = false): number {
        const { boxes, asks } = this.drawn!;
        const log = boxes.log;
        if (!log) return 0;
        const seen = [...this.inSight(), ...(back ? ['party' as const] : [])];
        const over = seen.filter(id => id !== 'move-bar' && id !== 'toolbar').flatMap(id => {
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
        const scale = (this.scale = view.width / host.clientWidth || 1);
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

        const hidden = this.source.hidden?.();
        const pieces: Partial<Record<HudLayoutId, HudLayoutPiece>> = {};
        for (const id of HUD_PIECES) {
            const piece = at[id];
            if (!piece) continue;
            pieces[id] = { usual: piece.usual, place: this.source.settings.hudPiece(id)?.place, hidden: hidden?.has(id), ...this.sized(id, piece, facts, map) };
        }
        const log = this.log(pieces, boxOf, inBox, scale);
        if (log) pieces.log = { ...log.piece, hidden: hidden?.has('log') };

        // The leader stands in the middle of what the bar leaves (`hud-bar-framing.ts`).
        const barTop = (this.source.settings.hudPiece('toolbar')?.place ? at['move-bar']?.usual : barSlot)?.top ?? box.height;
        const reach = (1.5 * DungeonConfig.TILE.TILE_SIZE * BALANCE.dungeonZoom.base * box.height) / GAME_HEIGHT;
        const [x, y] = [box.width / 2, Math.max(box.height * 0.6, barTop) / 2];
        const middle = { left: x - reach, right: x + reach, top: y - reach, bottom: y + reach };

        const input: HudLayoutInput = { box, edges, middle, pieces, story: facts.scene ? this.story(inBox) : undefined };
        const layout = layoutHud(input);
        this.measured = {
            input, boxes: layout.boxes, arranged: layout.arranged, requestsWant: this.requestsWant,
            mapRise: map ? height(map.canvas) / width(map.canvas) : 0, realPx: 1 / scale, partyFolded: facts.partyFolded, moves: facts.moves,
            hidden: hidden ? [...hidden].filter(id => pieces[id]) : [], hiddenMoves: facts.hiddenMoves ?? null,
            log: log?.movable ? { frame: log.movable, left: view.left, top: view.top, scale, head: log.head, usual: log.usual, opensTo: log.opensTo, line: log.line, onBar: log.onBar } : null,
        };
        // While nothing else is chosen the log finds its own room.
        if (!layout.arranged && log) this.measured = { ...this.measured, boxes: { ...layout.boxes, log: log.drawn } };
        if (!layout.arranged) {
            // What was sized to be measured goes back too.
            for (const undo of this.undo) undo();
            this.undo = [];
            this.rested = null;
            return null;
        }
        if (!log?.open) this.rested = log && !log.wants ? log.rests : null;

        const { boxes } = layout;
        this.middle = {
            left: view.left + middle.left * scale, top: view.top + middle.top * scale, right: view.left + middle.right * scale, bottom: view.top + middle.bottom * scale,
        };
        if (log?.wants && boxes.log) {
            const { left, top, right, bottom } = boxes.log;
            const same = boxes.log === log.piece.usual;
            const rect = { left: view.left + left * scale, top: view.top + (top + log.raised) * scale, right: view.left + right * scale, bottom: view.top + bottom * scale };
            this.logStand = { wants: log.wants, rect: same && log.wanted ? log.wanted : rect };
        }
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
        if (banner && bannerAt) this.set(banner, { ...out({ left: bannerAt.left, top: bannerTop(bannerAt, [...this.inSight(), ...(hidden?.has('log') ? [] : ['log' as const])].flatMap(id => boxes[id] ?? []), middle) }), width: px(width(bannerAt)), 'z-index': '1' });
        this.standBesideParty(boxes.party, box);
        return { boxes, usual, middle, height: box.height, asks: Object.fromEntries(HUD_PIECES.map(id => [id, pieces[id]?.fullHeight])) };
    }

    /**
     * The log, with the buttons on its top edge. In its dock or its corner it
     * stands where it is drawn, before every piece; with a place of its own it
     * is one of them, by that place, so it has its turn in the order (rule 6).
     *
     * Its open chat moves no piece either way: in its dock or its corner it
     * counts as it rested, and the chat takes the room round the pieces
     * (`composerRoom`).
     */
    private log(pieces: HudLayoutInput['pieces'], boxOf: (el: Element) => NoticeRect, inBox: (r: NoticeRect) => NoticeRect, scale: number) {
        const panel = Array.from(this.source.host.ownerDocument.querySelectorAll('.chat-panel')).find(el => {
            const box = boxOf(el);
            return width(box) >= 1 && height(box) >= 1;
        });
        if (!panel) return null;
        const at = boxOf(panel);
        const tops = Array.from(panel.querySelectorAll('.log-head > *'), boxOf).filter(r => height(r) >= 1).map(r => r.top);
        const head = Math.max(0, at.top - Math.min(at.top, ...tops));
        // Not over a piece in its usual place, whose foot may be in reach of the buttons.
        const raise = (box: NoticeRect): NoticeRect => {
            const over = Object.values(pieces).map(piece => piece.usual).filter(r => r.left < box.right && box.left < r.right && r.bottom <= box.top + 1);
            return { ...box, top: Math.min(box.top, Math.max(box.top - head, ...over.map(r => r.bottom))) };
        };
        const source = this.source.log?.() ?? null;
        const wants = source?.wants() ?? null;
        const movable = source?.frame() ?? null;
        const open = !wants && (source?.composing() ?? false);
        const drawn = open ? this.atRest(raise(at)) : raise(at);
        const onBar = (this.source.arranging() && source?.onBar()) || null;
        if (onBar?.usual) this.logUsual = { width: onBar.usual.width / scale, height: onBar.usual.height / scale + at.top - drawn.top };
        else if (movable && !wants && this.source.arranging() && !panel.classList.contains('floating')) this.logUsual = { width: width(drawn), height: height(drawn) };
        // Folded it is two lines and a footer, whatever they wrap to: as high as the arrange mode showed it.
        const folded = source?.folded() ?? false;
        const wanted = wants && folded ? { ...wants, top: Math.max(wants.top, wants.bottom - BALANCE.hudPieces.log.folded * scale) } : wants;
        const box = wanted ? raise(inBox(wanted)) : drawn;
        const raised = wanted ? inBox(wanted).top - box.top : 0;
        const low = folded ? BALANCE.hudPieces.log.folded : (movable?.minSize.height ?? 0) / scale;
        const least = movable && { width: squeezedLog(movable, width(box) * scale) / scale, height: Math.min(height(box), low + raised) };
        const piece: HudLayoutPiece = wants && least ? { usual: box, least } : { usual: box, fixed: true };
        const opensTo = (this.source.arranging() && source?.opensTo()) || null;
        const line = opensTo !== null && panel.classList.contains('over-bar') && !panel.classList.contains('floating');
        const ends = Array.from(panel.querySelectorAll('.log-head > *'), boxOf).filter(r => width(r) >= 1).map(r => r.right);
        const tall = this.tall();
        const rests: RestingLog = { left: drawn.left, right: drawn.right, foot: tall - drawn.bottom, top: tall - drawn.top, reach: tall - at.top };
        return {
            open, rests, piece, drawn, wants, wanted, raised, head, movable, usual: this.logUsual ?? BALANCE.hudPieces.log, opensTo, line,
            onBar: onBar && { least: onBar.least / scale, past: Math.max(0, ...ends.map(end => end - at.right)) },
        };
    }

    /** The log under its open chat: as it last rested, or as its two lines where it was not seen at rest. */
    private atRest(chat: NoticeRect): NoticeRect {
        if (!this.rested) return { ...chat, top: Math.max(chat.top, chat.bottom - BALANCE.hudPieces.log.folded) };
        const { left, right, foot, top } = this.rested;
        const tall = this.tall();
        return { left, right, top: tall - top, bottom: tall - foot };
    }

    /** The HUD's height, design px. */
    private tall(): number {
        return this.source.host.getBoundingClientRect().height / this.scale;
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

/** How narrow other pieces may make the log, CSS px: only the player makes it narrower than that. */
const squeezedLog = (frame: PanelFrame, wide: number): number =>
    Math.max(frame.minSize.width, Math.min(wide, BALANCE.chatFloat.squeezeWidthEm * frame.emPx));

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
