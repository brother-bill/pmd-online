import type { Page, Route } from '@playwright/test';
import {
    FriendRequestsResponseSchema,
    FriendsResponseSchema,
    VisitHomeResponseSchema,
    type PlayerCard,
} from '@singularity/pmd-contracts';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import EN from '../../public/i18n/en.json';

/**
 * The road sign's Friends tab (doc 19 §4), driven like a player: a request
 * waiting on me is accepted, the new friend's friends-only home is visited
 * by account id, the friend is removed through the confirm prompt, and the
 * same door then answers the generic 404.
 *
 * Every API answer is a local `page.route` stub, parsed through the
 * canonical contract schemas so a stub that drifts from the wire fails here
 * rather than passing. No real account, friendship or server readiness is
 * claimed: the coordinated release runs the same flow against a real
 * api-time with two real accounts.
 *
 * COLD BOOT: an account session is read when the app boots (the cookie
 * session's restore, answered by the stub below, and the last-known-user
 * hint that makes the player signed in before it answers), and the shared
 * `{ game }` page booted as a guest.
 */

interface Api {
    openVisitDialog(): boolean;
    visitHome(key: string): Promise<{ status: string; source: string; plotKey: string }>;
    leaveHomeVisit(): Promise<boolean>;
}

const ME: PlayerCard = { userId: 1, teamName: 'Team Me', alias: 'Calm Eevee #1', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2 };
const FRIEND: PlayerCard = { userId: 328, teamName: 'Team Bidoof', alias: 'Brave Bidoof #328', aliasAvatar: 'Bidoof', leaderSpecies: null, rankTier: 3 };

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

const json = (route: Route, status: number, body?: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

/** The friends routes and the friend's home, as one small in-memory server. */
async function stubServer(page: Page) {
    const state = { friends: false, pending: true };
    const calls: string[] = [];
    /** Any Authorization header the app sent. The session is cookies: none. */
    const authorization: string[] = [];
    await page.route('**/api/**', route => json(route, 503, {}));
    await page.route('**/api/auth/current-user', route => json(route, 200, { id: ME.userId, email: 'me@example.test' }));
    await page.route('**/api/pmd/friends**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^.*\/pmd\/friends/, '');
        calls.push(`${request.method()} ${path || '/'}`);
        if (request.headers()['authorization']) authorization.push(request.headers()['authorization']);
        if (request.method() === 'GET' && path === '') {
            return json(route, 200, FriendsResponseSchema.parse({
                friends: state.friends ? [{ ...FRIEND, since: '2026-10-15T00:00:00Z' }] : [],
            }));
        }
        if (request.method() === 'GET' && path === '/requests') {
            return json(route, 200, FriendRequestsResponseSchema.parse({
                incoming: state.pending ? [{ id: 41, from: FRIEND, to: ME, createdAt: '2026-10-15T00:00:00Z' }] : [],
                outgoing: [],
            }));
        }
        if (request.method() === 'POST' && path === '/requests/41/accept') {
            state.pending = false;
            state.friends = true;
            return route.fulfill({ status: 204 });
        }
        if (request.method() === 'DELETE' && path === `/${FRIEND.userId}`) {
            state.friends = false;
            return route.fulfill({ status: 204 });
        }
        return json(route, 404, { code: 'request-gone' });
    });
    await page.route(`**/api/pmd/homes/${FRIEND.userId}`, route => {
        calls.push(`GET /homes/${FRIEND.userId}`);
        if (route.request().headers()['authorization']) authorization.push(route.request().headers()['authorization']);
        // A friends-only door: open to a friend, and the same plain 404 to
        // anyone else — the server never says WHY a door is shut.
        if (!state.friends) return json(route, 404, {});
        return json(route, 200, VisitHomeResponseSchema.parse({
            owner: FRIEND,
            layout: {
                tier: 1, terrain: 'beau-plains', house: 'house', visibility: 'friends',
                rooms: [{ id: 'main', w: 8, h: 6, placed: [] }, { id: 'yard', w: 5, h: 5, placed: [] }],
                residents: [], teamName: FRIEND.teamName, leaderSpecies: 'Bidoof', badge: '', rankTier: 3,
                updatedAt: '2026-10-15T00:00:00Z',
            },
            updatedAt: '2026-10-15T00:00:00Z',
        }));
    });
    return { state, calls, authorization };
}

test('accept a friend, visit their friends-only home, remove them, and the door shuts', async ({ page }) => {
    await page.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, ME.userId] as const);
    const { calls, authorization } = await stubServer(page);
    await openApp(page);
    // page.evaluate callbacks cannot close over Node functions.
    await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.openVisitDialog());
    const dialog = page.getByRole('dialog', { name: EN.story.home.visit.title });
    await dialog.getByRole('tab', { name: EN.story.home.visit.tab.friends }).click();

    // The request waiting on me: its card hands focus to Accept, outside the list.
    const list = dialog.getByRole('list', { name: EN.story.home.visit.tab.friends });
    await list.getByRole('button', { name: /Team Bidoof/ }).click();
    const accept = dialog.getByRole('button', { name: `Accept friend request from ${FRIEND.teamName}` });
    await expect(accept).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('status')).toHaveText(EN.story.friends.outcome.success);
    await expect(list.getByRole('button', { name: new RegExp(EN.story.home.visit.friends['no-leader']) })).toBeVisible();

    // A friends-only home, reached by account id with my session cookies.
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.visitHome('async:328')))
        .toMatchObject({ status: 'ready', source: 'server' });
    expect(calls).toContain('GET /homes/328');
    await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.leaveHomeVisit());

    // Remove asks first, with Keep focused; Keep sends nothing.
    await list.getByRole('button', { name: /Team Bidoof/ }).focus();
    const remove = dialog.getByRole('button', { name: `Remove friend: ${FRIEND.teamName}` });
    await remove.click();
    const prompt = page.getByRole('alertdialog', { name: EN.story.home.visit.friends.remove.title });
    await expect(prompt.getByRole('button', { name: EN.story.home.visit.friends.remove.cancel })).toBeFocused();
    await prompt.getByRole('button', { name: EN.story.home.visit.friends.remove.cancel }).click();
    expect(calls.filter(call => call.startsWith('DELETE'))).toEqual([]);

    await remove.click();
    await page.getByRole('alertdialog').getByRole('button', { name: EN.story.home.visit.friends.remove.confirm }).click();
    await expect(dialog.getByRole('status')).toHaveText(EN.story.friends.outcome.success);
    expect(calls.filter(call => call.startsWith('DELETE'))).toEqual(['DELETE /328']);
    expect(authorization, 'no request carries an Authorization header').toEqual([]);
    await expect(list.getByText(EN.story.home.visit.friends.none)).toBeVisible();

    // The same door, no longer a friend's: the generic "nobody home".
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.visitHome('async:328')))
        .toMatchObject({ status: 'empty' });
});
