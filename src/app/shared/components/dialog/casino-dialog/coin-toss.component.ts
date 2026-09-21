import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    input,
} from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import type { CoinSide } from '../../../lib/minigames/casino';

/** Presentation only. The casino has already saved the side before spinning begins.
 * Existing 16px art: the Poké-marked item face and Pay Day's ridged coin.
 * There is no authored heads/tails animation in the sheets; transform these
 * two frames without synthesizing another art style. Text names each face.
 */
@Component({
    selector: 'app-coin-toss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
    template: `
        <div
            class="stage"
            [class.spinning]="spinning()"
            [class.reduced]="reduced()"
            [style.--flip-duration]="duration() + 'ms'">
            <span class="shadow"></span>
            <div class="flight">
                <div class="coin" [class.tails]="side() === 'tails'">
                    <img class="face heads" [src]="headsUrl" width="64" height="64" alt="" />
                    <img class="face tails" [src]="tailsUrl" width="64" height="64" alt="" />
                </div>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .stage {
                position: relative;
                height: 112px;
                perspective: 400px;
            }
            .flight {
                position: absolute;
                bottom: 8px;
                left: calc(50% - 32px);
            }
            .coin {
                position: relative;
                width: 64px;
                height: 64px;
                transform-style: preserve-3d;
            }
            .coin.tails {
                transform: rotateY(180deg);
            }
            .face {
                position: absolute;
                inset: 0;
                image-rendering: pixelated;
                backface-visibility: hidden;
            }
            .face.tails {
                transform: rotateY(180deg);
            }
            .shadow {
                position: absolute;
                bottom: 8px;
                left: calc(50% - 24px);
                width: 48px;
                height: 6px;
                border-radius: 50%;
                background: var(--pmd-gold);
                opacity: 0.3;
            }
            .spinning .flight {
                animation: toss-arc var(--flip-duration) ease-out both;
            }
            .spinning .coin {
                animation: toss-heads var(--flip-duration) ease-out both;
            }
            .spinning .coin.tails {
                animation-name: toss-tails;
            }
            .spinning .shadow {
                animation: toss-shadow var(--flip-duration) ease-out both;
            }
            .reduced.spinning .flight {
                animation-name: toss-small;
            }
            .reduced.spinning .coin {
                animation-name: toss-heads-short;
            }
            .reduced.spinning .coin.tails {
                animation-name: toss-tails-short;
            }
            .reduced.spinning .shadow {
                animation: none;
            }
            @keyframes toss-arc {
                0%,
                78%,
                100% {
                    transform: translateY(0);
                }
                35% {
                    transform: translateY(-40px);
                }
                88% {
                    transform: translateY(-6px);
                }
            }
            @keyframes toss-small {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(-2px);
                }
            }
            @keyframes toss-heads {
                from {
                    transform: rotateY(0);
                }
                to {
                    transform: rotateY(1080deg);
                }
            }
            @keyframes toss-tails {
                from {
                    transform: rotateY(0);
                }
                to {
                    transform: rotateY(1260deg);
                }
            }
            @keyframes toss-heads-short {
                from {
                    transform: rotateY(90deg);
                }
                to {
                    transform: rotateY(0);
                }
            }
            @keyframes toss-tails-short {
                from {
                    transform: rotateY(90deg);
                }
                to {
                    transform: rotateY(180deg);
                }
            }
            @keyframes toss-shadow {
                0%,
                78%,
                100% {
                    transform: scaleX(1);
                }
                35% {
                    transform: scaleX(0.45);
                }
            }
        `,
    ],
})
export class CoinTossComponent {
    readonly side = input<CoinSide>('heads');
    readonly spinning = input(false);
    readonly reduced = input(false);
    readonly duration = input(0);
    private readonly assets = inject(AssetService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

    constructor() {
        afterRenderEffect(() => {
            // On a short screen the betting buttons can be below the coin.
            // Bring the toss into view without moving keyboard/gamepad focus.
            if (this.spinning()) {
                this.element.nativeElement.scrollIntoView?.({
                    block: 'center',
                    behavior: 'instant',
                });
            }
        });
    }

    protected readonly headsUrl = this.assets.getAssetUrl('item/Money_Yellow.None.png');
    protected readonly tailsUrl = this.assets.getAssetUrl('particle/Pay_Day.Dir1.png');
}
