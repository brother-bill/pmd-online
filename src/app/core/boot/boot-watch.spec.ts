import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../shared/config/balance.config';
import { CHUNK_RETRY_DELAYS_MS, bootPercent, bootWatchPhase, inlineBootFallback, requestHost } from './boot-watch';
import type { InlineBootFallback } from './boot-watch';

/**
 * The boot watchdog (2026-10-28): on 2026-10-27/28 an edge took 5-20s per
 * file for a day, the game sat on its loading screen saying nothing, and the
 * owner thought the server was down. These hold its one rule, the copies of
 * its numbers and words that `index.html` and `main.ts` carry, and the
 * inline fallback itself against a chunk that never arrives.
 */

const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const html = readFileSync(join(cwd, 'src/index.html'), 'utf8');
const pack = (lang: string) =>
    JSON.parse(readFileSync(join(cwd, `public/i18n/${lang}.json`), 'utf8')) as Record<string, Record<string, string>>;

const TIMES = BALANCE.bootWatch;

describe('bootWatchPhase', () => {
    const at = (elapsedMs: number, extra: Partial<Parameters<typeof bootWatchPhase>[0]> = {}) =>
        bootWatchPhase({ elapsedMs, sinceRetryMs: elapsedMs, done: false, ...extra }, TIMES);

    it('says nothing for the first 8s, the slow line from 8s, and the buttons from 30s', () => {
        expect(at(0)).toBe('quiet');
        expect(at(TIMES.slowAfterMs - 1)).toBe('quiet');
        expect(at(TIMES.slowAfterMs)).toBe('slow');
        expect(at(TIMES.stuckAfterMs - 1)).toBe('slow');
        expect(at(TIMES.stuckAfterMs)).toBe('stuck');
    });

    it('gives a Try again another full wait before the buttons come back, the slow line staying up', () => {
        expect(at(40_000, { sinceRetryMs: 1_000 })).toBe('slow');
        expect(at(70_000, { sinceRetryMs: TIMES.stuckAfterMs })).toBe('stuck');
    });

    it('offers the buttons at once for a step that gave up, and goes quiet for good once done', () => {
        expect(at(500, { failed: true })).toBe('stuck');
        expect(at(90_000, { done: true, failed: true })).toBe('done');
    });

    it('shows whole percents and never 100 before the end', () => {
        expect(bootPercent(0)).toBe(0);
        expect(bootPercent(0.426)).toBe(42);
        expect(bootPercent(0.999)).toBe(99);
        expect(bootPercent(1)).toBe(99);
        expect(bootPercent(Number.NaN)).toBe(0);
    });
});

describe('requestHost', () => {
    const page = 'https://pmd-online.com/play';

    it('names the CDN for a CDN file, port and all', () => {
        expect(requestHost('https://assets.tahatime.com/ui/blip.ogg', page)).toBe('assets.tahatime.com');
        expect(requestHost('http://localhost:4201/assets-local/ui/blip.ogg', page)).toBe('localhost:4201');
    });

    it("names the page's own host for a relative URL", () => {
        expect(requestHost('/assets-local/menu.png', page)).toBe('pmd-online.com');
    });

    it('names nothing for a request that never crossed a network, or no URL at all', () => {
        expect(requestHost('data:image/png;base64,AAAA', page)).toBeNull();
        expect(requestHost('blob:https://pmd-online.com/1234', page)).toBeNull();
        expect(requestHost('http://', page)).toBeNull();
    });
});

describe('the copies index.html and main.ts carry', () => {
    it('main.ts retries its chunks on BALANCE.bootWatch.retryDelaysMs', () => {
        expect([...CHUNK_RETRY_DELAYS_MS]).toEqual([...TIMES.retryDelaysMs]);
    });

    it("index.html's fallback runs on BALANCE.bootWatch's clock", () => {
        const number = (name: string) => Number(new RegExp(`var ${name} = (\\d+);`).exec(html)?.[1]);
        expect(number('SLOW_AFTER_MS')).toBe(TIMES.slowAfterMs);
        expect(number('STUCK_AFTER_MS')).toBe(TIMES.stuckAfterMs);
        expect(number('TICK_MS')).toBe(TIMES.tickMs);
    });

    it("index.html's fallback says what the packs' boot_notice rows say, in all three languages", () => {
        const inline = JSON.parse(
            /<script type="application\/json" id="pmd-boot-notice-text">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}',
        ) as Record<string, Record<string, string>>;
        expect(Object.keys(inline).sort()).toEqual(['en', 'es', 'ja']);
        for (const lang of ['en', 'es', 'ja']) {
            for (const [key, text] of Object.entries(inline[lang])) {
                expect(text, `${lang} boot_notice.${key}`).toBe(pack(lang)['boot_notice'][key]);
            }
        }
        expect(Object.keys(inline['en']).sort()).toEqual(
            ['reload', 'retry', 'slow', 'status_link', 'step_download', 'step_start', 'stuck'].sort(),
        );
    });
});

