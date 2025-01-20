import { Scene } from 'phaser';
import { BehaviorSubject } from 'rxjs';

// Only track UI-relevant input states
interface UIInputState {
    menuNavigation: {
        up: boolean;
        down: boolean;
        select: boolean;
        cancel: boolean;
    };
}

export class PhaserInputManager {
    private scene: Scene;
    private pad?: Phaser.Input.Gamepad.Gamepad;

    // Only emit UI-specific states to Angular
    private uiState$ = new BehaviorSubject<UIInputState>({
        menuNavigation: {
            up: false,
            down: false,
            select: false,
            cancel: false,
        },
    });

    private lastState: UIInputState = {
        menuNavigation: {
            up: false,
            down: false,
            select: false,
            cancel: false,
        },
    };

    constructor(scene: Scene) {
        this.scene = scene;
        this.setupGamepad();
    }

    public isGamepadAvailable(): boolean {
        return (
            !!this.scene.input.gamepad?.enabled &&
            this.scene.input.gamepad?.total > 0
        );
    }

    public getActiveGamepad(): Phaser.Input.Gamepad.Gamepad | undefined {
        return this.scene.input.gamepad?.pad1;
    }

    private setupGamepad() {
        if (!this.scene.input.gamepad) {
            console.warn('Gamepad input not available');
            return;
        }

        // Check if a gamepad is already connected
        if (
            this.scene.input.gamepad?.total &&
            this.scene.input.gamepad.total > 0
        ) {
            this.pad = this.scene.input.gamepad.pad1;
            console.log('Gamepad already connected:', this.pad);
        }

        // Listen for new connections
        this.scene.input.gamepad?.on(
            'connected',
            (pad: Phaser.Input.Gamepad.Gamepad) => {
                console.log('Gamepad connected:', pad);
                this.pad = pad;
            },
        );

        this.scene.input.gamepad?.on('disconnected', () => {
            console.log('Gamepad disconnected');
            this.pad = undefined;
        });

        // Debug log gamepad status
        console.log('Gamepad setup complete:', {
            enabled: this.scene.input.gamepad?.enabled,
            total: this.scene.input.gamepad?.total,
            pad1: this.scene.input.gamepad?.pad1,
        });

        // Update UI state when relevant buttons are pressed
        this.scene.events.on('update', () => {
            const activePad = this.scene.input.gamepad?.pad1;
            if (activePad?.connected) {
                const newState = {
                    menuNavigation: {
                        up: activePad.up || activePad.leftStick.y < -0.5,
                        down: activePad.down || activePad.leftStick.y > 0.5,
                        select: activePad.A,
                        cancel: activePad.B,
                    },
                };

                // Only emit if state actually changed
                if (!this.isStateEqual(newState, this.lastState)) {
                    this.lastState = newState;
                    this.uiState$.next(newState);
                }
            }
        });
    }

    private isStateEqual(state1: UIInputState, state2: UIInputState): boolean {
        return (
            state1.menuNavigation.up === state2.menuNavigation.up &&
            state1.menuNavigation.down === state2.menuNavigation.down &&
            state1.menuNavigation.select === state2.menuNavigation.select &&
            state1.menuNavigation.cancel === state2.menuNavigation.cancel
        );
    }

    // For game controls, use Phaser's input system directly
    public getGameInput() {
        return {
            movement: {
                x: this.getHorizontalMovement(),
                y: this.getVerticalMovement(),
            },
            action: this.isActionPressed(),
            menu: this.isMenuPressed(),
        };
    }

    private getHorizontalMovement(): number {
        let x = 0;

        if (
            this.scene.input.keyboard?.addKey('LEFT').isDown ||
            this.scene.input.keyboard?.addKey('A').isDown
        ) {
            x -= 1;
        }
        if (
            this.scene.input.keyboard?.addKey('RIGHT').isDown ||
            this.scene.input.keyboard?.addKey('D').isDown
        ) {
            x += 1;
        }

        if (this.pad) {
            if (Math.abs(this.pad.leftStick.x) > 0.1) {
                x = this.pad.leftStick.x;
            }
            if (this.pad.left) x -= 1;
            if (this.pad.right) x += 1;
        }

        return x;
    }

    private getVerticalMovement(): number {
        let y = 0;

        if (
            this.scene.input.keyboard?.addKey('UP').isDown ||
            this.scene.input.keyboard?.addKey('W').isDown
        ) {
            y -= 1;
        }
        if (
            this.scene.input.keyboard?.addKey('DOWN').isDown ||
            this.scene.input.keyboard?.addKey('S').isDown
        ) {
            y += 1;
        }

        if (this.pad) {
            if (Math.abs(this.pad.leftStick.y) > 0.1) {
                y = this.pad.leftStick.y;
            }
            if (this.pad.up) y -= 1;
            if (this.pad.down) y += 1;
        }

        return y;
    }

    private isActionPressed(): boolean {
        return (
            this.scene.input.keyboard?.addKey('SPACE').isDown ||
            (this.pad?.A ?? false)
        );
    }

    private isMenuPressed(): boolean {
        return (
            this.scene.input.keyboard?.addKey('ESC').isDown ||
            (this.pad?.B ?? false)
        );
    }

    // For Angular UI components
    public getUIState() {
        return this.uiState$.asObservable();
    }

    public destroy() {
        this.uiState$.complete();
        this.scene.events.off('update');
        // Phaser will handle cleaning up the gamepad listeners
    }
}
