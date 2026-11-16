import { TestBed } from '@angular/core/testing';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { driveInputDevice } from '../../../../../testing/input-device-drive';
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
