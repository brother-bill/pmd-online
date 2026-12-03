import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import type { ServerNotice } from '@singularity/pmd-contracts';
import { pressActivationKey } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { signal } from '@angular/core';
import { ServerNoticeService } from '../../services/server-notice.service';
import { ServerNoticeBannerComponent, serverNoticeLine } from './server-notice-banner.component';
import en from '../../../../../../public/i18n/en.json';

const T0 = Date.parse('2026-12-03T12:00:00.000Z');

function notice(overrides: Partial<ServerNotice> = {}): ServerNotice {
    return {
        id: 'restart-1',
        kind: 'restart',
        startsAt: new Date(T0 + 5 * 60_000).toISOString(),
        seconds: 120,
        release: 'rel-a',
        ...overrides,
    };
}

/** This component's own compiled CSS, comments stripped. */
function ownCss(): string {
    return (ServerNoticeBannerComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles
        .join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('serverNoticeLine', () => {
    it('counts down by kind with one and other, then says it has begun', () => {
        expect(serverNoticeLine(notice(), false, 5).key).toBe('server_notice.soon.restart.other');
        expect(serverNoticeLine(notice(), false, 1).key).toBe('server_notice.soon.restart.one');
        expect(serverNoticeLine(notice({ kind: 'update' }), false, 3).key).toBe('server_notice.soon.update.other');
        expect(serverNoticeLine(notice({ kind: 'maintenance' }), false, 1).key).toBe('server_notice.soon.maintenance.one');
        expect(serverNoticeLine(notice(), true, 1).key).toBe('server_notice.now.restart');
        expect(serverNoticeLine(notice(), false, 7).params).toEqual({ minutes: 7 });
    });
});

describe('ServerNoticeBannerComponent', () => {
    let service: ServerNoticeService;
    const touch = signal(false);
    const portrait = signal(false);

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
        touch.set(false);
        portrait.set(false);
        await TestBed.configureTestingModule({
            imports: [ServerNoticeBannerComponent, TranslateModule.forRoot()],
            providers: [
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ServerClock, useValue: { now: () => new Date() } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: touch, isPortraitTouch: portrait } },
            ],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        service = TestBed.inject(ServerNoticeService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    function render() {
        const fixture = TestBed.createComponent(ServerNoticeBannerComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        return { fixture, root, refresh: () => fixture.detectChanges() };
    }

    it('shows nothing while there is no notice (the community build, or a quiet server)', () => {
        const { root } = render();
        expect(root.querySelector('lib-game-notice')).toBeNull();
        expect(root.textContent?.trim()).toBe('');
    });

    it('says the restart in minutes, as a polite status the screen reader announces, then that it has begun', () => {
        const { root, refresh } = render();
        service.heard({ notice: notice(), release: 'rel-a' });
        refresh();
        const status = root.querySelector('[role="status"]');
        expect(status?.getAttribute('aria-live')).toBe('polite');
        expect(status?.textContent).toContain('Server restart in about 5 minutes. Your save syncs again right after.');

        vi.advanceTimersByTime(4 * 60_000 + 15_000);
        refresh();
        expect(root.querySelector('[role="status"]')?.textContent).toContain('Server restart in about 1 minute. Your save syncs again right after.');

        vi.advanceTimersByTime(60_000);
        refresh();
        expect(root.querySelector('[role="status"]')?.textContent).toContain('Server restarting now. Your save syncs again right after.');
    });

    it('says an update and maintenance in their own words', () => {
        const { root, refresh } = render();
        service.heard({ notice: notice({ id: 'u', kind: 'update', release: 'rel-b' }), release: 'rel-a' });
        refresh();
        expect(root.textContent).toContain('Server update in about 5 minutes.');
        service.heard({ notice: notice({ id: 'm', kind: 'maintenance' }), release: 'rel-a' });
        refresh();
        expect(root.textContent).toContain('Server maintenance in about 5 minutes.');
    });

    it('never takes focus when it appears', () => {
        const before = document.activeElement;
        const { refresh } = render();
        service.heard({ notice: notice(), release: 'rel-a' });
        refresh();
        expect(document.activeElement).toBe(before);
    });

    it('is dismissed by a named game button the keyboard reaches and presses (Enter or Space), and a new id comes back', () => {
        const { root, refresh } = render();
        service.heard({ notice: notice(), release: 'rel-a' });
        refresh();
        const dismiss = root.querySelector<HTMLButtonElement>('button.lib-game-notice__dismiss')!;
        expect(dismiss.classList).toContain('lib-game-btn');
        expect(dismiss.type).toBe('button');
        expect(dismiss.getAttribute('aria-label')).toBe('Hide this notice');
        expect(dismiss.tabIndex).toBe(0);
        dismiss.focus();
        expect(document.activeElement).toBe(dismiss);

        expect(pressActivationKey(dismiss, 'Enter')).toBe(true);
        refresh();
        expect(root.querySelector('lib-game-notice')).toBeNull();

        service.heard({ notice: notice({ id: 'restart-2' }), release: 'rel-a' });
        refresh();
        const again = root.querySelector<HTMLButtonElement>('button.lib-game-notice__dismiss')!;
        expect(pressActivationKey(again, ' ')).toBe(true);
        refresh();
        expect(root.querySelector('lib-game-notice')).toBeNull();
    });

    it('goes when the notice ends, and publishes its height for the connection banner only while it is up', () => {
        const { root, refresh } = render();
        service.heard({ notice: notice(), release: 'rel-a' });
        refresh();
        const box = root.querySelector<HTMLElement>('lib-game-notice')!;
        expect(box.hasAttribute('data-screen-notice-avoid')).toBe(true);
        expect(service.bannerHeightPx()).toBe(box.getBoundingClientRect().height);
        service.bannerHeightPx.set(42);

        service.heard({ notice: null, release: 'rel-a' });
        refresh();
        expect(root.querySelector('lib-game-notice')).toBeNull();
        expect(service.bannerHeightPx()).toBe(0);
    });

    it('magnifies one font size off --ui-magnification and stands where the connection banner does', async () => {
        const css = ownCss();
        expect(css).toMatch(/font-size:\s*max\(var\(--pmd-hud-text-floor, 12px\),\s*(?:calc\()?12px \* var\(--ui-magnification, 3\)\)?\);/);
        expect(css).toMatch(/z-index:\s*var\(--pmd-z-connection\)/);
        expect(css).toContain('var(--pmd-story-inset-top');
        expect(css).toContain('var(--pmd-story-inset-bottom');

        const { fixture } = render();
        touch.set(true);
        portrait.set(true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.classList).toContain('touch');
        expect(host.classList).toContain('portrait');
    });
});
