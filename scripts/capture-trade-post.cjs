/**
 * The Trade Post's baseline shots for the redesign
 * (docs/review/trade-post-redesign/README.md): every counter of Pelipper's
 * Post, and the states the audit's findings point at, at 2560x1440 and at a
 * 390x844 touch phone.
 *
 * Boots a BUILT e2e app signed in by stub, the way
 * `e2e/tests/home-friends.spec.ts` does: the last-known-user hint in
 * localStorage, an `/api/auth/current-user` stub, and a 503 for every other
 * `/api` path except the Post's own. Those (`/api/pmd/market`, `/vault`,
 * `/import` (singular on the wire), `/parcels`, `/friends`, `/players/me`)
 * answer GETs from one in-memory fixture, each body parsed through its
 * `@singularity/pmd-contracts` schema first, so a fixture that drifts from
 * the wire fails here instead of rendering a screen no server would send. A
 * write is never sent: every confirmation is shot and then dismissed.
 *
 * The Post is opened with `__pmdTestApi.openHubStation('post')` from the
 * square, so Pelipper's first-visit scene and his return line (the walk-up
 * on the Landing) are not in the shots.
 *
 * Writes `<prefix>-<state>-<size>.png` into the output folder, one per row of
 * the walk's states and size. There are two walks, because the redesign
 * replaced every control the first one presses:
 *
 * - `before` (BEFORE_STATES): the Post as the audit found it, a select, a
 *   table and per-tab forms. It only runs on a build from before the shell
 *   ticket (#1702), so the operator checks out the audit's commit
 *   (f9453e312) to take it.
 * - `after` (AFTER_STATES): the shipped redesign, the shop's shelf of tiles
 *   with its pane on every counter, the wallet header, the steppers, the
 *   friend picker and the confirmations. Runs on `main` from #4601 on.
 *
 * `--prefix after` picks the after walk and `--prefix before` the before
 * one; `--walk before|after` overrides that for any other prefix.
 *
 * It launches Chromium, so it cannot run in an automated agent job
 * (config/fleet-e2e-guard.mjs's reason holds for any browser). From
 * apps/pmd-online, in the operator's shell:
 *
 *   (cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts)
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-trade-post.cjs --prefix after
 *
 * Options: --base <url> (default http://localhost:4201), --out <dir>
 * (default docs/review/trade-post-redesign), --prefix <label> (default
 * before), --walk <before|after>. Reads the live CDN. Not a spec: nothing
 * is asserted.
 */
const path = require('node:path');
const fs = require('node:fs');

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));
const C = require(path.resolve(ROOT, 'libs/pmd-contracts/dist/index.js'));
const EN = require(path.resolve(APP, 'public/i18n/en.json'));

// ─── arguments ───

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    if (at === -1) return fallback;
    const value = process.argv[at + 1];
    if (!value || value.startsWith('--')) {
        console.error(`--${name} needs a value`);
        process.exit(2);
    }
    return value;
}

const BASE = option('base', 'http://localhost:4201');
const OUT = path.resolve(APP, option('out', 'docs/review/trade-post-redesign'));
const PREFIX = option('prefix', 'before');
const WALK = option('walk', PREFIX === 'after' ? 'after' : 'before');
if (WALK !== 'before' && WALK !== 'after') {
    console.error(`--walk is before or after, not ${WALK}`);
    process.exit(2);
}

