import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, Subject, Subscription } from 'rxjs';
import { Scene } from 'phaser';
import { InputManagerService } from '@core/services/input/input-manager/input-manager.service';
import { MenuOption } from '@shared/components/menu/menu-option.model';
import { SceneService } from '@core/services/scene/scene.service';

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
    // We no longer use the extra subjects (currentIndex$$, menuSelection$$) for UI state.
    // Instead, we rely on selectedIndexSubject and currentMenuSubject.
    private subscription = new Subscription();
    private state: MenuState | null = null;
    private isTransitioning = false;

    // Stack holding nested menus. The top is the active menu.
    private menuStack: MenuOption[][] = [];

    // Observables for the current menu and selected index.
    private currentMenuSubject = new BehaviorSubject<MenuOption[]>([]);
    public currentMenu$: Observable<MenuOption[]> =
        this.currentMenuSubject.asObservable();

    private selectedIndexSubject = new BehaviorSubject<number>(0);
    public selectedIndex$: Observable<number> =
        this.selectedIndexSubject.asObservable();

    // An observable for when an option is confirmed (if needed).
    private menuSelectionSubject = new Subject<MenuOption>();
    public menuSelection$: Observable<MenuOption> =
        this.menuSelectionSubject.asObservable();

    constructor(
        private inputManagerService: InputManagerService,
        private sceneService: SceneService,
    ) {}

    initialize(scene: Scene, menuLength: number, axisThreshold: number = 0.2) {
        this.clear(); // Cleanup any existing state
        this.isTransitioning = false;
        // Set up the state; note that menuLength should reflect the current menu count.
        this.state = {
            selectedIndex: 0,
            menuLength: menuLength,
            isHoldingDirection: false,
            holdDelayTimeoutId: null,
            holdRepeatIntervalId: null,
            lastY: 0,
        };

        this.setupInputActions();
        this.setupInput(axisThreshold);
        this.selectedIndexSubject.next(0);
    }

    /** Opens a new (root) menu. */
    openMenu(menu: MenuOption[]): void {
        this.menuStack = [menu];
        // Update the menu length in state.
        if (this.state) {
            this.state.menuLength = menu.length;
        }
        this.currentMenuSubject.next(menu);
        this.selectedIndexSubject.next(0);
    }

    /** Drill down or execute the current option. */
    selectCurrent(): void {
        const currentMenu = this.menuStack[this.menuStack.length - 1];
        const selected = currentMenu[this.selectedIndexSubject.value];
        if (!selected) {
            return;
        }
        if (selected.submenu && selected.submenu.length) {
            this.menuStack.push(selected.submenu);
            if (this.state) {
                this.state.menuLength = selected.submenu.length;
            }
            this.currentMenuSubject.next(selected.submenu);
            this.selectedIndexSubject.next(0);
        } else if (selected.action) {
            selected.action();
            this.menuSelectionSubject.next(selected);
        }
    }

    /** Go back one level (if possible). */
    back(): void {
        if (this.menuStack.length > 1) {
            this.menuStack.pop();
            const previous = this.menuStack[this.menuStack.length - 1];
            if (this.state) {
                this.state.menuLength = previous.length;
                // Also reset the hold state so that the next input isn’t skipped.
                this.state.isHoldingDirection = false;
                this.state.holdDelayTimeoutId = null;
                this.state.holdRepeatIntervalId = null;
                this.state.selectedIndex = 0;
            }
            this.currentMenuSubject.next(previous);
            this.selectedIndexSubject.next(0);
        }
    }

    /** Change the selected index (for keyboard/gamepad navigation). */
    navigate(direction: number): void {
        if (!this.state) return;
        const currentMenu = this.menuStack[this.menuStack.length - 1];
        const newIndex =
            (this.state.selectedIndex + direction + currentMenu.length) %
            currentMenu.length;
        this.state.selectedIndex = newIndex;
        this.selectedIndexSubject.next(newIndex);

        this.sceneService
            .getCurrentScene()
            ?.sound.play('menuSelect', { volume: 0.1 });
        // const preloader = currentScene?.scene.get(Scenes.Preloader);
        // if (preloader) {
        //     preloader.sound.play('menuSelect', { volume: 0.1 });
        // } else {
        //     // this.logger.error('this should never happen');
        // }
    }

    /** Immediately set the selected index (for example on mouse hover). */
    setSelectedIndex(index: number): void {
        if (this.state) {
            this.state.selectedIndex = index;
        }
        this.selectedIndexSubject.next(index);
    }

    private setupInput(axisThreshold: number) {
        // Subscribe to button events from the input manager.
        this.subscription.add(
            this.inputManagerService.getButtonEvents().subscribe(event => {
                if (!this.state || this.isTransitioning) return;

                if (event.type === 'down') {
                    switch (event.action) {
                        case 'menuUp':
                            this.navigate(-1);
                            // Optionally play a sound here.
                            break;
                        case 'menuDown':
                            this.navigate(1);
                            // Optionally play a sound here.
                            break;
                        case 'select':
                            this.selectCurrent();
                            // Optionally play a click sound.
                            break;
                        case 'back': // add this case!
                            this.back();
                            this.clearHold(); // clear any leftover hold state so next input is active immediately
                            break;
                    }
                }
            }),
        );

        // Subscribe to analog stick state.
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
        this.inputManagerService.registerAction('back', {
            keyboard: ['ESCAPE'],
            gamepad: { buttons: [1] }, // typically, gamepad B is button index 1
        });
        // You could also add a "back" action here if desired.
    }

    private handleAxisHeld(direction: 1 | -1): void {
        if (!this.state || this.state.isHoldingDirection) return;
        this.state.isHoldingDirection = true;
        this.navigate(direction);
        this.state.holdDelayTimeoutId = window.setTimeout(() => {
            this.state!.holdRepeatIntervalId = window.setInterval(() => {
                if (!this.state) return;
                if (
                    Math.abs(this.state.lastY) >= 0.2 &&
                    Math.sign(this.state.lastY) === direction
                ) {
                    this.navigate(direction);
                } else {
                    this.clearHold();
                }
            }, 100);
        }, 300);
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

    private clear() {
        this.isTransitioning = true;
        if (this.state) {
            this.clearHold();
            this.state = null;
        }
        this.subscription.unsubscribe();
        this.subscription = new Subscription();
    }
}
