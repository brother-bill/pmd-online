import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibGameSearchComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { searchText } from '../../../../../shared/lib/util/search-text';
import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { departments, waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import type { WaresDepartment } from '../../../view-3d/rooms/wares-departments';
import { LeftOffService } from '../../../services/left-off.service';
import type { PieceLift } from '../piece-drag';
import { PieceGridComponent } from '../piece-grid/piece-grid.component';
import { roomLabel } from '../room-view/room-view.component';

type Aisle = WaresDepartment | 'here' | 'looks';

/**
 * Six thousand pieces to look through, a page at a time: all of them, or one
 * department's, or what the search finds of either. Nothing has to be typed
 * first (owner 2026-12-22), and only the page on show loads its pictures.
 */
@Component({
    selector: 'app-ware-aisles',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameScrollStripComponent, LibGameSearchComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective, PieceGridComponent],
    template: `
        @if (!searchless()) {
            <lib-game-search class="search" data-testid="aisles-search" [label]="t('packRooms.decor.search')" labelHidden [placeholder]="t('packRooms.decor.search')" [clearLabel]="t('packRooms.clearSearch')" [(value)]="query" />
        }
        <div class="aisles" libRovingToolbar [attr.aria-label]="t('packRooms.aisles.label')">
            <lib-game-scroll-strip [prevLabel]="t('packRooms.aisles.before')" [nextLabel]="t('packRooms.aisles.after')">
                @if (here(); as room) {
                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-aisle="here" [attr.aria-pressed]="open() === 'here'" (click)="go('here')">{{ t('packRooms.aisles.here') }}</button>
                }
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-aisle="all" [attr.aria-pressed]="open() === null" (click)="go(null)">{{ t('packRooms.aisles.all') }}</button>
                @for (aisle of aisles(); track aisle) {
                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-aisle]="aisle" [attr.aria-pressed]="open() === aisle" (click)="go(aisle)">{{ name(aisle) }}</button>
                }
                @if (looks()) {
                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-aisle="looks" [attr.aria-pressed]="open() === 'looks'" (click)="go('looks')">{{ t('packRooms.wares.looks') }}</button>
                }
            </lib-game-scroll-strip>
        </div>
        @if (open() === 'looks') {
            <ng-content />
        } @else if (found().length) {
            <app-piece-grid [place]="spot()" [pieces]="found()" [chosen]="chosen()" [note]="note()" [later]="later()" (picked)="picked.emit($event)" (lifted)="lifted.emit($event)" />
        } @else {
            <p class="none" role="status">{{ t('packRooms.aisles.none') }}</p>
            <ng-content select="[aislesNone]" />
        }
    `,
    styles: [
        `
            :host { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--ui-space-2); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .search { display: flex; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .none { margin: 0; }
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { :host { gap: var(--ui-space-1); } }
            .aisles { flex: none; --lib-game-scroll-strip-gap: 3px; --lib-game-scroll-strip-arrow-width: 14px; --lib-game-btn-padding: 3px 7px; --lib-game-btn-min-height: var(--ui-target-min); }
            .aisles button { flex: none; font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); line-height: 1.2; }
        `,
    ],
})
export class WareAislesComponent {
    readonly catalog = input.required<readonly CatalogPiece[]>();
    readonly chosen = input<string | null | undefined>(undefined);
    readonly note = input<((piece: CatalogPiece) => string) | null>(null);
    /** What its picture is dimmed for: not to be had today. */
    readonly later = input<((piece: CatalogPiece) => boolean) | null>(null);
    /** The pieces of the room on show, which then have a button of their own, and are listed first. */
    readonly here = input<readonly CatalogPiece[] | null>(null);
    /** The one listed before all others, while everything is listed. */
    readonly first = input<CatalogPiece | null>(null);
    /** Walls and floors have a button too; what is put inside this list is shown for them. */
    readonly looks = input(false, { transform: booleanAttribute });
    readonly query = model('');
    /** The dialog has its own search box, and gives what is typed there. */
    readonly searchless = input(false, { transform: booleanAttribute });
    readonly picked = output<CatalogPiece>();
    readonly lifted = output<PieceLift>();

    /** Names the list, so it opens again in the department it was left in. */
    readonly place = input('aisles');
    /** What is listed: a department, null for everything, the room on show, or the walls and floors. A search is of the furniture. */
    readonly open = linkedSignal<Aisle | null>(() => {
        const left = this.leftOff.get<Aisle | null>(`aisle:${this.place()}`, this.here() ? 'here' : null);
        return this.query().trim() && (left === 'here' || left === 'looks') ? null : left;
    });
    /** What the grid's page is kept by: a search begins at its first. */
    protected readonly spot = computed(() => (this.query().trim() ? '' : `${this.place()}:${this.open() ?? 'all'}`));
    private readonly leftOff = inject(LeftOffService);
    private readonly stock = computed(() => departments(this.catalog()));
    protected readonly aisles = computed(() => [...this.stock()].filter(([, pieces]) => pieces.length).map(([key]) => key));
    private readonly every = computed(() => [...this.stock().values()].flat());
    /** What to list. */
    protected readonly found = computed(() => {
        const words = searchText(this.query()).trim().split(/\s+/).filter(Boolean);
        const open = this.open();
        if (open === 'here') return this.here() ?? [];
        const pieces = open && open !== 'looks' ? this.stock().get(open)! : this.every();
        const first = this.first();
        if (!words.length) return first && !open ? [first, ...pieces.filter(piece => piece !== first)] : pieces;
        return pieces.filter(({ label, file }) => {
            const all = searchText(`${label} ${this.setOf(file)}`);
            return words.every(word => all.includes(word));
        });
    });
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected go(aisle: Aisle | null): void {
        // The room's own pieces and the walls are not searched.
        if (aisle === 'here' || aisle === 'looks') this.query.set('');
        this.open.set(aisle);
        this.leftOff.set(`aisle:${this.place()}`, aisle);
    }

    protected name(department: WaresDepartment): string {
        return this.t(`packRooms.aisles.${department}`);
    }

    private setOf(file: number): string {
        const set = waresRoom(file);
        return set ? roomLabel((key, params) => this.t(key, params), set) : '';
    }
}
