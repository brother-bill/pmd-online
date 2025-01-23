import {
    BehaviorSubject,
    Subject,
    Observable,
    distinctUntilChanged,
} from 'rxjs';
import { InputConfig, InputDevice, AnalogState, ButtonEvent } from './types';
import { Scene } from 'phaser';
import { Injectable } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class InputService {
    private currentScene?: Scene;
    private gamepad?: Phaser.Input.Gamepad.Gamepad;
    private actionMappings = new Map<string, InputConfig>();
    private inputLock = false;
    private inputLockTimeout: number | null = null;

    private analogState$ = new BehaviorSubject<AnalogState>({
        leftStick: { x: 0, y: 0 },
        rightStick: { x: 0, y: 0 },
        triggers: { left: 0, right: 0 },
    });

    private buttonEvents$ = new Subject<ButtonEvent>();

    private constructor() {}

    public initialize(scene: Scene): void {
        this.cleanup();
        this.currentScene = scene;
        this.setupGamepad();
        this.setupKeyboard();

        scene.events.on('update', this.updateAnalogInputs, this);
        scene.events.once('shutdown', () => this.cleanup());
        scene.events.once('destroy', () => this.cleanup());
    }

    private setupGamepad(): void {
        const gamepadPlugin = this.currentScene?.input.gamepad;
        if (!gamepadPlugin) return;

        if (gamepadPlugin.total > 0) {
            console.log('total > 0');
            this.gamepad = gamepadPlugin.pad1;
        }

        gamepadPlugin.on('connected', (pad: Phaser.Input.Gamepad.Gamepad) => {
            console.log('connected');
            this.gamepad = pad;
        });

        gamepadPlugin.on(
            'disconnected',
            (pad: Phaser.Input.Gamepad.Gamepad) => {
                console.log('disconnected');
                if (this.gamepad === pad) {
                    this.gamepad = undefined;
                }
            },
        );

        gamepadPlugin.on(
            'down',
            (
                pad: Phaser.Input.Gamepad.Gamepad,
                button: Phaser.Input.Gamepad.Button,
            ) => {
                console.log('down');
                if (!this.inputLock) {
                    this.processButtonEvent(
                        'down',
                        button.index,
                        InputDevice.GAMEPAD,
                    );
                }
            },
        );

        gamepadPlugin.on(
            'up',
            (
                pad: Phaser.Input.Gamepad.Gamepad,
                button: Phaser.Input.Gamepad.Button,
            ) => {
                this.processButtonEvent(
                    'up',
                    button.index,
                    InputDevice.GAMEPAD,
                );
                this.releaseInputLock();
            },
        );
    }

    private setupKeyboard(): void {
        const keyboard = this.currentScene?.input.keyboard;
        if (!keyboard) return;

        keyboard.on('keydown', (event: KeyboardEvent) => {
            if (!this.inputLock) {
                this.processButtonEvent(
                    'down',
                    event.key.toUpperCase(),
                    InputDevice.KEYBOARD,
                );
            }
        });

        keyboard.on('keyup', (event: KeyboardEvent) => {
            this.processButtonEvent(
                'up',
                event.key.toUpperCase(),
                InputDevice.KEYBOARD,
            );
            this.releaseInputLock();
        });
    }

    private processButtonEvent(
        type: 'down' | 'up',
        input: number | string,
        device: InputDevice,
    ): void {
        this.actionMappings.forEach((config, action) => {
            const isMatch =
                device === InputDevice.GAMEPAD
                    ? config.gamepad?.buttons?.includes(input as number)
                    : config.keyboard?.includes(input as string);

            if (isMatch) {
                if (type === 'down') {
                    this.inputLock = true;
                    // Auto-release lock after 300ms if no up event
                    this.inputLockTimeout = window.setTimeout(
                        () => this.releaseInputLock(),
                        300,
                    );
                }

                this.buttonEvents$.next({
                    type,
                    action,
                    device,
                    timestamp: Date.now(),
                });
            }
        });
    }

    private releaseInputLock(): void {
        this.inputLock = false;
        if (this.inputLockTimeout) {
            clearTimeout(this.inputLockTimeout);
            this.inputLockTimeout = null;
        }
    }

    private updateAnalogInputs = (): void => {
        if (!this.gamepad?.connected) return;

        const applyDeadzone = (
            value: number,
            deadzone: number = 0.15,
        ): number => (Math.abs(value) < deadzone ? 0 : value);

        const state: AnalogState = {
            leftStick: {
                x: applyDeadzone(this.gamepad.axes[0].value),
                y: applyDeadzone(this.gamepad.axes[1].value),
            },
            rightStick: {
                x: applyDeadzone(this.gamepad.axes[2].value),
                y: applyDeadzone(this.gamepad.axes[3].value),
            },
            triggers: {
                left: applyDeadzone(this.gamepad.buttons[6]?.value ?? 0),
                right: applyDeadzone(this.gamepad.buttons[7]?.value ?? 0),
            },
        };

        this.analogState$.next(state);
    };

    public getAnalogState(): Observable<AnalogState> {
        return this.analogState$
            .asObservable()
            .pipe(
                distinctUntilChanged(
                    (prev, curr) =>
                        JSON.stringify(prev) === JSON.stringify(curr),
                ),
            );
    }

    public getButtonEvents(): Observable<ButtonEvent> {
        return this.buttonEvents$.asObservable();
    }

    public registerAction(action: string, config: InputConfig): void {
        this.actionMappings.set(action, {
            keyboard: config.keyboard?.map(key => key.toUpperCase()),
            gamepad: config.gamepad,
        });
    }

    // todo-bt should lock movement when scene transitioning but no need to cleanup events everytime or better to cleanup everything?
    private cleanupGamepad(): void {
        const gamepadPlugin = this.currentScene?.input.gamepad;
        if (!gamepadPlugin) return;

        gamepadPlugin.off('connected');
        gamepadPlugin.off('disconnected');
        gamepadPlugin.off('down');
        gamepadPlugin.off('up');

        this.gamepad = undefined;
    }

    private cleanupKeyboard(): void {
        const keyboard = this.currentScene?.input.keyboard;
        if (!keyboard) return;

        keyboard.removeAllListeners('keydown');
        keyboard.removeAllListeners('keyup');
    }

    public cleanup(): void {
        if (this.currentScene) {
            this.cleanupGamepad();
            this.cleanupKeyboard();

            this.currentScene.events.off(
                'update',
                this.updateAnalogInputs,
                this,
            );
            this.currentScene = undefined;
        }
        this.actionMappings.clear();
        this.releaseInputLock();
    }
}
