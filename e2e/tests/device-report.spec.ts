import type { Request, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * The device report (`X-PMD-Device`, `DeviceReportService`) rides on the
 * first signed-in `/pmd` request of the boot, and on each one after it only
 * until api-time has recorded it: a 5xx (or no answer) leaves it due, so the
 * next `/pmd` request carries it again. Which request goes first is the
 * boot's business: the cloud sync's `GET /pmd/save` and, since #2591, the
 * Helper badge's `GET /pmd/players/me` both leave at session start. The unit
 * specs hold each key, the byte cap, the guest, the retry and the 30-minute
 * throttle; this is the seam only a browser has: the real window, WebGL
 * context and `navigator`, through the real HttpClient chain, as api-time
 * would receive it.
 *
 * Every API answer is a local `page.route` stub, as `cloud-save-paused` has
 * them: the last-known-user hint and `current-user` make the player signed
 * in, the cloud has no save yet, the player's own card is a plain one, and
 * every other `/api` answers 503, which api-time would not have recorded (so
 * a `/pmd` request it answers carries the report on to the next one).
 *
 * Both reads the boot sends at session start answer as api-time would. Only
 * one request carries the report at a time (`DeviceReportService.claim`), so
 * the other leaves bare. When the card read was answered 503, it took the
 * report, and the save read had already gone without it: nothing later in
 * the boot asked `/pmd`, and the wait ran out its 90 s (nightly 2026-12-17,
 * on a throttled runner, where the card read went first).
 *
 * COLD BOOT: an account session is read when the app boots (the last-user
 * hint, and `current-user` answered by the stub), and the shared `{ game }`
 * page booted as a guest.
 */

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';
const ME = { id: 41, email: 'me@example.test', name: '', created_at: '2026-01-01T00:00:00Z' };
/** The same account's own card (`GET /pmd/players/me`, `MyPlayerCardSchema`): no Helper badge. */
const MY_CARD = { userId: ME.id, teamName: 'Team Me', alias: 'Calm Eevee #0041', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 1, helper: false };

/** api-time's own patterns for each key (`pmd/devices/device-report.ts`). */
const SERVER: Record<string, RegExp> = {
    v: /^1$/,
    vw: /^\d{1,5}$/,
    vh: /^\d{1,5}$/,
    dpr: /^\d{1,2}(?:\.\d{1,4})?$/,
    touch: /^[01]$/,
    pad: /^[01]$/,
    gl: /^[\x20-\x7E\u00A0-\u00FF]{1,200}$/,
    preset: /^[a-z0-9][a-z0-9-]{0,23}$/,
    app: /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/,
    pv: /^\d{1,5}(?:\.\d{1,5}){0,3}$/,
    // navigator.storage.persisted() (iPhone audit T5): sent before api-time
    // reads it, which its parser allows (a key it does not read is skipped).
    persist: /^[01]$/,
};

interface ApiCall {
    method: string;
    path: string;
    device: string | null;
    status: number;
}

/** api-time got the report: `deviceReportRecorded` in `device-report.service.ts`. */
const recorded = (status: number): boolean => status >= 200 && status < 500 && ![401, 403, 429].includes(status);

/** Answers `route` with `status` and JSON `body`, and writes down what it was asked and what it answered. */
async function answer(calls: ApiCall[], route: Route, status: number, body: unknown): Promise<void> {
    const request: Request = route.request();
    calls.push({ method: request.method(), path: new URL(request.url()).pathname, device: await request.headerValue('x-pmd-device'), status });
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

test('a signed-in boot reports its device on /pmd until api-time records it, and on nothing after', async ({ page }) => {
    await page.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, ME.id] as const);
    const calls: ApiCall[] = [];
    await page.route('**/api/**', route => answer(calls, route, 503, {}));
    await page.route('**/api/auth/current-user', route => answer(calls, route, 200, ME));
    await page.route('**/api/pmd/players/me', route => answer(calls, route, 200, MY_CARD));
    await page.route('**/api/pmd/save**', route => {
        const request = route.request();
        if (request.method() === 'GET') return answer(calls, route, 200, { blob: null, revision: 0 });
        const sent = request.postDataJSON() as { savedAt: string };
        return answer(calls, route, 200, { savedAt: sent.savedAt });
    });

    // The request whose answer recorded the report: the first of the two session-start reads.
    const landed = page.waitForResponse(async res => recorded(res.status())
        && new URL(res.url()).pathname.startsWith('/api/pmd/')
        && (await res.request().headerValue('x-pmd-device')) !== null);
    await openApp(page);
    const header = await (await landed).request().headerValue('x-pmd-device');
    expect(header, 'a recorded /pmd answer carried X-PMD-Device').not.toBeNull();
    expect(new TextEncoder().encode(header ?? '').length).toBeLessThanOrEqual(1024);

    const report = Object.fromEntries(new URLSearchParams(header ?? ''));
    for (const [key, value] of Object.entries(report)) {
        expect(SERVER[key], `a key api-time reads: ${key}`).toBeDefined();
        expect(value, key).toMatch(SERVER[key]);
    }

    // What the page itself reads, key by key.
    const device = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        const renderer: unknown = gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
        return {
            vw: window.innerWidth,
            vh: window.innerHeight,
            dpr: window.devicePixelRatio,
            touch: navigator.maxTouchPoints > 0,
            webgl2: gl !== null,
            renderer: typeof renderer === 'string' ? renderer.trim() : null,
        };
    });
    expect(report).toMatchObject({
        v: '1',
        vw: String(device.vw),
        vh: String(device.vh),
        dpr: String(device.dpr),
        touch: device.touch ? '1' : '0',
        // No pad was pressed.
        pad: '0',
    });
    expect(report['app'], 'the build').toBeDefined();
    const persisted = await page.evaluate(() => navigator.storage.persisted());
    expect(report['persist'], 'navigator.storage.persisted()').toBe(persisted ? '1' : '0');
    expect(report['preset'], 'the view and graphics preset').toMatch(device.webgl2 ? /^(?:2d|3d-[a-z]+)$/ : /^2d$/);
    if (device.renderer) expect(report['gl']).toBe(device.renderer.slice(0, 200).trim());

    // One report per session: only /pmd requests carried it, one at a time,
    // each before the last answered unrecorded (the stub's 503), and the last
    // one recorded. Nothing the boot sent after that carried it again; the
    // header never repeats a value the server already holds.
    const carried = calls.filter(call => call.device !== null);
    const carriedNames = carried.map(call => `${call.method} ${call.path} ${call.status}`);
    expect(carried.every(call => call.path.startsWith('/api/pmd/')), carriedNames.join(', ')).toBe(true);
    expect(carried.at(-1) && recorded(carried.at(-1)!.status), carriedNames.join(', ')).toBe(true);
    expect(carried.slice(0, -1).every(call => !recorded(call.status)), carriedNames.join(', ')).toBe(true);
    expect(calls.some(call => call.path === '/api/auth/current-user')).toBe(true);
    expect(calls.some(call => call.method === 'GET' && call.path === '/api/pmd/save'), 'the boot reconciled').toBe(true);
});
