import { ChangeDetectionStrategy, Component, inject, input, model } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import {
    LibGameButtonDirective,
    LibGameStepperComponent,
    type LibGameStepperCorrection,
    type LibGameStepperValueText,
} from '@singularity/ngx-ui';
import { BALANCE } from '../../../../shared/config/balance.config';

const CORRECTION_KEYS: Readonly<Record<LibGameStepperCorrection['reason'], string>> = {
    invalid: 'story.gummi_feed.correct.invalid',
    below: 'story.gummi_feed.correct.below',
    above: 'story.gummi_feed.correct.above',
};

/**
 * How many Gummis to feed in one go (owner, 2026-12-06: "having to eat
 * hundreds of gummies… just takes too long"): ngx-ui's stepper, editable
 * so a count in the hundreds is typed rather than stepped to, and an All
 * button that sets it to `max`. The town's item use and Spinda's Café
 * juice bar show it; the feed itself, and the one summary line after it, are
 * `GummiFeedService`'s.
 *
 * Keys are the stepper's: Up/Down by one, PageUp/PageDown by
 * `BALANCE.storageQtyBigStep`, Home/End to the ends, digits typed in. The
 * dialog walk leaves Up/Down to the number (`data-pmd-arrow-owner`).
 */
@Component({
    selector: 'app-gummi-qty',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameStepperComponent, LibGameButtonDirective],
    template: `
        <div class="row" role="group" [attr.aria-label]="t('story.gummi_feed.qty_group')">
            <lib-game-stepper
                class="qty"
                editable
                [(value)]="value"
                [min]="1"
                [max]="max()"
                [bigStep]="bigStep"
                [label]="t('story.storage.qty.label')"
                [decreaseLabel]="t('story.storage.qty.less')"
                [increaseLabel]="t('story.storage.qty.more')"
                [valueText]="qtyText"
                [correctionText]="correctionText"
                [spinbuttonAttrs]="spinbuttonAttrs" />
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="all"
                [attr.aria-label]="t('story.gummi_feed.all_aria', { count: max() })"
                (click)="value.set(max())">
                {{ t('story.gummi_feed.all') }}
            </button>
        </div>
    `,
    styles: [
        `
            .row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }
        `,
    ],
})
export class GummiQtyComponent {
    private readonly trans = inject(TranslationService);

    /** How many to feed; kept within 1..`max` by the stepper. */
    readonly value = model(1);
    /** The most that can be fed: the copies on hand. */
    readonly max = input.required<number>();

    protected readonly bigStep = BALANCE.storageQtyBigStep;
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.storage.qty.valuetext', { count, max: max ?? count });

    protected readonly correctionText = (correction: LibGameStepperCorrection): string =>
        this.t(CORRECTION_KEYS[correction.reason], {
            value: correction.value,
            min: correction.min,
            max: correction.max ?? correction.value,
        });
}
