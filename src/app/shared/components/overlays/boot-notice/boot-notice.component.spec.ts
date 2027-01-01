import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../config/balance.config';
import { InputDeviceService, type InputDevice } from '../../../../core/services/input/input-device.service';
import {
    BOOT_WATCH_CLOCK,
    BOOT_WATCH_RELOAD,
    BootWatchService,
} from '../../../../core/services/boot-watch/boot-watch.service';
import type { InlineBootFallback } from '../../../../core/boot/boot-watch';
import { BOOT_NOTICE_PAD_BUTTONS, BootNoticeComponent } from './boot-notice.component';

/**
 * The boot notice (2026-10-28): "Still loading. This can take a little
 * longer after an update." from 8s, Try again / Reload from 30s, gone when the
 * loading screen is through. The clock is the spec's; the boot underneath
 * is a hanging step that never reports.
 */

const T = BALANCE.bootWatch;

async function setup() {
    let now = 0;
    const reload = vi.fn();
    const pad = new Subject<LibGamepadButtonEvent>();
    const device = signal<InputDevice>('keyboard');
    const registerAction = vi.fn();
    await TestBed.configureTestingModule({
        imports: [BootNoticeComponent],
        providers: [
            { provide: BOOT_WATCH_CLOCK, useValue: () => now },
            { provide: BOOT_WATCH_RELOAD, useValue: reload },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: InputDeviceService, useValue: { device } },
            {
                provide: LibGamepadService,
                useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => pad.asObservable() },
            },
        ],
    }).compileComponents();
    const watch = TestBed.inject(BootWatchService);
    const fixture = TestBed.createComponent(BootNoticeComponent);
    const root: HTMLElement = fixture.nativeElement;
    const at = (ms: number) => {
        now = ms;
        vi.advanceTimersByTime(T.tickMs);
        fixture.detectChanges();
    };
    const button = (label: string) =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(label)) ?? null;
    const release = (index: number) => {
        const action = registerAction.mock.calls.find(
            ([, mapping]) => (mapping as { gamepad: { buttons: number[] } }).gamepad.buttons[0] === index,
        )![0] as string;
        pad.next({ type: 'up', action, button: index, device: LibGamepadInputDevice.GAMEPAD, timestamp: 0 });
        fixture.detectChanges();
    };
    return { watch, fixture, root, at, button, reload, release, device };
}

describe('BootNoticeComponent — the boot-timeout path', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        delete (window as { __pmdBoot?: InlineBootFallback }).__pmdBoot;
    });

    it('takes over from the inline fallback when the app starts', async () => {
        const handOver = vi.fn();
        (window as { __pmdBoot?: Partial<InlineBootFallback> }).__pmdBoot = { handOver };
        const { watch } = await setup();
        watch.start();
        expect(handOver).toHaveBeenCalledTimes(1);
    });

    it('says nothing before 8s, the slow line with the step from 8s, and the buttons from 30s', async () => {
        const { watch, root, at, button } = await setup();
        watch.start();
        watch.report({ progress: 0.25, key: 'title.boot.assets', index: 0, total: 4, done: false });

        at(T.slowAfterMs - 1);
        expect(root.querySelector('.notice')).toBeNull();

        at(T.slowAfterMs);
        const notice = root.querySelector('.notice');
        expect(notice?.getAttribute('role')).toBe('status');
        // A search engine's render caught mid-boot never quotes it (owner 2026-11-29).
        expect(notice?.tagName).toBe('DIV');
        expect(notice?.hasAttribute('data-nosnippet')).toBe(true);
        expect(notice?.textContent).toContain('boot_notice.slow');
        expect(root.querySelector('.step')?.textContent).toContain('"step":"title.boot.assets"');
        expect(root.querySelector('.step')?.textContent).toContain('"percent":25');
        expect(root.querySelector('lib-progress-bar')).not.toBeNull();
        expect(button('boot_notice.reload')).toBeNull();

        at(T.stuckAfterMs);
        expect(button('boot_notice.reload')).not.toBeNull();
        expect(root.querySelector('a.status')?.getAttribute('href')).toBe('/status.html');
        // Nothing registered a retry: only Reload is honest.
        expect(button('boot_notice.retry')).toBeNull();
    });

    it('never takes focus', async () => {
        const { watch, at } = await setup();
        const before = document.activeElement;
        watch.start();
        at(T.stuckAfterMs);
        expect(document.activeElement).toBe(before);
    });

    it('offers Try again for a retry waiting on its backoff, runs it, and waits again before the buttons', async () => {
        const { watch, at, button, root } = await setup();
        watch.start();
        const retryNow = vi.fn();
        watch.setRetry(retryNow);
        at(T.stuckAfterMs);

        button('boot_notice.retry')?.click();
        expect(retryNow).toHaveBeenCalledTimes(1);
        at(T.stuckAfterMs + 1_000);
        expect(root.querySelector('.notice')).not.toBeNull();
        expect(button('boot_notice.reload')).toBeNull();
        at(T.stuckAfterMs * 2);
        expect(button('boot_notice.reload')).not.toBeNull();
    });

    it('reloads from the button and from the pad, but only once the buttons are up', async () => {
        const { watch, at, button, reload, release } = await setup();
        watch.start();
        at(T.slowAfterMs);
        release(BOOT_NOTICE_PAD_BUTTONS.reload);
        expect(reload).not.toHaveBeenCalled();

        at(T.stuckAfterMs);
        release(BOOT_NOTICE_PAD_BUTTONS.reload);
        expect(reload).toHaveBeenCalledTimes(1);
        // A with nothing to retry is Reload too.
        release(BOOT_NOTICE_PAD_BUTTONS.retry);
        expect(reload).toHaveBeenCalledTimes(2);
        button('boot_notice.reload')?.click();
        expect(reload).toHaveBeenCalledTimes(3);
    });

    it('names the server a boot file got no answer from, with what may be in the way (Discord 2026-12-05)', async () => {
        const { watch, at, root } = await setup();
        watch.start();
        watch.noteFailedRequest('https://assets.tahatime.com/ui/blip.mp3');
        at(T.slowAfterMs);
        expect(root.querySelector('.message')?.textContent).toContain(
            'boot_notice.host_failed {"host":"assets.tahatime.com"}',
        );
        expect(root.querySelector('.message')?.textContent).not.toContain('boot_notice.slow');
        expect(root.querySelector('.host-hint')?.textContent).toContain('boot_notice.host_hint');

        watch.noteRecovered();
        at(T.slowAfterMs + 1_000);
        expect(root.querySelector('.message')?.textContent).toContain('boot_notice.slow');
        expect(root.querySelector('.host-hint')).toBeNull();
    });

    it('offers the buttons at once when a step gives up', async () => {
        const { watch, at, button } = await setup();
        watch.start();
        watch.fail();
        at(1_000);
        expect(button('boot_notice.reload')).not.toBeNull();
    });

    it('goes away for good when the loading screen is through', async () => {
        const { watch, at, root } = await setup();
        watch.start();
        at(T.stuckAfterMs);
        watch.finish();
        at(T.stuckAfterMs * 3);
        expect(root.querySelector('.notice')).toBeNull();
        expect(watch.phase()).toBe('done');
    });
});