const SIZES = [
    { tag: '2560x1440', viewport: { width: 2560, height: 1440 } },
    // A phone held upright: a touch context, as ui-scale-probe's phone.
    { tag: '390x844', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

// ─── the fixture ───

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';
const ME = { userId: 1, teamName: 'Team Me', alias: 'Calm Eevee #0001', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 1 };
const FRIEND = { userId: 328, teamName: 'Team Bidoof', alias: 'Brave Bidoof #4821', aliasAvatar: 'Bidoof', leaderSpecies: 'Bidoof', rankTier: 3 };
const SELLERS = [
    { id: 328, name: 'Team Bidoof' },
    { id: 512, name: 'Team Lanturn' },
    { id: 77, name: null },
];

/** Fixed clock, so two runs of the script date every row the same. */
const NOW = Date.parse('2026-11-22T12:00:00.000Z');
const at = days => new Date(NOW + days * 86_400_000).toISOString();

const provenance = source => ({
    mint: { source, sourceId: 'capture-fixture', dayKey: '2026-11-20', mintedFor: ME.userId, at: at(-2) },
    chain: [],
});

const mirror = level => ({
    level, xp: 0, moves: ['Tackle', 'Growl'], iq: 0, heldItem: null,
    statBoosts: { atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0, maxHp: 0 },
});

/** A Guild Register row held by the vault, a listing or a parcel. */
const registered = (id, species, dexNo, level, holder) => ({
    id, holder, species, dexNo, shiny: false, gender: 'F', origin: 'vault', status: 'active',
    mirror: level === null ? null : mirror(level), mirrorHash: null, releasedAt: null, createdAt: at(-10),
});

const UUID = {
    vaultEevee: '0b7d4c1e-5a2f-4e3b-9c6d-1a2b3c4d5e01',
    vaultMinted: '0b7d4c1e-5a2f-4e3b-9c6d-1a2b3c4d5e02',
    listedPichu: '0b7d4c1e-5a2f-4e3b-9c6d-1a2b3c4d5e03',
    listedRiolu: '0b7d4c1e-5a2f-4e3b-9c6d-1a2b3c4d5e04',
    parcelMon: '0b7d4c1e-5a2f-4e3b-9c6d-1a2b3c4d5e05',
};

// The first row is a stack of two, so choosing it on Sell shows "How many".
const VAULT = C.VaultSchema.parse({
    items: [
        { id: 11, itemId: 'reviver_seed', qty: 2, provenance: provenance('board'), updatedAt: at(-1) },
        { id: 12, itemId: 'oran_berry', qty: 12, provenance: provenance('import'), updatedAt: at(-1) },
        { id: 13, itemId: 'heal_seed', qty: 40, provenance: provenance('rescue'), updatedAt: at(-1) },
        { id: 14, itemId: 'max_elixir', qty: 1, provenance: provenance('raid'), updatedAt: at(-1) },
    ],
    pokemon: [
        registered(UUID.vaultEevee, 'Eevee', 133, 14, 'vault'),
        // A row nobody has played yet has no mirror, so no level to quote.
        registered(UUID.vaultMinted, 'Bulbasaur', 1, null, 'vault'),
    ],
    wallet: 1840,
    frozen: false,
    serverTime: at(0),
});

const listing = (id, seller, good, priceEach, status, ageDays) => ({
    id,
    sellerId: seller.id,
    sellerTeamName: seller.name,
    kind: good.pokemon ? 'pokemon' : 'item',
    itemId: good.pokemon ? null : good.itemId,
    qty: good.pokemon ? 1 : good.qty,
    pokemon: good.pokemon ?? null,
    priceEach,
    total: priceEach * (good.pokemon ? 1 : good.qty),
    status,
    expiresAt: at(7 - ageDays),
    createdAt: at(-ageDays),
    soldAt: status === 'sold' ? at(-ageDays + 1) : null,
});

const MARKET_ROWS = [
    listing(101, SELLERS[0], { itemId: 'reviver_seed', qty: 1 }, 700, 'active', 0.1),
    listing(102, SELLERS[1], { itemId: 'oran_berry', qty: 10 }, 60, 'active', 0.3),
    listing(103, SELLERS[2], { pokemon: registered(UUID.listedPichu, 'Pichu', 172, 8, 'listing') }, 2500, 'active', 0.5),
    listing(104, SELLERS[0], { itemId: 'max_elixir', qty: 2 }, 480, 'active', 0.8),
    listing(105, SELLERS[1], { itemId: 'sitrus_berry', qty: 5 }, 200, 'sold', 1),
    listing(106, SELLERS[2], { itemId: 'heal_seed', qty: 20 }, 120, 'active', 1.2),
    listing(107, SELLERS[0], { pokemon: registered(UUID.listedRiolu, 'Riolu', 447, 21, 'listing') }, 9000, 'active', 1.5),
    listing(108, SELLERS[1], { itemId: 'blast_seed', qty: 3 }, 90, 'active', 2),
    listing(109, SELLERS[2], { itemId: 'big_apple', qty: 4 }, 150, 'active', 2.2),
    listing(110, SELLERS[0], { itemId: 'oran_berry', qty: 99 }, 40, 'active', 2.5),
    listing(111, SELLERS[1], { itemId: 'reviver_seed', qty: 3 }, 1200, 'active', 3),
    listing(112, SELLERS[2], { itemId: 'sitrus_berry', qty: 1 }, 300, 'active', 3.5),
    listing(113, SELLERS[0], { itemId: 'heal_seed', qty: 1 }, 15, 'active', 4),
    listing(114, SELLERS[1], { itemId: 'max_elixir', qty: 1 }, 1000, 'active', 5),
    listing(115, SELLERS[2], { itemId: 'blast_seed', qty: 10 }, 70, 'active', 6),
].map(row => C.ListingSchema.parse(row));

const ME_SELLER = { id: ME.userId, name: ME.teamName };
const MY_LISTINGS = [
    listing(201, ME_SELLER, { itemId: 'sitrus_berry', qty: 4 }, 180, 'active', 1),
    listing(202, ME_SELLER, { itemId: 'oran_berry', qty: 20 }, 55, 'sold', 3),
    listing(203, ME_SELLER, { itemId: 'blast_seed', qty: 2 }, 95, 'expired', 8),
].map(row => C.ListingSchema.parse(row));

function importRow(itemId, qtyLeft) {
    const rule = C.tradeRuleFor(itemId);
    if (!rule) throw new Error(`no trade rule for ${itemId}: pick another fixture item`);
    return { itemId, price: C.importAskFor(rule), qtyLeft, buyback: C.importBidFor(rule) };
}

const IMPORTS = C.ImportStockSchema.parse({
    dayKey: '2026-11-22',
    serverTime: at(0),
    rows: [importRow('oran_berry', 12), importRow('reviver_seed', 2), importRow('heal_seed', 30), importRow('sitrus_berry', 0)],
});

const side = (items = [], pokemonIds = [], poke = 0) => ({ items, pokemonIds, poke });
const parcel = (id, fromId, toId, offer, ask, status, ageDays) => ({
    id, fromId, toId, offer, ask, status,
    expiresAt: at(7 - ageDays), createdAt: at(-ageDays), settledAt: status === 'pending' ? null : at(-ageDays + 0.5),
});

const PARCELS = C.ParcelsSchema.parse({
    inbox: [
        // Asks 200 Poké back, which the row never shows (audit P-3).
        parcel(301, FRIEND.userId, ME.userId, side([{ itemId: 'sitrus_berry', qty: 3 }]), side([], [], 200), 'pending', 0.5),
        parcel(302, 512, ME.userId, side([{ itemId: 'heal_seed', qty: 5 }], [UUID.parcelMon]), side(), 'accepted', 2),
    ],
    outbox: [
        // A gift: its row reads "nothing" (audit P-2).
        parcel(303, ME.userId, FRIEND.userId, side([{ itemId: 'oran_berry', qty: 6 }]), side(), 'pending', 1),
        parcel(304, ME.userId, 512, side([{ itemId: 'blast_seed', qty: 2 }]), side(), 'declined', 4),
    ],
});

const FRIENDS = C.FriendsResponseSchema.parse({ friends: [{ ...FRIEND, since: at(-30) }] });
const FRIEND_REQUESTS = C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
const PLAYER_ME = C.PlayerCardSchema.parse(ME);
const WITHDRAWALS = C.WithdrawalsSchema.parse({ rows: [] });

/** `GET /pmd/market`: the contract's filters, sorts and keyset paging, over MARKET_ROWS. */
function marketPage(query) {
    const q = C.MarketQuerySchema.parse(Object.fromEntries(query));
    let rows = MARKET_ROWS.filter(row =>
        (!q.kind || row.kind === q.kind)
        && (!q.itemId || row.itemId === q.itemId)
        && (!q.species || row.pokemon?.species === q.species));
    const by = {
        newest: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        'price-asc': (a, b) => a.total - b.total,
        'price-desc': (a, b) => b.total - a.total,
        expiring: (a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt),
    }[q.sort];
    rows = [...rows].sort(by);
    const start = q.cursor ? Number(q.cursor) : 0;
    const end = start + q.limit;
    const hasMore = end < rows.length;
    return C.MarketPageSchema.parse({ items: rows.slice(start, end), nextCursor: hasMore ? String(end) : null, hasMore });
}

/** The GETs the Post makes, by path under /api. Anything else is a 503. */
function answer(method, pathname, query) {
    if (pathname === '/auth/current-user') return { status: 200, body: { id: ME.userId, email: 'me@example.test' } };
    if (method !== 'GET') return null;
    switch (pathname) {
        case '/pmd/market': return { status: 200, body: marketPage(query) };
        case '/pmd/market/mine': return { status: 200, body: C.MarketPageSchema.parse({ items: MY_LISTINGS, nextCursor: null, hasMore: false }) };
        case '/pmd/vault': return { status: 200, body: VAULT };
        case '/pmd/vault/withdrawals': return { status: 200, body: WITHDRAWALS };
        case '/pmd/import': return { status: 200, body: IMPORTS };
        case '/pmd/parcels': return { status: 200, body: PARCELS };
        case '/pmd/friends': return { status: 200, body: FRIENDS };
        case '/pmd/friends/requests': return { status: 200, body: FRIEND_REQUESTS };
        case '/pmd/players/me': return { status: 200, body: PLAYER_ME };
        default: return null;
    }
}

async function stubServer(context) {
    await context.route('**/api/**', route => {
        const request = route.request();
        const url = new URL(request.url());
        const pathname = url.pathname.replace(/^.*?\/api(?=\/)/, '');
        const reply = answer(request.method(), pathname, url.searchParams) ?? { status: 503, body: {} };
        return route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.body) });
    });
}

