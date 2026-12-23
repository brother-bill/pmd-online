import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibGameSearchComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { departments, waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import type { WaresDepartment } from '../../../view-3d/rooms/wares-departments';
import { LeftOffService } from '../../../services/left-off.service';
import { PieceGridComponent } from '../piece-grid/piece-grid.component';
import { roomLabel } from '../room-view/room-view.component';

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
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-aisle="all" [attr.aria-pressed]="department() === null" (click)="go(null)">{{ t('packRooms.aisles.all') }}</button>
                @for (aisle of aisles(); track aisle) {
                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-aisle]="aisle" [attr.aria-pressed]="department() === aisle" (click)="go(aisle)">{{ name(aisle) }}</button>
                }
            </lib-game-scroll-strip>
        </div>
        @if (found().length) {
            <app-piece-grid [place]="spot()" [pieces]="found()" [chosen]="chosen()" [note]="note()" (picked)="picked.emit($event)" />
        } @else {
            <p class="none" role="status">{{ t('packRooms.aisles.none') }}</p>
        }
    `,
    styles: [
        `
            :host { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--ui-space-2); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .search { display: flex; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .none { margin: 0; }
            .aisles { flex: none; --lib-game-scroll-strip-gap: 3px; --lib-game-scroll-strip-arrow-width: 14px; --lib-game-btn-padding: 3px 7px; --lib-game-btn-min-height: var(--ui-target-min); }
            .aisles button { flex: none; font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); line-height: 1.2; }
        `,
    ],
})
export class WareAislesComponent {
    readonly catalog = input.required<readonly CatalogPiece[]>();
    readonly chosen = input<string | null | undefined>(undefined);
    readonly note = input<((piece: CatalogPiece) => string) | null>(null);
    readonly query = model('');
    /** The dialog has its own search box, and gives what is typed there. */
    readonly searchless = input(false, { transform: booleanAttribute });
    readonly picked = output<CatalogPiece>();

    /** Names the list, so it opens again in the department it was left in. */
    readonly place = input('aisles');
    protected readonly department = linkedSignal<WaresDepartment | null>(() => this.leftOff.get(`aisle:${this.place()}`, null));
    /** What the grid's page is kept by: a search begins at its first. */
    protected readonly spot = computed(() => (this.query().trim() ? '' : `${this.place()}:${this.department() ?? 'all'}`));
    private readonly leftOff = inject(LeftOffService);
    private readonly stock = computed(() => departments(this.catalog()));
    protected readonly aisles = computed(() => [...this.stock()].filter(([, pieces]) => pieces.length).map(([key]) => key));
    private readonly every = computed(() => [...this.stock().values()].flat());
    /** What to list. */
    protected readonly found = computed(() => {
        const words = this.query().trim().toLowerCase().split(/\s+/).filter(Boolean);
        const open = this.department();
        const pieces = open ? this.stock().get(open)! : this.every();
        if (!words.length) return pieces;
        return pieces.filter(({ label, file }) => {
            const all = `${label} ${this.setOf(file)}`.toLowerCase();
            return words.every(word => all.includes(word));
        });
    });
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected go(department: WaresDepartment | null): void {
        this.department.set(department);
        this.leftOff.set(`aisle:${this.place()}`, department);
    }

    protected name(department: WaresDepartment): string {
        return this.t(`packRooms.aisles.${department}`);
    }

    private setOf(file: number): string {
        const set = waresRoom(file);
        return set ? roomLabel((key, params) => this.t(key, params), set) : '';
    }
}
