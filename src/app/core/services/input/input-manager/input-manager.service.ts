import { Injectable, inject } from '@angular/core';
import {
    BehaviorSubject,
    Subject,
    Observable,
    combineLatest,
    animationFrames,
    asyncScheduler,
} from 'rxjs';
import {
    buffer,
    distinctUntilChanged,
    filter,
    map,
    observeOn,
    shareReplay,
} from 'rxjs/operators';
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

    private gamepad$ = new BehaviorSubject<Phaser.Input.Gamepad.Gamepad | null>(
        null,
    );

    private actionMappings = new Map<string, InputConfig>();
    private buttonLock: string[] = [];
    private inputIntervals: { [key: string]: number } = {};
    private lastInputDevice: InputDevice = InputDevice.KEYBOARD;

    private analogState$: Observable<AnalogState> = combineLatest([
        animationFrames(),
        this.gamepad$,
    ]).pipe(
        map(([_, gamepad]) => {
            if (!gamepad || !gamepad.connected) {
                // Return a default neutral state
                return {
                    leftStick: { x: 0, y: 0 },
                    rightStick: { x: 0, y: 0 },
                    triggers: { left: 0, right: 0 },
                };
            }
            return {
                leftStick: {
                    x: this.applyDeadzone(gamepad.axes[0].value),
                    y: this.applyDeadzone(gamepad.axes[1].value),
                },
                rightStick: {
                    x: this.applyDeadzone(gamepad.axes[2].value),
                    y: this.applyDeadzone(gamepad.axes[3].value),
                },
                triggers: {
                    left: this.applyDeadzone(gamepad.buttons[6]?.value ?? 0),
                    right: this.applyDeadzone(gamepad.buttons[7]?.value ?? 0),
                },
            };
        }),
        distinctUntilChanged(
            (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr),
        ),
        observeOn(asyncScheduler),
        shareReplay(1),
    );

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
    }

    public registerAction(action: string, config: InputConfig): void {
        this.actionMappings.set(action, {
            keyboard: config.keyboard?.map(key => key.toUpperCase()),
            gamepad: config.gamepad,
        });
    }

    // Expose the analog state observable
    public getAnalogState(): Observable<AnalogState> {
        return this.analogState$;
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

        // If a gamepad is already connected, push it into the stream.
        if (gamepadPlugin.total > 0) {
            this.gamepad$.next(gamepadPlugin.pad1);
        }

        gamepadPlugin.on('connected', (pad: Phaser.Input.Gamepad.Gamepad) => {
            this.logger.info('Gamepad connected:', pad.id);
            this.gamepad$.next(pad);
        });

        gamepadPlugin.on(
            'disconnected',
            (pad: Phaser.Input.Gamepad.Gamepad) => {
                this.logger.info('Gamepad disconnected:', pad.id);
                // Only clear the gamepad if the disconnected pad is the current one.
                if (this.gamepad$.getValue() === pad) {
                    this.gamepad$.next(null);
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

    private applyDeadzone = (value: number): number =>
        Math.abs(value) < this.DEADZONE ? 0 : value;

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
        this.gamepad$.next(null);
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
        this.deactivateAllInputs();
    }
}
