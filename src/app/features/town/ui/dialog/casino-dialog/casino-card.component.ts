import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BALANCE } from '../../../../../shared/config/balance.config';

/**
 * Rank-only PMD cards: the saved deck has no suit identity (suits do not affect blackjack).
 *
 * Its size is the table's: `CasinoTableComponent` publishes `--casino-card-h`
 * and `--casino-card-w` (a share of the dialog's height cap, clamped — see
 * `BALANCE.casino.layout`), and everything inside is drawn in proportion to
 * the authored 42x60 card, so a 40px card on a phone is the same card smaller
 * rather than a 60px card with its corners clipped.
 */
@Component({
    selector: 'app-casino-card',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        '[style.--deal-ms]': 'rules.dealMs + "ms"',
        '[style.--flip-ms]': 'rules.holeFlipMs + "ms"',
    },
    template: `
        <span class="card" [class.hidden]="hidden()">
            <span class="back">◆</span>
            <span class="face">
                <span>{{ hidden() ? '' : label() }}</span>
                <span class="emblem">◆</span>
                <span class="bottom">{{ hidden() ? '' : label() }}</span>
            </span>
        </span>
    `,
    styles: [
        `
            :host {
                display: inline-block;
                width: var(--casino-card-w);
                height: var(--casino-card-h);
                perspective: 240px;
                animation: deal var(--deal-ms) ease-out both;
            }
            .card {
                display: block;
                position: relative;
                width: 100%;
                height: 100%;
                transform-style: preserve-3d;
                transition: transform var(--flip-ms) ease-in-out;
            }
            .card.hidden {
                transform: rotateY(180deg);
            }
            .face,
            .back {
                position: absolute;
                inset: 0;
                box-sizing: border-box;
                border: 2px solid var(--pmd-gold);
                border-radius: 3px;
                backface-visibility: hidden;
                padding: 3px;
            }
            .face {
                background: #fff3d1;
                color: #252c48;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                font-family: system-ui, sans-serif;
                font-weight: 800;
                /* The authored 12px rank at the authored 60px card. */
                font-size: calc(var(--casino-card-h) * 12 / 60);
                line-height: 1;
            }
            .back {
                transform: rotateY(180deg);
                background: var(--hud-panel-bg, #18213a);
                color: var(--pmd-gold);
                display: grid;
                place-items: center;
                outline: 1px solid var(--pmd-gold);
                outline-offset: -6px;
            }
            .emblem {
                align-self: center;
                font-size: calc(var(--casino-card-h) * 16 / 60);
            }
            .bottom {
                align-self: flex-end;
                transform: rotate(180deg);
            }
            @keyframes deal {
                from {
                    transform: translate(36px, -16px) rotate(8deg);
                    opacity: 0;
                }
                to {
                    transform: none;
                    opacity: 1;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                :host {
                    animation: none;
                }
                .card {
                    transition: none;
                }
            }
        `,
    ],
})
export class CasinoCardComponent {
    readonly hidden = input(false);
    readonly label = input('');
    protected readonly rules = BALANCE.casino;
}
