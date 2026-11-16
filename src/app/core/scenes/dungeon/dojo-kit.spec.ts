import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { carryBagIntoRun, stockDojoBag } from './carry-bag';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { SaveService } from '../../services/save/save.service';
import { DatabaseService } from '../../services/database/database.service';
import { fakeDatabaseService } from '../../services/database/database.testing';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { DOJO_BOUTS, DOJO_KIT } from '../../../features/town/config/dojo.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { normalizeRuleset } from '../../../features/multiplayer/lib/dojo-ruleset';
import type { DojoItems } from '../../../features/multiplayer/lib/dojo-ruleset';

/**
 * The matching kit (doc 25 §2.3, owner's call 2026-09-28): a spar under
 * `items: 'kit'` hands every fighter two Oran Berries and a Reviver Seed at
 * bout start, discards them on exit, and never lets them near `pmdBag`.
 *
 * Driven over the REAL save service, run service and run store — the same
 * three `initTurnSystem` hands `stockDojoBag` — with only the database
 * doubled, so "never in pmdBag" is read off the collection itself.
 */
describe('the dojo kit', () => {
    const HOME_BAG = [
        { itemId: 'apple_red', qty: 2 },
        { itemId: 'oran_berry', qty: 1 },
    ];
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        const db = fakeDatabaseService({ bag: HOME_BAG.map(row => ({ ...row })) });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: db.service }],
        });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
    });

    function startSpar(items: DojoItems): void {
        run.startSparring({
            seed: 123,
            ruleset: normalizeRuleset({ items }),
            seats: ['a-host', 'b-peer'],
        });
    }

    /** `initTurnSystem`'s dojo branch, for the bout `run` is in. */
    const boutStart = () => stockDojoBag(save, store, run);

    /** The run bag as `{ itemId, qty }`, in the kit's own shape. */
    const runBag = () =>
        store.inventory().map(stack => ({ itemId: stack.itemKey, qty: stack.count }));

    /** pmdBag, read straight off the save, order-free. */
    const homeBag = async () =>
        (await save.getBag())
            .map(({ itemId, qty }) => ({ itemId, qty }))
            .sort((a, b) => a.itemId.localeCompare(b.itemId));
    const HOME_SORTED = [...HOME_BAG].sort((a, b) => a.itemId.localeCompare(b.itemId));

    it('is two Oran Berries and one Reviver Seed', () => {
        expect(DOJO_KIT).toEqual([
            { itemId: 'oran_berry', qty: 2 },
            { itemId: 'reviver_seed', qty: 1 },
        ]);
    });

    it("is in the fighter's bag at bout start under a 'kit' ruleset", async () => {
        startSpar('kit');
        expect(run.dojoUsesBag()).toBe(false);
        await boutStart();
        expect(runBag()).toEqual(DOJO_KIT);
        // Made from nothing: the home bag gave nothing up for it
        expect(await homeBag()).toEqual(HOME_SORTED);
    });

    it("is not handed out under 'none' — that ruleset strips consumables", async () => {
        startSpar('none');
        await boutStart();
        expect(runBag()).toEqual([]);
    });

    it("is not handed out under 'bag' — that fighter brings a COPY of their own", async () => {
        startSpar('bag');
        await boutStart();
        expect(runBag()).toEqual(HOME_BAG);
        expect(runBag().some(item => item.itemId === 'reviver_seed')).toBe(false);
        expect(await homeBag()).toEqual(HOME_SORTED);
    });

    it.each(DOJO_BOUTS.map(bout => [bout.id]))(
        'is not handed out in the solo maze %s',
        async boutId => {
            expect(run.startDojoBout(boutId)).toBe(true);
            await boutStart();
            expect(runBag()).toEqual([]);
        },
    );

    it('is gone after the bout, and never reaches pmdBag', async () => {
        startSpar('kit');
        await boutStart();
        expect(runBag()).toEqual(DOJO_KIT);

        // Leave the mat the way the scene does (`leaveSparArena`)…
        run.endRun();
        store.endDungeon();
        expect(await homeBag()).toEqual(HOME_SORTED);

        // …and the next run starts from the home bag alone: no Reviver Seed,
        // and exactly the one Oran Berry the player really owns.
        store.startDungeon();
        expect(runBag()).toEqual([]);
        run.startRun(DUNGEON_REGISTRY[0], 1);
        await carryBagIntoRun(save, store, run.isActive());
        expect(runBag()).toEqual(HOME_BAG);
    });

    it('is handed out afresh for every bout, never topped up from the last', async () => {
        startSpar('kit');
        await boutStart();
        run.endRun();
        store.endDungeon();

        store.startDungeon();
        startSpar('kit');
        await boutStart();
        expect(runBag()).toEqual(DOJO_KIT);
    });
});
