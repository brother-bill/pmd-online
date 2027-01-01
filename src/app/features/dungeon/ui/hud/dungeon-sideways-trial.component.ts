import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterEveryRender, inject } from '@angular/core';
import { SidewaysTrialService } from '../../services/sideways-trial/sideways-trial.service';
import { type TrialCard, trialCards, trialTop } from './sideways-trial-fit';

/** On the root element while the layout is on. */
const ON = 'data-sideways-trial';
/** What `apply` writes there, CSS px: the touch deck and the chat are not inside the HUD's own box. */
const VARS = ['start', 'log-x', 'log-y', 'log-w', 'under', 'map', 'map-high', 'slot-x', 'slot-y', 'slot-w', 'slot-h', 'pill-x', 'pill-y', 'pill-max', 'vitals-x', 'vitals-y', 'font'];

/** The map's largest box, design px: `dungeon-minimap.component.ts`'s own. */
const MAP_SMALL = { width: 360, height: 240 };
const MAP_LARGE = { width: 600, height: 400 };

/** Between two cards, and a card's two sides together inside its border, CSS px. */
const CARD_GAP = 3;
const CARD_PADS = 8;
const FINGER = 44;
const MIN_TEXT = 14;

/**
 * The layout on trial for a phone on its side (`SidewaysTrialService`), all of
 * it in one place: it is mounted only while the trial is on, and deleting this
 * file, `sideways-trial-fit.ts` and the service ends it.
 *
 * It measures what is drawn, asks `sideways-trial-fit.ts` where the top row
 * goes and how each card is drawn, and writes the answer as custom properties
 * and, on the row of cards, two attributes. No encapsulation, since the elements are the
 * HUD's, the touch deck's and the chat's. `:not(#_)` is there for its
 * specificity alone.
 */
