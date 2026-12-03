import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import EN from '../../../../../public/i18n/en.json';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph, type InputDevice } from '../../../core/services/input/input-device.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { ScreenNoticeComponent } from '../../../shared/components/overlays/screen-notice/screen-notice.component';
import { PartySessionService } from './party-session.service';
import { WorldRestartNoticeService, restartNoticeSeconds, worldRestartNotice } from './world-restart-notice.service';

/**
 * Zosma's restart notice in town: the words for the relay's `ms`, and the
 * notice as a player meets it, through the real `app-screen-notice` (a
 * polite status region, the keyboard's and the pad's ways to dismiss it).
 * Where the notice comes from is `party-session-world.spec.ts` (town only)
 * and `world-room.spec.ts` (the frame, and the restart window it opens).
 */

/** The English pack's words for `key`, with `{{param}}` filled in. */
function en(key: string, params: Record<string, string | number> = {}): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') throw new Error(`no English row for ${key}`);
    return node.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params[name] ?? `{{${name}}}`));
}

describe('WorldRestartNoticeService', () => {
    describe('the words', () => {
        it('says whole seconds, rounded up, never fewer than one', () => {
            expect(restartNoticeSeconds(30_000)).toBe(30);
            expect(restartNoticeSeconds(29_001)).toBe(30);
            expect(restartNoticeSeconds(120_000)).toBe(120);
            expect(restartNoticeSeconds(1_000)).toBe(1);
            expect(restartNoticeSeconds(400)).toBe(1);
            expect(restartNoticeSeconds(0)).toBe(1);
        });

        it('reads "Zosma restarts in 30 seconds; you will be reconnected." and OK', () => {
            expect(worldRestartNotice(en, 30_000, 'Zosma')).toEqual({
                text: 'Zosma restarts in 30 seconds; you will be reconnected.',
                dismissLabel: 'OK',
            });
        });

        it('names the world it is in, says one second in the singular, and falls back to Zosma', () => {
            expect(worldRestartNotice(en, 900, 'Chertan').text).toBe('Chertan restarts in 1 second; you will be reconnected.');
            expect(worldRestartNotice(en, 12_000, null).text).toBe('Zosma restarts in 12 seconds; you will be reconnected.');
        });
    });

    describe('in town', () => {
        let fixture: ComponentFixture<ScreenNoticeComponent>;
        let el: HTMLElement;
        let session: { onWorldRestartNotice?: PartySessionService['onWorldRestartNotice'] };
        let notices: ScreenNoticeService;
        let pad: Subject<LibGamepadButtonEvent>;
        let registerAction: ReturnType<typeof vi.fn>;

        beforeEach(async () => {
            session = {};
            pad = new Subject<LibGamepadButtonEvent>();
            registerAction = vi.fn();
            const device = signal<InputDevice>('keyboard');
            await TestBed.configureTestingModule({
                imports: [ScreenNoticeComponent],
                providers: [
                    { provide: PartySessionService, useValue: session },
                    { provide: TranslationService, useValue: { instant: en } },
                    { provide: DialogService, useValue: { hasOpenPanes: signal(false) } },
                    { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, 'xbox') } },
                    {
                        provide: LibGamepadService,
                        useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => pad.asObservable() },
                    },
                ],
            }).compileComponents();
            fixture = TestBed.createComponent(ScreenNoticeComponent);
            document.body.appendChild(fixture.nativeElement);
            el = fixture.nativeElement as HTMLElement;
            fixture.detectChanges();
            notices = TestBed.inject(ScreenNoticeService);
            TestBed.inject(WorldRestartNoticeService).start();
        });

        afterEach(() => {
            fixture.destroy();
            fixture.nativeElement.remove();
            TestBed.resetTestingModule();
        });

        /** The relay's notice, as the session hands it on. */
        function relaySays(ms: number, world: string | null = 'Zosma'): void {
            session.onWorldRestartNotice!({ ms, world });
            fixture.detectChanges();
        }

        it('listens once started, and only once however often it is started', () => {
            const listener = session.onWorldRestartNotice;
            expect(listener).toBeTypeOf('function');
            TestBed.inject(WorldRestartNoticeService).start();
            expect(session.onWorldRestartNotice).toBe(listener);
        });

        it('is announced: the line lands in the polite status region, which the OK button is described by', () => {
            const region = el.querySelector<HTMLElement>('[role="status"]')!;
            expect(region.textContent!.trim()).toBe('');
            relaySays(30_000);
            const line = 'Zosma restarts in 30 seconds; you will be reconnected.';
            expect(region.textContent!.trim()).toBe(line);
            expect(el.querySelector('.screen-notice .text')!.textContent!.trim()).toBe(line);
            const button = el.querySelector<HTMLButtonElement>('.screen-notice button')!;
            expect(button.getAttribute('aria-describedby')).toBe(region.id);
            expect(button.textContent!.trim()).toBe('OK');
        });

        it('goes on Escape, from wherever the keyboard is', () => {
            relaySays(30_000);
            const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            document.body.dispatchEvent(escape);
            fixture.detectChanges();
            expect(notices.current()).toBeNull();
            expect(el.querySelector('.screen-notice')).toBeNull();
        });

        it('goes on its focused button, and on the pad’s START', () => {
            relaySays(30_000);
            const button = el.querySelector<HTMLButtonElement>('.screen-notice button')!;
            button.focus();
            expect(document.activeElement).toBe(button);
            button.click();
            fixture.detectChanges();
            expect(notices.current()).toBeNull();

            relaySays(10_000);
            expect(notices.current()?.text).toBe('Zosma restarts in 10 seconds; you will be reconnected.');
            pad.next({ action: 'pmdScreenNoticeDismiss', type: 'down', device: LibGamepadInputDevice.GAMEPAD } as LibGamepadButtonEvent);
            fixture.detectChanges();
            expect(notices.current()).toBeNull();
        });

        it('a later notice (time left after a resume) replaces the one up', () => {
            relaySays(30_000);
            relaySays(8_000);
            expect(el.querySelector('[role="status"]')!.textContent!.trim()).toBe('Zosma restarts in 8 seconds; you will be reconnected.');
        });
    });
});
