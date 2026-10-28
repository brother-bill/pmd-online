import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { moveDetails, type MoveDetails } from '../../lib/pokemon-data';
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
 * no control in it. The numbers come from `moveDetails()`, the field names
 * and the range, target and category words from `story.moveDetails.*`, and
 * the move's name, type and effect stay registry English (the content rules),
 * marked `lang="en"` so a reader in another language voices them as English.
 *
 * ## The host pattern
 *
 * A move list beside this panel is one `libGameBtn` per move. Each button's
 * `(focus)` and `(pointerenter)` set the host's active move, which is this
 * panel's `move` input, and each button carries `aria-describedby` pointing
 * at this panel's `id`, so a screen reader reads the details when the button
 * gets focus. Focus is what made that button's move the active one, so the
 * details it reads are its own:
 *
 * ```html
 * @for (name of moves(); track name) {
 *     <button type="button" libGameBtn variant="secondary"
 *         aria-describedby="army-move-details"
 *         (focus)="active.set(name)" (pointerenter)="active.set(name)"
 *         (click)="choose(name)">{{ name }}</button>
 * }
 * <app-move-details id="army-move-details" [move]="active()" />
 * ```
 *
 * The panel stays in the layout whatever is active, never a hover-only
 * popup: a keyboard, pad or touch player has no hover, and a panel that
 * comes and goes reflows the list under the pointer. With no move it shows
 * one line saying to pick one, in the same box.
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
                font-size: calc(11px * var(--ui-font-scale, 1));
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

    protected readonly details = computed(() => {
        const name = this.move();
        return name ? moveDetails(name) : null;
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