// ─── the walk ───

/** Each state the audit points at, in the order the before walk reaches them. */
const BEFORE_STATES = [
    'market', 'market-search', 'market-buy-confirm',
    'sell', 'sell-price', 'sell-list-confirm',
    'vault',
    'imports', 'imports-sell-confirm',
    'parcels', 'parcels-compose',
];

/**
 * The same steps on the redesign, in the order the after walk reaches them.
 * The README's before/after table pairs each with the before state it
 * answers; the extra rows are steps the old Post did not have (a stall's
 * listings and its form on separate shelves, the withdraw pane, the sell
 * shelf, Sent, the friend picker and the review).
 */
const AFTER_STATES = [
    'market', 'market-search', 'market-buy-confirm',
    'stall', 'stall-new', 'stall-price-corrected', 'stall-list-confirm',
    'vault', 'vault-withdraw',
    'imports', 'imports-sell', 'imports-sell-confirm',
    'parcels', 'parcels-sent', 'parcels-friend', 'parcels-review',
];

const STATES = WALK === 'after' ? AFTER_STATES : BEFORE_STATES;

const M = EN.story.market;

async function settle(page) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
    // A command: let the pane's open/close fade finish before the shot.
    await page.waitForTimeout(400);
}

async function captureAt(browser, size) {
    const context = await browser.newContext({
        baseURL: BASE,
        viewport: size.viewport,
        deviceScaleFactor: 1,
        isMobile: !!size.isMobile,
        hasTouch: !!size.hasTouch,
        locale: 'en-US',
        timezoneId: 'UTC',
    });
    await context.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, ME.userId]);
    await stubServer(context);
    const page = await context.newPage();
    page.on('pageerror', e => console.log('pageerror', e.message));
    const shot = async state => {
        if (!STATES.includes(state)) throw new Error(`unknown state ${state}`);
        await settle(page);
        const file = path.join(OUT, `${PREFIX}-${state}-${size.tag}.png`);
        await page.screenshot({ path: file });
        console.log(`${state} @ ${size.tag}: ${path.relative(APP, file)}`);
    };
    try {
        await auto.bootToHub(page);

        await page.evaluate(() => window.__pmdTestApi.openHubStation('post'));
        const dialog = page.getByRole('dialog', { name: M.title });
        await dialog.waitFor({ timeout: 30_000 });
        const confirm = async (title, state) => {
            const prompt = page.getByRole('alertdialog', { name: title });
            await prompt.waitFor({ timeout: 15_000 });
            await shot(state);
            await prompt.getByRole('button', { name: M.action.dismiss, exact: true }).click();
            await prompt.waitFor({ state: 'hidden', timeout: 15_000 });
        };

        if (WALK === 'after') await walkAfter(page, dialog, shot, confirm);
        else await walkBefore(page, dialog, shot, confirm);
    } finally {
        await context.close();
    }
}

