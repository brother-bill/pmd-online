import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, model, viewChild } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameStepperComponent,
    type LibGameStepperCorrection,
    type LibGameStepperValueText,
} from '@singularity/ngx-ui';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { injectText } from '../../../core/services/i18n/inject-text';
import { BALANCE } from '../../config/balance.config';
import { PmdHoldStepsDirective } from './pmd-hold-steps.directive';

const CORRECTION_KEYS: Readonly<Record<LibGameStepperCorrection['reason'], string>> = {
    invalid: 'story.gummi_feed.correct.invalid',
    below: 'story.gummi_feed.correct.below',
    above: 'story.gummi_feed.correct.above',
};

/**
 * How many: a minus, the number and a plus (ngx-ui's stepper). Every dialog
 * that asks for a number of things asks with this one, so it looks the same
 * and a held minus or plus goes on everywhere (owner, 2027-01-01). An amount
 * of money is not one: a price, a deposit and a withdrawal are typed in a
 * field of their own.
 *
 * Feeding (owner, 2026-12-06: "having to eat hundreds of gummies… just takes
 * too long") has the number typed in too, and an All button that sets it to
 * `max`. The feed itself, and the one summary line after it, are
 * `GummiFeedService`'s. `stepOnly` leaves out both, for a counter.
 *
 * Keys are the stepper's: Up/Down by one, PageUp/PageDown by
 * `BALANCE.storageQtyBigStep`, Home/End to the ends, digits typed in. The
 * dialog walk leaves Up/Down to the number (`data-pmd-arrow-owner`), and
 * Left/Right walk on to the minus, the plus and what is beside them. Enter on
 * the number is the dialog's, which hears it on this element. A held minus or
 * plus goes on (`PmdHoldStepsDirective`).
 */
@Component({
    selector: 'app-pmd-qty',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameStepperComponent, LibGameButtonDirective, PmdHoldStepsDirective],
    template: `
        <div class="row" [attr.role]="stepOnly() ? null : 'group'" [attr.aria-label]="stepOnly() ? null : t(groupKey())">
            <lib-game-stepper
                class="qty"
                appPmdHoldSteps
                [editable]="!stepOnly()"
                [(value)]="value"
                [min]="min()"
                [max]="max()"
                [bigStep]="bigStep"
                [label]="label() ?? t('story.storage.qty.label')"
                [decreaseLabel]="t('story.storage.qty.less')"
                [increaseLabel]="t('story.storage.qty.more')"
                [valueText]="valueText() ?? qtyText"
                [correctionText]="correctionText"
                [spinbuttonAttrs]="spinbuttonAttrs()"
                (keydown)="onKeydown($event)" />
            @if (!stepOnly()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="all"
                [attr.aria-label]="t('story.gummi_feed.all_aria', { count: max() })"
                (click)="value.set(max())">
                {{ t('story.gummi_feed.all') }}
            </button>
            }
        </div>
    `,
    styles: [
        `
            :host {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }
        `,
    ],
})
export class PmdQtyComponent {
    protected readonly t = injectText();
    private readonly dialogs = inject(DialogService);

    /** How many; kept within `min`..`max` by the stepper. */
    readonly value = model(1);
    /** The most there can be: the copies on hand. */
    readonly max = input.required<number>();
    /** The fewest: 0 for the berry juice's mix, where a pile may stay out. */
    readonly min = input(1);
    /** No typing and no All: the number between its minus and its plus. */
    readonly stepOnly = input(false, { transform: booleanAttribute });
    /** The number's name, where the dialog shows one of its own beside it. */
    readonly label = input<string | null>(null);
    /** What is heard for the number, where "3 of 10" is not all of it. */
    readonly valueText = input<LibGameStepperValueText | null>(null);
    /**
     * Up/Down change the number. False leaves them to the dialog's walk, which
     * then passes over it (the Crafting window, whose amount is on the way down
     * to Craft).
     */
    readonly ownsArrows = input(true, { transform: booleanAttribute });
    /** The group's name, and what a typed count above `max` is told. */
    readonly groupKey = input('story.gummi_feed.qty_group');
    readonly aboveKey = input(CORRECTION_KEYS.above);

    protected readonly bigStep = BALANCE.storageQtyBigStep;
    protected readonly spinbuttonAttrs = computed(() => ({
        'data-pmd-arrow-owner': this.ownsArrows(),
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    }));
    private readonly stepper = viewChild.required(LibGameStepperComponent);

    /** Step by `delta`, within the ends: the triggers', and PageUp/PageDown's from a button beside it. */
    stepBy(delta: number): void {
        this.stepper().stepBy(delta);
    }

    /**
     * The number owns the arrows and has no use for Left/Right, so they go
     * back to the dialog's walk, as in storage: a pad could not leave the
     * number sideways otherwise. In the typed field a key moves the caret;
     * only the pad's press, which the dialog sends as a key, walks on.
     */
    protected onKeydown(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const { target } = event;
        if (!(target instanceof Element) || target.getAttribute('role') !== 'spinbutton') return;
        if (target instanceof HTMLInputElement && event.isTrusted) return;
        event.preventDefault();
        event.stopPropagation();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.storage.qty.valuetext', { count, max: max ?? count });

    protected readonly correctionText = (correction: LibGameStepperCorrection): string =>
        this.t(correction.reason === 'above' ? this.aboveKey() : CORRECTION_KEYS[correction.reason], {
            value: correction.value,
            min: correction.min,
            max: correction.max ?? correction.value,
        });
}
