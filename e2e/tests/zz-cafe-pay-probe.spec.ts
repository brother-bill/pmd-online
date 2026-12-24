import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { bootToHub, enterNorth } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
const OUT = '/tmp/cafe-shots';
const api = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(([n, a]) => (window as any).__pmdTestApi[n as string](...(a as unknown[])), [name, args] as const);
const wallet = async (page: Page) => ((await api(page, 'getProfile')) as any).money as number;
const cafe = (page: Page) => api(page, 'restaurantState') as Promise<any>;
const flat = (s: string) => s.replace(/\n+/g, ' | ');
async function walkIn(page: Page) {
  await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('restaurant'); });
  await expect.poll(() => api(page, 'currentScene'), { timeout: 30_000 }).toBe('RestaurantScene');
}
async function readStory(page: Page) {
  const box = page.locator('app-story-text-dialog');
  await expect(box).toBeVisible();
  await expect(async () => {
    if (await box.isVisible()) await page.keyboard.press('Enter');
    await expect(box).toBeHidden({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
}
async function playDay(page: Page, atLeast: number, shot: string) {
  const card = page.locator('app-restaurant-day-card');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    if (await card.isVisible()) await page.keyboard.press('Space');
    await expect(card).toBeHidden({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await api(page, 'restaurantBot', true);
  await expect.poll(async () => (await cafe(page)).score.takings, { timeout: 220_000, intervals: [500] }).toBeGreaterThan(atLeast);
  await api(page, 'restaurantHost', { kind: 'devClose' });
  const results = page.locator('app-restaurant-results');
  await expect(results).toBeVisible({ timeout: 20_000 });
  await api(page, 'restaurantBot', false);
  await results.locator('.pay p').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${shot}.png` });
  const takings = (await cafe(page)).score.takings as number;
  console.log(`[probe] ${shot}: takings ${takings}; ${flat(await results.locator('.pay').innerText())}`);
  return { results, takings };
}
test('cafe pay, door to door', async ({ game }) => {
  test.setTimeout(900_000);
  const { page } = game;
  await game.skipWithoutAssets(['feature/district/north.png']);
  await api(page, 'markStoryBeat', 'act1.awakening');
  await api(page, 'markStoryBeat', 'square.restaurant');
  await enterNorth(page);
  await waitForPlayerControl(page, 30_000);
  await walkIn(page);
  const title = page.locator('app-restaurant-title');
  await expect(title).toBeVisible({ timeout: 30_000 });
  await title.locator('.menu button').first().click();
  await readStory(page);
  await page.getByRole('button', { name: "Let's cook" }).click();
  await expect.poll(async () => (await cafe(page)).phase, { timeout: 30_000 }).toBe('service');
  await api(page, 'restaurantHost', { kind: 'devClose' });
  await page.getByRole('button', { name: 'Thanks, Spinda!' }).click();
  await readStory(page);
  await waitForPlayerControl(page, 30_000);
  await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('chef-table'); });
  await page.locator('app-restaurant-lobby-dialog').getByRole('button', { name: 'Solo', exact: true }).click();
  const start = await wallet(page);
  const one = await playDay(page, 260, 'day-1');
  expect(await wallet(page)).toBe(start + one.takings);
  await one.results.getByRole('button', { name: /leave/i }).click();
  await expect.poll(() => api(page, 'currentScene'), { timeout: 30_000 }).toBe('DistrictNorthScene');
  await waitForPlayerControl(page, 30_000);
  await bootToHub(page);
  expect(await wallet(page)).toBe(start + one.takings);
  await enterNorth(page);
  await waitForPlayerControl(page, 30_000);
  await walkIn(page);
  await expect(title).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${OUT}/title.png` });
  console.log('[probe] continue row:', flat(await title.locator('.menu button').first().innerText()));
  await title.getByRole('button', { name: /New run/i }).click();
  const two = await playDay(page, 0, 'new-run-lost');
  const after = start + one.takings + two.takings;
  expect(await wallet(page)).toBe(after);
  await two.results.locator('button').first().click();
  const summary = page.locator('app-restaurant-summary');
  await expect(summary).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `${OUT}/summary-lost.png` });
  console.log('[probe] summary (lost):', flat(await summary.locator('.pay').innerText()));
  await summary.locator('button').last().click();
  await title.getByRole('button', { name: /Continue/i }).click();
  const planning = page.locator('app-restaurant-planning');
  await expect(planning).toBeVisible({ timeout: 30_000 });
  await planning.getByRole('button', { name: 'Close the café' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Close for good' }).click();
  await expect(summary).toBeVisible({ timeout: 20_000 });
  console.log('[probe] summary (closed):', flat(await summary.locator('.pay').innerText()));
  await page.screenshot({ path: `${OUT}/summary-closed.png` });
  expect(await wallet(page)).toBe(after);
  console.log('[probe] wallet', start, '->', start + one.takings, '->', after, '-> closed', await wallet(page));
});
