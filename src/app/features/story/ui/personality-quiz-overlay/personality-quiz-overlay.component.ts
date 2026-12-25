import type { OnDestroy, OnInit } from '@angular/core';
import { inject } from '@angular/core';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject } from 'rxjs';
import { LoggerService } from '../../../../core/services/logger/logger.service';
import { MenuOverlayComponent } from '../../../../shared/components/menu/menu-overlay/menu-overlay.component';
import { DREAM_BACK, DREAM_FRONT, dreamLayerBackground } from './dream-layers';

@Component({
    selector: 'app-personality-quiz-overlay',
    standalone: true,
    imports: [CommonModule, MenuOverlayComponent],
    template: `
        <div class="background-container">
            <div class="dream">
                <div
                    class="background-layer infinite-scroll-back brightness-75"
                    [style.background-image]="dreamBackBgUrl"></div>
                <div
                    class="background-layer infinite-scroll-front brightness-75"
                    [style.background-image]="dreamFrontBgUrl"></div>
                <div class="blur-overlay"></div>
                <div class="glow-overlay"></div>
            </div>

            <div class="quiz-content">
                <app-menu-overlay dock="above-description"></app-menu-overlay>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                pointer-events: none;
                --time: 360s;
                --hueTime: 10s;
                --blurAmount: 4px;
                --glowOpacity: 0.5;
                --dreamShrink: 4;
            }

            .background-container {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                overflow: hidden;
            }

            /*
             * The dream's four layers, laid out at a quarter of the screen and
             * scaled back up: the same picture for a sixteenth of the memory.
             * Each is a surface of its own (its filter, blur or fade is
             * animated), and Safari sizes a surface by its layout times the
             * device's pixel ratio, whatever a transform outside it scales it
             * by. This box is the 1080p design's, so on an iPhone on its side
             * the four were 5844x2700 each, 241 MiB, all the way from the first
             * question to the partner pick, the most the first run ever held
             * (e2e/perf/first-run-memory.spec.ts, after an iPhone player's tab
             * kept being ended there, 2026-12-24). The art is blurred, so the
             * smaller surface does not show.
             */
            .dream {
                position: absolute;
                top: 0;
                left: 0;
                width: calc(100% / var(--dreamShrink));
                height: calc(100% / var(--dreamShrink));
                transform: scale(var(--dreamShrink));
                transform-origin: 0 0;
            }

            .background-layer {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background-repeat: repeat-x;
                background-size: auto 100%;
                image-rendering: pixelated;
            }

            .infinite-scroll-back {
                animation: scrollRight var(--time) linear infinite,
                    hue-Shif-tRight var(--hueTime) infinite;
                z-index: -2;
            }

            .infinite-scroll-front {
                animation: scrollLeft var(--time) linear infinite,
                    hue-Shif-tRight var(--hueTime) infinite;
                opacity: 0.5;
                z-index: -1;
            }

            .blur-overlay {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                backdrop-filter: blur(calc(var(--blurAmount) / var(--dreamShrink)));
                -webkit-backdrop-filter: blur(calc(var(--blurAmount) / var(--dreamShrink)));
                z-index: 1;
                pointer-events: none;
            }

            .glow-overlay {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: white;
                mix-blend-mode: soft-light;
                animation: screenGlow 8s ease-in-out infinite;
                z-index: 2;
                pointer-events: none;
            }

            .quiz-content {
                position: relative;
                z-index: 10;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                height: 100%;
                pointer-events: auto;
            }

            @keyframes scrollRight {
                0% {
                    background-position: 0% 0;
                }
                100% {
                    background-position: 100% 0;
                }
            }

            @keyframes scrollLeft {
                0% {
                    background-position: 100% 0;
                }
                100% {
                    background-position: 0% 0;
                }
            }

            @keyframes hue-Shif-tRight {
                0% {
                    filter: hue-rotate(0deg);
                }
                100% {
                    filter: hue-rotate(360deg);
                }
            }

            @keyframes screenGlow {
                0% {
                    opacity: 0;
                }
                50% {
                    opacity: var(--glowOpacity);
                }
                100% {
                    opacity: 0;
                }
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalityQuizOverlayComponent implements OnInit, OnDestroy {
    private readonly logger = inject(LoggerService);

    private destroy$ = new Subject<void>();
    /** Drawn in code (`dream-layers.ts`), not fetched. */
    readonly dreamBackBgUrl = dreamLayerBackground(DREAM_BACK);
    readonly dreamFrontBgUrl = dreamLayerBackground(DREAM_FRONT);

    ngOnInit() {
        this.logger.debug('PersonalityQuizOverlayComponent initialized');
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
