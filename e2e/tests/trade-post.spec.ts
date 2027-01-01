import type { BrowserContext, Locator, Page, Route, TestInfo } from '@playwright/test';
import {
    CreateListingSchema,
    CreateParcelSchema,
    FriendRequestsResponseSchema,
    FriendsResponseSchema,
    ImportStockSchema,
    ListingSchema,
    MARKET_CONFIG,
    MarketPageSchema,
    MarketQuerySchema,
    ParcelSchema,
    ParcelsSchema,
    PlayerCardSchema,
    VaultSchema,
    WithdrawalsSchema,
    importAskFor,
    importBidFor,
    listingFeeFor,
    priceBoundsFor,
    saleTaxFor,
    tradeRuleFor,
    type Listing,
    type Parcel,
    type PlayerCard,
    type VaultItem,
} from '@singularity/pmd-contracts';
import { test, expect } from '../helpers/fixtures';
import { assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { nextFrame } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

/**
 * Pelipper's Trade Post, by keyboard only (doc 24 §6.3, §8; the redesign's
 * audit is `records/review/trade-post-redesign/README.md`): the wallet line in
 * the header, a Market buy whose confirmation restates the good, the price
 * and the seller, a listing at Your stall with the quantity and the price
 * stepped and the fee shown before it is confirmed, and a parcel to a
 * friend picked from the friends list, which the Sent shelf then names.
 *
 * Every press is a real key through the browser: arrows walk a shelf, Enter
 * opens a tile's pane and presses its button, E is the next counter (the
 * dialog's tab key), Shift+Tab reaches a prompt's yes. Nothing is clicked,
 * and focus is asserted at every step, because where focus lands after a
 * press is the part a keyboard player depends on and the unit specs cannot
 * see across five counters.
 *
 * The Post's routes are a small in-memory server: every body it answers
 * with, and every write body the app sends it, is parsed through the
 * `@singularity/pmd-contracts` schemas, so a stub that drifts from the wire
 * fails here instead of passing. It is not a second api-time: a buy, a
 * listing and a parcel do what the client is told they did, and nothing is
 * claimed about the server's own rules. Parcels between two real players
 * are not in this suite (the README's "What stays").
 *
 * The Market at the start and the Sent shelf at the end are attached at
 * 2560x1440 and 390x844 (`after-*.png`, the same two sizes as
 * `scripts/capture-trade-post.cjs --prefix after`), so a `ci`-labeled run's
 * report carries them. The 390x844 one is this page's window resized, not a
 * touch context.
 *
 * COLD BOOT: the Post reads the account session when the app boots (the
 * cookie session's restore, answered by the stub below, and the last-known
 * user hint that makes the player signed in before it answers), and the
 * shared `{ game }` page booted as a guest, who gets the sign-in state on
 * three of the five counters.
 *
 * One journey, three serial tests on one page: the boot and the Post's open
 * are `beforeAll`'s, and each counter's leg is a test that starts where the
 * last one left focus. As one test it was a cold boot plus ~150 keyboard
 * round trips in 90s, and it ran out of it on a loaded runner with every
 * assertion passing (nightly 45476858159; ~0.5s a round trip on a box at
 * load 11 on 4 CPUs). A leg leans on the one before, so a failure skips the
 * rest, which is what a journey should do.
 */

const M = EN.story.market;

const ME: PlayerCard = { userId: 1, teamName: 'Team Me', alias: 'Calm Eevee #0001', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 1 };
const FRIEND: PlayerCard = { userId: 328, teamName: 'Team Bidoof', alias: 'Brave Bidoof #4821', aliasAvatar: 'Bidoof', leaderSpecies: 'Bidoof', rankTier: 3 };
const LANTURN = { id: 512, name: 'Team Lanturn' };

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

/** The two sizes the redesign's README shows, and the capture script shoots. */
const SHOT_SIZES = [
    { tag: '2560x1440', viewport: { width: 2560, height: 1440 } },
    { tag: '390x844', viewport: { width: 390, height: 844 } },
] as const;

const DAY_MS = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY_MS).toISOString();

const provenance = () => ({
    mint: { source: 'import' as const, sourceId: 'e2e-fixture', dayKey: '2026-11-20', mintedFor: ME.userId, at: iso(-2) },
    chain: [],
});

