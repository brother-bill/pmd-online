import { Injectable } from '@angular/core';
import { Observable, Subject, Subscription } from 'rxjs';
import { Scene } from 'phaser';
import { InputManagerService } from '../input-manager/input-manager.service';

interface MenuState {
    selectedIndex: number;
    menuLength: number;
    isHoldingDirection: boolean;
    holdDelayTimeoutId: number | null;
    holdRepeatIntervalId: number | null;
    lastY: number;
}

@Injectable({
    providedIn: 'root',
})
export class MenuControllerService {
    private readonly menuSelection$$ = new Subject<number>();
    private readonly currentIndex$$ = new Subject<number>();
    private subscription = new Subscription();
    private state: MenuState | null = null;
    private isTransitioning = false; // Add this

    constructor(private inputManagerService: InputManagerService) {}

    initialize(scene: Scene, menuLength: number, axisThreshold: number = 0.2) {
        this.clear(); // Cleanup any existing state
        this.isTransitioning = false; // Reset transition lock

        this.state = {
            selectedIndex: 0,
            menuLength,
            isHoldingDirection: false,
            holdDelayTimeoutId: null,
            holdRepeatIntervalId: null,
            lastY: 0,
        };

        this.setupInputActions();
        this.setupInput(axisThreshold);
        this.currentIndex$$.next(0);
    }

    getSelectionEvents(): Observable<number> {
        return this.menuSelection$$.asObservable();
    }

    select(index: number): void {
        if (!this.state) return;
        this.state.selectedIndex = index;
        this.currentIndex$$.next(index);
        this.menuSelection$$.next(index);
    }

    getCurrentIndex(): Observable<number> {
        return this.currentIndex$$.asObservable();
    }

    private setupInput(axisThreshold: number) {
        // Button events subscription
        this.subscription.add(
            this.inputManagerService.getButtonEvents().subscribe(event => {
                if (!this.state || this.isTransitioning) return; // Add transition check

                if (event.type === 'down') {
                    switch (event.action) {
                        case 'menuUp':
                            this.navigateMenu(-1);
                            break;
                        case 'menuDown':
                            this.navigateMenu(1);
                            break;
                        case 'select':
                            this.menuSelection$$.next(this.state.selectedIndex);
                            break;
                    }
                }
            }),
        );

        // Analog stick subscription
        this.inputManagerService.getAnalogState().subscribe(analogState => {
            if (!this.state) return;

            this.state.lastY = analogState.leftStick.y;
            if (Math.abs(this.state.lastY) >= axisThreshold) {
                this.handleAxisHeld(this.state.lastY > 0 ? 1 : -1);
            } else {
                this.clearHold();
            }
        });
    }

    private setupInputActions(): void {
        this.inputManagerService.registerAction('menuUp', {
            keyboard: ['UP', 'W'],
            gamepad: { buttons: [12] },
        });

        this.inputManagerService.registerAction('menuDown', {
            keyboard: ['DOWN', 'S'],
            gamepad: { buttons: [13] },
        });

        this.inputManagerService.registerAction('select', {
            keyboard: ['ENTER', 'SPACE'],
            gamepad: { buttons: [0] },
        });
    }

    private handleAxisHeld(direction: 1 | -1): void {
        if (!this.state || this.state.isHoldingDirection) return;

        this.state.isHoldingDirection = true;
        this.navigateMenu(direction);

        this.state.holdDelayTimeoutId = window.setTimeout(() => {
            this.state!.holdRepeatIntervalId = window.setInterval(() => {
                if (!this.state) return;

                if (
                    Math.abs(this.state.lastY) >= 0.2 &&
                    Math.sign(this.state.lastY) === direction
                ) {
                    this.navigateMenu(direction);
                } else {
                    this.clearHold();
                }
            }, 150); // Fixed repeat interval
        }, 300); // Fixed initial delay
    }

    private clearHold(): void {
        if (!this.state) return;

        if (this.state.holdRepeatIntervalId) {
            window.clearInterval(this.state.holdRepeatIntervalId);
            this.state.holdRepeatIntervalId = null;
        }
        if (this.state.holdDelayTimeoutId) {
            window.clearTimeout(this.state.holdDelayTimeoutId);
            this.state.holdDelayTimeoutId = null;
        }
        this.state.isHoldingDirection = false;
    }

    private navigateMenu(direction: number): void {
        if (!this.state) return;

        this.state.selectedIndex =
            (this.state.selectedIndex + direction + this.state.menuLength) %
            this.state.menuLength;

        this.currentIndex$$.next(this.state.selectedIndex);
    }

    private clear() {
        this.isTransitioning = true; // Set lock during shutdown
        if (this.state) {
            this.clearHold();
            this.state = null;
        }
        this.subscription.unsubscribe();
        this.subscription = new Subscription();
    }
}
