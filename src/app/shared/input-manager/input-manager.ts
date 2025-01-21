import {
    BehaviorSubject,
    Subject,
    Observable,
    distinctUntilChanged,
} from 'rxjs';
import { InputConfig, InputDevice, AnalogState, ButtonEvent } from './types';
import { Scene } from 'phaser';

export const DEADZONE = 0.15;

export class InputManager {
    private static instance: InputManager;
    private currentScene?: Scene;
    private gamepad?: Phaser.Input.Gamepad.Gamepad;
    private actionMappings = new Map<string, InputConfig>();

    // Separate streams for different input types
    private analogState$ = new BehaviorSubject<AnalogState>({
        leftStick: { x: 0, y: 0 },
        rightStick: { x: 0, y: 0 },
        triggers: { left: 0, right: 0 },
    });

    private buttonEvents$ = new Subject<ButtonEvent>();

    private constructor() {}

    public static getInstance(): InputManager {
        if (!InputManager.instance) {
            InputManager.instance = new InputManager();
        }
        return InputManager.instance;
    }

    public initialize(scene: Scene): void {
        if (this.currentScene) {
            this.cleanup();
        }
        this.currentScene = scene;
        this.setupGamepadListeners();
        this.setupKeyboardListeners();

        // Only use update for analog inputs
        scene.events.on('update', this.updateAnalogInputs.bind(this), this);
        scene.events.once('shutdown', () => this.cleanup());
        scene.events.once('destroy', () => this.cleanup());
    }

    private setupGamepadListeners(): void {
        if (!this.currentScene?.input.gamepad) return;
        const gamepadPlugin = this.currentScene.input.gamepad;

        if (gamepadPlugin.total > 0) {
            console.log('Gamepad ALREADY connected:', gamepadPlugin.pad1);
            this.gamepad = gamepadPlugin.pad1;
        }

        gamepadPlugin.on('connected', (pad: Phaser.Input.Gamepad.Gamepad) => {
            console.log('Gamepad connected:', pad);
            this.gamepad = pad;
        });

        gamepadPlugin.on(
            'disconnected',
            (pad: Phaser.Input.Gamepad.Gamepad) => {
                if (this.gamepad === pad) {
                    this.gamepad = undefined;
                }
                console.log('Gamepad disconnected:', pad);
            },
        );

        gamepadPlugin.on(
            'down',
            (
                pad: Phaser.Input.Gamepad.Gamepad,
                button: Phaser.Input.Gamepad.Button,
            ) => {
                this.handleButtonEvent(
                    'down',
                    button.index,
                    InputDevice.GAMEPAD,
                );
            },
        );

        gamepadPlugin.on(
            'up',
            (
                pad: Phaser.Input.Gamepad.Gamepad,
                button: Phaser.Input.Gamepad.Button,
            ) => {
                this.handleButtonEvent('up', button.index, InputDevice.GAMEPAD);
            },
        );
    }

    private setupKeyboardListeners(): void {
        if (!this.currentScene?.input.keyboard) return;

        this.currentScene.input.keyboard.on(
            'keydown',
            (event: KeyboardEvent) => {
                this.handleButtonEvent(
                    'down',
                    event.key.toUpperCase(),
                    InputDevice.KEYBOARD,
                );
            },
        );

        this.currentScene.input.keyboard.on('keyup', (event: KeyboardEvent) => {
            this.handleButtonEvent(
                'up',
                event.key.toUpperCase(),
                InputDevice.KEYBOARD,
            );
        });
    }

    private handleButtonEvent(
        type: 'down' | 'up',
        input: number | string,
        device: InputDevice,
    ): void {
        this.actionMappings.forEach((config, action) => {
            if (
                (device === InputDevice.GAMEPAD &&
                    config.gamepad?.buttons?.includes(input as number)) ||
                (device === InputDevice.KEYBOARD &&
                    config.keyboard?.includes(input as string))
            ) {
                this.buttonEvents$.next({
                    type,
                    action,
                    device,
                    timestamp: Date.now(),
                });
            }
        });
    }

    private updateAnalogInputs(): void {
        if (!this.gamepad?.connected) return;

        const leftX = this.applyDeadzone(this.gamepad.axes[0].value);
        const leftY = this.applyDeadzone(this.gamepad.axes[1].value);
        const rightX = this.applyDeadzone(this.gamepad.axes[2].value);
        const rightY = this.applyDeadzone(this.gamepad.axes[3].value);

        const leftTriggerValue = this.gamepad.buttons[6]?.value ?? 0;
        const rightTriggerValue = this.gamepad.buttons[7]?.value ?? 0;
        const leftTrigger = this.applyDeadzone(leftTriggerValue);
        const rightTrigger = this.applyDeadzone(rightTriggerValue);

        this.analogState$.next({
            leftStick: { x: leftX, y: leftY },
            rightStick: { x: rightX, y: rightY },
            triggers: { left: leftTrigger, right: rightTrigger },
        });
    }

    public getAnalogState(): Observable<AnalogState> {
        return this.analogState$.pipe(
            distinctUntilChanged((prev, curr) =>
                this.areStatesEqual(prev, curr),
            ),
        );
    }

    private areStatesEqual(a: AnalogState, b: AnalogState): boolean {
        return (
            a.leftStick.x === b.leftStick.x &&
            a.leftStick.y === b.leftStick.y &&
            a.rightStick.x === b.rightStick.x &&
            a.rightStick.y === b.rightStick.y &&
            a.triggers.left === b.triggers.left &&
            a.triggers.right === b.triggers.right
        );
    }

    public getButtonEvents(): Observable<ButtonEvent> {
        return this.buttonEvents$.asObservable();
    }

    private applyDeadzone(value: number): number {
        return Math.abs(value) < DEADZONE ? 0 : value;
    }

    public registerAction(action: string, config: InputConfig): void {
        this.actionMappings.set(action, {
            keyboard: config.keyboard?.map(key => key.toUpperCase()),
            gamepad: config.gamepad,
        });
    }

    private cleanup(): void {
        if (this.currentScene) {
            this.currentScene.events.off(
                'update',
                this.updateAnalogInputs,
                this,
            );
            this.currentScene = undefined;
        }
        this.actionMappings.clear();
    }
}