const vaultItem = (id: number, itemId: string, qty: number): VaultItem => ({ id, itemId, qty, provenance: provenance(), updatedAt: iso(-1) });

function listing(id: number, seller: { id: number; name: string | null }, itemId: string, qty: number, priceEach: number, ageDays: number): Listing {
    return ListingSchema.parse({
        id, sellerId: seller.id, sellerTeamName: seller.name, kind: 'item', itemId, qty, pokemon: null,
        priceEach, total: priceEach * qty, status: 'active',
        expiresAt: iso(MARKET_CONFIG.listingExpiryDays - ageDays), createdAt: iso(-ageDays), soldAt: null,
    });
}

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * The Post's routes as one stateful in-memory server, and the writes it was
 * sent, in order. Every other `/api` path is a 503, as in `home-friends`.
 */
async function stubPost(page: Page) {
    const state = {
        wallet: 1840,
        items: [vaultItem(11, 'reviver_seed', 2), vaultItem(12, 'oran_berry', 12), vaultItem(13, 'heal_seed', 40), vaultItem(14, 'max_elixir', 1)],
        market: [
            listing(101, { id: FRIEND.userId, name: FRIEND.teamName }, 'reviver_seed', 1, 700, 0.1),
            listing(102, LANTURN, 'oran_berry', 10, 60, 0.3),
            listing(103, { id: 77, name: null }, 'max_elixir', 2, 480, 0.8),
            listing(104, LANTURN, 'blast_seed', 3, 90, 2),
        ],
        mine: [listing(201, { id: ME.userId, name: ME.teamName }, 'sitrus_berry', 4, 180, 1)],
        inbox: [] as Parcel[],
        outbox: [] as Parcel[],
        nextId: 300,
    };
    // A gift from the friend, so the Inbox names them once the friends list is in.
    state.inbox.push(ParcelSchema.parse({
        id: 301, fromId: FRIEND.userId, toId: ME.userId,
        offer: { items: [{ itemId: 'sitrus_berry', qty: 3 }], pokemonIds: [], poke: 0 },
        ask: { items: [], pokemonIds: [], poke: 0 },
        status: 'pending', expiresAt: iso(MARKET_CONFIG.parcelExpiryDays - 0.5), createdAt: iso(-0.5), settledAt: null,
    }));
    const writes: string[] = [];

    const vault = () => VaultSchema.parse({ items: state.items, pokemon: [], wallet: state.wallet, frozen: false, serverTime: iso(0) });
    const take = (itemId: string, qty: number) => {
        const row = state.items.find(item => item.itemId === itemId);
        if (!row || row.qty < qty) throw new Error(`the app sent ${qty} ${itemId}, which the vault does not hold`);
        row.qty -= qty;
        state.items = state.items.filter(item => item.qty > 0);
    };
    const give = (itemId: string, qty: number) => {
        const row = state.items.find(item => item.itemId === itemId);
        if (row) row.qty += qty;
        else state.items.push(vaultItem(++state.nextId, itemId, qty));
    };
    const importRow = (itemId: string, qtyLeft: number) => {
        const rule = tradeRuleFor(itemId)!;
        return { itemId, price: importAskFor(rule), qtyLeft, buyback: importBidFor(rule) };
    };

    async function answer(route: Route): Promise<void> {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^.*?\/api(?=\/)/, '');
        const method = request.method();
        if (path === '/auth/current-user') return json(route, 200, { id: ME.userId, email: 'me@example.test' });
        if (method === 'GET') {
            switch (path) {
                case '/pmd/market': {
                    const query = MarketQuerySchema.parse(Object.fromEntries(url.searchParams));
                    const rows = state.market
                        .filter(row => row.status === 'active' && (!query.kind || row.kind === query.kind) && (!query.itemId || row.itemId === query.itemId))
                        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
                    return json(route, 200, MarketPageSchema.parse({ items: rows.slice(0, query.limit), nextCursor: null, hasMore: false }));
                }
                case '/pmd/market/mine':
                    return json(route, 200, MarketPageSchema.parse({ items: state.mine, nextCursor: null, hasMore: false }));
                case '/pmd/vault':
                    return json(route, 200, vault());
                case '/pmd/vault/withdrawals':
                    return json(route, 200, WithdrawalsSchema.parse({ rows: [] }));
                case '/pmd/import':
                    return json(route, 200, ImportStockSchema.parse({
                        dayKey: iso(0).slice(0, 10), serverTime: iso(0),
                        rows: [importRow('oran_berry', 12), importRow('heal_seed', 30)],
                    }));
                case '/pmd/parcels':
                    return json(route, 200, ParcelsSchema.parse({ inbox: state.inbox, outbox: state.outbox }));
                case '/pmd/friends':
                    return json(route, 200, FriendsResponseSchema.parse({ friends: [{ ...FRIEND, since: iso(-30) }] }));
                case '/pmd/friends/requests':
                    return json(route, 200, FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] }));
                case '/pmd/players/me':
                    return json(route, 200, PlayerCardSchema.parse(ME));
            }
            return json(route, 503, {});
        }
        if (method !== 'POST') return json(route, 503, {});
        const bought = /^\/pmd\/market\/listings\/(\d+)\/buy$/.exec(path);
        if (bought) {
            const row = state.market.find(entry => entry.id === Number(bought[1]) && entry.status === 'active');
            if (!row || state.wallet < row.total) return json(route, 409, { code: 'listing-gone' });
            writes.push(`buy ${row.id}`);
            state.wallet -= row.total;
            give(row.itemId!, row.qty);
            row.status = 'sold';
            row.soldAt = iso(0);
            return json(route, 200, ListingSchema.parse(row));
        }
        if (path === '/pmd/market/listings') {
            const body = CreateListingSchema.parse(request.postDataJSON());
            if (body.kind !== 'item' || !body.itemId) throw new Error('this journey lists an item');
            const qty = body.qty ?? 1;
            writes.push(`list ${qty} ${body.itemId} at ${body.priceEach}`);
            take(body.itemId, qty);
            state.wallet -= listingFeeFor(body.priceEach, qty);
            const created = listing(++state.nextId, { id: ME.userId, name: ME.teamName }, body.itemId, qty, body.priceEach, 0);
            state.mine.unshift(created);
            return json(route, 200, created);
        }
        if (path === '/pmd/parcels') {
            const body = CreateParcelSchema.parse(request.postDataJSON());
            writes.push(`parcel to ${body.toUserId}: ${body.offer.items.map(item => `${item.qty} ${item.itemId}`).join(', ')}`);
            for (const item of body.offer.items) take(item.itemId, item.qty);
            const parcel = ParcelSchema.parse({
                id: ++state.nextId, fromId: ME.userId, toId: body.toUserId, offer: body.offer, ask: body.ask,
                status: 'pending', expiresAt: iso(MARKET_CONFIG.parcelExpiryDays), createdAt: iso(0), settledAt: null,
            });
            state.outbox.unshift(parcel);
            return json(route, 200, parcel);
        }
        return json(route, 503, {});
    }

    await page.route('**/api/**', answer);
    return { state, writes };
}

