import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subject, Observable } from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';
import { SceneService } from '@core/services/scene/scene.service';
import { LoggerService } from '@core/services/logger/logger.service';

export enum InputDevice {
    KEYBOARD = 'keyboard',
    GAMEPAD = 'gamepad',
}

export interface AnalogState {
    leftStick: { x: number; y: number };
    rightStick: { x: number; y: number };
    triggers: { left: number; right: number };
}

export interface ButtonEvent {
    type: 'down' | 'up';
    action: string;
    device: InputDevice;
    timestamp: number;
}

export interface DeviceMapping {
    [key: string]: number;
}

export interface InputConfig {
    keyboard?: string[];
    gamepad?: {
        buttons?: number[];
        axes?: number[];
    };
}

@Injectable({
    providedIn: 'root',
})
export class InputManagerService {
    private readonly REPEAT_DELAY = 250; // ms
    private readonly DEADZONE = 0.15;
    private readonly LOCK_TIMEOUT = 300; // ms

    private gamepad?: Phaser.Input.Gamepad.Gamepad;
    private actionMappings = new Map<string, InputConfig>();
    private buttonLock: string[] = [];
    private inputIntervals: { [key: string]: number } = {};
    private lastInputDevice: InputDevice = InputDevice.KEYBOARD;

    private analogState$ = new BehaviorSubject<AnalogState>({
        leftStick: { x: 0, y: 0 },
        rightStick: { x: 0, y: 0 },
        triggers: { left: 0, right: 0 },
    });

    private buttonEvents$ = new Subject<ButtonEvent>();
    private sceneService = inject(SceneService);
    private logger = inject(LoggerService);

    constructor() {
        this.sceneService.getSceneChanges().subscribe(scene => {
            if (!scene) return;
            this.initialize(scene);
        });
    }

    public initialize(scene: Phaser.Scene | undefined): void {
        this.cleanup(scene);
        this.setupGamepad(scene);
        this.setupKeyboard(scene);

        scene?.events.once('shutdown', () => this.onSceneShutdown(scene));
        // scene?.events.once('destroy', () => this.cleanup(scene));
        scene?.events.on('update', this.updateAnalogInputs, this);
    }

    public registerAction(action: string, config: InputConfig): void {
        this.actionMappings.set(action, {
            keyboard: config.keyboard?.map(key => key.toUpperCase()),
            gamepad: config.gamepad,
        });
    }

    public getAnalogState(): Observable<AnalogState> {
        return this.analogState$.pipe(
            distinctUntilChanged(
                (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr),
            ),
        );
    }

    public getButtonEvents(): Observable<ButtonEvent> {
        return this.buttonEvents$.asObservable();
    }

    public getLastInputDevice(): InputDevice {
        return this.lastInputDevice;
    }

    private setupGamepad(scene: Phaser.Scene | undefined): void {
        if (!scene?.input.gamepad) return;

        const gamepadPlugin = scene.input.gamepad;

        if (gamepadPlugin.total > 0) {
            this.gamepad = gamepadPlugin.pad1;
        }

        gamepadPlugin.on('connected', (pad: Phaser.Input.Gamepad.Gamepad) => {
            this.logger.info('Gamepad connected:', pad.id);
            this.gamepad = pad;
        });

        gamepadPlugin.on(
            'disconnected',
            (pad: Phaser.Input.Gamepad.Gamepad) => {
                this.logger.info('Gamepad disconnected:', pad.id);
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
                this.lastInputDevice = InputDevice.GAMEPAD;
                if (!this.buttonLock.includes(String(button.index))) {
                    this.handleButtonDown(button.index, InputDevice.GAMEPAD);
                }
            },
        );

        gamepadPlugin.on(
            'up',
            (
                pad: Phaser.Input.Gamepad.Gamepad,
                button: Phaser.Input.Gamepad.Button,
            ) => {
                this.handleButtonUp(button.index, InputDevice.GAMEPAD);
            },
        );
    }

    private setupKeyboard(scene: Phaser.Scene | undefined): void {
        const keyboard = scene?.input.keyboard;
        if (!keyboard) return;

        keyboard.on('keydown', (event: KeyboardEvent) => {
            this.lastInputDevice = InputDevice.KEYBOARD;
            const key = event.key.toUpperCase();
            if (!this.buttonLock.includes(key)) {
                this.handleButtonDown(key, InputDevice.KEYBOARD);
            }
        });

        keyboard.on('keyup', (event: KeyboardEvent) => {
            this.handleButtonUp(event.key.toUpperCase(), InputDevice.KEYBOARD);
        });
    }

    private handleButtonDown(
        input: number | string,
        device: InputDevice,
    ): void {
        this.actionMappings.forEach((config, action) => {
            const isMatch =
                device === InputDevice.GAMEPAD
                    ? config.gamepad?.buttons?.includes(input as number)
                    : config.keyboard?.includes(input as string);

            if (isMatch) {
                this.buttonLock.push(String(input));
                this.buttonEvents$.next({
                    type: 'down',
                    action,
                    device,
                    timestamp: Date.now(),
                });

                // Set up repeat interval
                clearInterval(this.inputIntervals[action]);
                this.inputIntervals[action] = window.setInterval(() => {
                    if (this.buttonLock.includes(String(input))) {
                        this.buttonEvents$.next({
                            type: 'down',
                            action,
                            device,
                            timestamp: Date.now(),
                        });
                    } else {
                        clearInterval(this.inputIntervals[action]);
                    }
                }, this.REPEAT_DELAY);
            }
        });
    }

    private handleButtonUp(input: number | string, device: InputDevice): void {
        this.actionMappings.forEach((config, action) => {
            const isMatch =
                device === InputDevice.GAMEPAD
                    ? config.gamepad?.buttons?.includes(input as number)
                    : config.keyboard?.includes(input as string);

            if (isMatch) {
                const index = this.buttonLock.indexOf(String(input));
                if (index !== -1) {
                    this.buttonLock.splice(index, 1);
                }

                clearInterval(this.inputIntervals[action]);

                this.buttonEvents$.next({
                    type: 'up',
                    action,
                    device,
                    timestamp: Date.now(),
                });
            }
        });
    }

    private updateAnalogInputs = (): void => {
        if (!this.gamepad?.connected) return;

        const applyDeadzone = (value: number): number =>
            Math.abs(value) < this.DEADZONE ? 0 : value;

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

    private cleanup(scene: Phaser.Scene | undefined): void {
        this.cleanupGamepad(scene);
        this.cleanupKeyboard(scene);
        this.deactivateAllInputs();
    }

    private cleanupGamepad(scene: Phaser.Scene | undefined): void {
        const gamepadPlugin = scene?.input.gamepad;
        if (!gamepadPlugin) return;

        gamepadPlugin.off('connected');
        gamepadPlugin.off('disconnected');
        gamepadPlugin.off('down');
        gamepadPlugin.off('up');
        this.gamepad = undefined;
    }

    private cleanupKeyboard(scene: Phaser.Scene | undefined): void {
        const keyboard = scene?.input.keyboard;
        if (!keyboard) return;

        keyboard.removeAllListeners('keydown');
        keyboard.removeAllListeners('keyup');
    }

    private deactivateAllInputs(): void {
        Object.keys(this.inputIntervals).forEach(key => {
            clearInterval(this.inputIntervals[key]);
        });
        this.buttonLock = [];
        this.inputIntervals = {};
    }

    private onSceneShutdown(scene: Phaser.Scene): void {
        scene.events.off('update', this.updateAnalogInputs, this);
        this.deactivateAllInputs();
    }
}
