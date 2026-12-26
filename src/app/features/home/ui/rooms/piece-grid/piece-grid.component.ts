import { Directionality } from '@angular/cdk/bidi';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, afterNextRender, afterRenderEffect, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild } from '@angular/core';
import { LibGameButtonDirective, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { remeasureWhenLayoutSettles } from '../../../../../shared/components/dialog/pmd-dialog-frame/layout-settled';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import { DragPage } from '../../../../../shared/lib/input/drag-page';
import { WheelPage } from '../../../../../shared/lib/input/wheel-page';
import { pieceName, type CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { piecePicture } from '../../../view-3d/rooms/pack-yard';
import { waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import { LeftOffService } from '../../../services/left-off.service';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import type { PieceLift } from '../piece-drag';
import { roomLabel } from '../room-view/room-view.component';
import { fitTiles, pageOf, type TileFit } from './tile-page';

/** What a page holds until the grid is laid out. */
const UNMEASURED = 60;
/** The least a tile is wide, and what is between two, CSS px. */
const TILE = 40;
const GAP = 3;
/** A tile's picture: at least this high, and up to this where the rows leave room, CSS px. */
const PICTURE = { least: 26, most: 42 } as const;

/**
 * Pieces of the pack as pictured buttons, a page at a time: as many whole
 * tiles as there is room for, and nothing to scroll (owner 2026-12-26). The
 * wheel, a sideways swipe, LT/RT or Page Up/Down and the arrows below turn
 * the page. When the room changes the page is counted again, round the tile
 * that has the focus, else the chosen one, else the first one on show.
 */
@Component({
    selector: 'app-piece-grid',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown)': 'onArrow($event)' },
    imports: [HudIconComponent, LibGameButtonDirective, PmdCursorRailComponent, PmdPagerDirective],
    template: `
        <div #grid class="grid" appPmdPager data-pmd-arrow-owner [class.fitted]="fit()" [style.--columns]="fit()?.columns" [style.--picture.px]="picture()" [style.row-gap.px]="fit()?.rowGap" [attr.aria-describedby]="rail.describedBy() || null" (pmdPageTurn)="rail.pageBy($event)">
            @for (piece of shown(); track piece.name) {
                <button
                    type="button"
                    libGameBtn
                    variant="card"
                    class="piece"
                    [class.later]="later()?.(piece)"
                    [attr.data-piece]="piece.name"
                    [attr.aria-label]="tip(piece)"
                    [attr.aria-pressed]="chosen() === undefined ? null : chosen() === piece.name"
                    (pointerdown)="lifted.emit({ piece, event: $event })"
                    (click)="pick(piece, $index)">
                    <img alt="" draggable="false" loading="lazy" decoding="async" width="64" height="64" [src]="pictureOf(piece)" />
                    <span class="line">{{ kind(piece) }}</span>
                    @if (note(); as noteOf) {
                        <span class="line extra">{{ noteOf(piece) }}</span>
                    }
                    @if (tracked.wants(piece)) {
                        <app-hud-icon name="bookmark" class="mark" data-testid="piece-tracked" />
                    }
                </button>
            }
        </div>
        <app-pmd-cursor-rail [list]="rail"><span class="note" data-testid="piece-grid-count">{{ countText() }}</span></app-pmd-cursor-rail>
    `,
    styles: [
        `
            :host { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 4px; }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            /* The room decides how many tiles there are, never the other way round; at least one row, two where the panel round it can give them. */
            .grid { --tile: calc(32px + 2.5 * max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1)))); flex: 1 1 calc(2 * var(--tile) + 9px); min-height: calc(var(--tile) + 6px); overflow: hidden; touch-action: pan-y; display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); align-content: start; grid-auto-rows: max-content; gap: 3px; padding: 3px; --lib-game-btn-card-padding: 2px 1px; --lib-game-btn-card-border-width: 1px; }
            .fitted { grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); }
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { :host { gap: 1px; } .grid { padding-block: 1px; } }
            .piece { position: relative; display: flex; flex-direction: column; align-items: center; gap: 0; min-width: 0; font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1))); line-height: 1.25; }
            /* Held to be dragged, a finger must not call up the browser's own menu for the picture. */
            .piece { -webkit-touch-callout: none; user-select: none; }
            .piece img { width: 100%; height: var(--picture, 32px); object-fit: contain; }
            .line { width: 100%; min-height: 1.25em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center; }
            .later img { opacity: 0.55; }
            .later .extra { color: inherit; }
            .extra { color: var(--pmd-gold); }
            .mark { position: absolute; top: 2px; right: 2px; color: var(--pmd-gold); --hud-icon-size: 9px; }
        `,
    ],
})
export class PieceGridComponent {
    readonly pieces = input.required<readonly CatalogPiece[]>();
    /** The one chosen, by name: only where the grid chooses rather than adds. */
    readonly chosen = input<string | null | undefined>(undefined);
    /** The line under a piece's name, in place of the room it is from. */
    readonly note = input<((piece: CatalogPiece) => string) | null>(null);
    /** The ones whose picture is dimmed: their note says why. */
    readonly later = input<((piece: CatalogPiece) => boolean) | null>(null);
    readonly picked = output<CatalogPiece>();
    /** One was pressed, and may be dragged out of the list from here (`PieceDrag`). */
    readonly lifted = output<PieceLift>();

    protected readonly tracked = inject(WaresTrackedService);
    protected readonly pictureOf = piecePicture;
    /** Names the list, so it opens again on the page it was left at. */
    readonly place = input('');
    private readonly leftOff = inject(LeftOffService);
    /** How many tiles there is room for; null until the grid is laid out. */
    protected readonly fit = signal<TileFit | null>(null);
    protected readonly picture = computed(() => PICTURE.least + (this.fit()?.taller ?? 6));
    private readonly size = computed(() => {
        const fit = this.fit();
        return fit ? fit.columns * fit.rows : UNMEASURED;
    });
    /** The tile the page is counted round: the chosen one, else where this list was left. */
    private readonly anchor = linkedSignal<{ readonly pieces: readonly CatalogPiece[]; readonly chosen: string | null | undefined; readonly place: string }, number>({
        source: () => ({ pieces: this.pieces(), chosen: this.chosen(), place: this.place() }),
        computation: ({ pieces, chosen, place }, before) => {
            const at = pieces.findIndex(({ name }) => name === chosen);
            if (at >= 0) return at;
            // Put back, and the list is the same: it stays on its page.
            if (before && before.source.pieces === pieces && before.source.place === place) return before.value;
            return place ? this.leftOff.get(`tile:${place}`, 0) : 0;
        },
    });
    protected readonly page = computed(() => pageOf(this.anchor(), this.size(), this.pieces().length));
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.pieces().length / this.size())));
    protected readonly shown = computed(() => this.pieces().slice(this.page() * this.size(), (this.page() + 1) * this.size()));
    protected readonly countText = computed(() => {
        const total = this.pieces().length;
        const from = this.page() * this.size();
        return this.t('packRooms.decor.count', { from: total ? from + 1 : 0, to: from + this.shown().length, total });
    });
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected readonly kind = pieceName;

    /** What a screen reader says of it: its whole name, the room it is from, and what its picture shows besides. A click shows the same. */
    protected tip(piece: CatalogPiece): string {
        const set = waresRoom(piece.file);
        return [
            piece.label,
            ...(set ? [roomLabel((key, params) => this.t(key, params), set)] : []),
            ...(this.note() ? [this.note()!(piece)] : []),
            ...(this.tracked.wants(piece) ? [this.t('packRooms.wares.tracked')] : []),
        ].join(', ');
    }

    /** What the pages are to the shared pager under the grid. */
    protected readonly rail: PmdCursorRailHost = {
        total: computed(() => this.pieces().length),
        pageIndex: this.page,
        pageCount: this.pages,
        atStart: computed(() => this.page() === 0),
        atEnd: computed(() => this.page() + 1 >= this.pages()),
        describedBy: signal(''),
        pageBy: by => {
            const page = this.page() + by;
            if (page < 0 || page >= this.pages()) return;
            this.goTo(page * this.size());
        },
    };
    private readonly dialogs = inject(DialogService);
    private readonly soundFx = inject(LibSoundFxService);

    /** Up and Down go a row, and past the first or last one out of the tiles: Buy is under them, not a press for each tile away. */
    protected onArrow(event: KeyboardEvent): void {
        const by = ({ ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 } as const)[event.key];
        const at = this.tileInFocus();
        if (!by || !at) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            const tiles = this.tiles();
            const columns = this.fit()?.columns ?? 1;
            const rowOf = (slot: number) => Math.floor(slot / columns);
            const last = tiles.length - 1;
            if (by === 1 ? rowOf(at.slot) < rowOf(last) : rowOf(at.slot) > 0) {
                tiles[Math.min(at.slot + by * columns, last)].focus();
                this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
                return;
            }
            // The walk goes on from the end of the tiles.
            tiles[by === 1 ? last : 0].focus();
        }
        this.dialogs.walkFocus(by);
    }

    private readonly grid = viewChild<ElementRef<HTMLElement>>('grid');
    private readonly changes = inject(ChangeDetectorRef);
    /** The tile that has the focus, and where on the page it is: read before the page is drawn anew. */
    private focused: { readonly name: string; readonly slot: number } | null = null;

    constructor() {
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const direction = inject(Directionality, { optional: true });
        const leaving = inject(DestroyRef);
        const pageBy = (by: 1 | -1) => this.rail.pageBy(by);
        leaving.onDestroy(new WheelPage({ pageBy, gapMs: BALANCE.listWheelGapMs, paged: () => this.pages() > 1 }).attach(host));
        leaving.onDestroy(new DragPage({ pageBy, minPx: BALANCE.listDragPageMinPx, rightToLeft: () => direction?.value === 'rtl' }).attach(host));

        // Before the tiles are drawn anew, then after: whoever was on one stays on it, or on the one in its place.
        effect(() => {
            this.shown();
            this.focused = this.tileInFocus();
        });
        afterRenderEffect(() => {
            this.shown();
            const { focused } = this;
            const tiles = this.tiles();
            if (!focused || !tiles.length || this.tileInFocus()) return;
            (tiles.find(tile => tile.dataset['piece'] === focused.name) ?? tiles[Math.min(focused.slot, tiles.length - 1)]).focus();
        });

        afterNextRender(() => {
            this.measure();
            if (typeof ResizeObserver === 'undefined') return;
            // Drawn at once, before the browser paints: a dragged panel never shows half a row.
            const observer = new ResizeObserver(() => {
                if (this.measure()) this.changes.detectChanges();
            });
            observer.observe(this.grid()!.nativeElement);
            leaving.onDestroy(() => observer.disconnect());
        });
        // The first tile says how high they are, and a note under them or bigger letters change that.
        afterRenderEffect(() => {
            this.shown();
            this.note();
            untracked(() => this.measure());
        });
        remeasureWhenLayoutSettles(() => this.measure());
    }

    /** Whether the count changed. The tiles' height and the box do not depend on how many are drawn. */
    private measure(): boolean {
        const grid = this.grid()?.nativeElement;
        const [tile] = this.tiles();
        if (!grid || !tile) return false;
        const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(grid);
        const fit = fitTiles({
            width: grid.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight),
            height: grid.clientHeight - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom),
            tileWidth: TILE,
            // Rounded by the browser: half a pixel more, so the last row is never cut.
            tileHeight: tile.offsetHeight - this.picture() + PICTURE.least + 0.5,
            gap: GAP,
            grow: PICTURE.most - PICTURE.least,
        });
        const before = this.fit();
        if (!fit || (before && fit.columns === before.columns && fit.rows === before.rows && fit.taller === before.taller && fit.rowGap === before.rowGap)) return false;
        const keep = this.tileInFocus()?.name ?? this.chosen();
        const at = this.shown().findIndex(({ name }) => name === keep);
        if (at >= 0) this.anchor.set(this.page() * this.size() + at);
        this.fit.set(fit);
        return true;
    }

    protected pick(piece: CatalogPiece, slot: number): void {
        this.goTo(this.page() * this.size() + slot);
        this.picked.emit(piece);
    }

    private goTo(tile: number): void {
        this.anchor.set(tile);
        if (this.place()) this.leftOff.set(`tile:${this.place()}`, tile);
    }

    private tiles(): HTMLElement[] {
        return [...(this.grid()?.nativeElement.querySelectorAll<HTMLElement>('[data-piece]') ?? [])];
    }

    private tileInFocus(): { readonly name: string; readonly slot: number } | null {
        const tiles = this.tiles();
        const slot = tiles.indexOf(document.activeElement as HTMLElement);
        return slot < 0 ? null : { name: tiles[slot].dataset['piece']!, slot };
    }
}