/** An en.json line with its `{{name}}` holes filled, as the app's translate pipe fills them. */
const fill = (template: string, params: Record<string, string | number>) =>
    template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

/** A line filled up to its `{{hole}}`: a sentence whose rest is a date the browser formats. */
const fillUpTo = (template: string, hole: string, params: Record<string, string | number>) =>
    fill(template.slice(0, template.indexOf(`{{${hole}}}`)), params).trimEnd();

/** The element that holds focus right now, as one locator. */
const focused = (page: Page) => page.locator(':focus');

/** Does `target` hold focus, or contain what does (a grid's roving cell)? */
const holdsFocus = (target: Locator) =>
    target.evaluate(element => element === document.activeElement || element.contains(document.activeElement));

/**
 * Press `key` until `target` holds focus, checking before each press. For a
 * stop whose distance depends on where the dialog put focus first (its open,
 * a counter switch); every step after that asserts its one landing exactly.
 */
async function pressUntilFocused(page: Page, key: string, target: Locator, what: string, max = 16): Promise<void> {
    await expect(target, `${what} is not on screen`).toBeVisible();
    for (let presses = 0; presses <= max; presses++) {
        if (await holdsFocus(target)) return;
        if (presses < max) await page.keyboard.press(key);
    }
    throw new Error(`${max} presses of ${key} never put focus on ${what}`);
}

/**
 * Answer a prompt that opened on "Not now" with its yes, by keyboard:
 * Shift+Tab to the yes, then Enter. A prompt takes no Enter inside its grace
 * window (`ConfirmGrace`, `BALANCE.confirmGraceMs`), so Enter is pressed
 * until the prompt goes, as `restaurant`'s day card is.
 */
