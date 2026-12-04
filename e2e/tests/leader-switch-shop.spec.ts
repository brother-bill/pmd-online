import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterDungeon, waitForFloor } from '../helpers/boot';
import { TURN_PACING_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

/**
 * A leader switch inside a Kecleon shop keeps the carpet drawn (owner report
 * 2026-12-04: swapping to the partner made the shop's carpet tiles vanish
 * while its wares stayed on the floor).
 *
 * The switch rebuilds the turn system on the same floor, and the teardown
 * used to destroy the carpet's washes, which only the floor build ever
 * draws. Every other thing the swap used to lose or redo (the weather, the
 * mission staging, the decoys, the foes' statuses, the floor-entry effects)
 * is a unit spec: `same-floor-rebuild.spec.ts`, `continue-floor.spec.ts`,
 * `leader-faint.spec.ts`. What only a browser shows is the carpet itself:
 * real washes on the real scene's display list, across a real rebuild of
 * the leader's sprite, input and camera.
 *
 * On the shared worker page: the floor is the one `turn-pacing-probe`
 * enters (open floor six tiles each way round the spawn), so a radius-1
 * shop fits around the leader with the partner standing on it.
 */

interface CarpetReport {
    tiles: { x: number; y: number }[];
    drawn: { x: number; y: number }[];
}

const tileKeys = (tiles: { x: number; y: number }[]) => tiles.map(t => `${t.x},${t.y}`).sort();

function carpet(page: Page): Promise<CarpetReport | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.shopCarpet());
}

test.describe('a leader switch in a Kecleon shop', () => {
    test('the carpet is still drawn on every shop tile after the partner takes the lead', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // A partner to hand the lead to, then the floor
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Piplup'));
        await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });

        const shop = await page.evaluate(() => (window as any).__pmdTestApi.forceKecleonShop(1));
        expect(shop, 'no room for a shop around the leader').not.toBeNull();
        expect(shop.tiles.length).toBeGreaterThan(0);
        expect(shop.wares.length, 'the shop laid no wares').toBeGreaterThan(0);

        const before = (await carpet(page))!;
        expect(tileKeys(before.drawn), 'the floor build drew the carpet').toEqual(tileKeys(before.tiles));

        const leaderBefore = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().player.speciesName);
        const partner = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().allies[0]);
        expect(partner, 'the partner never walked onto the floor').toBeDefined();
        expect(partner.species).not.toBe(leaderBefore);

        const refusal = await page.evaluate(id => (window as any).__pmdTestApi.switchLeader(id), partner.id);
        expect(refusal, 'the switch was refused').toBeNull();
        // The rebuild is async: done once the partner leads and has the prompt
        await page.waitForFunction(
            species => (window as any).__pmdTestApi.dungeonState().player?.speciesName === species,
            partner.species,
        );
        await waitForFloor(page);

        const after = (await carpet(page))!;
        expect(tileKeys(after.tiles), 'the shop itself is the same').toEqual(tileKeys(before.tiles));
        expect(tileKeys(after.drawn), 'the carpet washes after the switch').toEqual(tileKeys(after.tiles));

        // …with the wares still lying on it (they always did: the report
        // was the carpet alone), each on its own tile
        const items = await page.evaluate(() => (window as any).__pmdTestApi.floorItems().items as {
            x: number; y: number; itemKey: string;
        }[]);
        for (const ware of shop.wares as { x: number; y: number; itemKey: string }[]) {
            expect(items, `the ${ware.itemKey} at ${ware.x},${ware.y}`).toContainEqual(
                expect.objectContaining({ x: ware.x, y: ware.y, itemKey: ware.itemKey }),
            );
        }
    });
});
