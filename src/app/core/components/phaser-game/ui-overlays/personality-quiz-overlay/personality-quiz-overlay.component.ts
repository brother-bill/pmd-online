import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { UiOverlayAssetLoaderService } from '@core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map, takeUntil } from 'rxjs/operators';
import { MenuControllerService } from '@core/services/input/menu/menu-controller.service';
import { LoggerService } from '@core/services/logger/logger.service';
import { DatabaseService } from '@core/services/database/database.service';
import { SceneService } from '@core/services/scene/scene.service';
import { InjectableService } from '@core/services/injectable/injectable.service';
import { Scenes } from '@shared/enums/scenes';
import { PersonalityQuizScene } from '@core/components/phaser-game/scenes/personality-quiz-scene';

@Component({
    selector: 'app-personality-quiz-overlay',
    standalone: true,
    imports: [CommonModule, TranslocoPipe],
    template: `
        <div class="background-container">
            <div>
                <div
                    class="background-layer infinite-scroll-back brightness-75"></div>
                <div
                    class="background-layer infinite-scroll-front brightness-75"></div>
                <div class="blur-overlay"></div>
                <div class="glow-overlay"></div>
            </div>

            <div class="quiz-content">
                <div class="question-text">
                    {{ currentQuestion.key | transloco }}
                </div>

                <div
                    class="ui-buttons"
                    [style.border-image]="borderStyle$ | async">
                    <button
                        class="button"
                        *ngFor="
                            let option of currentQuestion?.options;
                            let i = index
                        "
                        [class.selected]="i === selectedIndex"
                        (click)="onItemClick(i)">
                        {{ option | transloco }}
                    </button>
                </div>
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
                background-image: url('/assets/feature/personality-quiz/dreambackloop.png');
                animation:
                    scrollRight var(--time) linear infinite,
                    hue-Shif-tRight var(--hueTime) infinite;
                z-index: -2;
            }

            .infinite-scroll-front {
                background-image: url('/assets/feature/personality-quiz/dreamfrontloop.png');
                animation:
                    scrollLeft var(--time) linear infinite,
                    hue-Shif-tRight var(--hueTime) infinite;
                opacity: 0.5;
                z-index: -1;
            }

            /* Overlay effects */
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

            @media (max-aspect-ratio: 16/9) {
                .background-layer {
                    background-size: auto 100%;
                }
            }

            @media (min-aspect-ratio: 16/9) {
                .background-layer {
                    background-size: auto 100%;
                }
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

            .question-text {
                color: white;
                font-size: 2rem;
                text-align: center;
                margin-bottom: 2rem;
                text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.5);
            }

            .ui-buttons {
                display: flex;
                flex-direction: column;
                gap: 1rem;
                padding: 1rem;
                border: 15px solid transparent;
            }

            .button {
                background: transparent;
                color: white;
                padding: 0.5rem 2rem;
                border: none;
                font-size: 1.5rem;
                cursor: pointer;
                transition: transform 0.2s;
                text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.5);
                font-family: 'Pokemon-MD', sans-serif;

                &:hover {
                    transform: scale(1.05);
                }

                &.selected {
                    color: #ffeb3b;
                    transform: scale(1.1);
                }
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalityQuizOverlayComponent implements OnInit, OnDestroy {
    private destroy$ = new Subject<void>();
    selectedIndex = 0;
    borderStyle$: Observable<string | null>;
    currentQuestionIndex = 0;
    answers: number[] = [];

    questions = [
        {
            key: 'quiz_question_1',
            options: [
                'quiz_q1_option1',
                'quiz_q1_option2',
                'quiz_q1_option3',
                'quiz_q1_option4',
            ],
        },
        {
            key: 'quiz_question_2',
            options: [
                'quiz_q2_option1',
                'quiz_q2_option2',
                'quiz_q2_option3',
                'quiz_q2_option4',
            ],
        },
    ];

    get currentQuestion() {
        return this.questions[this.currentQuestionIndex];
    }

    constructor(
        private cdr: ChangeDetectorRef,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private menuControllerService: MenuControllerService,
        private translocoService: TranslocoService,
        private logger: LoggerService,
        private databaseService: DatabaseService,
        private sceneService: SceneService,
        private injectableService: InjectableService,
    ) {
        this.logger.info('PersonalityQuizOverlayComponent.constructor()');
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnInit() {
        console.log('PersonalityQuizOverlayComponent.ngOnInit()');
    }

    onItemClick(index: number) {
        // this.menuControllerService.select(index);
    }

    private async handleAnswer(selectedIndex: number) {
        try {
            await this.databaseService.saveQuizAnswer(
                this.currentQuestion.key,
                selectedIndex,
            );

            if (this.currentQuestionIndex < this.questions.length - 1) {
                this.currentQuestionIndex++;
                this.cdr.markForCheck();
            } else {
                // Get all answers for processing
                const allAnswers = await this.databaseService.getQuizAnswers();
                this.logger.info('Quiz completed, all answers:', allAnswers);
                const currentScene = this.sceneService.getCurrentScene();
                if (currentScene?.scene.key === Scenes.PersonalityQuiz) {
                    (currentScene as PersonalityQuizScene).changeScene();
                } else {
                    this.logger.error('this should never happen');
                }
            }
        } catch (error) {
            this.logger.error('Failed to save answer:', error);
        }
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
