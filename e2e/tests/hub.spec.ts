import type { Locator } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { clientOnStage } from '../helpers/client-on-stage';
import { closeDialog } from '../helpers/close-dialog';
import { advanceReadyLine } from '../helpers/tutorial-story';

/**
 * Hub stations e2e (doc 11 §4): shop buy/sell, storage deposit/withdraw,
 * party edit, board accept. The stations open the same DOM dialog
 * components HubWorldScene.openStation opens — driven here through the
 * dev-only test api hook so the suite stays DOM-only (no canvas/CDN),
 * following persistence.spec.ts's approach. The walk-up-to-station canvas
 * path is covered by dungeon-run.spec.ts's hub traversal.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.


/*
 * Serial, over the ONE page this worker booted.
 *
 * `fullyParallel` would otherwise be free to spread these tests across
 * workers, and each worker that takes one pays a full Phaser boot for it —
 * which is the cost `helpers/fixtures.ts` exists to stop paying. Serial keeps
 * the file on one boot, and `resetGame` between tests is what makes that safe.
 */
test.describe.configure({ mode: 'serial' });

test.describe('hub stations (doc 08)', () => {
    // Each test pays a warm reset (~8s on a CI runner), and these are DOM
    // dialogs that leave nothing behind but the save the next reset wipes:
    // two shops, two vaults and two boards are one test each (2026-10-18).
    test('Kecleon shops: seeded money buys stock, the bag sells back, and the purple brother stocks only TMs', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;

        // Seed money (test api) + a known sellable item
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(5000));
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('oran_berry', 2));
        const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());

        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('shop'));
        const shop = page.getByRole('dialog', { name: 'Kecleon Shop' });
        await expect(shop).toBeVisible();

        // Buy: the seeded daily rotation always stocks 6–10 entries.
        //
        // TWO presses since the shop became an icon grid: select the ware's
        // cell, then press the action in the Buy panel beside the grid (the
        // one place a ware's details are, owner 2026-11-13). The cell is
        // addressed by role
        // and accessible name for the same reason — an icon grid is only
        // addressable at all if its cells are labelled, so this locator doubles
        // as a fence on that.
        const ware = shop.getByRole('gridcell').getByRole('button').first();
        await expect(ware).toBeVisible();
        await ware.click();
        const buyRow = shop.getByRole('button', { name: /^buy · \d+ Poké, .+/i }).first();
        await expect(buyRow).toBeVisible();
        await buyRow.click();
        await expect(shop.getByText(/^Bought .+!/)).toBeVisible();

        const afterBuy = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(afterBuy.money).toBeLessThan(before.money);

        // Sell: the seeded Oran Berry from the bag. Measure the bag DELTA
        // rather than an absolute count — the shop rotation is seeded by the
        // UTC date, so on days when it stocks Oran Berry the purchase above
        // lands in this same stack and an absolute assertion is wrong.
        const bagBeforeSell = await page.evaluate(
            () => (window as any).__pmdTestApi.getBag(),
        );
        const oranBeforeSell =
            bagBeforeSell.find((e: { itemId: string }) => e.itemId === 'oran_berry')?.qty ?? 0;

        await shop.getByRole('tab', { name: 'Sell' }).click();
        // Two presses on the Sell shelf too: open the Oran Berry's cell, then
        // press Sell in its panel. Addressed by accessible name so this fails
        // loudly if the cell label regresses rather than silently selling
        // whatever happens to be first.
        await shop
            .getByRole('gridcell')
            .getByRole('button', { name: /^Oran Berry,/ })
            .click();
        await shop.getByRole('button', { name: /^sell · \d+ Poké, oran berry/i }).click();
        await expect(shop.getByText(/^Sold Oran Berry/)).toBeVisible();

        const afterSell = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(afterSell.money).toBe(afterBuy.money + 15); // registry sellPrice
        const bag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        const oranAfterSell =
            bag.find((e: { itemId: string }) => e.itemId === 'oran_berry')?.qty ?? 0;
        expect(oranAfterSell).toBe(oranBeforeSell - 1);

        await closeDialog(shop);
        await expect(shop).toHaveCount(0);

        // ── the purple brother stocks only TMs ──
        // Enough for any disc on its own: TMs cost Explorers of Sky's 6,000
        // to 9,000 (doc 06 section 3.10, "Sky's prices").
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(9000));

        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('tmshop'));
        const tmShop = page.getByRole('dialog', { name: 'Kecleon TM Shop' });
        await expect(tmShop).toBeVisible();

        // Every stocked ware is a TM (the seeded rotation carries 4–6).
        //
        // Read the CELLS, not the buy buttons. Since the shop became an icon
        // grid only the OPEN cell has an action button, so the old assertion —
        // count the "buy TM …" buttons and compare to the "buy …" buttons —
        // would now compare one against one and pass on an empty shelf. The
        // cell labels are the whole visible stock, which is what this test is
        // actually about.
        const cells = tmShop.getByRole('gridcell').getByRole('button');
        await expect(cells.first()).toBeVisible();
        const labels = await cells.evaluateAll(els =>
            els.map(el => el.getAttribute('aria-label') ?? ''),
        );
        expect(labels.length).toBeGreaterThan(0);
        expect(labels.filter(name => !/^TM /i.test(name))).toEqual([]);

        await cells.first().click();
        await tmShop.getByRole('button', { name: /^buy · \d+ Poké, .+/i }).first().click();
        await expect(tmShop.getByText(/^Bought TM .+!/)).toBeVisible();
        const tmBag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        expect(tmBag.some((e: { itemId: string }) => e.itemId.startsWith('tm_'))).toBe(true);
    });

    test('Kangaskhan storage and the Persian bank: items and Poké go in and come back', async ({ game }) => {
        const { page } = game;
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('oran_berry', 1));

        // Storage lays its tiles out like the Kecleon shop (owner playtest
        // 2026-11-20; operator 2026-11-21: storage stretched ONE tile across
        // the whole dialog beside the shop's three columns). Both are the
        // shared item shelf now, so a bag of ONE pile gets the shop's column
        // count and about its tile width, with the detail pane beside the
        // shelf (under it on the phone). Measured against the live shop at
        // the shared page's 1280x720 and at a phone's 390x844 set live; the
        // fixture puts the viewport back.
        const shop = page.getByRole('dialog', { name: 'Kecleon Shop' });
        const storage = page.getByRole('dialog', { name: 'Kangaskhan Storage' });
        /**
         * The grid's settled layout: the icon grid's measured columns once
         * they agree with the tile fit's (both re-measure after the tiles
         * draw), and the drawn width of a tile.
         */
        const layoutOf = async (dialog: Locator) => {
            const grid = dialog.locator('[data-pmd-icon-window]:visible');
            const tile = grid.locator('.pmd-item-tile').first();
            await expect(tile).toBeVisible();
            let layout = { columns: 0, tileWidth: 0 };
            await expect
                .poll(async () => {
                    const [measured, fitted, box] = await Promise.all([
                        grid.getAttribute('data-pmd-icon-window'),
                        grid.getAttribute('data-pmd-tile-cols'),
                        tile.boundingBox(),
                    ]);
                    const before = layout.tileWidth;
                    layout = { columns: Number(measured?.split('x')[0]), tileWidth: box?.width ?? 0 };
                    // The same width twice: a dialog still opening is a little smaller.
                    return fitted !== null && Number(fitted) === layout.columns && layout.tileWidth === before;
                })
                .toBe(true);
            return layout;
        };
        for (const viewport of [
            { width: 1280, height: 720 },
            { width: 390, height: 844 },
        ]) {
            await page.setViewportSize(viewport);
            await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('shop'));
            await expect(shop).toBeVisible();
            const counter = await layoutOf(shop);
            await closeDialog(shop);
            await expect(shop).toHaveCount(0);

            await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('storage'));
            await expect(storage).toBeVisible();
            const label = `${viewport.width}x${viewport.height}`;
            const own = await layoutOf(storage);
            expect(own.columns, `columns at ${label}`).toBe(counter.columns);
            // Beside its shelf the counter's pane is wider (the number and both
            // buttons on one row, 2026-12-31), so its tiles are a little
            // narrower there. Never one tile across the dialog.
            const wider = own.tileWidth / counter.tileWidth;
            expect(wider, `tile width at ${label}`).toBeGreaterThan(0.99);
            expect(wider, `tile width at ${label}`).toBeLessThan(viewport.width === 390 ? 1.01 : 1.15);
            // The pile's details are in the pane, as at the counter: its name
            // and its moves, never a footer line or a menu over the grid.
            await expect(storage.locator('.panel .panel-title')).toHaveText('Oran Berry');
            await expect(storage.getByRole('button', { name: 'Deposit one Oran Berry' })).toBeVisible();
            if (viewport.width === 390) break;
            await closeDialog(storage);
            await expect(storage).toHaveCount(0);
        }
        await page.setViewportSize({ width: 1280, height: 720 });
        // Items-only since 2026-07-21 — the roster list lives in the Chansey
        // team dialog. The two item lists became TABS on 2026-09-17 (pmd-online
        // 7ed7f85), so each side of the transfer is only reachable from its own
        // tab: the bag's cells on "Your bag", the vault's on "In storage".
        const bagTab = storage.getByRole('tab', { name: 'Your bag' });
        const vaultTab = storage.getByRole('tab', { name: 'In storage' });
        await expect(bagTab).toHaveAttribute('aria-selected', 'true');

        // …and each side became an ICON GRID on 2026-09-20 (doc 29 §6c), so a
        // transfer is TWO presses rather than one: the cell selects its pile
        // into the detail pane beside the grid (since 2026-11-21, the Kecleon
        // counter's layout), and the pane carries Deposit / Withdraw. The
        // cell is named for what it holds ("Oran Berry, ×1"), which is what
        // makes an icon addressable by role and name at all — if this locator
        // ever has to become a CSS selector, the label regressed.
        const cell = (name: string) =>
            storage.getByRole('gridcell').getByRole('button', {
                name: new RegExp(`^${name},`),
            });

        // Deposit: bag → vault
        await cell('Oran Berry').click();
        await storage.getByRole('button', { name: 'Deposit one Oran Berry' }).click();
        await expect(storage.getByText('Stored 1 Oran Berry.')).toBeVisible();
        expect(
            await page.evaluate(() =>
                (window as any).__pmdTestApi
                    .getStorage()
                    .then((s: { itemId: string; qty: number }[]) =>
                        s.find(e => e.itemId === 'oran_berry')?.qty,
                    ),
            ),
        ).toBe(1);

        // Withdraw: vault → bag, from the vault's own tab
        await vaultTab.click();
        await expect(vaultTab).toHaveAttribute('aria-selected', 'true');
        await cell('Oran Berry').click();
        await storage.getByRole('button', { name: 'Withdraw one Oran Berry' }).click();
        await expect(storage.getByText('Took back 1 Oran Berry.')).toBeVisible();
        const bag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        expect(bag.find((e: { itemId: string }) => e.itemId === 'oran_berry')?.qty).toBe(1);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.getStorage())).toHaveLength(
            0,
        );

        // ── Persian bank: deposits survive, withdrawals return to the bag ──
        // Storage moved items, never money: the purse is still the fresh
        // save's empty one. The bank opens over the storage dialog, and
        // every read below is inside the bank's own.
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(1000));

        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('bank'));
        const bank = page.getByRole('dialog', { name: 'Persian Bank' });
        await expect(bank).toBeVisible();

        // Deposit the default 100
        await bank.getByRole('button', { name: 'Deposit', exact: true }).click();
        await expect(bank.getByText(/100 Poké tucked away safely/)).toBeVisible();
        let profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(profile.money).toBe(900);
        expect(profile.bankMoney).toBe(100);

        // Withdraw everything back
        await bank.getByRole('button', { name: 'Withdraw All' }).click();
        await expect(bank.getByText(/Here's your 100 Poké back/)).toBeVisible();
        profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(profile.money).toBe(1000);
        expect(profile.bankMoney).toBe(0);

        // An empty vault disables withdrawal outright
        await expect(bank.getByRole('button', { name: 'Withdraw', exact: true })).toBeDisabled();
        await expect(bank.getByRole('button', { name: 'Withdraw All' })).toBeDisabled();
    });

    test('team management: a quiz retake leads, and the lead can be handed back by hand', async ({ game }) => {
        const { page } = game;

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Brave', 'Bulbasaur'));

        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('team'));
        // The frame's label is the visible title (story.register.title) since #67,
        // so the dialog is announced by the name the player can read.
        const team = page.getByRole('dialog', { name: 'Team & Guild Register' });
        await expect(team).toBeVisible();
        // By the CELL's accessible name. The Register is a box of icons since
        // #1899 (one grid, the party's slots first): a Pokémon is a gridcell
        // holding one button, and that button says in words what the icon
        // shows ("Charmander, level 5, leading the party, not registered").
        // There is no row per Pokémon any more, and the species is not text
        // in the cell at all, so a row filtered by text finds nothing. The
        // name is the contract a screen reader gets, which is the one to pin.
        const box = team.getByRole('grid');
        const cell = (species: string) =>
            box.getByRole('gridcell').getByRole('button', { name: new RegExp(`^${species}, level \\d+,`) });
        await expect(cell('Bulbasaur')).toHaveCount(1);
        await expect(cell('Bulbasaur')).toHaveAccessibleName(/leading the party/);
        await expect(cell('Charmander')).toHaveCount(1);
        await expect(cell('Charmander')).not.toHaveAccessibleName(/leading the party/);

        // Party edit: hand the lead back to the first starter (doc 08 §5). Pressing a
        // cell opens its actions menu (aria-haspopup="menu"), anchored to the
        // cell; "Make leader" is one of the six.
        await expect(cell('Charmander')).toHaveAttribute('aria-haspopup', 'menu');
        await cell('Charmander').click();
        await page.getByRole('menuitem', { name: 'Make leader' }).click();
        await expect(team.getByText('Charmander is now the leader.')).toBeVisible();
        // …and the box says so too: the two cells trade the words.
        await expect(cell('Charmander')).toHaveAccessibleName(/leading the party/);
        await expect(cell('Bulbasaur')).toHaveAccessibleName(/in party/);

        const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(roster.find((r: { species: string }) => r.species === 'Charmander')?.partySlot).toBe(
            0,
        );
        expect(roster.find((r: { species: string }) => r.species === 'Bulbasaur')?.partySlot).toBe(
            1,
        );
    });

    test('bulletin board: accepting a daily mission persists it, a finished job turns in on return to the square, and claiming one of two Mt. Thunder jobs leaves the other accepted', async ({ game }) => {
        const { page } = game;

        // A new team is shown only jobs in the dungeons it has reached
        // (`notice-reach.ts`). A cleared dungeon always is one, so clear the
        // last job's: a deep place no early beat waits on.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markCleared(api.todaysBoard().at(-1).dungeonId);
            });
        });
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('board'));
        const board = page.getByRole('dialog', { name: 'Bulletin board' });
        await expect(board).toBeVisible();

        // Daily tab is the default; accept the first posting
        const accept = board.getByRole('button', { name: /^accept mission /i }).first();
        await expect(accept).toBeVisible();
        await accept.click();
        await expect(
            board.getByText('Mission accepted! Objectives appear on the target floor.'),
        ).toBeVisible();
        await expect(board.getByText('Accepted', { exact: true }).first()).toBeVisible();

        // Persisted under the job's own dated id
        const missions = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        expect(missions).toHaveLength(1);
        expect(missions[0].status).toBe('accepted');
        expect(missions[0].id).toMatch(/^daily-\d{4}-\d{2}-\d{2}-/);
        await page.keyboard.press('Escape');
        await expect(board).toHaveCount(0);

        // ── the return journey: a finished job turns in on arrival (doc 82) ──
        // Owner deploy scope #6955: a finished daily job is turned in by the
        // square on its next quiet entry, with ONE "Jobs turned in" summary,
        // not by a Claim on the board. The batch, its outcomes and the
        // summary's rows are unit-pinned (`hub-mission-turn-in.spec.ts`,
        // `turn-in-summary-dialog.component.spec.ts`); the seam here is a
        // real re-entry of the square over real RxDB, and the dialog a player
        // reads. The daily job accepted above is unfinished, so it is not
        // turned in and stays on the Accepted tab.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const job = {
                // Not a `daily-<date>-` id: no board day, so no server word
                // (a guest sends none anyway) and no claim window to cross
                // midnight. The id draws no Egg (`boardEgg`) and two stars
                // draw no treasure, so the job pays its reward and nothing else.
                id: 'e2e-return-1',
                kind: 'daily',
                type: 'find-item',
                dungeonId: 'tiny-woods',
                targetFloor: 2,
                target: 'oran_berry',
                client: 'Azurill',
                difficulty: 2,
                // 1 RP: no rank-up ceremony after the summary
                reward: { money: 100, rp: 1 },
            };
            await api.acceptMission(job);
            await api.completeMission(job.id);
        });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);

        // Its client's reward scene plays first (owner 2026-12-19), and the
        // story box carries the batch's Skip: pressed, no more scenes play
        // and the summary follows. The scene's beats are unit-pinned
        // (`reward-scene.spec.ts`, `story-scene-skip.spec.ts`).
        const skip = page.getByRole('button', { name: 'Skip the thank-yous' });
        await clientOnStage(page, 'arrived');
        await expect(skip).toBeVisible();
        await skip.click();
        await clientOnStage(page, 'gone');

        const summary = page.getByRole('dialog', { name: 'Jobs turned in' });
        await expect(summary).toBeVisible();
        const rows = summary.getByRole('listitem');
        await expect(rows).toHaveCount(1);
        await expect(rows.first()).toContainText('Azurill: "Find my Oran Berry!"');
        await expect(rows.first()).toContainText('100 Poké and 1 rank points');
        await expect(summary.getByText('Total: 100 Poké and 1 rank points', { exact: true })).toBeVisible();
        // It asks nothing, so the keyboard's Escape closes it.
        await page.keyboard.press('Escape');
        await expect(summary).toHaveCount(0);

        // Turned in by the arrival, not the board: the claim record says so.
        const afterArrival = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        const returned = afterArrival.find((m: { id: string }) => m.id === 'e2e-return-1');
        expect(returned?.status).toBe('claimed');
        expect(returned?.claim).toMatchObject({ via: 'arrival', money: 100, rp: 1 });
        expect(afterArrival.find((m: { id: string }) => m.id === missions[0].id)?.status).toBe('accepted');

        // The board's Accepted tab offers it no Claim and no Abandon any
        // more; the unfinished daily job is still there to abandon. The
        // read-only "Turned in" row under them is doc 82 child 3's board
        // half (#5360, not on main yet), and its assertion goes here with it.
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('board'));
        await expect(board).toBeVisible();
        await board.getByRole('tab', { name: 'Accepted' }).click();
        await expect(board.getByRole('button', { name: /^abandon /i })).toHaveCount(1);
        await expect(board.getByRole('button', { name: /azurill/i })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(board).toHaveCount(0);

        // ── claiming one of two Mt. Thunder jobs leaves the other accepted ──
        // Owner, 2026-09-23: two jobs to Mt. Thunder, ONE finished — and the
        // claim made the other claimable too. The seam here is the real claim
        // button over real RxDB; the pickup rule and the state machine
        // themselves are unit-pinned (`mission-status.spec.ts`,
        // `mission-ledger.spec.ts`). The daily job above stays accepted and
        // unfinished beside them, with no claim of its own.
        const ids = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const base = {
                kind: 'daily',
                type: 'find-item',
                dungeonId: 'mt-thunder',
                targetFloor: 3,
                target: 'oran_berry',
                difficulty: 2,
                // 1 RP: no rank-up ceremony opening over the board
                reward: { money: 100, rp: 1 },
            };
            const first = { ...base, id: 'e2e-thunder-1', client: 'Pichu' };
            const second = { ...base, id: 'e2e-thunder-2', client: 'Elekid' };
            await api.acceptMission(first);
            await api.acceptMission(second);
            await api.completeMission(first.id);
            return [first.id, second.id];
        });

        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('board'));
        await expect(board).toBeVisible();
        await board.getByRole('tab', { name: 'Accepted' }).click();

        // Only the finished job offers a claim
        await expect(board.getByRole('button', { name: /^claim reward for /i })).toHaveCount(1);
        await board.getByRole('button', { name: /^claim reward for pichu/i }).click();

        // A daily claim plays its client's reward scene, as the arrival
        // does (owner 2026-12-19): the board closes, Pichu thanks the team
        // and hands over the money, then the rank points.
        await expect(board).toHaveCount(0);
        for (let line = 0; line < 3; line++) await advanceReadyLine(page);

        // The other job is still on the tab, still Abandon — not Claim
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('board'));
        await expect(board).toBeVisible();
        await board.getByRole('tab', { name: 'Accepted' }).click();
        await expect(board.getByRole('button', { name: /^claim reward for /i })).toHaveCount(0);
        await expect(board.getByRole('button', { name: /^abandon elekid/i })).toBeVisible();

        const claimed = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        const status = (id: string) =>
            claimed.find((m: { id: string }) => m.id === id)?.status;
        expect([status(ids[0]), status(ids[1])]).toEqual(['claimed', 'accepted']);
    });
});
