import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import type { LibAnalogState } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { holdPadButton } from '../../../../testing/hold-pad-button';
import { driveInputDevice } from '../../../../testing/input-device-drive';
import { setVirtualPadEnabled, setVirtualStick } from '../../lib/input/virtual-pad';
import { ChatKeyboardComponent } from './chat-keyboard.component';

/**
 * The on-screen keyboard's keys line follows `InputDeviceService`, the device
 * the player last USED. Owner, 2026-11-01: a controller plugged in beside
 * the mouse must not put "A: choose · B: close" over a keyboard player's keys.
 */
describe('ChatKeyboardComponent hint', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render() {
        TestBed.configureTestingModule({
            imports: [ChatKeyboardComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => new Subject(),
                        analog: () => new Subject(),
                    },
                },
            ],
        });
        const fixture = TestBed.createComponent(ChatKeyboardComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return { fixture, hint: () => host.querySelector('.hint')?.textContent?.trim() };
    }

    it('names the keys for a mouse-and-keyboard player with an idle pad connected, the pad after a button edge, and the keys again after a key', () => {
        const view = render();
        const drive = driveInputDevice();
        drive.idlePad();
        drive.mouseMove();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.chat.keyboard.hintKeys');
        drive.padEdge();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.chat.keyboard.hintPad');
        drive.keyDown();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.chat.keyboard.hintKeys');
        drive.touch();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.chat.keyboard.hintTouch');
    });
});

/**
 * The on-screen stick (player reports 2026-12-05, #5850): the touch deck
 * already taps the d-pad once per push, so the stick's analog is not a
 * second step here. A real pad's stick still steps.
 */
describe('ChatKeyboardComponent on-screen stick', () => {
    afterEach(() => {
        setVirtualPadEnabled(false);
        TestBed.resetTestingModule();
    });

    it('steps once per real stick push, and never on the on-screen stick', () => {
        const analog = new Subject<LibAnalogState>();
        TestBed.configureTestingModule({
            imports: [ChatKeyboardComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => new Subject(),
                        analog: () => analog,
                    },
                },
            ],
        });
        const fixture = TestBed.createComponent(ChatKeyboardComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const steps: string[] = [];
        host.addEventListener('keydown', event => steps.push(event.key), true);
        const push = (x: number, y: number) =>
            analog.next({ leftStick: { x, y }, rightStick: { x: 0, y: 0 }, triggers: { left: 0, right: 0 } });

        setVirtualPadEnabled(true);
        setVirtualStick(1, 0);
        push(1, 0);
        setVirtualStick(0, 0);
        push(0, 0);
        expect(steps).toEqual([]);

        setVirtualPadEnabled(false);
        push(1, 0);
        expect(steps).toEqual(['ArrowRight']);
        fixture.destroy();
    });
});

describe('ChatKeyboardComponent under a held A', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        TestBed.resetTestingModule();
    });

    it('flips Shift once, and goes on typing a letter', () => {
        TestBed.configureTestingModule({
            imports: [ChatKeyboardComponent],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const fixture = TestBed.createComponent(ChatKeyboardComponent);
        document.body.append(fixture.nativeElement);
        fixture.detectChanges();
        TestBed.tick();
        const host = fixture.nativeElement as HTMLElement;
        const pad = TestBed.inject(LibGamepadService);
        const shift = host.querySelector<HTMLButtonElement>('[data-edit-key="shift"]')!;
        const states = new Set<string | null>();
        shift.focus();
        holdPadButton(pad, LibGamepadButton.A, () => {
            fixture.detectChanges();
            states.add(shift.getAttribute('aria-pressed'));
        });
        expect([...states]).toEqual(['true']);

        host.querySelector<HTMLButtonElement>('button')!.focus();
        holdPadButton(pad, LibGamepadButton.A);
        expect(fixture.componentInstance.text()).toMatch(/^A{3,}$/);
    });
});
