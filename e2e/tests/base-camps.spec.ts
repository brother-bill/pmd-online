import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import EN from '../../public/i18n/en.json';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';
import { routeWaresStock } from '../helpers/wares-stock';

/**
 * Friend Areas as base camps (doc 65), as a player meets them.
 *
 * The owner's rule: "you can still recruit pokemon even if you dont have
 * their base camp, but they cant come along with you on adventures until
 * they have a place to live." So one journey, in order: a recruit with no
 * camp rests in storage and asks for a home on the next quiet hub entry;
 * the Register refuses it a party slot and names the camp; Sudowoodo's
 * Wares sells that camp; the Register lets it join; the plot's sign walks
 * to the camp, where it lives; talking to it swaps it in for the ally; and
 * the camp's road leads back to the sign.
 *
 * What a browser is not needed for is pinned in unit specs: every species'
 * habitat and price (`camps.config.spec.ts`), the gate and the purchase
 * (`camps.save.spec.ts`), the grandfathering (`camp-housing.spec.ts`), and
 * every shipped camp map's resident layout (`camp-layout.spec.ts`).
 */

const COPY = EN.story.camp;
// Onix lives in Boulder Cave (Rescue Team's table); the starter Charmander
// in Mt. Cleft and the Partner Pikachu in Energetic Forest, both free.
const CAMP = 'boulder-cave';
const CAMP_NAME = EN.story.home.terrain[CAMP].name;

interface CampState {
    money: number;
    camps: { slug: string; owned: boolean; price: number; residents: string[]; waiting: string[] }[];
}

interface RosterRow { id: string; species: string; partySlot: number }

/** What `campResidents` says about where each resident is drawn. */
interface CampDrawn {
    width: number;
    height: number;
    residents: { id: string; drawn: { x: number; y: number; w: number; h: number } }[];
}

function api<T>(page: Page, run: string, ...args: unknown[]): Promise<T> {
    return page.evaluate(({ run, args }) => (window as any).__pmdTestApi[run](...args), { run, args }) as Promise<T>;
}

async function sceneIs(page: Page, name: string): Promise<void> {
    await page.waitForFunction(expected => (window as any).__pmdTestApi.currentScene() === expected,
        name, { timeout: 60_000 });
}

/**
 * Read the open story box line by line: advance each line once it has
 * finished typing, pick `choose` when a line offers it, stop when the box
 * closes. Returns every line it read, so the caller can assert the words.
 *
 * `until`: the interaction the box belongs to, when it can say more after a
 * box closes. A camp resident's talk is two boxes with two save writes
 * between them (the offer and its choice, then "joined the team!", after
 * `moveToStorage` and `moveToParty`, ~0.5s each on a standing scene). A read
 * that stopped at the first moment no box was up missed the second one, and
 * nobody pressed through it. So with `until` a closed box waits for the next
 * box or for the interaction to end, whichever comes first.
 */
async function readStory(page: Page, opts: { expect?: RegExp[]; choose?: string; until?: Promise<unknown> } = {}): Promise<string[]> {
    const dialog = page.locator('app-story-text-dialog');
    // A box that follows a scene rebuild (the plea) or a walk-up can take
    // longer than the 10s expect default on a loaded runner.
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    let ended = opts.until === undefined;
    opts.until?.then(() => { ended = true; }, () => { ended = true; });
    const seen: string[] = [];
    const next = dialog.getByRole('button', { name: EN.story.box.advance, exact: true });
    for (let i = 0; i < 16; i++) {
        // One read of the box per step: closed, a choice up, or a line done typing.
        const handle = await page.waitForFunction(({ advance, choose }) => {
            const box = document.querySelector('app-story-text-dialog');
            if (!box) return { state: 'gone', text: '' };
            const text = (box.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '').trim();
            const options = [...box.querySelectorAll<HTMLButtonElement>('.choice-option')];
            if (choose && options.some(o => !o.disabled && (o.textContent ?? '').includes(choose))) return { state: 'choice', text };
            const button = [...box.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === advance || b.textContent?.trim() === advance);
            if (button?.classList.contains('ready') && options.length === 0) return { state: 'ready', text };
            return null;
        }, { advance: EN.story.box.advance, choose: opts.choose ?? null }, { timeout: 30_000 });
        const step = await handle.jsonValue() as { state: string; text: string };
        if (step.state === 'gone') {
            if (ended) break;
            await Promise.race([opts.until, dialog.waitFor({ state: 'attached', timeout: 30_000 })]);
            continue;
        }
        if (seen[seen.length - 1] !== step.text) seen.push(step.text);
        if (step.state === 'choice') {
            await dialog.locator('.choice-option', { hasText: opts.choose! }).click();
            await expect(dialog.locator('.choice-option')).toHaveCount(0);
            continue;
        }
        await next.press('Enter');
        await page.waitForFunction(before => {
            const box = document.querySelector('app-story-text-dialog');
            const text = (box?.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '').trim();
            return !box || text !== before || !!box.querySelector('.choice-option');
        }, step.text, { timeout: 10_000 });
    }
    for (const pattern of opts.expect ?? []) expect(seen.some(text => pattern.test(text)), `${pattern} in ${JSON.stringify(seen)}`).toBe(true);
    return seen;
}

