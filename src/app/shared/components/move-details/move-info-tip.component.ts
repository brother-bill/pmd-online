import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LibInfoTipComponent } from '@singularity/ngx-ui';
import { moveRankGains, userMoveDetails, type MoveUser } from '../../lib/pokemon-data';
import { moveCategoryKey, moveRangeKey, moveTargetKey } from './move-details.component';

/**
 * The "i" beside a move's row, and what the row does not say (owner,
 * 2026-12-23: the Info panel's moves "repeat information like the PP amount
 * and rank amount when they are already on the ability too"). The row
 * (`app-move-row`) says the name, the base power, PP and the rank, so this
 * never says the PP or the rank. It says the type and the category in words
 * (the row draws them as pictures), the accuracy, the range, the targets and
 * the effect, and what the rank adds: the raised power, the raised accuracy,
 * and the points toward the next rank. A move that does not rank says so
 * here, since its row has no meter.
 *
 * The bubble is ngx-ui's `lib-info-tip`: it opens on hover, on focus (Tab,
 * the arrows, the pad's walk) and on a tap, Escape or B closes it, and a
 * screen reader hears it as the button's description. It is portaled out of
 * the dialog's pane, so everything in it is sized in em off the bubble's own
 * text (styles.scss, `.lib-info-tip-overlay`).
 */
@Component({
    selector: 'app-move-info-tip',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibInfoTipComponent, TranslatePipe],
    host: { '[attr.data-move]': 'move()' },
    template: `
        <lib-info-tip [label]="'packRooms.about' | translate: { name: move() }">
            <dl class="fields">
                <div data-field="type">
                    <dt>{{ 'story.moveDetails.label.type' | translate }}</dt>
                    <dd lang="en">{{ details().type }}</dd>
                </div>
                <div data-field="category">
                    <dt>{{ 'story.moveDetails.label.category' | translate }}</dt>
                    <dd>{{ categoryKey() | translate }}</dd>
                </div>
                @if (raisedPower(); as power) {
                <div data-field="power">
                    <dt>{{ 'story.moveDetails.label.power' | translate }}</dt>
                    <dd>{{ power }}</dd>
                </div>
                }
                <div data-field="accuracy">
                    <dt>{{ 'story.moveDetails.label.accuracy' | translate }}</dt>
                    <dd>
                        @if (accuracy().value === 0) {
                        {{ 'story.moveDetails.accuracy.sure' | translate }}
                        } @else {
                        {{ 'story.moveDetails.accuracy.value' | translate: { value: accuracy().value } }}{{ bonusText(accuracy().bonus) }}
                        }
                    </dd>
                </div>
                <div data-field="range">
                    <dt>{{ 'story.moveDetails.label.range' | translate }}</dt>
                    <dd>{{ rangeKey() | translate }}</dd>
                </div>
                <div data-field="target">
                    <dt>{{ 'story.moveDetails.label.target' | translate }}</dt>
                    <dd>{{ targetKey() | translate }}</dd>
                </div>
                @if (details().description; as effect) {
                <div data-field="description">
                    <dt>{{ 'story.moveDetails.label.effect' | translate }}</dt>
                    <dd lang="en">{{ effect }}</dd>
                </div>
                }
                @if (nextRank(); as next) {
                <div data-field="next-rank">
                    <dt>{{ 'story.moveRank.next_label' | translate }}</dt>
                    <dd>{{ 'story.moveRank.detail.points' | translate: next }}</dd>
                </div>
                }
            </dl>
            @if (!gains()) {
            <p data-field="no-rank">{{ 'story.moveRank.excluded' | translate }}</p>
            }
        </lib-info-tip>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
            }

            .fields {
                display: grid;
                gap: 0.25em;
                margin: 0;
            }

            .fields > div {
                display: grid;
                grid-template-columns: 5.5em minmax(0, 1fr);
                column-gap: 0.6em;
            }

            dt {
                color: var(--pmd-info);
            }

            dd {
                margin: 0;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            p {
                margin: 0.25em 0 0;
            }
        `,
    ],
})
export class MoveInfoTipComponent {
    /** The move, registry English. */
    readonly move = input.required<string>();
    /** The team's rank points for it (0 for a move the team never used). */
    readonly points = input(0);
    /** Whose move it is, for the type its forme gives the move; absent, the move's own. */
    readonly user = input<MoveUser | null | undefined>(null);

    protected readonly details = computed(() => userMoveDetails(this.move(), this.user()));
    protected readonly gains = computed(() => moveRankGains(this.move(), this.points()));
    protected readonly categoryKey = computed(() => moveCategoryKey(this.details().category));
    protected readonly rangeKey = computed(() => moveRangeKey(this.details().range));
    protected readonly targetKey = computed(() => moveTargetKey(this.details().target));

    /** The power at the move's rank, only where the rank raised it: the row says the base power. */
    protected readonly raisedPower = computed(() => {
        const gains = this.gains();
        if (!gains) return '';
        if (gains.power) return gains.power.bonus > 0 ? `${gains.power.value}${this.bonusText(gains.power.bonus)}` : '';
        return gains.powerPercent > 0 ? `+${gains.powerPercent}%` : '';
    });

    protected readonly accuracy = computed(
        () => this.gains()?.accuracy ?? { value: this.details().accuracy, bonus: 0 },
    );

    /** The points toward the next rank, or null at rank 5 and for a move that does not rank. */
    protected readonly nextRank = computed(() => {
        const progress = this.gains()?.progress;
        return progress && progress.next !== null ? { points: progress.points, next: progress.next } : null;
    });

    protected bonusText(bonus: number): string {
        return bonus > 0 ? ` (+${bonus})` : '';
    }
}
