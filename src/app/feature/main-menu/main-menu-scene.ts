import { Scene } from 'phaser';
import { AppEvents, EventBus } from '../../shared/events';
import { UserService } from '../../core/services/user/user.service';
import { Subject, Subscription } from 'rxjs';
import {
    DEADZONE,
    InputManager,
} from '../../shared/input-manager/input-manager';

export class MainMenuScene extends Scene {
    private readonly destroy$ = new Subject<void>();
    private inputManager: InputManager;
    private selectedIndex = 0;
    private inputSubscription?: Subscription;
    private canMoveButtons = true; // For d-pad/keyboard
    // Track the current hold state of the axis
    private readonly HELD_DELAY = 300; // Wait 300 ms after first press before repeating
    private readonly HELD_REPEAT = 150; // Then repeat every 150 ms
    private readonly AXIS_THRESHOLD = 0.2; // Must push beyond ±0.3 to count as up/down

    private isHoldingDirection = false;
    private holdTimer: number | null = null;
    private holdDelayTimeoutId: number | null = null;
    private holdRepeatIntervalId: number | null = null;

    private lastY = 0;

    // Store the event handler reference
    private menuItemSelectedHandler: (index: number) => void;

    constructor(private userService: UserService) {
        super('MainMenu');
        this.inputManager = InputManager.getInstance();

        this.menuItemSelectedHandler = (index: number) => {
            this.selectedIndex = index;
            this.handleMenuSelection();
        };
    }

    preload() {
        this.load.image(
            'menuBackground',
            'assets/background/main-menu-bg/8.jpeg',
        );
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    create() {
        // Initialize input manager for this scene
        this.inputManager.initialize(this);
        this.setupInputs();
        EventBus.on(AppEvents.MENU_ITEM_SELECTED, this.menuItemSelectedHandler);

        this.inputSubscription = new Subscription();

        this.inputSubscription.add(
            this.inputManager.getButtonEvents().subscribe(event => {
                if (event.type === 'down') {
                    switch (event.action) {
                        case 'menuUp':
                            if (this.canMoveButtons) {
                                this.navigateMenu(-1);
                                this.canMoveButtons = false;
                            }
                            break;
                        case 'menuDown':
                            if (this.canMoveButtons) {
                                this.navigateMenu(1);
                                this.canMoveButtons = false;
                            }
                            break;
                        case 'select':
                            this.handleMenuSelection();
                            break;
                    }
                } else if (event.type === 'up') {
                    // Reset button movement flags on release
                    if (
                        event.action === 'menuUp' ||
                        event.action === 'menuDown'
                    ) {
                        this.canMoveButtons = true;
                    }
                }
            }),
        );

        // Handle analog stick movement
        this.inputSubscription.add(
            this.inputManager.getAnalogState().subscribe(state => {
                // Always update our class property with the *latest* y-axis
                this.lastY = state.leftStick.y;
                console.log('lastY', this.lastY);

                // Then check if we're outside ±threshold
                if (this.lastY >= this.AXIS_THRESHOLD) {
                    // We're in "down" zone
                    this.handleAxisHeld(+1);
                } else if (this.lastY <= -this.AXIS_THRESHOLD) {
                    // We're in "up" zone
                    this.handleAxisHeld(-1);
                } else {
                    // We are within the dead zone
                    this.clearHold();
                }
            }),
        );

        this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            'menuBackground',
        );

        this.sound.play('menuTheme', {
            loop: true,
            volume: 0.05,
        });

        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    private handleAxisHeld(direction: 1 | -1): void {
        if (!this.isHoldingDirection) {
            this.isHoldingDirection = true;

            // Fire one immediate press
            this.navigateMenu(direction);

            // Start timeout for the "held" delay
            this.holdDelayTimeoutId = window.setTimeout(() => {
                // Then start the repeating interval
                this.holdRepeatIntervalId = window.setInterval(() => {
                    // Check this.lastY each time
                    if (direction === 1) {
                        if (this.lastY >= this.AXIS_THRESHOLD) {
                            console.log('lastYOHNO', this.lastY);
                            this.navigateMenu(+1);
                        } else {
                            this.clearHold();
                        }
                    } else {
                        if (this.lastY <= -this.AXIS_THRESHOLD) {
                            this.navigateMenu(-1);
                        } else {
                            this.clearHold();
                        }
                    }
                }, this.HELD_REPEAT);
            }, this.HELD_DELAY);
        }
    }

    private clearHold(): void {
        // Clear the interval if present
        if (this.holdRepeatIntervalId !== null) {
            window.clearInterval(this.holdRepeatIntervalId);
            this.holdRepeatIntervalId = null;
        }
        // Clear the initial delay timeout if present
        if (this.holdDelayTimeoutId !== null) {
            window.clearTimeout(this.holdDelayTimeoutId);
            this.holdDelayTimeoutId = null;
        }
        this.isHoldingDirection = false;
    }

    private setupInputs(): void {
        // D-pad and keyboard inputs
        this.inputManager.registerAction('menuUp', {
            keyboard: ['UP', 'W'],
            gamepad: {
                buttons: [12],
            },
        });

        this.inputManager.registerAction('menuDown', {
            keyboard: ['DOWN', 'S'],
            gamepad: {
                buttons: [13],
            },
        });

        this.inputManager.registerAction('select', {
            keyboard: ['ENTER', 'SPACE'],
            gamepad: {
                buttons: [0],
            },
        });
    }

    private navigateMenu(direction: number): void {
        const menuLength = 3;
        this.selectedIndex =
            (this.selectedIndex + direction + menuLength) % menuLength;
        EventBus.emit(AppEvents.MENU_SELECTION_CHANGED, this.selectedIndex);
    }

    private handleMenuSelection(): void {
        this.changeScene();
    }

    destroy() {
        EventBus.off(
            AppEvents.MENU_ITEM_SELECTED,
            this.menuItemSelectedHandler,
        );
        this.inputSubscription?.unsubscribe();
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene(): void {
        this.destroy();
        const hasPokemon = this.userService.hasPokemon();
        this.sound.stopAll();
        // todo
        this.scene.start(hasPokemon ? 'HubWorld' : 'PersonalityQuiz');
    }
}
