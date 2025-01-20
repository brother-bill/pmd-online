import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export interface InputState {
    x: number;
    y: number;
    action: boolean;
    menu: boolean;
}

@Injectable({
    providedIn: 'root',
})
export class InputManagerService implements OnDestroy {
    private pad?: Phaser.Input.Gamepad.Gamepad;
    private inputConfig = {
        deadZone: 0.1,
    };

    private readonly inputState$ = new BehaviorSubject<InputState>({
        x: 0,
        y: 0,
        action: false,
        menu: false,
    });

    private keyState = {
        left: false,
        right: false,
        up: false,
        down: false,
        action: false,
        menu: false,
    };

    constructor() {
        this.setupKeyboardListeners();
        this.setupGamepadListeners();
    }

    private setupKeyboardListeners(): void {
        window.addEventListener('keydown', this.handleKeyDown);
        window.addEventListener('keyup', this.handleKeyUp);
    }

    private setupGamepadListeners(): void {
        window.addEventListener('gamepadconnected', (e: GamepadEvent) => {
            console.log('Gamepad connected:', e.gamepad);
            this.pad = e.gamepad as any;
        });

        window.addEventListener('gamepaddisconnected', () => {
            console.log('Gamepad disconnected');
            this.pad = undefined;
        });

        // Poll gamepad state
        requestAnimationFrame(this.pollGamepad);
    }

    private handleKeyDown = (event: KeyboardEvent): void => {
        this.updateKeyState(event, true);
        this.updateInputState();
    };

    private handleKeyUp = (event: KeyboardEvent): void => {
        this.updateKeyState(event, false);
        this.updateInputState();
    };

    private updateKeyState(event: KeyboardEvent, isDown: boolean): void {
        switch (event.code) {
            case 'ArrowLeft':
            case 'KeyA':
                this.keyState.left = isDown;
                break;
            case 'ArrowRight':
            case 'KeyD':
                this.keyState.right = isDown;
                break;
            case 'ArrowUp':
            case 'KeyW':
                this.keyState.up = isDown;
                break;
            case 'ArrowDown':
            case 'KeyS':
                this.keyState.down = isDown;
                break;
            case 'Space':
                this.keyState.action = isDown;
                break;
            case 'Escape':
                this.keyState.menu = isDown;
                break;
        }
    }

    private pollGamepad = (): void => {
        if (this.pad) {
            const gamepads = navigator.getGamepads();
            const gamepad = gamepads[this.pad.index];

            if (gamepad) {
                this.updateInputStateFromGamepad(gamepad);
            }
        }
        requestAnimationFrame(this.pollGamepad);
    };

    private updateInputStateFromGamepad(gamepad: Gamepad): void {
        let x = 0;
        let y = 0;

        // Analog stick
        if (Math.abs(gamepad.axes[0]) > this.inputConfig.deadZone) {
            x += gamepad.axes[0];
        }
        if (Math.abs(gamepad.axes[1]) > this.inputConfig.deadZone) {
            y += gamepad.axes[1];
        }

        // D-pad
        if (gamepad.buttons[14].pressed) x -= 1; // left
        if (gamepad.buttons[15].pressed) x += 1; // right
        if (gamepad.buttons[12].pressed) y -= 1; // up
        if (gamepad.buttons[13].pressed) y += 1; // down

        const action = gamepad.buttons[0].pressed; // A button
        const menu = gamepad.buttons[9].pressed; // Start button

        this.inputState$.next({
            x: this.normalizeAxis(x),
            y: this.normalizeAxis(y),
            action,
            menu,
        });
    }

    private updateInputState(): void {
        let x = 0;
        let y = 0;

        if (this.keyState.left) x -= 1;
        if (this.keyState.right) x += 1;
        if (this.keyState.up) y -= 1;
        if (this.keyState.down) y += 1;

        this.inputState$.next({
            x: this.normalizeAxis(x),
            y: this.normalizeAxis(y),
            action: this.keyState.action,
            menu: this.keyState.menu,
        });
    }

    private normalizeAxis(value: number): number {
        if (value === 0) return 0;
        return value / Math.sqrt(value * value);
    }

    getInputState(): Observable<InputState> {
        return this.inputState$.asObservable();
    }

    ngOnDestroy(): void {
        window.removeEventListener('keydown', this.handleKeyDown);
        window.removeEventListener('keyup', this.handleKeyUp);
        this.inputState$.complete();
    }
}