/**
 * The inline fallback, run as the browser runs it: its markup and its script
 * out of index.html, a clock we move by hand, and no app behind it. The app
 * never calling `handOver` IS the hanging chunk.
 */
describe("index.html's inline boot notice", () => {
    const notice = () => document.getElementById('pmd-boot-notice') as HTMLElement | null;
    const part = (selector: string) => notice()?.querySelector<HTMLElement>(selector) ?? null;
    const visible = (el: HTMLElement | null) => !!el && !el.hidden && !el.closest('[hidden]');

    beforeEach(() => {
        // The fake clock owns performance.now too, so turning it off puts
        // the real one back. A spy on it here outlived the test: restored
        // after the timers it had wrapped the FAKE clock's function, and
        // every later file in the worker read a frozen performance.now
        // (loot-return's turn loop timed out behind this file, 2026-10-28).
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
            now: 0,
        });
        vi.stubGlobal('requestAnimationFrame', () => 0);
        const markup = /<div id="pmd-boot-notice"[\s\S]*?<\/script>/.exec(html)?.[0] ?? '';
        document.body.innerHTML = markup;
        const script = /<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/.exec(html)?.[1] ?? '';
        expect(script).toContain('__pmdBoot');
        new Function(script)();
    });

    afterEach(() => {
        inlineBootFallback()?.handOver();
        delete (window as { __pmdBoot?: InlineBootFallback }).__pmdBoot;
        document.body.innerHTML = '';
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const advance = (ms: number) => vi.advanceTimersByTime(ms);

    it('says it is still loading at 8s, and offers Reload at 30s, while a chunk hangs', () => {
        advance(TIMES.slowAfterMs - TIMES.tickMs);
        expect(notice()?.hidden).toBe(true);

        advance(TIMES.tickMs);
        expect(notice()?.hidden).toBe(false);
        expect(part('.slow')?.textContent).toBe('Still loading. This can take a little longer after an update.');
        expect(part('.step')?.textContent).toBe('Downloading the game…');
        expect(visible(part('.reload'))).toBe(false);

        advance(TIMES.stuckAfterMs - TIMES.slowAfterMs);
        expect(visible(part('.stuck'))).toBe(true);
        expect(part('.stuck')?.textContent).toBe(
            'This is taking too long. Press Reload to get a fresh copy of the game. Your save will not be touched.',
        );
        expect(visible(part('.reload'))).toBe(true);
        expect(part('.reload')?.textContent).toBe('Reload');
        expect(part('.status')?.getAttribute('href')).toBe('/status.html');
        // Nothing is waiting to be retried, so there is no Try again.
        expect(visible(part('.retry'))).toBe(false);
    });

    it("draws Reload and the status link only from 30s: hidden wins over the notice's own display rules", () => {
        // jsdom lets the last matching rule win, whatever its specificity: this holds the block's ORDER.
        const style = document.createElement('style');
        style.textContent = /<style>(\s*#pmd-boot-notice \{[\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
        expect(style.textContent).toContain('.actions');
        document.body.append(style);
        const display = (selector: string) => getComputedStyle(part(selector) as HTMLElement).display;

        advance(TIMES.slowAfterMs);
        expect(getComputedStyle(notice() as HTMLElement).display).toBe('block');
        expect(display('.actions')).toBe('none');
        expect(display('.stuck')).toBe('none');

        advance(TIMES.stuckAfterMs - TIMES.slowAfterMs);
        expect(display('.actions')).toBe('flex');
        expect(display('.stuck')).toBe('block');
        expect(display('.retry')).toBe('none');
    });

    it('offers Try again for a chunk waiting on its backoff, and Try again runs it now', () => {
        const retryNow = vi.fn();
        inlineBootFallback()?.retryWith(retryNow);
        advance(TIMES.stuckAfterMs);
        expect(visible(part('.retry'))).toBe(true);

        part('.retry')?.click();
        expect(retryNow).toHaveBeenCalledTimes(1);
        // A retry buys another full wait before the buttons come back.
        expect(visible(part('.actions'))).toBe(false);
        expect(visible(part('.slow'))).toBe(true);
    });

    it('names the step main.ts reached, and offers Reload at once when it gives up', () => {
        inlineBootFallback()?.step('step_start');
        inlineBootFallback()?.fail();
        expect(notice()?.hidden).toBe(false);
        expect(part('.step')?.textContent).toBe('Starting up…');
        expect(visible(part('.reload'))).toBe(true);
    });

    it('steps down for good when the app takes over', () => {
        advance(TIMES.slowAfterMs);
        inlineBootFallback()?.handOver();
        expect(notice()).toBeNull();
        advance(TIMES.stuckAfterMs);
        expect(notice()).toBeNull();
    });

    describe('a reload from the notice, with an offline copy on the device', () => {
        const unregister = vi.fn(() => Promise.resolve(true));
        const deleted: string[] = [];
        const reload = vi.fn();
        const head = vi.fn<() => Promise<{ ok: boolean }>>();

        beforeEach(() => {
            unregister.mockClear();
            reload.mockClear();
            deleted.length = 0;
            head.mockReset().mockResolvedValue({ ok: true });
            sessionStorage.clear();
            vi.stubGlobal('navigator', {
                serviceWorker: { controller: {}, getRegistrations: () => Promise.resolve([{ unregister }]) },
            });
            vi.stubGlobal('caches', {
                keys: () => Promise.resolve(['ngsw:/:db:control', 'ngsw:/:abc:assets:shell:cache', 'somebody-else']),
                delete: (name: string) => Promise.resolve(deleted.push(name) > 0),
            });
            vi.stubGlobal('location', { href: 'https://pmd-online.com/', reload });
            vi.stubGlobal('fetch', head);
        });
        afterEach(() => sessionStorage.clear());

        const scriptFailed = () => {
            const script = document.createElement('script');
            script.type = 'module';
            // Never in the page: jsdom would fetch it. The notice listens at the window, in the capture phase.
            const event = new Event('error');
            Object.defineProperty(event, 'target', { value: script });
            window.dispatchEvent(event);
        };

        it('takes the worker and its caches away first, and nothing else', async () => {
            part('.reload')?.click();
            expect(reload).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(0);
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(deleted).toEqual(['ngsw:/:db:control', 'ngsw:/:abc:assets:shell:cache']);
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('keeps the copy when the server does not answer: it is all there is without a connection', async () => {
            head.mockRejectedValue(new TypeError('Failed to fetch'));
            part('.reload')?.click();
            await vi.advanceTimersByTimeAsync(0);
            expect(unregister).not.toHaveBeenCalled();
            expect(deleted).toEqual([]);
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('reloads all the same when the server never answers, once', async () => {
            head.mockReturnValue(new Promise(() => undefined));
            part('.reload')?.click();
            part('.reload')?.click();
            await vi.advanceTimersByTimeAsync(8_000);
            expect(head).toHaveBeenCalledTimes(1);
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('does so by itself when the first script did not come, once a tab', async () => {
            scriptFailed();
            expect(visible(part('.reload'))).toBe(true);
            await vi.advanceTimersByTimeAsync(0);
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(reload).toHaveBeenCalledTimes(1);

            scriptFailed();
            await vi.advanceTimersByTimeAsync(0);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(sessionStorage.length).toBe(1);
        });

        it('does so by itself when the files never come: the copy has them on the device, so it is broken', async () => {
            await vi.advanceTimersByTimeAsync(TIMES.stuckAfterMs - TIMES.tickMs);
            expect(reload).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(TIMES.tickMs);
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('leaves a page without an offline copy to the player: its connection may only be slow', async () => {
            vi.stubGlobal('navigator', { serviceWorker: { controller: null } });
            await vi.advanceTimersByTimeAsync(TIMES.stuckAfterMs * 2);
            expect(reload).not.toHaveBeenCalled();
            expect(visible(part('.reload'))).toBe(true);
        });

        it('a game that started gets its one try back', () => {
            sessionStorage.setItem('pmd-boot-fresh', '1');
            inlineBootFallback()?.handOver();
            expect(sessionStorage.length).toBe(0);
        });
    });

    it("speaks the player's saved language before any pack has loaded", () => {
        inlineBootFallback()?.handOver();
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ language: 'ja' }));
        document.body.innerHTML = /<div id="pmd-boot-notice"[\s\S]*?<\/script>/.exec(html)?.[0] ?? '';
        const script = /<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/.exec(html)?.[1] ?? '';
        new Function(script)();
        advance(TIMES.slowAfterMs);
        expect(part('.slow')?.textContent).toBe(pack('ja')['boot_notice']['slow']);
    });
});
