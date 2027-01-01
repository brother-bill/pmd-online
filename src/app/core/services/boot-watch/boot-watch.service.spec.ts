import { TestBed } from '@angular/core/testing';
import { BOOT_WATCH_CLOCK, BOOT_WATCH_RELOAD, BootWatchService } from './boot-watch.service';

/**
 * Which server the boot could not reach (Discord, 2026-12-05: a loading
 * screen held at 20% said nothing about where it was waiting). The notice's
 * own words are `boot-notice.component.spec.ts`'s; this is when there is a
 * host to name.
 */
describe('BootWatchService — the host a boot file failed from', () => {
    function setup() {
        TestBed.configureTestingModule({
            providers: [
                { provide: BOOT_WATCH_CLOCK, useValue: () => 0 },
                { provide: BOOT_WATCH_RELOAD, useValue: vi.fn() },
            ],
        });
        return TestBed.inject(BootWatchService);
    }

    afterEach(() => TestBed.resetTestingModule());

    it('names nothing until a request fails, then the host it went to', () => {
        const watch = setup();
        expect(watch.failedHost()).toBeNull();
        watch.noteFailedRequest('https://assets.tahatime.com/menu/backgrounds/1.png');
        expect(watch.failedHost()).toBe('assets.tahatime.com');
    });

    it('ignores a URL that names no network host', () => {
        const watch = setup();
        watch.noteFailedRequest('data:audio/mpeg;base64,AAAA');
        expect(watch.failedHost()).toBeNull();
    });

    it('forgets the host once the files come in, or when the player asks again', () => {
        const watch = setup();
        watch.noteFailedRequest('https://assets.tahatime.com/a.png');
        watch.noteRecovered();
        expect(watch.failedHost()).toBeNull();

        watch.noteFailedRequest('https://assets.tahatime.com/a.png');
        const retryNow = vi.fn();
        watch.setRetry(retryNow);
        watch.retry();
        expect(retryNow).toHaveBeenCalledTimes(1);
        expect(watch.failedHost()).toBeNull();
    });

    it('hears nothing once the loading screen is through', () => {
        const watch = setup();
        watch.finish();
        watch.noteFailedRequest('https://assets.tahatime.com/a.png');
        expect(watch.failedHost()).toBeNull();
    });
});

describe("the notice's Reload", () => {
    const page = window as { __pmdBoot?: unknown };
    afterEach(() => {
        delete page.__pmdBoot;
        TestBed.resetTestingModule();
    });

    it("is the page's fresh reload, as the notice says, also after the hand-over", () => {
        const reloadFresh = vi.fn(), handOver = vi.fn();
        page.__pmdBoot = { handOver, reloadFresh };
        TestBed.configureTestingModule({ providers: [{ provide: BOOT_WATCH_CLOCK, useValue: () => 0 }] });
        const watch = TestBed.inject(BootWatchService);
        watch.start();
        expect(handOver).toHaveBeenCalledTimes(1);
        watch.reload();
        expect(reloadFresh).toHaveBeenCalledTimes(1);
        watch.finish();
    });
});
