import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { EventBus, AppEvents } from '../../../events';

@Component({
    selector: 'app-dungeon-result-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- Clear: no interstitial — the expedition-results dialog opens
             immediately (auto-fired below); only defeat keeps this screen -->
        @if (isFail()) {
        <div class="result-overlay fail">
            <div class="result-content">
                <h2 class="result-title">You were defeated...</h2>
                <p class="result-floor">Floor B{{ store.floorNumber() }}F</p>
                <button class="result-button" (click)="returnToHub()">Return</button>
            </div>
        </div>
        }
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
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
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
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(16px * var(--ui-font-scale, 1));
                padding: 8px 32px;
                background: rgba(255, 255, 255, 0.15);
                color: white;
                border: var(--hud-panel-border);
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
    private autoFired = false;

    constructor() {
        // A WIN goes straight to the rewards dialog — the "Dungeon
        // Complete! [Continue]" interstitial was one click of nothing
        effect(() => {
            const reason = this.store.endReason();
            if (reason && reason !== 'defeat' && !this.autoFired) {
                this.autoFired = true;
                queueMicrotask(() => this.returnToHub());
            }
        });
    }

    protected isFail(): boolean {
        return this.store.endReason() === 'defeat';
    }

    protected returnToHub(): void {
        EventBus.emit(AppEvents.RETURN_TO_HUB, {} as Record<string, never>);
    }
}
