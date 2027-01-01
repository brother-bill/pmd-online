import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UiSettingsService, touchDeckShown } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    ALL_INPUT_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    GLOBAL_ACTIONS,
    INPUT_ACTIONS,
    findBindingConflict,
} from '../../../../shared/config/input-bindings.config';
import { ACTION_LABEL_KEYS } from '../../../../shared/lib/controls-labels/controls-labels';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import { driveInputDevice, type InputDeviceDrive } from '../../../../../testing/input-device-drive';
import { TouchButtonsShortcutComponent } from './touch-buttons-shortcut.component';

const { showMs, fadeMs } = BALANCE.showTouchButtons;
const OFFER = 'story.settings.controls.touchButtons.show';

describe('the touch buttons shortcut (player report, owner 2026-12-23)', () => {
    let fixture: ComponentFixture<TouchButtonsShortcutComponent>;
    let settings: UiSettingsService;
    let drive: InputDeviceDrive;
    let current: Gamepad;
    const touchScreen = signal(true);
    const panes = signal(false);
    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');

    beforeEach(() => {
        vi.useFakeTimers();
        touchScreen.set(true);
        panes.set(false);
        current = fakeGamepad();
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [current] });
        TestBed.configureTestingModule({
            imports: [TouchButtonsShortcutComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: touchScreen, isPortraitTouch: signal(false) } },
                { provide: DialogService, useValue: { hasOpenPanes: panes } },
            ],
        });
        settings = TestBed.inject(UiSettingsService);
        drive = driveInputDevice();
        drive.touch();
        fixture = TestBed.createComponent(TouchButtonsShortcutComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else Reflect.deleteProperty(navigator, 'getGamepads');
    });

    /** What the shell reads: are the touch buttons on screen? */
    const up = () => touchDeckShown(settings.onScreenControls(), drive.service.isTouch(), settings.touchButtonsHidden());
    const offer = () => fixture.nativeElement.querySelector('[data-testid="show-touch-buttons"]') as HTMLButtonElement | null;
    const status = () => fixture.nativeElement.querySelector('[data-testid="touch-buttons-status"]').textContent.trim() as string;

    /** A hardware key: the device service hears it first, as in the app, then the page. */
    function key(name: string, options: KeyboardEventInit = {}, target: Element = document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options });
        if (!options.repeat) drive.keyDown(name);
        else drive.service.use('keyboard');
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }

    function tap(target: Element = document.body, pointerType = 'touch'): void {
        if (pointerType === 'touch') drive.touch();
        const event = new Event('pointerdown', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'pointerType', { value: pointerType });
        target.dispatchEvent(event);
        fixture.detectChanges();
        expect(event.defaultPrevented, 'a tap is only listened to').toBe(false);
    }

    const wait = (ms: number) => {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
    };

    it('ships as X, a global action with no pad button, named in Controls and on a key nothing else is bound to', () => {
        expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.TOUCH_BUTTONS]).toEqual({ keys: ['x'], buttons: [] });
        expect(GLOBAL_ACTIONS).toContain(INPUT_ACTIONS.TOUCH_BUTTONS);
        expect(ACTION_LABEL_KEYS[INPUT_ACTIONS.TOUCH_BUTTONS]).toBe('story.controls.action.touchButtons');
        expect(ALL_INPUT_ACTIONS.filter(action => DEFAULT_INPUT_BINDINGS[action].keys.includes('x'))).toEqual([INPUT_ACTIONS.TOUCH_BUTTONS]);
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.TOUCH_BUTTONS, { key: 'x' })).toBeNull();
    });

    it('hides the buttons on Auto, keeps them hidden through a tap, and shows them again with the same key', () => {
        expect(up()).toBe(true);
        expect(key('x').defaultPrevented).toBe(true);
        expect(settings.touchButtonsHidden()).toBe(true);
        expect(status()).toBe('story.settings.controls.touchButtons.hidden');
        tap();
        expect(up()).toBe(false);
        key('x');
        expect(settings.touchButtonsHidden()).toBe(false);
        expect(up()).toBe(true);
        expect(status()).toBe('story.settings.controls.touchButtons.shown');
        // Held down a little long, the key does not take them away again.
        key('x', { repeat: true });
        expect(up()).toBe(true);
        key('x');
        expect(settings.touchButtonsHidden()).toBe(true);
    });

    it('shows them when Auto had already put them away for another key', () => {
        key('w');
        expect(up()).toBe(false);
        key('x');
        expect(up()).toBe(true);
        expect(settings.touchButtonsHidden()).toBe(false);
    });

    it('hides them on Always too, and the key gives Always back', () => {
        settings.setOnScreenControls('always');
        key('w');
        key('x');
        expect(up()).toBe(false);
        tap();
        expect(up()).toBe(false);
        key('x');
        expect(settings.onScreenControls()).toBe('always');
        expect(up()).toBe(true);
    });

    it('offers one small button at a tap, and pressing it brings the buttons back on Auto', () => {
        settings.setOnScreenControls('always');
        key('x');
        expect(offer()).toBeNull();
        tap();
        tap();
        expect(fixture.nativeElement.querySelectorAll('button')).toHaveLength(1);
        expect(offer()!.textContent!.trim()).toBe(OFFER);
        offer()!.click();
        fixture.detectChanges();
        expect(settings.touchButtonsHidden()).toBe(false);
        expect(settings.onScreenControls()).toBe('auto');
        expect(up()).toBe(true);
        expect(offer()).toBeNull();
    });

    it('brings them up from the keyboard as well: Enter on the small button is a click', () => {
        key('x');
        tap();
        drive.keyDown('Enter');
        offer()!.click();
        fixture.detectChanges();
        expect(up()).toBe(true);
    });

    it('fades the small button some seconds after the last tap, and a tap while it fades keeps it', () => {
        key('x');
        tap();
        wait(showMs - 1);
        expect(offer()!.classList).not.toContain('fading');
        tap();
        wait(showMs - 1);
        expect(offer()!.classList).not.toContain('fading');
        wait(1);
        expect(offer()!.classList).toContain('fading');
        tap(offer()!);
        expect(offer()!.classList).not.toContain('fading');
        wait(showMs);
        wait(fadeMs);
        expect(offer()).toBeNull();
    });

    it('never fades while it has focus, and counts again once focus leaves', () => {
        key('x');
        tap();
        wait(showMs);
        offer()!.focus();
        fixture.detectChanges();
        expect(offer()!.classList).not.toContain('fading');
        // Past the whole fade is proof enough: every simulated frame also polls the pad.
        wait(showMs + fadeMs);
        expect(offer()!.classList).not.toContain('fading');
        expect(document.activeElement).toBe(offer());
        offer()!.blur();
        wait(showMs);
        wait(fadeMs);
        expect(offer()).toBeNull();
    });

    it('offers nothing to a mouse, to a tap with the buttons up, under a dialog, under a full view or off a touch screen', () => {
        tap();
        expect(offer(), 'never hidden: exactly as before').toBeNull();
        key('x');
        tap(document.body, 'mouse');
        expect(offer(), 'a mouse').toBeNull();
        tap();
        expect(offer()).not.toBeNull();
        panes.set(true);
        fixture.detectChanges();
        expect(offer(), 'a dialog opened').toBeNull();
        tap();
        panes.set(false);
        fixture.detectChanges();
        expect(offer(), 'the tap was the dialog\'s').toBeNull();
        fixture.componentRef.setInput('covered', true);
        fixture.detectChanges();
        tap();
        expect(offer(), 'a full view').toBeNull();
        fixture.componentRef.setInput('covered', false);
        touchScreen.set(false);
        fixture.detectChanges();
        tap();
        expect(offer(), 'no touch screen').toBeNull();
    });

    it('does nothing in a text field, on a chord, on a press something else took, or off a touch screen', () => {
        const field = document.createElement('input');
        document.body.append(field);
        try {
            expect(key('x', {}, field).defaultPrevented).toBe(false);
            TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.TOUCH_BUTTONS, { keys: ['ctrl+y'] });
            fixture.detectChanges();
            expect(key('y', { ctrlKey: true }, field).defaultPrevented, 'a remapped chord either').toBe(false);
            TestBed.inject(InputBindingsService).reset(INPUT_ACTIONS.TOUCH_BUTTONS);
            fixture.detectChanges();
        } finally {
            field.remove();
        }
        key('x', { ctrlKey: true });
        const taken = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
        taken.preventDefault();
        document.body.dispatchEvent(taken);
        touchScreen.set(false);
        expect(key('x').defaultPrevented).toBe(false);
        expect(settings.touchButtonsHidden()).toBe(false);
        expect(status()).toBe('');
    });

    it('follows a remap, to a key or to a pad button, whose press on Auto still leaves the buttons up', () => {
        const bindings = TestBed.inject(InputBindingsService);
        bindings.setBinding(INPUT_ACTIONS.TOUCH_BUTTONS, { keys: ['k'], buttons: [LibGamepadButton.L3] });
        fixture.detectChanges();
        key('x');
        expect(settings.touchButtonsHidden()).toBe(false);
        drive.touch();
        key('k');
        expect(settings.touchButtonsHidden()).toBe(true);

        const pad = TestBed.inject(LibGamepadService);
        const frame = (pressed: boolean) => {
            current = fakeGamepad(pressed ? { [LibGamepadButton.L3]: 1 } : {});
            pad['poll']();
            drive.service.observeGamepads([current]);
            fixture.detectChanges();
        };
        frame(false);
        frame(true);
        frame(true);
        frame(false);
        expect(settings.touchButtonsHidden()).toBe(false);
        expect(up()).toBe(true);
        frame(true);
        frame(false);
        expect(settings.touchButtonsHidden()).toBe(true);
    });
});
