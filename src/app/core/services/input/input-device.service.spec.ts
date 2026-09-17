import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { InputBindingsService } from './input-bindings.service';
import { InputDeviceService } from './input-device.service';

function pad(buttons: number[] = [], axes = [0, 0], index = 0): Gamepad {
    return {
        id: `controller-${index}`, index, connected: true, axes,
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
});
