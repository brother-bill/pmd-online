import { Injectable } from '@angular/core';
import { Scene } from 'phaser';
import { Subscription } from 'rxjs';
import { AppEvents, EventBus } from '../../../../shared/events';
import { InputService } from './input.service';

interface MenuState {
    selectedIndex: number;
    menuLength: number;
    isHoldingDirection: boolean;
    holdDelayTimeoutId: number | null;
    holdRepeatIntervalId: number | null;
    lastY: number;
    subscription: Subscription;
    config: MenuInputConfig;
}

export interface MenuInputConfig {
    menuLength: number;
    axisThreshold?: number;
    heldDelay?: number;
    heldRepeat?: number;
}

@Injectable({
    providedIn: 'root',
})
export class MenuInputService {
    private menuStates = new Map<Scene, MenuState>();

    constructor(private inputService: InputService) {}

    setupMenuInput(scene: Scene, config: MenuInputConfig): void {
        // Cleanup any existing menu input for this scene
        this.cleanup(scene);

        const menuState: MenuState = {
            selectedIndex: 0,
            menuLength: config.menuLength,
            isHoldingDirection: false,
            holdDelayTimeoutId: null,
            holdRepeatIntervalId: null,
            lastY: 0,
            subscription: new Subscription(),
            config,
        };

        this.menuStates.set(scene, menuState);
        this.initializeInput(scene, menuState);
    }

    private initializeInput(scene: Scene, state: MenuState): void {
        this.inputService.initialize(scene);
        this.setupInputActions();

        // Button events subscription
        state.subscription.add(
            this.inputService.getButtonEvents().subscribe(event => {
                if (event.type === 'down') {
                    switch (event.action) {
                        case 'menuUp':
                            this.navigateMenu(state, -1);
                            break;
                        case 'menuDown':
                            this.navigateMenu(state, 1);
                            break;
                        case 'select':
                            EventBus.emit(
                                AppEvents.MENU_ITEM_SELECTED,
                                state.selectedIndex,
                            );
                            break;
                    }
                }
            }),
        );

        // Analog stick subscription
        state.subscription.add(
            this.inputService.getAnalogState().subscribe(analogState => {
                state.lastY = analogState.leftStick.y;
                const threshold = state.config.axisThreshold ?? 0.2;

                if (Math.abs(state.lastY) >= threshold) {
                    this.handleAxisHeld(state, state.lastY > 0 ? 1 : -1);
                } else {
                    this.clearHold(state);
                }
            }),
        );

        // Event bus subscription for menu item selection
        EventBus.on(AppEvents.MENU_ITEM_SELECTED, (index: number) => {
            state.selectedIndex = index;
        });
    }

    private setupInputActions(): void {
        this.inputService.registerAction('menuUp', {
            keyboard: ['UP', 'W'],
            gamepad: { buttons: [12] },
        });

        this.inputService.registerAction('menuDown', {
            keyboard: ['DOWN', 'S'],
            gamepad: { buttons: [13] },
        });

        this.inputService.registerAction('select', {
            keyboard: ['ENTER', 'SPACE'],
            gamepad: { buttons: [0] },
        });
    }

    private handleAxisHeld(state: MenuState, direction: 1 | -1): void {
        if (!state.isHoldingDirection) {
            state.isHoldingDirection = true;
            this.navigateMenu(state, direction);

            state.holdDelayTimeoutId = window.setTimeout(() => {
                state.holdRepeatIntervalId = window.setInterval(() => {
                    if (
                        Math.abs(state.lastY) >=
                            (state.config.axisThreshold ?? 0.2) &&
                        Math.sign(state.lastY) === direction
                    ) {
                        this.navigateMenu(state, direction);
                    } else {
                        this.clearHold(state);
                    }
                }, state.config.heldRepeat ?? 150);
            }, state.config.heldDelay ?? 300);
        }
    }

    private clearHold(state: MenuState): void {
        if (state.holdRepeatIntervalId) {
            window.clearInterval(state.holdRepeatIntervalId);
            state.holdRepeatIntervalId = null;
        }
        if (state.holdDelayTimeoutId) {
            window.clearTimeout(state.holdDelayTimeoutId);
            state.holdDelayTimeoutId = null;
        }
        state.isHoldingDirection = false;
    }

    private navigateMenu(state: MenuState, direction: number): void {
        state.selectedIndex =
            (state.selectedIndex + direction + state.menuLength) %
            state.menuLength;
        EventBus.emit(AppEvents.MENU_SELECTION_CHANGED, state.selectedIndex);
    }

    cleanup(scene: Scene): void {
        const state = this.menuStates.get(scene);
        if (state) {
            state.subscription.unsubscribe();
            this.clearHold(state);
            this.menuStates.delete(scene);
        }
        this.inputService.cleanup();
    }
}
