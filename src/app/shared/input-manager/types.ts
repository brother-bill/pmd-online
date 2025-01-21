export enum InputDevice {
    KEYBOARD = 'keyboard',
    GAMEPAD = 'gamepad',
    TOUCH = 'touch',
}

export interface InputConfig {
    keyboard?: string[];
    gamepad?: {
        buttons?: number[];
        axes?: {
            index: number;
            direction: -1 | 1;
            threshold: number;
        }[];
    };
}

export interface ButtonEvent {
    type: 'down' | 'up';
    action: string;
    device: InputDevice;
    timestamp: number;
}

export interface AnalogState {
    leftStick: { x: number; y: number };
    rightStick: { x: number; y: number };
    triggers: { left: number; right: number };
}
