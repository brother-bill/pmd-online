import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { NESTED_PARAMS } from './restaurant-day-card.model';
import { resolveIngredientParams } from '../../lib/kitchen/ingredient-text';
import type { DayCardText, DayCardView } from './restaurant-day-card.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * How long after opening a key or a tap may dismiss the card: the press that
 * opened the doors is still under the player's finger when it appears.
 */
const DISMISS_GRACE_MS = 250;

/**
 * What the scene opens the card with: the day's card, and whether this is a
 * party's. A party's countdown runs whatever anyone presses (§12), so its
 * card says when the doors open rather than offering to open them, and the
 * scene closes it for the player when they do.
 */
export type DayCardDialogData = DayCardView & { readonly party: boolean };

/**
 * The day's intro card (doc 45 §13.2): "Day 4 — The Critic", its one line
 * of rule, the icon, and — when the team bought nothing that answers the day
 * — a tip naming the upgrade that does. The rule stays on the HUD badge all
 * day, so nothing is lost by skipping it, and ANY input does: a key, a tap
 * anywhere, the pad's A (the focused button) or B (the dialog's cancel).
 *
 * A CDK dialog in the `PmdDialogFrame` chrome — screen space — so the pad
 * reaches it through `DialogService`'s bridge like every dialog and it claims
 * nothing of its own. It slides up on open; under `prefers-reduced-motion`
 * it simply appears.
 */
@Component({
    selector: 'app-restaurant-day-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKey($event)',
        '(document:pointerdown)': 'onPointer()',
    },
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame class="card" [label]="heading">
            <div class="head" pmdDialogHeader>
                <span class="icon" aria-hidden="true">{{ card.glyph }}</span>
                <div class="head-text">
                    <p class="cafe-name">{{ cafeName() }}</p>
                    <h2 class="title">{{ heading }}</h2>
                </div>
            </div>
            <div class="body">
                <p class="rule">{{ t({ key: card.ruleKey }) }}</p>
                @for (note of card.notes; track note.key) {
                    <p class="note">{{ t(note) }}</p>
                }
                @if (card.tip; as tip) {
                    <p class="tip">{{ t(tip) }}</p>
                }
                <p class="hint">{{ t({ key: card.party ? 'story.restaurant.daycard.partyHint' : 'story.restaurant.daycard.hint' }) }}</p>
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dismiss()">
                    {{ t({ key: card.party ? 'story.restaurant.daycard.partyGo' : 'story.restaurant.daycard.go' }) }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(440px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
                animation: day-card-in 260ms ease-out;
            }
            @keyframes day-card-in {
                from {
                    transform: translateY(24px);
                    opacity: 0;
                }
                to {
                    transform: none;
                    opacity: 1;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                app-pmd-dialog-frame {
                    animation: none;
                }
            }
            .head {
                display: flex;
                align-items: center;
                gap: 12px;
            }
            /* The same icon as the HUD's day badge, boxed the same way: the
               square in em of the glyph (40px at its 24px), the glyph centered
               and anything a fallback face draws past its em box clipped,
               so it never overflows the border (owner 2026-11-26). */
            .icon {
                display: inline-grid;
                place-items: center;
                box-sizing: border-box;
                width: 1.667em;
                height: 1.667em;
                flex: none;
                overflow: hidden;
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 6px;
                color: var(--pmd-gold, #f8d030);
                font-size: 24px;
                line-height: 1.2;
                text-align: center;
            }
            .cafe-name {
                font-size: 12px;
                line-height: 1.3;
                letter-spacing: 1px;
                color: var(--pmd-gold, #f8d030);
            }
            .title {
                margin: 0;
                font-size: 20px;
                color: var(--pmd-gold, #f8d030);
            }
            .body {
                display: grid;
                gap: 8px;
                font-size: 14px;
                line-height: 1.4;
            }
            p {
                margin: 0;
            }
            .tip {
                border-left: 3px solid var(--pmd-gold, #f8d030);
                padding-left: 8px;
            }
            .hint {
                font-size: 12px;
                opacity: 0.8;
            }
            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class RestaurantDayCardComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly card = inject<DayCardDialogData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly openedAt = Date.now();

    protected readonly heading = this.t({
        key: 'story.restaurant.day.card',
        params: { day: this.card.day, title: this.card.titleKey },
    });

    /** Any key — but not the auto-repeat of the one that opened the doors. */
    protected onKey(event: KeyboardEvent): void {
        if (event.repeat || Date.now() - this.openedAt < DISMISS_GRACE_MS) return;
        // Tab walks focus (2.1.1); everything else is "let's go".
        if (event.key === 'Tab') return;
        event.preventDefault();
        this.dismiss();
    }

    /** A tap anywhere — on the card or the backdrop around it. */
    protected onPointer(): void {
        if (Date.now() - this.openedAt < DISMISS_GRACE_MS) return;
        this.dismiss();
    }

    protected dismiss(): void {
        this.dialogRef.close();
    }

    /** The café's name (R18): the run's sign — the host's in a party. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.resolve(CAFE_NAME_DEFAULT_KEY);
    }

    protected t(text: DayCardText): string {
        const params = resolveIngredientParams(text.params, key => this.resolve(key));
        for (const name of NESTED_PARAMS) {
            const value = params[name];
            if (typeof value === 'string') params[name] = this.resolve(value);
        }
        if (text.key === 'story.restaurant.day.card' && typeof params['title'] === 'string') {
            params['title'] = this.resolve(params['title']);
        }
        return this.resolve(text.key, params);
    }

    private resolve(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
