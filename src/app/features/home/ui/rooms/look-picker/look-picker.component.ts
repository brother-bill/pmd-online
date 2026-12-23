import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';

import { lookPicture } from '../../../view-3d/rooms/home-looks';

export interface LookChoice {
    readonly id: number | string;
    /** What it is called, for whoever cannot see its picture. */
    readonly name: string;
}

/** Pictures to choose a wall, a floor or a window by, all at once: one Tab stop, arrows between them. */
@Component({
    selector: 'app-look-picker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective],
    template: `
        <div class="grid" libRovingToolbar [attr.aria-label]="label()">
            @for (look of shown(); track look.id) {
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    libRovingToolbarItem
                    [attr.data-look]="look.id"
                    [attr.aria-label]="look.name"
                    [attr.aria-pressed]="look.id === chosen()"
                    (click)="picked.emit(look.id)">
                    <img [src]="look.picture" alt="" loading="lazy" draggable="false" />
                </button>
            }
        </div>
    `,
    styles: [
        `
            :host { display: block; }
            .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(20px, var(--ui-target-min)), 1fr)); gap: 3px; --lib-game-btn-padding: 1px; --lib-game-btn-min-height: var(--ui-target-min); }
            img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 2px; }
        `,
    ],
})
export class LookPickerComponent {
    readonly kind = input.required<'Wall' | 'Floor' | 'Window'>();
    readonly label = input.required<string>();
    readonly looks = input.required<readonly LookChoice[]>();
    readonly chosen = input<number | string | null>(null);
    readonly picked = output<number | string>();

    protected readonly shown = computed(() => this.looks().map(look => ({ ...look, picture: lookPicture(this.kind(), look.id) })));
}