/** The Post as the audit found it (a build from before #1702). */
async function walkBefore(page, dialog, shot, confirm) {
    const tab = name => dialog.getByRole('tab', { name, exact: true }).click();

    // Market: page 1, then a partial name under Items, then a Buy.
    const firstListing = dialog.locator('table tbody th').first();
    await firstListing.waitFor({ timeout: 30_000 });
    await shot('market');
    await dialog.locator('select').selectOption('item');
    const search = dialog.locator('input[type="search"]');
    await search.fill('Oran');
    await search.press('Enter');
    await dialog.getByText(M.empty.market, { exact: true }).waitFor({ timeout: 15_000 });
    await shot('market-search');
    await dialog.locator('select').selectOption('');
    await firstListing.waitFor({ timeout: 15_000 });
    await dialog.getByRole('button', { name: /^Buy .* for \d+ Poké$/ }).first().click();
    await confirm(M.buy.confirm.title, 'market-buy-confirm');

    // Sell: the stall, a chosen row's price form, and an over-the-band price.
    await tab(M.tabs.stall);
    await dialog.getByRole('button', { name: /^Take down the listing for / }).first().waitFor({ timeout: 15_000 });
    await shot('sell');
    await dialog.getByRole('button', { name: M.list.pick, exact: true }).first().click();
    const price = dialog.locator('#post-price');
    await price.waitFor({ timeout: 15_000 });
    await price.scrollIntoViewIfNeeded();
    await shot('sell-price');
    await price.fill('99999');
    await dialog.getByRole('button', { name: M.action.list, exact: true }).click();
    await confirm(M.list.confirm.title, 'sell-list-confirm');

    // Vault: the wallet row first, every row "Ready to withdraw".
    await tab(M.tabs.vault);
    await dialog.getByRole('button', { name: /^Withdraw .* from the vault$/ }).first().waitFor({ timeout: 15_000 });
    await shot('vault');

    // Imports: today's stock, the sell list, and a sell's confirmation.
    await tab(M.tabs.imports);
    await dialog.getByRole('button', { name: /^Import .* for \d+ Poké$/ }).first().waitFor({ timeout: 15_000 });
    await shot('imports');
    await dialog.getByRole('button', { name: /^Sell .* to Kecleon Imports$/ }).first().click();
    await confirm(M.imports.sell.confirm.title, 'imports-sell-confirm');

    // Parcels: the one mixed list, then Compose with the number a player
    // CAN see typed in (the pseudonym's discriminator, not an id).
    await tab(M.tabs.parcels);
    await dialog.getByRole('button', { name: M.parcels.accept, exact: true }).first().waitFor({ timeout: 15_000 });
    await shot('parcels');
    await dialog.getByRole('button', { name: M.list.pick, exact: true }).first().click();
    const recipient = dialog.locator('#post-player');
    await recipient.waitFor({ timeout: 15_000 });
    await recipient.fill('4821');
    await recipient.scrollIntoViewIfNeeded();
    await shot('parcels-compose');
}

