import { expect, vi } from 'vitest';
import type { PmdRunState } from '../database/database.service';
import { MINUTE, OwedItemsWorld, fullHome, newDevice, updateBuild, type Page } from './owed-items.testing';
import { writeSaveOwner } from './save-owner';

/**
 * TEST-ONLY: one run, parked here, and everything that can happen to it on
 * two devices of one account, for the specs that walk every order of it.
 */

export const A = 7;
export const RUN = { dungeonId: 'sky-tower', runSeed: 4242, coatSalt: 99, floorNumber: 3, belly: 80, status: 'active' as const, rescueJobId: null };
export const BAG = { oran_berry: 3, joy_ribbon: 2 };
export const LOOT = Object.entries(BAG).map(([itemId, qty]) => ({ itemId, qty }));
export const STACKS: PmdRunState['inventory'] = Object.entries(BAG).map(([itemKey, count]) => ({ itemKey, count }));

export const EVENTS = ['push', 'answer lost', 'run ends', 'other device', 'played on there', 'ends there'] as const;
export type Event = (typeof EVENTS)[number];

export function orders(length: number): Event[][] {
    return length === 0 ? [[]] : orders(length - 1).flatMap(order => EVENTS.map(event => [...order, event]));
}

export class FinishedRunWorld {
    readonly world = new OwedItemsWorld();
    readonly here = newDevice();
    readonly there = newDevice();

    /** A's game here, uploaded, with one free slot at home, and the run parked. */
    async parked(): Promise<Page> {
        const page = await this.world.open(this.here, A, async save => {
            await fullHome(save);
            await save.removeFromBag('filler_0', 1);
            writeSaveOwner(A);
        });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await this.here.db.saveRunState({ ...RUN, inventory: STACKS });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        return page;
    }

    /** The run is played to its end: one item lands, and the other has no room. */
    async end(page: Page): Promise<void> {
        await page.save.settleRunBag({ ...RUN }, LOOT, { to: 'bag', round: 1 });
        expect(await this.here.db.listRunStates()).toEqual([]);
        expect(await page.grants.owedCount()).toBe(1);
    }

    /** The other device opens its save, keeps it if it is asked, plays (the run too, when it has it) and pushes. */
    async otherDevice(event: Event = 'other device'): Promise<void> {
        const { sync, save } = await this.world.open(this.there, A);
        if (sync.conflict()) await sync.keepLocalSave();
        await save.earnMoney(5);
        const [run] = await this.there.db.listRunStates();
        if (run && event === 'played on there') await this.there.db.saveRunState({ ...run, floorNumber: run.floorNumber + 1 });
        if (run && event === 'ends there') await save.settleRunBag(run, LOOT, { to: 'bag', round: 1 });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        expect(await sync.pushSnapshot()).toBe(true);
    }

    /** `update`: this device had an older build until the last page. */
    async play(order: readonly Event[], update = false): Promise<Page> {
        if (update) this.here.older = {};
        let page = await this.parked();
        for (const event of order) {
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            if (event === 'run ends') {
                if ((await this.here.db.listRunStates()).length > 0) await this.end(page);
            } else if (event !== 'push' && event !== 'answer lost') {
                await this.otherDevice(event);
                // The question comes up, and the page is closed on it
                page = await this.world.open(this.here, A);
            } else {
                this.world.answer = event === 'push' ? 'heard' : 'lost';
                await page.sync.pushSnapshot();
                this.world.answer = 'heard';
            }
        }
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        if (!update) return this.world.open(this.here, A);
        this.world.close();
        updateBuild(this.here);
        return this.world.open(this.here, A);
    }
}
