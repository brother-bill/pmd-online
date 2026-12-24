import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { InputDeviceService } from '../input/input-device.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { TouchDeckService } from './touch-deck.service';
import { TouchDeviceService } from './touch-device.service';

describe('TouchDeckService (owner 2026-12-23: the layout follows the touch buttons)', () => {
    const touch = signal(true);
    const upright = signal(false);
    let deck: TouchDeckService;
    let input: InputDeviceService;
    let settings: UiSettingsService;

    beforeEach(() => {
        vi.useFakeTimers();
        touch.set(true);
        upright.set(false);
        TestBed.configureTestingModule({
            providers: [{ provide: TouchDeviceService, useValue: { isTouchDevice: touch, isPortraitTouch: upright } }],
        });
        deck = TestBed.inject(TouchDeckService);
        input = TestBed.inject(InputDeviceService);
        settings = TestBed.inject(UiSettingsService);
        input.use('touch');
        deck.start();
        TestBed.tick();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    /** One pointer or touch event on `target`; a pointerdown makes touch the device, as the app's listener does. */
    function send(type: string, target: Element, props: object = {}): void {
        if (type === 'pointerdown') input.use('touch');
        const event = new Event(type, { bubbles: true });
        for (const [key, value] of Object.entries({ pointerType: 'touch', ...props })) Object.defineProperty(event, key, { value });
        target.dispatchEvent(event);
        TestBed.tick();
    }

    it('takes the corners only on a touch screen on its side whose buttons are up', () => {
        expect([deck.shown(), deck.corners()]).toEqual([true, true]);
        upright.set(true);
        expect([deck.shown(), deck.corners()], 'upright the deck has its own band').toEqual([true, false]);
        upright.set(false);
        settings.setTouchButtonsHidden(true);
        expect([deck.shown(), deck.corners()], 'hidden by the key').toEqual([false, false]);
        settings.setTouchButtonsHidden(false);
        input.use('gamepad');
        expect(deck.corners(), 'put away by Auto').toBe(false);
        settings.setOnScreenControls('always');
        expect(deck.corners(), 'Always').toBe(true);
        touch.set(false);
        expect([deck.shown(), deck.corners()], 'no touch screen').toEqual([false, false]);
    });

    it('lets a tap on a control finish before the buttons come back on Auto', () => {
        const button = document.body.appendChild(document.createElement('button'));
        try {
            input.use('keyboard');
            TestBed.tick();
            send('pointerdown', button);
            expect(deck.shown(), 'the control is still where the finger went down').toBe(false);
            send('pointerup', button);
            expect(deck.shown()).toBe(false);
            send('click', button);
            vi.advanceTimersByTime(0);
            expect(deck.shown()).toBe(true);
        } finally {
            button.remove();
        }
    });

    it('waits out a scroll or a drag, whose touch ends with no click', () => {
        const log = document.body.appendChild(document.createElement('div'));
        try {
            input.use('keyboard');
            TestBed.tick();
            send('pointerdown', log);
            send('pointercancel', log);
            vi.advanceTimersByTime(10_000);
            expect(deck.shown(), 'the finger is still scrolling').toBe(false);
            send('touchend', log, { touches: [] });
            vi.advanceTimersByTime(BALANCE.touchDeckTapSettleMs);
            expect(deck.shown()).toBe(true);
        } finally {
            log.remove();
        }
    });

    it('brings them back at once for a touch on the game itself', () => {
        const canvas = document.body.appendChild(document.createElement('canvas'));
        try {
            input.use('keyboard');
            TestBed.tick();
            send('pointerdown', canvas);
            expect(deck.shown()).toBe(true);
        } finally {
            canvas.remove();
        }
    });
});
