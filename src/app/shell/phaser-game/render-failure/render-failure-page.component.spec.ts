import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Platform } from '@angular/cdk/platform';
import { TranslateModule } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { InputDeviceService, type InputDevice } from '../../../core/services/input/input-device.service';
import type { RenderFailureReason } from '../webgl-support';
import { RENDER_FAILURE_PAD_BUTTONS, RenderFailurePageComponent, renderFailureSteps } from './render-failure-page.component';

/**
 * The page a player gets instead of the game when the browser cannot draw it
 * with WebGL (launch day, 2026-12-02: PMD-ONLINE-1M and -1D left the boot
 * splash up for good). With no packs loaded the pipe prints each key, which
 * is what these read.
 */

const FIREFOX = { IOS: false, ANDROID: false, SAFARI: false, WEBKIT: false, BLINK: false, FIREFOX: true };
const ANDROID_CHROME = { IOS: false, ANDROID: true, SAFARI: false, WEBKIT: true, BLINK: true, FIREFOX: false };

async function setup(reason: RenderFailureReason, platform: Partial<Platform> = ANDROID_CHROME) {
    const pad = new Subject<LibGamepadButtonEvent>();
    const device = signal<InputDevice>('keyboard');
    const registerAction = vi.fn();
    const unregisterAction = vi.fn();
    await TestBed.configureTestingModule({
        imports: [RenderFailurePageComponent, TranslateModule.forRoot()],
        providers: [
            { provide: Platform, useValue: platform },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => `pad${button}` } },
            {
                provide: LibGamepadService,
                useValue: { registerAction, unregisterAction, buttonEvents: () => pad.asObservable() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(RenderFailurePageComponent);
    fixture.componentRef.setInput('reason', reason);
    const retry = vi.fn();
    const playCanvas = vi.fn();
    fixture.componentInstance.retry.subscribe(retry);
    fixture.componentInstance.playCanvas.subscribe(playCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button')];
    const press = (button: number) => {
        const action = registerAction.mock.calls.find(
            ([, mapping]) => (mapping as { gamepad: { buttons: number[] } }).gamepad.buttons[0] === button,
        )![0] as string;
        pad.next({ type: 'up', action, button, device: LibGamepadInputDevice.GAMEPAD, timestamp: 0 });
    };
    return { fixture, root, buttons, retry, playCanvas, press, device, unregisterAction };
}

describe('renderFailureSteps', () => {
    it("gives a browser the graphics notice's own acceleration steps, then another browser", () => {
        expect(renderFailureSteps('chrome', 'no-webgl')).toEqual([
            'title.graphics.dialog.steps.chrome',
            'title.graphics.dialog.steps.desktopDriver',
            'render_failure.steps.otherBrowser',
        ]);
    });

    it('names Firefox fingerprinting protection on Firefox, first when an upload was blocked', () => {
        expect(renderFailureSteps('firefox', 'no-webgl')).toEqual([
            'title.graphics.dialog.steps.firefox',
            'title.graphics.dialog.steps.desktopDriver',
            'render_failure.steps.firefoxFingerprinting',
            'render_failure.steps.otherBrowser',
        ]);
        expect(renderFailureSteps('firefox', 'blocked')[0]).toBe('render_failure.steps.firefoxFingerprinting');
    });

    it('puts the general privacy step first for a blocked upload on any other browser', () => {
        const steps = renderFailureSteps('chrome', 'blocked');
        expect(steps[0]).toBe('render_failure.steps.privacy');
        expect(steps).not.toContain('render_failure.steps.firefoxFingerprinting');
    });

    it('sends nobody on iOS to another browser: every one there is Safari underneath', () => {
        expect(renderFailureSteps('ios', 'no-webgl')).not.toContain('render_failure.steps.otherBrowser');
    });
});

describe('RenderFailurePageComponent', () => {
    it('says what is wrong as an alert, with the steps for the browser and two buttons', async () => {
        const { root, buttons } = await setup('no-webgl');
        const page = root.querySelector('[role="alert"]')!;
        expect(page.querySelector('h1')?.textContent).toContain('render_failure.title');
        expect(page.textContent).toContain('render_failure.bodyNoWebgl');
        expect([...page.querySelectorAll('li')].map(li => li.textContent?.trim())).toEqual(
            renderFailureSteps('android', 'no-webgl'),
        );
        expect(buttons().map(b => b.textContent?.trim())).toEqual(['render_failure.retry', 'render_failure.canvas']);
        expect(buttons().every(b => b.hasAttribute('libgamebtn'))).toBe(true);
    });

    it('says the browser blocked the pictures, and leads with Firefox fingerprinting there', async () => {
        const { root } = await setup('blocked', FIREFOX);
        expect(root.textContent).toContain('render_failure.bodyBlocked');
        expect(root.querySelector('li')?.textContent?.trim()).toBe('render_failure.steps.firefoxFingerprinting');
    });

    it('puts focus on Try again, so Enter or Space acts at once', async () => {
        const { buttons } = await setup('no-webgl');
        expect(document.activeElement).toBe(buttons()[0]);
    });

    it('asks for a retry or the Canvas renderer by click', async () => {
        const { buttons, retry, playCanvas } = await setup('no-webgl');
        buttons()[0].click();
        expect(retry).toHaveBeenCalledOnce();
        buttons()[1].click();
        expect(playCanvas).toHaveBeenCalledOnce();
    });

    it('answers A and X from a pad, and lets them go when it closes', async () => {
        const { press, retry, playCanvas, fixture, unregisterAction } = await setup('no-webgl');
        press(RENDER_FAILURE_PAD_BUTTONS.retry);
        expect(retry).toHaveBeenCalledOnce();
        press(RENDER_FAILURE_PAD_BUTTONS.canvas);
        expect(playCanvas).toHaveBeenCalledOnce();
        fixture.destroy();
        expect(unregisterAction).toHaveBeenCalledTimes(2);
    });

    it('shows the pad glyphs only while a pad is in hand', async () => {
        const { root, device, fixture } = await setup('no-webgl');
        expect(root.querySelector('.glyph')).toBeNull();
        device.set('gamepad');
        fixture.detectChanges();
        expect([...root.querySelectorAll('.glyph')].map(g => g.textContent)).toEqual([
            `pad${RENDER_FAILURE_PAD_BUTTONS.retry}`,
            `pad${RENDER_FAILURE_PAD_BUTTONS.canvas}`,
        ]);
    });
});
