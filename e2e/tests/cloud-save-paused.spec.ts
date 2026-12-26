import type { Page, Request, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import EN from '../../public/i18n/en.json';

/**
 * The cloud save refused with a 401 after a failed session renewal
 * (production, 2026-11-28: `refresh` 401, then `PUT /pmd/save` 401, and the
 * player was told nothing). Played like a player: the save is refused, the
 * notice says the cloud save is paused and offers Sign in, the player signs
 * back in through the sign-in dialog, and the save they kept on this device
 * goes through.
 *
 * Every API answer is a local `page.route` stub, one small in-memory
 * api-time whose session is `live` or `dead`. Google's sign-in script is
 * stood in for by `fakeGoogleSignIn`, the way the API is: the app's own
 * `exchangeCredential` → `/auth/google/id-token` → session restore → save
 * reconcile all run for real.
 *
 * COLD BOOT: an account session is read when the app boots (the last-user
 * hint, and `current-user` answered by the stub), and the shared `{ game }`
 * page booted as a guest. The stand-in Google script must not outlive the
 * test either.
 */

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';
const ME = { id: 41, email: 'me@example.test', name: '', created_at: '2026-01-01T00:00:00Z' };

interface SaveCall {
    /** Which page load sent it (`state.doc`). */
    doc: number;
    method: string;
    status: number;
    body: { profile?: unknown; roster?: { species?: string }[] } | null;
}

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const refused = (route: Route) => json(route, 401, { message: 'Authentication request failed' });

/**
 * api-time as this test needs it. The session dies from page load `deadFrom`
 * on: it can no longer be refreshed, and the save is refused, exactly as the
 * production log has it, until a Google sign-in brings it back.
 * `current-user` keeps answering so that load holds a session to push
 * under: the access cookie outlived the refresh token by a minute. Keyed on
 * the page load rather than flipped mid-test, so a push still in flight from
 * the load before cannot be the one refused.
 */
async function stubServer(page: Page) {
    const state = { doc: 0, deadFrom: null as number | null, revived: false, saves: [] as SaveCall[], refreshes: [] as number[] };
    // Once per document: `framenavigated` also fires for the router's
    // same-document URL changes.
    page.on('domcontentloaded', () => {
        state.doc++;
    });
    const dead = () => state.deadFrom !== null && state.doc >= state.deadFrom && !state.revived;
    await page.route('**/api/**', route => json(route, 503, {}));
    await page.route('**/api/auth/current-user', route => json(route, 200, ME));
    await page.route('**/api/auth/refresh', route => {
        state.refreshes.push(state.doc);
        return dead() ? refused(route) : json(route, 200, {});
    });
    await page.route('**/api/auth/google/id-token', route => {
        state.revived = true;
        return json(route, 200, {});
    });
    await page.route('**/api/pmd/save**', route => {
        const request: Request = route.request();
        const status = request.method() === 'PUT' && dead() ? 401 : 200;
        state.saves.push({ doc: state.doc, method: request.method(), status, body: request.postDataJSON() as SaveCall['body'] });
        if (status === 401) return refused(route);
        // No cloud save yet, so every reconcile decides to push this one.
        if (request.method() === 'GET') return json(route, 200, { blob: null, revision: 0 });
        const sent = request.postDataJSON() as { savedAt: string };
        return json(route, 200, { savedAt: sent.savedAt });
    });
    // Google's own script is never fetched: `fakeGoogleSignIn` stands in.
    await page.route('https://accounts.google.com/**', route => route.abort());
    return state;
}

/**
 * Google Identity Services, as far as the sign-in dialog uses it
 * (`PmdAuthService.renderSignInButton`): `initialize` keeps the callback,
 * `renderButton` draws a button that hands it an ID token.
 */
async function fakeGoogleSignIn(page: Page): Promise<void> {
    await page.evaluate(() => {
        let callback: ((response: { credential: string }) => void) | null = null;
        (window as unknown as { google: unknown }).google = {
            accounts: {
                id: {
                    initialize: (config: { callback: (response: { credential: string }) => void }) => {
                        callback = config.callback;
                    },
                    renderButton: (host: HTMLElement) => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = 'Sign in with Google';
                        button.addEventListener('click', () => callback?.({ credential: 'e2e-google-id-token' }));
                        host.appendChild(button);
                    },
                },
            },
        };
    });
}

const exportSave = (page: Page) =>
    page.evaluate(() =>
        (window as unknown as { __pmdTestApi: { exportSave(): Promise<{ roster: { species: string }[] }> } })
            .__pmdTestApi.exportSave());

test('a save refused 401 pauses the cloud save, says so, and goes through after signing back in', async ({ page }) => {
    await page.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, ME.id] as const);
    const server = await stubServer(page);

    // A signed-in player with a save on this device.
    await openApp(page);
    await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: { completeQuiz(n: string, s: string): Promise<void> } })
            .__pmdTestApi.completeQuiz('Docile', 'Charmander'));

    // The refresh token dies. The next visit's first checkpoint is refused.
    const visit = server.doc + 1;
    server.deadFrom = visit;
    const calls = () => server.saves.filter(call => call.doc === visit);
    // This visit's own: the first visit's save may still be waiting for its answer.
    const refusedPut = page.waitForResponse(res =>
        server.doc === visit && res.url().includes('/api/pmd/save') && res.request().method() === 'PUT');
    await openApp(page);
    expect((await refusedPut).status()).toBe(401);

    const banner = page.locator('app-transfer-notice-banner');
    await expect(banner.getByRole('status')).toContainText(EN.transfer.sync.paused);
    const signIn = banner.getByRole('button', { name: EN.transfer.banner.signIn });
    await expect(signIn).toBeVisible();
    // One refused save and one refused renewal; nothing retried.
    expect(calls().map(call => `${call.method} ${call.status}`)).toEqual(['GET 200', 'PUT 401']);
    expect(server.refreshes.filter(doc => doc === visit)).toHaveLength(1);
    // The save stayed on this device.
    const kept = await exportSave(page);
    expect(kept.roster.map(entry => entry.species)).toContain('Charmander');

    // Sign in again, from the notice.
    await fakeGoogleSignIn(page);
    await signIn.click();
    const dialog = page.getByRole('dialog', { name: EN.authSignIn.label });
    await expect(dialog).toBeVisible();
    const landedPut = page.waitForResponse(res =>
        res.url().includes('/api/pmd/save') && res.request().method() === 'PUT' && res.status() === 200);
    await dialog.getByRole('button', { name: 'Sign in with Google' }).click();
    await landedPut;

    // Reconciled first, then the save kept on this device was pushed.
    expect(calls().map(call => `${call.method} ${call.status}`)).toEqual(['GET 200', 'PUT 401', 'GET 200', 'PUT 200']);
    const pushed = calls()[3].body;
    expect(pushed?.roster?.map(entry => entry.species)).toEqual(kept.roster.map(entry => entry.species));
    expect(pushed?.profile).toEqual(calls()[1].body?.profile);
    await expect(banner.getByRole('status')).toHaveCount(0);
});
