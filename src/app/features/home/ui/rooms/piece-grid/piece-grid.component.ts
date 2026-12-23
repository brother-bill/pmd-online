import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { PACK_ROOM_CATALOG_URL, type CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import { LeftOffService } from '../../../services/left-off.service';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import { roomLabel } from '../room-view/room-view.component';

/** As many pieces as a page holds. */
const PAGE = 60;

/** Pieces of the pack as pictured buttons, a page at a time (LT/RT or Page Up/Down turn it too). */
@Component({
    selector: 'app-piece-grid',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, PmdDialogScrollDirective, PmdPagerDirective],
    template: `
        <div class="grid" appPmdDialogScroll appPmdPager (pmdPageTurn)="turnPage($event)">
            @for (piece of shown(); track piece.name) {
                <button
                    type="button"
                    libGameBtn
                    variant="card"
                    class="piece"
                    [attr.data-piece]="piece.name"
                    [attr.aria-label]="tip(piece)"
                    [attr.aria-pressed]="chosen() === undefined ? null : chosen() === piece.name"
                    (click)="picked.emit(piece)">
                    <img alt="" loading="lazy" decoding="async" width="64" height="64" [src]="thumbs + piece.picture + '.webp'" />
                    <span class="line">{{ kind(piece) }}</span>
                    @if (note()?.(piece); as extra) {
                        <span class="line extra">{{ extra }}</span>
                    }
                    @if (tracked.wants(piece)) {
                        <app-hud-icon name="bookmark" class="mark" data-testid="piece-tracked" />
                    }
                </button>
            }
        </div>
            <div class="pager">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="piece-grid-back"
                    [attr.aria-label]="t('packRooms.decor.pageBack')"
                    [attr.aria-disabled]="page() === 0 || null"
                    (click)="turnPage(-1)">
                    <app-hud-icon name="chevron-left" />
                </button>
                <span class="note" role="status" data-testid="piece-grid-count">{{ countText() }}</span>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="piece-grid-on"
                    [attr.aria-label]="t('packRooms.decor.pageOn')"
                    [attr.aria-disabled]="page() + 1 >= pages() || null"
                    (click)="turnPage(1)">
                    <app-hud-icon name="chevron-right" />
                </button>
            </div>
    `,
    styles: [
        `
            :host { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 4px; }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .grid { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(36px, 1fr)); align-content: start; grid-auto-rows: max-content; gap: 3px; padding: 3px; --lib-game-btn-card-padding: 2px 1px; --lib-game-btn-card-border-width: 1px; }
            .piece { position: relative; display: flex; flex-direction: column; align-items: center; gap: 0; min-width: 0; font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1))); line-height: 1.25; }
            .piece img { width: 32px; height: 32px; object-fit: contain; }
            .line { width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center; }
            .extra { color: var(--pmd-gold); }
            .mark { position: absolute; top: 2px; right: 2px; color: var(--pmd-gold); --hud-icon-size: 9px; }
            .pager { display: flex; align-items: center; justify-content: space-between; --hud-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 4px 10px; --lib-game-btn-min-height: var(--ui-target-min); }
        `,
    ],
})
export class PieceGridComponent {
    readonly pieces = input.required<readonly CatalogPiece[]>();
    /** The one chosen, by name: only where the grid chooses rather than adds. */
    readonly chosen = input<string | null | undefined>(undefined);
    /** The line under a piece's name, in place of the room it is from. */
    readonly note = input<((piece: CatalogPiece) => string) | null>(null);
    readonly picked = output<CatalogPiece>();

    protected readonly tracked = inject(WaresTrackedService);
    protected readonly thumbs = `${PACK_ROOM_CATALOG_URL}thumbs/`;
    /** Names the list, so it opens again on the page it was left at. */
    readonly place = input('');
    /** The chosen one's page, else the one it was left at. */
    protected readonly page = linkedSignal(() => {
        const at = this.pieces().findIndex(({ name }) => name === this.chosen());
        const left = this.leftOff.get(`page:${this.place()}`, 0);
        return at >= 0 ? Math.floor(at / PAGE) : left * PAGE < this.pieces().length && this.place() ? left : 0;
    });
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.pieces().length / PAGE)));
    protected readonly shown = computed(() => this.pieces().slice(this.page() * PAGE, (this.page() + 1) * PAGE));
    protected readonly countText = computed(() => {
        const total = this.pieces().length;
        const from = this.page() * PAGE;
        return this.t('packRooms.decor.count', { from: total ? from + 1 : 0, to: from + this.shown().length, total });
    });
    private readonly leftOff = inject(LeftOffService);
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    /** What it is. Its number is its pack's own, so a page of them reads "Chair 1" throughout: that is on its card. */
    protected kind(piece: CatalogPiece): string {
        return piece.label.replace(/ \d+$/, '');
    }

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

    protected turnPage(by: -1 | 1): void {
        const page = this.page() + by;
        if (page < 0 || page >= this.pages()) return;
        this.page.set(page);
        if (this.place()) this.leftOff.set(`page:${this.place()}`, page);
    }
}
