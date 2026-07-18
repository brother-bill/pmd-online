import type { OnDestroy, OnInit } from '@angular/core';
import { inject } from '@angular/core';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { Observable } from 'rxjs';
import { Subject } from 'rxjs';
import { UiOverlayAssetLoaderService } from '../../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map } from 'rxjs/operators';
import { MenuOverlayComponent } from '../../menu/menu-overlay/menu-overlay.component';
import { AssetService } from '../../../../core/services/asset.service';

@Component({
    selector: 'app-personality-quiz-overlay',
    standalone: true,
    imports: [CommonModule, MenuOverlayComponent],
    template: `
        <div class="background-container">
            <div>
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
            }

            .background-container {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                overflow: hidden;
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
                backdrop-filter: blur(var(--blurAmount));
                -webkit-backdrop-filter: blur(var(--blurAmount));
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
    private uiOverlayAssetLoaderService = inject(UiOverlayAssetLoaderService);
    private assetService = inject(AssetService);

    private destroy$ = new Subject<void>();
    borderStyle$: Observable<string | null>;
    dreamBackBgUrl: string;
    dreamFrontBgUrl: string;

    constructor() {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );

        // Get asset URLs using the AssetService
        this.dreamBackBgUrl = `url('${this.assetService.getAssetUrl(
            'feature/personality-quiz/dreambackloop.png',
        )}')`;
        this.dreamFrontBgUrl = `url('${this.assetService.getAssetUrl(
            'feature/personality-quiz/dreamfrontloop.png',
        )}')`;
    }

    ngOnInit() {
        console.log('PersonalityQuizOverlayComponent initialized');
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