@Component({
    selector: 'app-dungeon-sideways-trial',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            html:not(#_)[data-sideways-trial] {
                /* In the HUD, where one CSS px is --ui-real-px design px */
                .hud-frame.sideways {
                    --px: var(--ui-real-px, 1px);
                    --trial-line: max(calc(24 * var(--px)), calc(1.6 * var(--trial-font, 14) * var(--px)));
                    --trial-target: calc(44 * var(--px));
                    --trial-gap: calc(3 * var(--px));
                }

                /* ── The top row ── */

                /* As wide as the screen allows, whatever the map beside it
                   is: the map goes by what this leaves. */
                .hud-frame.sideways .side-body:not(.compact) {
                    width: clamp(150px, calc(0.24 * var(--ui-box-w, 1000px)), 240px);
                }

                .hud-frame.sideways .pill-slot {
                    /* From the frame's corner, not from its cell's */
                    grid-area: auto;
                    position: absolute;
                    top: calc(var(--trial-slot-y, 0) * var(--px));
                    left: calc(var(--trial-slot-x, 0) * var(--px));
                    display: block;
                    width: calc(var(--trial-slot-w, 0) * var(--px));
                    height: calc(var(--trial-slot-h, 0) * var(--px));
                }

                .hud-frame.sideways .pill-slot > * {
                    position: absolute;
                    top: calc(var(--trial-vitals-y, 0) * var(--px));
                    left: calc(var(--trial-vitals-x, 0) * var(--px));
                    width: max-content;
                }

                .hud-frame.sideways .pill-slot > app-dungeon-floor-pill {
                    top: calc(var(--trial-pill-y, 0) * var(--px));
                    left: calc(var(--trial-pill-x, 0) * var(--px));
                }

                .hud-frame.sideways .pill {
                    flex-wrap: wrap;
                    justify-content: center;
                    row-gap: 0;
                    max-width: calc(var(--trial-pill-max, 999) * var(--px));
                    border-radius: 14px;
                }

                /* Under all of it, where the log's line starts */
                .hud-frame.sideways .banner-slot {
                    margin-top: calc(var(--trial-slot-h, 0) * var(--px));
                }

                .hud-frame.sideways .minimap-plate .minimap-canvas {
                    width: auto;
                    height: auto;
                    max-width: min(600px, calc(var(--trial-map, 999) * var(--px)));
                    max-height: min(400px, calc(var(--trial-map-high, 999) * var(--px)));
                }

                .hud-frame.sideways .minimap-plate.small .minimap-canvas {
                    max-width: min(360px, calc(var(--trial-map, 999) * var(--px)));
                    max-height: min(240px, calc(var(--trial-map-high, 999) * var(--px)));
                }

                app-touch-controls .with-log :is(.log, .report, .start) {
                    top: calc(4px + env(safe-area-inset-top, 0px));
                    right: auto;
                    bottom: auto;
                    transform: none;
                }

                app-touch-controls .with-log .log {
                    left: calc(var(--trial-start, 72) * 1px);
                }

                app-touch-controls .with-log .report {
                    left: calc(var(--trial-start, 72) * 1px + 50px);
                }

                app-touch-controls .with-log .start {
                    left: calc(var(--trial-start, 72) * 1px + 100px);
                    font-size: max(14px, calc(10px * var(--ui-magnification, 3)));
                }

                .log-strip {
                    top: calc(var(--trial-log-y, 54) * 1px);
                    left: calc(var(--trial-log-x, 72) * 1px);
                    width: calc(var(--trial-log-w, 300) * 1px);
                    min-width: 0;
                }

                /* The open log, under the button that shuts it */
                .chat-panel.chat-panel.over-picture.resting {
                    top: calc(var(--trial-under, 54) * 1px);
                }

                /* ── The foot ── */

                /* The row runs on under Y, as far as B */
                .hud-frame.sideways .bar-slot {
                    --trial-to-b: calc(34 * var(--px) + 2 * var(--pmd-touch-face, 48px) / var(--ui-scale, 1) - 8px);
                    margin-right: var(--trial-to-b);
                    margin-bottom: calc(env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1));
                    grid-template-columns: minmax(0, 1fr);
                }

                /* Settings, Swap sides: under A instead, and clear of the stick */
                app-phaser-game.touch-swapped .hud-frame.sideways .bar-slot {
                    margin-right: max(0px, calc(var(--pmd-touch-bar-right, 0px) / var(--ui-scale, 1) - 8px - env(safe-area-inset-right, 0px) / var(--ui-scale, 1)));
                    margin-left: var(--trial-to-b);
                }

                .hud-frame.sideways .bar-slot .toolbar-row {
                    margin-bottom: 0;
                }

                .hud-frame.sideways .bottom-bar {
                    align-items: flex-end;
                    gap: var(--trial-gap);
                }

                app-dungeon-move-cards.slim {
                    flex: 0 1 auto;
                    min-width: 0;
                }

                app-dungeon-move-cards.slim .cards {
                    align-items: stretch;
                    gap: var(--trial-gap);
                }

                /* One line: the type, the name and the PP */
                app-dungeon-move-cards.slim .card.card {
                    position: relative;
                    flex: 0 0 auto;
                    flex-direction: row;
                    align-items: center;
                    justify-content: flex-start;
                    gap: var(--trial-gap);
                    width: calc(var(--trial-card, 96) * var(--px));
                    min-width: 0;
                    height: var(--trial-line);
                    min-height: 0;
                    padding: 0 calc(3 * var(--px)) 0 calc(5 * var(--px));
                    overflow: visible;
                    font-size: calc(var(--trial-font, 14) * var(--px));
                }

                app-dungeon-move-cards.slim .slim-facts {
                    display: contents;
                }

                app-dungeon-move-cards.slim .type-badge {
                    flex: none;
                    order: -1;
                    margin: 0;
                }

                app-dungeon-move-cards.slim .name {
                    display: block;
                    flex: 0 1 auto;
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    line-height: 1;
                }

                app-dungeon-move-cards.slim :is(.pp, .state) {
                    flex: 0 1 auto;
                    margin-left: auto;
                }

                app-dungeon-move-cards.slim .pp {
                    flex: none;
                }

                app-dungeon-move-cards.slim .cards[data-trial-left] .pp-max,
                app-dungeon-move-cards.slim .empty .key {
                    display: none;
                }

                /* A name too long for that: over its type and PP, on two lines */
                app-dungeon-move-cards.slim [data-trial-tall] .card.card {
                    flex-direction: column;
                    align-items: stretch;
                    justify-content: space-evenly;
                    gap: calc(2 * var(--px));
                    height: auto;
                    min-height: calc(46 * var(--px));
                    padding-block: calc(3 * var(--px));
                }

                app-dungeon-move-cards.slim [data-trial-tall] .slim-facts {
                    display: flex;
                }

                app-dungeon-move-cards.slim [data-trial-tall] .name {
                    flex: none;
                    display: -webkit-box;
                    white-space: normal;
                    line-height: 0.75;
                }

                /* Items and Bag beside each other, a finger wide each */
                app-dungeon-quick-items.slim .system {
                    grid-template-rows: auto;
                    gap: var(--trial-gap);
                }

                app-dungeon-quick-items.slim .sys {
                    position: relative;
                    width: var(--trial-target);
                    height: var(--trial-line);
                    overflow: visible;
                }

                /* The opened items end left of Y, which the row runs under */
                app-dungeon-quick-items.slim .strip {
                    right: calc(52 * var(--ui-real-px, 1px));
                }

                app-phaser-game.touch-swapped app-dungeon-quick-items.slim .strip {
                    right: 0;
                }

                /* A finger presses 44px, up from the foot, where 24 are drawn */
                :is(app-dungeon-move-cards.slim .card, app-dungeon-quick-items.slim .sys)::after {
                    content: '';
                    position: absolute;
                    inset: auto 0 0;
                    height: max(100%, var(--trial-target));
                }
            }
        `,
    ],
})
export class DungeonSidewaysTrialComponent {
    private readonly trial = inject(SidewaysTrialService);
    private readonly document = inject(DOCUMENT);
    private readonly root = this.document.documentElement;
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly pen = this.document.createElement('canvas').getContext?.('2d') ?? null;
    private written = '';

    constructor() {
        this.root.setAttribute(ON, '');
        const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.apply());
        let seen: Element[] = [];
        afterEveryRender(() => {
            const parts = this.parts();
            if (parts.length !== seen.length || parts.some((part, i) => part !== seen[i])) {
                sizes?.disconnect();
                for (const part of parts) sizes?.observe(part);
                seen = parts;
            }
            this.apply();
        });
        void this.document.fonts?.ready.then(() => this.apply());
        inject(DestroyRef).onDestroy(() => {
            sizes?.disconnect();
            this.root.removeAttribute(ON);
            this.trial.buttonsAt.set(0);
            for (const name of VARS) this.root.style.removeProperty(`--trial-${name}`);
        });
    }

    private get frame(): HTMLElement | null {
        return this.host.parentElement?.querySelector<HTMLElement>('.hud-frame') ?? null;
    }

    /** What the answer depends on the size of. */
    private parts(): Element[] {
        const frame = this.frame;
        if (!frame) return [];
        return [
            frame,
            ...Array.from(frame.querySelectorAll('.side-wrap, .vitals, .pill, .minimap-canvas, .bar-slot')),
            ...Array.from(this.document.querySelectorAll('app-touch-controls .with-log .start, .log-strip')),
        ];
    }

    private apply(): void {
        const frame = this.frame;
        if (!frame?.isConnected || frame.offsetWidth === 0) return;
        const box = frame.getBoundingClientRect();
        const scale = box.width / frame.offsetWidth;
        const values = { ...this.top(frame, box, scale), ...this.cards(frame, scale) };
        const text = JSON.stringify(values);
        if (text === this.written) return;
        this.written = text;
        for (const [name, value] of Object.entries(values)) this.root.style.setProperty(`--trial-${name}`, `${value}`);
        this.trial.buttonsAt.set(values['start'] ?? 0);
    }

    private top(frame: HTMLElement, box: DOMRect, scale: number): Record<string, number> {
        const rect = (selector: string, from: ParentNode = frame) => from.querySelector(selector)?.getBoundingClientRect();
        const party = rect('.side-wrap');
        const vitals = rect('.vitals');
        const pill = frame.querySelector<HTMLElement>('.pill');
        const start = rect('app-touch-controls .with-log .start', this.document);
        const canvas = frame.querySelector<HTMLCanvasElement>('.minimap-canvas');
        const plate = frame.querySelector<HTMLElement>('.minimap-plate');
        if (!party || !vitals || !pill || !start) return {};

        // The map as wide as its own caps let it be, over R.
        const r = rect('app-touch-controls .shoulder-r', this.document);
        let map = plate?.getBoundingClientRect().width ?? 0;
        let high = 999;
        let chrome = 0;
        if (canvas && plate && canvas.offsetWidth > 0 && canvas.height > 0) {
            const most = plate.classList.contains('small') ? MAP_SMALL : MAP_LARGE;
            const ratio = canvas.width / canvas.height;
            chrome = (plate.offsetWidth - canvas.offsetWidth) * scale;
            high = Math.max(40, (r ? r.top - plate.getBoundingClientRect().top : 999) - (plate.offsetHeight - canvas.offsetHeight) * scale);
            map = chrome + Math.min(canvas.width * scale, most.width * scale, Math.min(canvas.height * scale, most.height * scale, high) * ratio);
        }

        const gap = parseFloat(getComputedStyle(pill).columnGap) || 0;
        const pads = pill.offsetWidth - pill.clientWidth + 2 * (parseFloat(getComputedStyle(pill).paddingLeft) || 0);
        const words = Array.from(pill.children, el => (el as HTMLElement).offsetWidth);
        const ring = Array.from(frame.querySelectorAll('.queued-ring *'), el => el.getBoundingClientRect()).filter(at => at.width > 8);
        // L, and whichever cluster stands under it.
        const thumb = Array.from(this.document.querySelectorAll('app-touch-controls :is(.shoulder-l, .stick-base:not(.planted), .diamond)'), el => el.getBoundingClientRect())
            .filter(at => at.left + at.right < box.left + box.right);
        const left = Math.ceil(party.right) + 8;
        const at = trialTop({
            start: left,
            left: [...ring, ...thumb],
            right: r ? [r] : [],
            top: box.top,
            end: box.right,
            map: Math.ceil(map),
            buttons: { width: 100 + start.width, foot: start.bottom },
            vitals,
            pill: {
                width: Math.ceil((words.reduce((total, one) => total + one, 0) + gap * Math.max(0, words.length - 1) + pads + 2) * scale),
                height: pill.offsetHeight * scale,
            },
            log: rect('.log-strip', this.document)?.height ?? 0,
        });
        const x = Math.min(at.vitals.x, at.pill.x);
        const y = Math.min(at.vitals.y, at.pill.y);
        const width = Math.min(pill.offsetWidth * scale, at.pillMax);
        return rounded({
            start: left,
            'log-x': at.log.x,
            'log-y': at.log.y,
            'log-w': Math.max(0, at.log.end - at.log.x),
            under: at.under,
            map: at.map - chrome,
            'map-high': high,
            'slot-x': x - box.left,
            'slot-y': y - box.top,
            'slot-w': Math.max(at.vitals.x + vitals.width, at.pill.x + width) - x,
            'slot-h': Math.max(at.vitals.y + vitals.height, at.pill.y + pill.offsetHeight * scale) - y,
            'vitals-x': at.vitals.x - x,
            'vitals-y': at.vitals.y - y,
            'pill-x': at.pill.x - x,
            'pill-y': at.pill.y - y,
            'pill-max': at.pillMax,
        });
    }

    private cards(frame: HTMLElement, scale: number): Record<string, number> {
        const row = frame.querySelector<HTMLElement>('app-dungeon-move-cards .cards');
        const slot = frame.querySelector<HTMLElement>('.bar-slot');
        const cards = Array.from(row?.querySelectorAll<HTMLElement>('.card') ?? []);
        if (!row || !slot || cards.length === 0) return {};
        const words = (card: HTMLElement, selector: string) => card.querySelector(selector)?.textContent?.trim() ?? '';
        const family = getComputedStyle(row).fontFamily;
        const width = (text: string) => this.width(text, family);
        const beside = Array.from(frame.querySelectorAll<HTMLElement>('app-dungeon-quick-items .sys')).length;
        const icon = (row.querySelector<HTMLElement>('.type-badge')?.offsetWidth ?? 0) * scale;
        const border = (parseFloat(getComputedStyle(cards[0]).borderLeftWidth) || 0) * scale;
        const fit = trialCards(
            cards.map((card): TrialCard => {
                // A name breaks after its hyphen too.
                const name = words(card, '.name').replaceAll('-', '- ').split(/\s+/).map(width);
                const full = words(card, '.pp, .state');
                return { words: name, left: width(full.split('/')[0]), full: width(full) };
            }),
            {
                room: slot.clientWidth * scale - beside * (FINGER + CARD_GAP),
                font: Math.max(28 * scale, MIN_TEXT),
                minFont: MIN_TEXT,
                icon,
                gap: CARD_GAP,
                pads: CARD_PADS + 2 * border,
                least: FINGER,
                space: width(' '),
            },
        );
        row.toggleAttribute('data-trial-left', !fit.full);
        row.toggleAttribute('data-trial-tall', fit.tall);
        for (const [i, card] of cards.entries()) {
            const value = `${fit.widths[i]}`;
            if (card.style.getPropertyValue('--trial-card') !== value) card.style.setProperty('--trial-card', value);
        }
        return rounded({ font: fit.font });
    }

    /** `text`'s width in a 1px font: the browser's own, or the most a letter takes. */
    private width(text: string, family: string): number {
        if (!this.pen) return 0.36 * text.length;
        this.pen.font = `100px ${family}`;
        // Drawn small, the letters are set a hair wider than at 100px.
        return (this.pen.measureText(text).width / 100) * 1.03;
    }
}

/** To a hundredth, so a layout that only trembles writes nothing. */
function rounded(values: Record<string, number>): Record<string, number> {
    return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Math.round(value * 100) / 100]));
}
