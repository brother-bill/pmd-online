import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BALANCE } from '../../../config/balance.config';

/** Rank-only PMD cards: the saved deck has no suit identity (suits do not affect blackjack). */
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
                width: 42px;
                height: 60px;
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
                font-size: 12px;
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
                font-size: 16px;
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
