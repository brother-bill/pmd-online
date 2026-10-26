import type { Page, Route } from '@playwright/test';
import {
    PendingRescueThanksResponseSchema,
    RescueThanksReceiptResponseSchema,
    RescueThanksReceiptSchema,
    RescueThanksSchema,
    SendRescueThanksRequestSchema,
} from '@singularity/pmd-contracts';
import type { RescueThanks } from '@singularity/pmd-contracts';
import { test, expect } from '../helpers/fixtures';
import { assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import EN from '../../public/i18n/en.json';

/**
 * A rescue thank-you, both halves (#2027): the rescued player picks a bag
 * item in the real picker and sends it, the item leaves the bag only once
 * the server took it, and on the rescuer's next town-visit pass the gift is
 * added, collected and announced — with a collect that fails first, so the
 * retry is proved to add the gift once.
 *
 * One browser plays both players: every API answer is a local page.route
 * stub, parsed through the canonical contract schemas so a stub that drifts
 * from the wire fails here, and the stub lists back to the "rescuer" what
 * the "poster" sent. A rescue CODE cannot carry a thank-you (it has no job
 * on the server for the gift to ride), so the job is a board rescue's id.
 * The coordinated release runs the same flow against a real api-time with
 * two real accounts.
 *
 * COLD BOOT: an account session is read from storage when the app boots,
 * and the shared `{ game }` page booted as a guest.
 */

interface Api {
    addToBag(itemId: string, qty: number): Promise<boolean>;
    bagContents(): Promise<{ itemId: string; qty: number }[]>;
    offerRescueThanks(jobId: number, rescuerName: string | null): boolean;
    receiveRescueThanks(): Promise<number[]>;
    settleResetLifecycle(): Promise<void>;
}

const JOB_ID = 77;
const FROM_NAME = 'Brave Charizard #4821';
const TEAM_NAME = 'Lampkeepers';

/** A bearer the client believes is fresh for an hour: header.payload.signature. */
function fakeJwt(): string {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: '1', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

const json = (route: Route, status: number, body?: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

/** The four thank-you routes, as one small in-memory ledger. */
async function stubServer(page: Page) {
    const state = { thanks: null as RescueThanks | null, requestId: null as string | null, collected: false, collectFailures: 1 };
    const calls: string[] = [];
    await page.route('**/api/**', route => json(route, 503, {}));
    await page.route('**/api/auth/current-user', route => json(route, 200, { id: 1, email: 'me@example.test' }));
    await page.route('**/api/pmd/rescues/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^.*\/pmd\/rescues/, '');
        calls.push(`${request.method()} ${path}`);
        if (request.method() === 'POST' && path === `/${JOB_ID}/thanks`) {
            if (state.thanks) return json(route, 409, { code: 'already-thanked', message: 'this rescue has already been thanked' });
            const body = SendRescueThanksRequestSchema.parse(request.postDataJSON());
            state.requestId = body.requestId ?? null;
            state.thanks = RescueThanksSchema.parse({
                id: 900, jobId: JOB_ID, fromName: FROM_NAME, teamName: TEAM_NAME, gift: body.gift, createdAt: new Date().toISOString(),
            });
            return json(route, 201, RescueThanksReceiptSchema.parse({ jobId: JOB_ID, thanksId: 900, requestId: state.requestId, gift: body.gift }));
        }
        if (request.method() === 'GET' && path === `/${JOB_ID}/thanks`) {
            return json(route, 200, RescueThanksReceiptResponseSchema.parse({
                receipt: state.thanks ? { jobId: JOB_ID, thanksId: 900, requestId: state.requestId, gift: state.thanks.gift } : null,
            }));
        }
        if (request.method() === 'GET' && path === '/thanks/pending') {
            return json(route, 200, PendingRescueThanksResponseSchema.parse({
                thanks: state.thanks && !state.collected ? [state.thanks] : [],
            }));
        }
        if (request.method() === 'POST' && path === '/thanks/900/collect' && state.thanks) {
            if (state.collectFailures > 0) {
                state.collectFailures--;
                return json(route, 503, {});
            }
            state.collected = true;
            return json(route, 200, state.thanks);
        }
        return json(route, 404, {});
    });
    return { state, calls };
}

const berries = async (page: Page) =>
    (await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.bagContents()))
        .find(row => row.itemId === 'oran_berry')?.qty ?? 0;

test('the rescued player sends a thank-you and the rescuer receives it once', async ({ page }) => {
    await page.addInitScript(tokens => {
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(tokens));
    }, { accessToken: fakeJwt(), refreshToken: 'refresh' });
    const { state, calls } = await stubServer(page);
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
    await playFromMenu(page);
    // The square's own arrival pass is the rescuer's town visit: it runs
    // `receivePending` after its repairs, and player control comes BEFORE
    // that. Left running, it picked up the gift sent below, added it and spent
    // the stub's one failing collect, so the test's first pass collected at
    // once (`[900]`, not `[]`) or the berry was back before the sender's
    // count. One browser plays both players here; in the game they are two.
    // `settleResetLifecycle` awaits that entry flow, as the shared fixture
    // does for every warm arrival.
    await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.settleResetLifecycle());
    await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.addToBag('oran_berry', 2));
    const before = await berries(page);

    // ── the rescued player: pick, read back, send ──
    await page.evaluate(
        ([jobId, name]) => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.offerRescueThanks(jobId, name),
        [JOB_ID, FROM_NAME] as [number, string],
    );
    const thanksText = EN.story.rescue.thanks;
    const dialog = page.getByRole('dialog', { name: thanksText.title });
    await expect(dialog).toBeVisible();
    const grid = dialog.getByRole('grid', { name: thanksText.choices });
    await grid.getByRole('button', { name: `Oran Berry, ${before} in your bag` }).click();
    const send = dialog.getByRole('button', { name: 'Send Oran Berry' });
    await expect(send).toBeFocused();
    // Still in the bag until the server answers
    expect(await berries(page)).toBe(before);
    await page.keyboard.press('Enter');
    await expect(dialog.locator('p.status')).toHaveText(thanksText.sent.replace('{{gift}}', 'Oran Berry'));
    expect(state.thanks?.gift).toEqual({ kind: 'item', itemId: 'oran_berry' });
    expect(await berries(page)).toBe(before - 1);
    const done = dialog.getByRole('button', { name: thanksText.done });
    await expect(done).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();

    // A second send for the same rescue is refused by the journal, not the server
    const posts = calls.filter(call => call.startsWith('POST') && call.endsWith('/thanks')).length;
    await page.evaluate(
        ([jobId, name]) => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.offerRescueThanks(jobId, name),
        [JOB_ID, FROM_NAME] as [number, string],
    );
    await expect(dialog).toBeHidden();
    expect(calls.filter(call => call.startsWith('POST') && call.endsWith('/thanks'))).toHaveLength(posts);

    // ── the rescuer: the collect fails once, so the first pass adds and holds ──
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.receiveRescueThanks())).toEqual([]);
    expect(await berries(page)).toBe(before);

    // …and the retry collects without adding it again, then says who sent what
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.receiveRescueThanks())).toEqual([900]);
    expect(await berries(page)).toBe(before);
    expect(state.collected).toBe(true);
    await expect(page.locator('app-story-text-dialog .story-line-sizer')).toHaveAttribute(
        'data-text',
        thanksText.received
            .replace('{{fromName}}', FROM_NAME)
            .replace('{{teamName}}', TEAM_NAME)
            .replace('{{gift}}', 'Oran Berry'),
    );
});