async function answerYes(page: Page, prompt: Locator, yes: string): Promise<void> {
    await expect(prompt.getByRole('button', { name: M.action.dismiss, exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(prompt.getByRole('button', { name: yes, exact: true })).toBeFocused();
    await expect(async () => {
        if (await prompt.isVisible()) await page.keyboard.press('Enter');
        await expect(prompt).toBeHidden({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
}

/** The page at each of the README's two sizes, attached to the report, then back to its own size. */
async function attachShots(page: Page, testInfo: TestInfo, state: string): Promise<void> {
    const own = page.viewportSize();
    for (const size of SHOT_SIZES) {
        await page.setViewportSize(size.viewport);
        // Two frames: the resize lands, then the overlay lays out at the new size.
        await nextFrame(page);
        await nextFrame(page);
        await testInfo.attach(`after-${state}-${size.tag}`, { body: await page.screenshot(), contentType: 'image/png' });
    }
    if (own) {
        await page.setViewportSize(own);
        await nextFrame(page);
    }
}

test.describe('the Trade Post by keyboard', () => {
    test.describe.configure({ mode: 'serial' });

    let context: BrowserContext;
    let page: Page;
    let writes: string[];
    let dialog: Locator;

    test.beforeAll(async ({ browser }) => {
        // A desktop-sized window for the journey; the Market's shelf is also
        // counted at 1280x720 below, where it showed two listings a page until
        // the short window folded the subtitle and the search hint.
        context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
        await mirrorAssets(context);
        await context.addInitScript(([key, id]) => {
            localStorage.setItem(key, JSON.stringify({ id }));
        }, [LAST_USER_HINT_KEY, ME.userId] as const);
        page = await context.newPage();
        ({ writes } = await stubPost(page));
        await openApp(page);
        if (!(await assetsReachable(page))) {
            await context.close();
            test.skip(true, 'game asset CDN unreachable here');
            return;
        }
        await playFromMenu(page);
        await page.evaluate(() => (window as unknown as { __pmdTestApi: { openHubStation(station: string): void } }).__pmdTestApi.openHubStation('post'));
        dialog = page.getByRole('dialog', { name: M.title });
        await expect(dialog).toBeVisible();
    });

    test.afterAll(async () => {
        await context?.close();
    });

    const tab = (name: string) => dialog.getByRole('tab', { name, exact: true });
    const wallet = (amount: number) => dialog.getByRole('status').filter({ hasText: fill(M.wallet.line, { amount }) });
    const cell = (good: string, cost: number, seller: string) => fill(M.cell.label, { good, price: cost, seller });
    const notice = (text: string) => dialog.getByText(text, { exact: true });

    /** Heal Seed ×39 at Kecleon's price (clamped to the bounds) plus one: the stall leg's listing, which the parcel leg's write log repeats. */
    const heal = priceBoundsFor('heal_seed')!;
    const qty = 39;
    const startPrice = Math.min(heal.max, Math.max(heal.min, importAskFor(tradeRuleFor('heal_seed')!)));
    const price = startPrice + 1;

    test('the wallet line and a Market buy', async () => {
        // ── the header: the Post wallet, in words that say what it is ──
        await expect(wallet(1840)).toBeVisible();
        await expect(wallet(1840)).toContainText(M.wallet.apart);

        // ── Market: the shelf, by arrows; Enter opens the pane on Buy ──
        const listings = dialog.getByRole('grid', { name: M.grid.label });
        await expect(listings.getByRole('button')).toHaveCount(4);
        // A laptop's 1280x720: all four on one page too, two rows of two beside
        // the pane (market-shelf-room.spec.ts has the arithmetic). Counted, not
        // walked: the journey goes on at its own size.
        await page.setViewportSize({ width: 1280, height: 720 });
        await nextFrame(page);
        await nextFrame(page);
        await expect(listings.getByRole('button')).toHaveCount(4);
        await page.setViewportSize({ width: 1920, height: 1080 });
        await nextFrame(page);
        await expect(listings.getByRole('button')).toHaveCount(4);
        await attachShots(page, test.info(), 'market');
        await pressUntilFocused(page, 'Tab', listings, 'the Market shelf');
        await expect(focused(page)).toHaveAttribute('aria-label', cell('Reviver Seed ×1', 700, FRIEND.teamName));
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await expect(focused(page)).toHaveAttribute('aria-label', cell('Max Elixir ×2', 960, M.seller.anonymous));
        await page.keyboard.press('ArrowLeft');
        await expect(focused(page)).toHaveAttribute('aria-label', cell('Oran Berry ×10', 600, LANTURN.name));
        await page.keyboard.press('Enter');
        await expect(dialog.getByRole('button', { name: fill(M.buy.action, { price: 600, good: 'Oran Berry ×10' }), exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        const buyPrompt = page.getByRole('alertdialog', { name: M.buy.confirm.title });
        // The confirmation restates the trade: the good, the seller, the price, and the wallet after it.
        await expect(buyPrompt).toContainText(
            fill(M.buy.confirm.body, { good: 'Oran Berry ×10', seller: LANTURN.name, total: 600, after: 1240 }),
        );
        await answerYes(page, buyPrompt, M.action.buy);
        await expect(notice(fill(M.buy.ok, { good: 'Oran Berry ×10' }))).toBeVisible();
        await expect(wallet(1240)).toBeVisible();
        expect(writes).toEqual(['buy 102']);

    });

    test('a listing at Your stall, the fee shown before it is confirmed', async () => {
        // ── Your stall: E is the next counter, from wherever focus is ──
        await page.keyboard.press('e');
        await expect(tab(M.tabs.stall)).toHaveAttribute('aria-selected', 'true');
        const yourListings = dialog.getByRole('button', { name: M.list.listings, exact: true });
        const listNew = dialog.getByRole('button', { name: M.stall.mode.new, exact: true });
        await pressUntilFocused(page, 'Tab', yourListings, 'the stall toolbar');
        await page.keyboard.press('ArrowRight');
        await expect(listNew).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(listNew).toHaveAttribute('aria-pressed', 'true');

        // Pick the Heal Seed stack, two tiles along. The Vault's four stacks are
        // on the shelf first, so Tab lands on a tile and not on the empty line.
        // At 1920x1080 all four are on one page, two rows of two beside the pane,
        // and the pane shows the first stack's description whole: main had one
        // row ("Page 1 / 2") and cut the description off at the pane's foot.
        // stall-shelf-room.spec.ts has the arithmetic.
        const picks = dialog.getByRole('grid', { name: M.stall.grid.picks });
        await expect(picks.getByRole('button')).toHaveCount(4);
        const description = dialog.locator('.panel .panel-desc');
        await expect(description).toBeVisible();
        expect(
            await description.evaluate(line => {
                const region = line.closest('.panel-body')!.getBoundingClientRect();
                const box = line.getBoundingClientRect();
                return box.top >= region.top - 0.5 && box.bottom <= region.bottom + 0.5;
            }),
            'the description sits inside the pane, unclipped',
        ).toBe(true);
        // A laptop's 1280x720: at least one full row. Counted, not walked: the
        // journey goes on at its own size.
        await page.setViewportSize({ width: 1280, height: 720 });
        await nextFrame(page);
        await nextFrame(page);
        await expect.poll(() => picks.getByRole('button').count()).toBeGreaterThanOrEqual(2);
        await page.setViewportSize({ width: 1920, height: 1080 });
        await nextFrame(page);
        await expect(picks.getByRole('button')).toHaveCount(4);
        await page.keyboard.press('Tab');
        await expect(focused(page)).toHaveAttribute('aria-label', fill(M.stall.pick.cell, { good: 'Reviver Seed ×2', ...priceBoundsFor('reviver_seed')! }));
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await expect(focused(page)).toHaveAttribute('aria-label', fill(M.stall.pick.cell, { good: 'Heal Seed ×40', ...heal }));
        await page.keyboard.press('Enter');

        // How many: starts at the whole stack; one fewer.
        const howMany = dialog.getByRole('spinbutton', { name: M.list.qty.label, exact: true });
        await expect(howMany).toBeFocused();
        await expect(howMany).toHaveAttribute('aria-valuetext', fill(EN.story.storage.qty.valuetext, { count: 40, max: 40 }));
        await page.keyboard.press('ArrowDown');
        await expect(howMany).toHaveAttribute('aria-valuetext', fill(EN.story.storage.qty.valuetext, { count: 39, max: 40 }));

        // Enter goes on to the price, which starts at Kecleon's; one more.
        const total = price * qty;
        const fee = listingFeeFor(price, qty);
        const tax = saleTaxFor(total);
        await page.keyboard.press('Enter');
        const asking = dialog.getByRole('spinbutton', { name: M.list.price.label, exact: true });
        await expect(asking).toBeFocused();
        await expect(asking).toHaveAttribute('aria-valuenow', String(startPrice));
        await page.keyboard.press('ArrowUp');
        await expect(asking).toHaveAttribute('aria-valuenow', String(price));

        // The fee and what a sale pays are on the form, before anything is confirmed.
        await expect(notice(fill(M.list.fee, { fee }))).toBeVisible();
        await expect(notice(fill(M.list.proceeds, { total, tax, net: total - tax }))).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(dialog.getByRole('button', { name: fill(M.list.button, { total }), exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        const listPrompt = page.getByRole('alertdialog', { name: M.list.confirm.title });
        await expect(listPrompt).toContainText(
            fillUpTo(M.list.confirm.body, 'expires', { good: `Heal Seed ×${qty}`, price, total, fee, tax, net: total - tax }),
        );
        await answerYes(page, listPrompt, M.action.list);
        await expect(notice(fill(M.list.ok, { good: `Heal Seed ×${qty}`, price: total }))).toBeVisible();
        // Listed: the stall shows its listings again, with focus on the new one.
        await expect(yourListings).toHaveAttribute('aria-pressed', 'true');
        await expect(focused(page)).toHaveAttribute('aria-label', new RegExp(`^Heal Seed ×${qty}, ${total} Poké\\. For sale · ends `));
        await expect(wallet(1240 - fee)).toBeVisible();
        expect(writes).toEqual(['buy 102', `list ${qty} heal_seed at ${price}`]);

    });

    test('a parcel to a friend, which the Sent shelf names', async () => {
        // ── Parcels: three counters along ──
        for (const name of [M.tabs.vault, M.tabs.imports, M.tabs.parcels]) {
            await page.keyboard.press('e');
            await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
        }
        // The Inbox names the friend who sent a gift: the friends list is in.
        const inbox = dialog.getByRole('grid', { name: M.parcels.grid.inbox });
        await expect(inbox.getByRole('button', { name: new RegExp(`^Parcel from ${FRIEND.teamName}\\.`) })).toBeVisible();
        const inboxToggle = dialog.getByRole('button', { name: M.parcels.mode.inbox, exact: true });
        const sendToggle = dialog.getByRole('button', { name: M.parcels.mode.send, exact: true });
        const sentToggle = dialog.getByRole('button', { name: M.parcels.mode.sent, exact: true });
        await pressUntilFocused(page, 'Tab', inboxToggle, 'the Parcels toolbar');
        await pressUntilFocused(page, 'ArrowRight', sendToggle, 'Send a parcel', 2);
        await page.keyboard.press('Enter');
        await expect(sendToggle).toHaveAttribute('aria-pressed', 'true');

        // Step 1, the good: the Reviver Seeds, and one more than the one it starts at.
        await expect(dialog.getByRole('grid', { name: M.parcels.grid.goods }).getByRole('button')).toHaveCount(4);
        await page.keyboard.press('Tab');
        await expect(focused(page)).toHaveAttribute('aria-label', 'Reviver Seed ×2');
        await page.keyboard.press('Enter');
        const parcelQty = dialog.getByRole('spinbutton', { name: M.list.qty.label, exact: true });
        await expect(parcelQty).toBeFocused();
        await expect(parcelQty).toHaveAttribute('aria-valuetext', fill(EN.story.storage.qty.valuetext, { count: 1, max: 2 }));
        await page.keyboard.press('ArrowUp');
        await expect(parcelQty).toHaveAttribute('aria-valuetext', fill(EN.story.storage.qty.valuetext, { count: 2, max: 2 }));
        await page.keyboard.press('Enter');
        await expect(dialog.getByRole('button', { name: fill(M.parcels.nextAria, { good: 'Reviver Seed ×2' }), exact: true })).toBeFocused();
        await page.keyboard.press('Enter');

        // Step 2, who: the friends list first, the friend's tile under the cursor.
        await expect(focused(page)).toHaveAttribute('aria-label', fill(M.parcels.friend.cell, { who: FRIEND.teamName, id: FRIEND.userId }));
        await page.keyboard.press('Enter');
        await expect(dialog.getByRole('button', { name: fill(M.parcels.choose, { who: FRIEND.teamName }), exact: true })).toBeFocused();
        await page.keyboard.press('Enter');

        // Step 3, review: the sentence, then Send asks once more.
        const parcelGood = { good: 'Reviver Seed ×2', who: FRIEND.teamName };
        await expect(notice(fill(M.parcels.review.line, parcelGood))).toBeVisible();
        await expect(dialog.getByRole('button', { name: fill(M.parcels.sendAria, parcelGood), exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        const sendPrompt = page.getByRole('alertdialog', { name: M.parcels.confirm.title });
        await expect(sendPrompt).toContainText(fillUpTo(M.parcels.confirm.gift, 'expires', parcelGood));
        await answerYes(page, sendPrompt, M.parcels.send);
        await expect(notice(M.parcels.ok)).toBeVisible();
        expect(writes).toEqual(['buy 102', `list ${qty} heal_seed at ${price}`, `parcel to ${FRIEND.userId}: 2 reviver_seed`]);

        // Sent: the new parcel's tile, focused, names the friend and the good.
        await expect(sentToggle).toHaveAttribute('aria-pressed', 'true');
        const sentTile = focused(page);
        await expect(sentTile).toHaveAttribute(
            'aria-label',
            new RegExp(`^Parcel to ${FRIEND.teamName}\\. You give Reviver Seed ×2 and ask for nothing\\. Waiting, until `),
        );
        await expect(sentTile).toContainText(FRIEND.teamName);
        await attachShots(page, test.info(), 'parcels-sent');
    });

    /**
     * Owner R71 (2026-11-28): the How card drew on the system's white Canvas,
     * and its secondary "Got it" (white on a white wash) could not be seen.
     * Visible in Playwright's sense is only a box, so the card's computed
     * paint is read too: white text over the shared navy gradient, and the
     * button's text at 4.5:1 over its wash on both gradient ends. The token
     * arithmetic is ui-colours.config.spec.ts's; this is the browser saying
     * the declaration reached the card.
     */
    test('the How card on the dark notice surface, Got it readable on it (R71)', async () => {
        await dialog.getByRole('button', { name: M.how.button, exact: true }).click();
        const card = page.getByRole('dialog', { name: M.how.title, exact: true });
        await expect(card).toBeVisible();
        const gotIt = card.getByRole('button', { name: M.how.close, exact: true });
        await expect(gotIt).toBeVisible();
        await attachShots(page, test.info(), 'how-card');
        const paint = await gotIt.evaluate(button => {
            const host = button.closest('lib-game-popover')!;
            const cardStyle = getComputedStyle(host);
            const buttonStyle = getComputedStyle(button);
            return {
                cardImage: cardStyle.backgroundImage,
                cardColor: cardStyle.color,
                buttonColor: buttonStyle.color,
                buttonFill: buttonStyle.backgroundColor,
            };
        });
        type Rgba = [number, number, number, number];
        const parse = (value: string): Rgba[] =>
            [...value.matchAll(/rgba?\(([^)]+)\)/g)].map(m => {
                const [r, g, b, a = 1] = m[1].split(',').map(Number);
                return [r, g, b, a];
            });
        const luminance = ([r, g, b]: Rgba) => {
            const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
            return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const contrast = (a: Rgba, b: Rgba) => {
            const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
            return (hi + 0.05) / (lo + 0.05);
        };
        const over = ([r, g, b, a]: Rgba, under: Rgba): Rgba =>
            [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1];

        // The card: the shared gradient, not the Canvas fallback, under white text.
        expect(paint.cardImage).toContain('linear-gradient');
        const stops = parse(paint.cardImage);
        expect(stops).toHaveLength(2);
        const [text] = parse(paint.cardColor);
        const [buttonText] = parse(paint.buttonColor);
        const [buttonFill] = parse(paint.buttonFill);
        for (const stop of stops) {
            expect(luminance(stop), 'the card is a dark surface').toBeLessThan(0.1);
            expect(contrast(text, stop)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(buttonText, over(buttonFill, stop)), 'Got it on its wash').toBeGreaterThanOrEqual(4.5);
        }

        await gotIt.click();
        await expect(card).toBeHidden();
    });
});
