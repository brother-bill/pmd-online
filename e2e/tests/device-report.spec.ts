import type { Request, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * The device report (`X-PMD-Device`, `DeviceReportService`) rides on the
 * boot cloud sync of a signed-in player: `GET /pmd/save`, and no other
 * request of the boot. The unit specs hold each key, the byte cap, the
 * guest and the 30-minute throttle; this is the seam only a browser has:
 * the real window, WebGL context and `navigator`, through the real
 * HttpClient chain, as api-time would receive it.
 *
 * Every API answer is a local `page.route` stub, as `cloud-save-paused` has
 * them: the last-known-user hint and `current-user` make the player signed
 * in, the cloud has no save yet, and every other `/api` answers 503.
 *
 * COLD BOOT: an account session is read when the app boots (the last-user
 * hint, and `current-user` answered by the stub), and the shared `{ game }`
 * page booted as a guest.
 */

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';
const ME = { id: 41, email: 'me@example.test', name: '', created_at: '2026-01-01T00:00:00Z' };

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
}

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function record(calls: ApiCall[], request: Request): Promise<void> {
    calls.push({ method: request.method(), path: new URL(request.url()).pathname, device: await request.headerValue('x-pmd-device') });
}

test('a signed-in boot reports its device on GET /pmd/save, and on nothing else', async ({ page }) => {
    await page.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, ME.id] as const);
    const calls: ApiCall[] = [];
    await page.route('**/api/**', async route => {
        await record(calls, route.request());
        return json(route, 503, {});
    });
    await page.route('**/api/auth/current-user', async route => {
        await record(calls, route.request());
        return json(route, 200, ME);
    });
    await page.route('**/api/pmd/save**', async route => {
        const request = route.request();
        await record(calls, request);
        if (request.method() === 'GET') return json(route, 200, { blob: null, revision: 0 });
        const sent = request.postDataJSON() as { savedAt: string };
        return json(route, 200, { savedAt: sent.savedAt });
    });

    const reconciled = page.waitForResponse(res => res.url().includes('/api/pmd/save') && res.request().method() === 'GET');
    await openApp(page);
    const header = await (await reconciled).request().headerValue('x-pmd-device');
    expect(header, 'GET /pmd/save carries X-PMD-Device').not.toBeNull();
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

    // The boot's other API requests went without it: one report per session.
    const carried = calls.filter(call => call.device !== null).map(call => `${call.method} ${call.path}`);
    expect(carried).toEqual(['GET /api/pmd/save']);
    expect(calls.some(call => call.path === '/api/auth/current-user')).toBe(true);
});
