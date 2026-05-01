import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { EventBus, AppEvents } from '../../../events';

@Component({
    selector: 'app-dungeon-result-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="result-overlay" [class.fail]="isFail()" [class.clear]="!isFail()">
            <div class="result-content">
                @if (isFail()) {
                <h2 class="result-title">You were defeated...</h2>
                <p class="result-floor">Floor B{{ store.floorNumber() }}F</p>
                } @else {
                <h2 class="result-title">Dungeon Complete!</h2>
                <p class="result-floor">Cleared B{{ store.floorNumber() }}F</p>
                }
                <button class="result-button" (click)="returnToHub()">
                    {{ isFail() ? 'Return' : 'Continue' }}
                </button>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: auto;
            }

            .result-overlay {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                animation: fadeIn 0.5s ease-out;
            }

            .result-overlay.fail {
                background: rgba(20, 0, 0, 0.85);
            }

            .result-overlay.clear {
                background: rgba(0, 15, 30, 0.85);
            }

            .result-content {
                text-align: center;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .result-title {
                font-size: calc(28px * var(--ui-font-scale, 1));
                margin: 0 0 16px 0;
            }

            .fail .result-title {
                color: #f44336;
            }

            .clear .result-title {
                color: #4caf50;
            }

            .result-floor {
                font-size: calc(18px * var(--ui-font-scale, 1));
                opacity: 0.8;
                margin: 0 0 32px 0;
            }

            .result-button {
                font-family: 'Pokemon-MD', sans-serif;
                font-size: calc(16px * var(--ui-font-scale, 1));
                padding: 8px 32px;
                background: rgba(255, 255, 255, 0.15);
                color: white;
                border: 2px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px;
                cursor: pointer;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .result-button:hover {
                background: rgba(255, 255, 255, 0.25);
            }

            @keyframes fadeIn {
                from {
                    opacity: 0;
                }
                to {
                    opacity: 1;
                }
            }
        `,
    ],
})
export class DungeonResultOverlayComponent {
    protected readonly store = inject(DungeonTurnStore);

    protected isFail(): boolean {
        return this.store.endReason() === 'defeat';
    }

    protected returnToHub(): void {
        EventBus.emit(AppEvents.RETURN_TO_HUB, {} as Record<string, never>);
    }
}
