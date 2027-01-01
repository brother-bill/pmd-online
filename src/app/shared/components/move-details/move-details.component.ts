import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { userMoveDetails, type MoveDetails, type MoveUser } from '../../lib/pokemon-data';
import type { PMDMoveRange, PMDMoveTarget } from '../../lib/pokemon-data';
import { TypeChipComponent } from '../type-chip/type-chip.component';

/** The i18n key of a move's range, in words ("The whole room"). */
export const moveRangeKey = (range: PMDMoveRange): string => `story.moveDetails.range.${range}`;

/** The i18n key of who a move's range picks out ("Foes"). */
export const moveTargetKey = (target: PMDMoveTarget): string => `story.moveDetails.target.${target}`;

/** The i18n key of a move's category ("Physical", "Special", "Status"). */
export const moveCategoryKey = (category: MoveDetails['category']): string =>
    `story.moveDetails.category.${category}`;

/**
 * One move's details as a labelled panel: name, type (as a type chip),
 * category, power, accuracy, PP, range, target and effect. Display only, with
 * no control in it. The numbers come from `userMoveDetails()`, the field names
 * and the range, target and category words from `story.moveDetails.*`, and
 * the move's name, type and effect stay registry English (the content rules),
 * marked `lang="en"` so a reader in another language voices them as English.
 *
 * ## The host pattern
 *
 * A move list is one `libGameBtn` per move, each with `appMovePreview`
 * (`move-preview.directive.ts`), inside an element marked `data-move-list`.
 * The screen mounts one `app-move-preview`, which draws this panel in a card
 * beside that list for the move pointed at, focused (Tab, the arrows, the
 * pad's walk) or tapped, and every move button names it in
 * `aria-describedby`, so a screen reader reads the details with the button:
 *
 * ```html
 * <ul data-move-list>
 *     @for (name of moves(); track name) {
 *         <li><button type="button" libGameBtn variant="secondary" [appMovePreview]="name">{{ name }}</button></li>
 *     }
 * </ul>
 * <app-move-preview />
 * ```
 *
 * The card never covers the list it came from, a pointer may rest on it, a
 * tap elsewhere or Escape puts it away, and it is never hover-only: a
 * keyboard, pad or touch player reaches it the same way. With no move this
 * panel shows one line saying to pick one.
 */
@Component({
    selector: 'app-move-details',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TranslatePipe, TypeChipComponent],
    host: {
        class: 'move-details',
        '[attr.id]': 'id()',
        '[attr.data-move]': 'details()?.name ?? null',
    },
    template: `
        @if (details(); as m) {
        <p class="name" lang="en" data-field="name">{{ m.name }}</p>
        <dl class="fields">
            <div class="field" data-field="type">
                <dt>{{ 'story.moveDetails.label.type' | translate }}</dt>
                <dd lang="en"><app-type-chip [type]="m.type" /></dd>
            </div>
            <div class="field" data-field="category">
                <dt>{{ 'story.moveDetails.label.category' | translate }}</dt>
                <dd>{{ categoryKey() | translate }}</dd>
            </div>
            <div class="field" data-field="power">
                <dt>{{ 'story.moveDetails.label.power' | translate }}</dt>
                <dd>
                    @if (m.category === 'Status') {
                    {{ 'story.moveDetails.power.none' | translate }}
                    } @else {
                    {{ m.basePower }}
                    }
                </dd>
            </div>
            <div class="field" data-field="accuracy">
                <dt>{{ 'story.moveDetails.label.accuracy' | translate }}</dt>
                <dd>
                    @if (m.accuracy === 0) {
                    {{ 'story.moveDetails.accuracy.sure' | translate }}
                    } @else {
                    {{ 'story.moveDetails.accuracy.value' | translate: { value: m.accuracy } }}
                    }
                </dd>
            </div>
            <div class="field" data-field="pp">
                <dt>{{ 'story.moveDetails.label.pp' | translate }}</dt>
                <dd>{{ m.maxPp }}</dd>
            </div>
            <div class="field" data-field="range">
                <dt>{{ 'story.moveDetails.label.range' | translate }}</dt>
                <dd>{{ rangeKey() | translate }}</dd>
            </div>
            <div class="field" data-field="target">
                <dt>{{ 'story.moveDetails.label.target' | translate }}</dt>
                <dd>{{ targetKey() | translate }}</dd>
            </div>
            @if (m.description) {
            <div class="field effect" data-field="description">
                <dt>{{ 'story.moveDetails.label.effect' | translate }}</dt>
                <dd lang="en">{{ m.description }}</dd>
            </div>
            }
        </dl>
        } @else {
        <p class="empty">{{ 'story.moveDetails.empty' | translate }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .name {
                margin: 0 0 6px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .fields {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 4px 12px;
                margin: 0;
            }

            .field {
                display: flex;
                align-items: baseline;
                gap: 6px;
                min-width: 0;
            }

            .effect {
                grid-column: 1 / -1;
                flex-direction: column;
                gap: 2px;
                margin-top: 4px;
            }

            dt {
                flex: none;
                opacity: 0.8;
            }

            dd {
                margin: 0;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .empty {
                margin: 0;
                opacity: 0.8;
            }
        `,
    ],
})
export class MoveDetailsComponent {
    /** The host's DOM id, for a move button's aria-describedby. */
    readonly id = input.required<string>();

    /** The move to show, by name; null or empty shows the pick-a-move line. */
    readonly move = input<string | null | undefined>(null);

    /** Whose move it is, for the type its forme gives the move; absent, the move's own. */
    readonly user = input<MoveUser | null | undefined>(null);

    protected readonly details = computed(() => {
        const name = this.move();
        return name ? userMoveDetails(name, this.user()) : null;
    });

    protected readonly categoryKey = computed(() => {
        const m = this.details();
        return m ? moveCategoryKey(m.category) : '';
    });

    protected readonly rangeKey = computed(() => {
        const m = this.details();
        return m ? moveRangeKey(m.range) : '';
    });

    protected readonly targetKey = computed(() => {
        const m = this.details();
        return m ? moveTargetKey(m.target) : '';
    });
}
