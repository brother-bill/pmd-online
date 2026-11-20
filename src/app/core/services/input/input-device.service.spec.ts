import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { InputBindingsService } from './input-bindings.service';
import { InputDeviceService, boundPromptLabel, formatBoundPrompt } from './input-device.service';
import { enInstant } from '../../../../testing/en-pack';

const DUALSENSE = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const PRO_CONTROLLER = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';

function pad(buttons: number[] = [], axes = [0, 0], index = 0, id = `controller-${index}`): Gamepad {
    return {
        id, index, connected: true, axes,
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })),
    } as unknown as Gamepad;
}

describe('InputDeviceService', () => {
    let input: InputDeviceService;
    beforeEach(() => {
        localStorage.removeItem('pmd:input-bindings');
        TestBed.configureTestingModule({});
        input = TestBed.inject(InputDeviceService);
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        localStorage.removeItem('pmd:input-bindings');
    });

    it('switches on hardware buttons and either stick, not connection or drift', () => {
        input.observeGamepads([pad([], [0.05, -0.1])]);
        expect(input.device()).toBe('keyboard');
        input.observeGamepads([pad([LibGamepadButton.A])]);
        expect(input.device()).toBe('gamepad');
        input.use('keyboard');
        input.observeGamepads([pad([LibGamepadButton.A])]);
        expect(input.device()).toBe('keyboard'); // holding is not another press
        input.observeGamepads([pad()]);
        expect(input.device()).toBe('keyboard'); // releasing isn't a press either
        input.observeGamepads([pad([], [0.5, 0])]);
        expect(input.device()).toBe('gamepad');
        input.use('touch');
        input.observeGamepads([pad([], [0, 0, 0, -0.7])]);
        expect(input.device()).toBe('gamepad');
    });

    it('detects diagonal and gradual stick movement while rejecting jitter on a held stick', () => {
        input.observeGamepads([pad([], [0.12, 0.12])]);
        expect(input.device()).toBe('gamepad');
        input.use('keyboard');
        input.observeGamepads([pad([], [0.14, 0.14])]);
        expect(input.device()).toBe('keyboard');
        input.observeGamepads([pad([], [0.20, 0.20])]);
        expect(input.device()).toBe('keyboard');
        input.observeGamepads([pad([], [0.25, 0.25])]);
        expect(input.device()).toBe('gamepad');
    });

    it('keeps touch selected while hardware is idle and handles reconnects / multiple pads', () => {
        input.use('touch');
        input.observeGamepads([pad()]);
        expect(input.device()).toBe('touch');
        input.observeGamepads([pad(), pad([LibGamepadButton.X], [0, 0], 1)]);
        expect(input.device()).toBe('gamepad');
        input.observeGamepads([]);
        expect(input.device()).toBe('keyboard');
        input.observeGamepads([pad([LibGamepadButton.X], [0, 0], 1)]);
        expect(input.device()).toBe('gamepad');
    });

    it('observes captured keyboard, pointer and wheel input without mistaking pad-generated keys for keyboard', () => {
        const add = vi.spyOn(window, 'addEventListener');
        vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(123);
        const cancel = vi.spyOn(window, 'cancelAnimationFrame');
        const remove = vi.spyOn(window, 'removeEventListener');
        input.start();
        input.start();
        const listener = (name: string) => add.mock.calls.find(call => call[0] === name)![1] as EventListener;
        input.use('gamepad');
        listener('keydown')(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(input.device()).toBe('gamepad');
        listener('keydown')({ isTrusted: true } as KeyboardEvent);
        expect(input.device()).toBe('keyboard');
        listener('pointerdown')({ pointerType: 'touch' } as PointerEvent);
        expect(input.device()).toBe('touch');
        // Compatibility mouse events are never subscribed to.
        window.dispatchEvent(new MouseEvent('mousedown'));
        expect(input.device()).toBe('touch');
        listener('pointermove')({ pointerType: 'mouse' } as PointerEvent);
        expect(input.device()).toBe('keyboard');
        input.use('gamepad');
        listener('wheel')({ isTrusted: true } as WheelEvent);
        expect(input.device()).toBe('keyboard');
        expect(add.mock.calls.filter(call => call[0] === 'keydown')).toHaveLength(1);
        TestBed.resetTestingModule();
        expect(cancel).toHaveBeenCalledWith(123);
        for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel']) {
            expect(remove.mock.calls.some(call => call[0] === name)).toBe(true);
        }
    });

    it('renders live bindings for both worlds and omits unavailable/touch shortcuts', () => {
        const bindings = TestBed.inject(InputBindingsService);
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[E] Leave');
        input.use('gamepad');
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[Ⓧ] Leave');
        bindings.setBinding(INPUT_ACTIONS.HOME_INTERACT, { keys: ['k'], buttons: [LibGamepadButton.B] });
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[Ⓑ] Leave');
        input.use('keyboard');
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[K] Leave');
        input.use('touch');
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('Leave');
        input.use('gamepad');
        bindings.setBinding(INPUT_ACTIONS.HOME_INTERACT, { buttons: [] });
        expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('Leave');
    });

    it("hands back a bound prompt's words without the binding, for a surface that draws the key itself", () => {
        // Every shape boundPrompt writes, on every device, comes apart again.
        for (const device of ['keyboard', 'gamepad', 'touch'] as const) {
            input.use(device);
            expect(boundPromptLabel(input.boundPrompt('Your Door', INPUT_ACTIONS.HOME_INTERACT))).toBe('Your Door');
        }
        expect(boundPromptLabel(formatBoundPrompt(']', 'Sit'))).toBe('Sit');
        expect(boundPromptLabel('[Shift+E] Leave [now]')).toBe('Leave [now]');
        // Words in no bound shape are left as they are.
        expect(boundPromptLabel('For sale: plot 3')).toBe('For sale: plot 3');
        expect(boundPromptLabel('[E]Door')).toBe('[E]Door');
        expect(formatBoundPrompt('', 'Leave')).toBe('Leave');
    });

    describe('the pad in hand names its own buttons', () => {
        const say = (key: string, params?: object) => enInstant(key, params as Record<string, unknown>);

        it('is Xbox before any pad is pressed, and for a pad of unknown make', () => {
            expect(input.padFamily()).toBe('xbox');
            input.observeGamepads([pad([], [0, 0], 0, DUALSENSE)]);
            expect(input.padFamily()).toBe('xbox'); // connected is not pressed
            input.observeGamepads([pad([LibGamepadButton.A], [0, 0], 0, 'USB Gamepad')]);
            expect(input.padFamily()).toBe('xbox');
            expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[Ⓧ] Leave');
        });

        it('PlayStation: the prompt prints □ and the hint says "Square button"', () => {
            input.observeGamepads([pad([LibGamepadButton.A], [0, 0], 0, DUALSENSE)]);
            expect(input.padFamily()).toBe('playstation');
            expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[□] Leave');
            expect(input.binding(INPUT_ACTIONS.DIALOG_TAB_PREV)).toBe('L1');
            expect(input.padGlyph(LibGamepadButton.A)).toBe('✕');
            expect(input.spokenBinding(INPUT_ACTIONS.HOME_INTERACT, say)).toBe('Square button');
            expect(input.spokenBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, say)).toBe('R2 button');
        });

        it('Nintendo: index 0 is B, so the bottom button prints and reads as B', () => {
            input.observeGamepads([pad([], [0.6, 0], 0, PRO_CONTROLLER)]); // a stick push counts too
            expect(input.padFamily()).toBe('nintendo');
            expect(input.padGlyph(LibGamepadButton.A)).toBe('Ⓑ');
            expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[Ⓨ] Leave');
            expect(input.binding(INPUT_ACTIONS.DIALOG_TAB_NEXT)).toBe('R');
            expect(input.spokenShortcut([], [LibGamepadButton.A, LibGamepadButton.B], say)).toBe('B button or A button');
        });

        it('Xbox: the names every prompt said before', () => {
            input.observeGamepads([pad([LibGamepadButton.B], [0, 0], 0, XBOX)]);
            expect(input.padFamily()).toBe('xbox');
            expect(input.boundPrompt('Leave', INPUT_ACTIONS.HOME_INTERACT)).toBe('[Ⓧ] Leave');
            expect(input.spokenBinding(INPUT_ACTIONS.DIALOG_TAB_PREV, say)).toBe('Left bumper (LB)');
        });

        it('follows the pad last pressed, and keeps it across keys and touch', () => {
            const dualSense = (buttons: number[]) => pad(buttons, [0, 0], 0, DUALSENSE);
            const switchPad = (buttons: number[]) => pad(buttons, [0, 0], 1, PRO_CONTROLLER);
            input.observeGamepads([dualSense([LibGamepadButton.A]), switchPad([])]);
            expect(input.padFamily()).toBe('playstation');
            input.observeGamepads([dualSense([LibGamepadButton.A]), switchPad([LibGamepadButton.X])]);
            expect(input.padFamily()).toBe('nintendo'); // the DualSense's A is only held
            input.use('keyboard');
            expect(input.padFamily()).toBe('nintendo');
            expect(input.spokenBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, say)).toBe(input.binding(INPUT_ACTIONS.DIALOG_PAGE_NEXT));
            input.use('touch');
            expect(input.spokenBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, say)).toBe('');
        });

        it('says nothing for an action with no pad route', () => {
            TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.HOME_INTERACT, { buttons: [] });
            input.observeGamepads([pad([LibGamepadButton.A], [0, 0], 0, DUALSENSE)]);
            expect(input.spokenBinding(INPUT_ACTIONS.HOME_INTERACT, say)).toBe('');
        });
    });
});