function cell(register: Locator, species: string): Locator {
    return register.getByRole('grid').getByRole('gridcell')
        .getByRole('button', { name: new RegExp(`^${species}, level \\d+,`) });
}

test.describe.serial('base camps (doc 65)', () => {
    test('a homeless recruit waits for its camp, joins once it is bought, and lives there until asked along', async ({ game }) => {
        test.slow();
        await game.skipWithoutAssets();
        const { page } = game;

        // ─── recruit with no camp: kept, but resting ───
        const onix = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.recruitPartner('Pikachu');
                await api.earnMoney(5_000);
                return api.recruit('Onix', 14, 'wild');
            });
        }) as RosterRow;
        expect(onix.partySlot).toBe(-1);
        let state = await api<CampState>(page, 'campState');
        const camp = () => state.camps.find(row => row.slug === CAMP)!;
        expect(camp().owned).toBe(false);
        expect(camp().waiting).toEqual([onix.id]);

        // ─── it asks for a home, once, on the next quiet entry to town ───
        // The square entered again from the save as it now stands, so the
        // plea is the hub entry's own (`performHubEntryFlow`), not a hook's.
        // Not awaited first: the entry may be holding for the plea's box.
        const entering = api(page, 'reenterScene');
        await readStory(page, {
            expect: [new RegExp(`I lived in ${CAMP_NAME}`), new RegExp(`sells ${CAMP_NAME} for ${camp().price} Poké`)],
        });
        await entering;
        await waitForPlayerControl(page);
        // Once: the flag is down, so the next entry is quiet.
        expect((await api<{ storyFlags: Record<string, boolean> }>(page, 'getProfile')).storyFlags[`camp.asked.${onix.id}`]).toBe(true);

        // ─── the Register refuses it a party slot, and says why ───
        await api(page, 'openHubStation', 'team');
        const register = page.getByRole('dialog', { name: 'Team & Guild Register' });
        await expect(register).toBeVisible();
        await expect(cell(register, 'Onix')).toHaveAccessibleName(new RegExp(`needs a home in ${CAMP_NAME}`));
        await cell(register, 'Onix').click();
        const join = page.getByRole('menuitem', { name: /Join the party/ });
        await expect(join).toHaveAttribute('aria-disabled', 'true');
        await expect(join).toContainText(`Needs a home: buy ${CAMP_NAME}`);
        // Soft-disabled: it still takes focus and Enter, and refuses.
        await join.press('Enter');
        expect((await api<RosterRow[]>(page, 'getRoster')).find(row => row.id === onix.id)!.partySlot).toBe(-1);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menuitem', { name: /Join the party/ })).toBeHidden();
        await closeDialog(register);

        // ─── Sudowoodo's Wares sells the camp ───
        // Its Ground shelf is on sale only while the counter is open, and it
        // is open only with api-time's day stock (#4598).
        await routeWaresStock(page);
        await api(page, 'openHubStation', 'wareshop');
        const wares = page.getByRole('dialog').filter({ has: page.getByRole('tab', { name: 'Ground' }) });
        await expect(wares).toBeVisible();
        await wares.getByRole('tab', { name: 'Ground' }).click();
        await wares.getByRole('button', { name: new RegExp(`^${COPY.ware.name}`) }).first().click();
        // Its panel's one action opens the camp list; nothing is bought yet.
        await wares.getByRole('button', { name: new RegExp(`^Browse ${COPY.ware.name}`) }).click();
        const areas = page.getByRole('dialog', { name: COPY.list.title.shop });
        await expect(areas).toBeVisible();
        await expect(areas.getByTestId('camp-waiting')).toContainText(`Onix (${CAMP_NAME})`);
        // Wanted camps first: the one Onix is waiting for heads the list.
        const card = areas.locator(`[data-camp="${CAMP}"]`);
        await expect(card).toContainText('Wanted by Onix');
        await card.click();
        const confirm = page.getByRole('alertdialog', { name: CAMP_NAME });
        await expect(confirm).toContainText(`Buy ${CAMP_NAME} for ${camp().price} Poké?`);
        await confirm.getByRole('button', { name: COPY.buy.yes, exact: true }).click();
        await expect(areas.getByTestId('camp-notice')).toHaveText(`${CAMP_NAME} is yours! Onix can come on adventures now.`);
        await expect(card).toContainText(COPY.list.owned);
        const paid = camp().price;
        state = await api<CampState>(page, 'campState');
        expect(camp().owned).toBe(true);
        expect(state.money).toBe(5_000 - paid);
        expect(camp().residents).toEqual([onix.id]);
        await page.keyboard.press('Escape');
        await expect(areas).toBeHidden();
        // Focus comes home to the Friend Areas cell; the frame's X is the
        // counter's way out.
        await closeDialog(wares);

        // ─── now the Register lets it join (left resting, to meet it at home) ───
        await api(page, 'openHubStation', 'team');
        await expect(register).toBeVisible();
        await expect(cell(register, 'Onix')).not.toHaveAccessibleName(/needs a home/);
        await cell(register, 'Onix').click();
        await expect(page.getByRole('menuitem', { name: /Join the party/ })).not.toHaveAttribute('aria-disabled', 'true');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menuitem', { name: /Join the party/ })).toBeHidden();
        await closeDialog(register);

        // ─── the plot's sign walks to the camp ───
        expect(await api<boolean>(page, 'openPlot')).toBe(true);
        await sceneIs(page, 'PlotScene');
        await waitForPlayerControl(page);
        const signing = api(page, 'openDistrictStation', 'sign');
        await readStory(page, { choose: COPY.sign.camps });
        await signing;
        const visit = page.getByRole('dialog', { name: COPY.list.title.visit });
        await expect(visit).toBeVisible();
        await visit.locator(`[data-camp="${CAMP}"]`).click();
        await sceneIs(page, 'ZoneScene');
        await waitForPlayerControl(page);

        // ─── it lives there ───
        await expect.poll(async () => (await api<{ residents: { id: string }[] } | null>(page, 'campResidents'))
            ?.residents.map(row => row.id), { timeout: 30_000 }).toEqual([onix.id]);

        // ─── talking to it swaps it in for the ally ───
        const talking = api(page, 'openDistrictStation', `camp-resident:${onix.id}`);
        await readStory(page, { choose: 'Swap in for Pikachu', expect: [/Are we going somewhere/, /Onix joined the team!/], until: talking });
        await talking;
        const roster = await api<RosterRow[]>(page, 'getRoster');
        expect(roster.find(row => row.id === onix.id)!.partySlot).toBe(1);
        expect(roster.find(row => row.species === 'Pikachu')!.partySlot).toBe(-1);
        expect((await api<{ residents: unknown[] }>(page, 'campResidents')).residents).toEqual([]);

        // ─── and the camp's road leads back to the sign ───
        await waitForPlayerControl(page);
        await walkIntoExit(page, 'ArrowRight', 'PlotScene');
        await waitForPlayerControl(page);
    });

    // The five camps mapped last (Tadpole Pond, Volcanic Pit, Mystic Lake,
    // Rainbow Peak, Stratos Lookout) were painted as water, lava or cloud;
    // their ground is pinned per map in `camp-layout.spec.ts`. One of them,
    // walked: in through the sign, its residents standing, out down its
    // channel back to the sign.
    test('Mystic Lake, a camp of open water, is walked into, lived in and walked out of', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        const lake = 'mystic-lake';
        const ids = await page.evaluate(async slug => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.earnMoney(5_000);
                const lapras = await api.recruit('Lapras', 20, 'wild');
                const dratini = await api.recruit('Dratini', 12, 'wild');
                if (await api.buyCamp(slug) !== 'bought') throw new Error('Mystic Lake was not bought');
                return [dratini.id, lapras.id];
            });
        }, lake) as string[];

        expect(await api<boolean>(page, 'openPlot')).toBe(true);
        await sceneIs(page, 'PlotScene');
        await waitForPlayerControl(page);
        const signing = api(page, 'openDistrictStation', 'sign');
        await readStory(page, { choose: COPY.sign.camps });
        await signing;
        const visit = page.getByRole('dialog', { name: COPY.list.title.visit });
        await expect(visit).toBeVisible();
        const row = visit.locator(`[data-camp="${lake}"]`);
        await expect(row).toContainText('Dratini, Lapras');
        await row.click();
        await sceneIs(page, 'ZoneScene');
        await waitForPlayerControl(page);

        await expect.poll(async () => (await api<{ slug: string; residents: { id: string }[] } | null>(page, 'campResidents'))
            ?.residents.map(r => r.id).sort(), { timeout: 30_000 }).toEqual([...ids].sort());
        // Every frame either can show is drawn inside the painting (doc 65 §5),
        // measured off the sheets the scene loaded, not the fixture.
        const camp = await api<CampDrawn>(page, 'campResidents');
        for (const r of camp.residents) {
            expect(r.drawn.w, r.id).toBeGreaterThan(0);
            expect([r.drawn.x >= 0, r.drawn.y >= 0, r.drawn.x + r.drawn.w <= camp.width, r.drawn.y + r.drawn.h <= camp.height], r.id)
                .toEqual([true, true, true, true]);
        }

        await walkIntoExit(page, 'ArrowDown', 'PlotScene');
        await waitForPlayerControl(page);
    });
});
