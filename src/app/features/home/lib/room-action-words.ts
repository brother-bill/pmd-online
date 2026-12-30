import type { InputDevice } from '../../../core/services/input/input-device.service';
import type { PackRoomAction } from '../view-3d/rooms/pack-room';

/** What the pad's two buttons are called, for the words that name them. */
export interface PadNames {
    readonly use: string;
    readonly back: string;
}

/** What a press would do, and how, in the words of the device in hand. */
export function roomActionWords(action: PackRoomAction, device: InputDevice, pad: () => PadNames, t: (key: string, params?: Record<string, string>) => string): string {
    switch (device) {
        case 'touch': return t(`packRooms.tap.${action}`);
        case 'gamepad': return t(`packRooms.pad.${action}`, { ...pad() });
        default: return t(`packRooms.use.${action}`);
    }
}