/**
 * The shipped redesign: the same counters in the same order, through the
 * shelf and its pane. Clicks, as the before walk's: the keyboard journey is
 * `e2e/tests/trade-post.spec.ts`. Nothing is written: each confirmation is
 * shot and then dismissed with Not now.
 */
async function walkAfter(page, dialog, shot, confirm) {
    const tab = name => dialog.getByRole('tab', { name, exact: true }).click();
    const grid = name => dialog.getByRole('grid', { name, exact: true });
    const tiles = name => grid(name).locator('button.icon');
    const button = name => dialog.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });

    // Market: the wallet header, the shelf and the cursor's pane.
    await dialog.getByText(M.wallet.line.replace('{{amount}}', String(VAULT.wallet)), { exact: true }).waitFor({ timeout: 30_000 });
    const listings = tiles(M.grid.label);
    await listings.first().waitFor({ timeout: 30_000 });
    await shot('market');
    // A whole item name filters under Everything now, on Enter as the hint says.
    const search = dialog.getByRole('searchbox', { name: M.search.label });
    await search.fill('Oran Berry');
    await search.press('Enter');
    await grid(M.grid.label).getByRole('button', { name: /^Reviver Seed/ }).first().waitFor({ state: 'detached', timeout: 15_000 });
    await shot('market-search');
    await search.fill('');
    await search.press('Enter');
    await grid(M.grid.label).getByRole('button', { name: /^Reviver Seed/ }).first().waitFor({ timeout: 15_000 });
    // The second tile (the ten Oran Berries), its pane's Buy, the confirmation.
    await listings.nth(1).click();
    await button(/^Buy for \d+ Poké: /).click();
    await confirm(M.buy.confirm.title, 'market-buy-confirm');

    // Your stall: the listings shelf, then a Vault good's form.
    await tab(M.tabs.stall);
    await tiles(M.list.listings).first().waitFor({ timeout: 15_000 });
    await shot('stall');
    await button(M.stall.mode.new).click();
    await tiles(M.stall.grid.picks).first().click();
    const price = dialog.getByRole('spinbutton', { name: M.list.price.label, exact: true });
    await price.waitFor({ timeout: 15_000 });
    await shot('stall-new');
    // Over the band: the stepper corrects it and says so (S-4), and Enter goes on to List.
    await price.fill('99999');
    await price.press('Enter');
    await button(/^List for \d+P$/).waitFor({ timeout: 15_000 });
    await shot('stall-price-corrected');
    await button(/^List for \d+P$/).click();
    await confirm(M.list.confirm.title, 'stall-list-confirm');

    // Vault: the wallet tile first, then a stack's pane with How many.
    await tab(M.tabs.vault);
    const vault = tiles(M.tabs.vault);
    await vault.first().waitFor({ timeout: 15_000 });
    await shot('vault');
    await vault.nth(2).click();
    await button(/^Withdraw /).first().waitFor({ timeout: 15_000 });
    await shot('vault-withdraw');

    // Kecleon Imports: today's stock, then the sell shelf with its prices.
    await tab(M.tabs.imports);
    await tiles(M.imports.grid.buy).first().waitFor({ timeout: 15_000 });
    await shot('imports');
    await button(M.imports.mode.sell).click();
    const sell = tiles(M.imports.grid.sell);
    await sell.first().waitFor({ timeout: 15_000 });
    await sell.nth(1).click();
    await shot('imports-sell');
    await button(/^Sell .* to Kecleon Imports for \d+ Poké$/).click();
    await confirm(M.imports.sell.confirm.title, 'imports-sell-confirm');

    // Parcels: the Inbox's parcel that asks 200 Poké (both sides in the pane),
    // Sent, then a send as far as its review.
    await tab(M.tabs.parcels);
    const inbox = tiles(M.parcels.grid.inbox);
    await inbox.first().waitFor({ timeout: 15_000 });
    await inbox.first().click();
    await shot('parcels');
    await button(M.parcels.mode.sent).click();
    await tiles(M.parcels.grid.sent).first().waitFor({ timeout: 15_000 });
    await shot('parcels-sent');
    await button(M.parcels.mode.send).click();
    await tiles(M.parcels.grid.goods).first().click();
    await button(/^Next: choose who gets /).click();
    const who = tiles(M.parcels.grid.who);
    await who.first().waitFor({ timeout: 15_000 });
    await shot('parcels-friend');
    await who.first().click();
    await button(/^Send to /).click();
    await button(/^Send (?!to ).+ to /).waitFor({ timeout: 15_000 });
    await shot('parcels-review');
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--renderer-process-limit=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        for (const size of SIZES) await captureAt(browser, size);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
