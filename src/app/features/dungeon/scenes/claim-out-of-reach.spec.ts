vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonScene } from './dungeon.scene';

/** A pickup the host refused for distance (doc 100 §4.8): out of the bag, back on its tile. */

const AT = { x: 4, y: 7 };

function setup(itemKey: string, count: number) {
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const say = vi.spyOn(store, 'addMessage');
    const state = new DungeonStateManager();
    state.setItemAt(AT.x, AT.y, itemKey, count);
    state.pickUpItem(AT.x, AT.y);
    const redrawFloorItems = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        dungeonTurnStore: store, dungeonState: state, redrawFloorItems, missionItemTiles: new Map(),
    });
    const undo = (kept: boolean) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)['undoPickup']
            .call(scene, AT, itemKey, count, kept);
    return { store, state, undo, redrawFloorItems, lying: () => state.getItemLocations(), say };
}

it('takes the whole stack out of the bag and lays it back, saying so', () => {
    const h = setup('oran_berry', 3);
    h.store.addToInventory('oran_berry', 5);
    h.undo(true);
    expect(h.store.looseCount('oran_berry')).toBe(2);
    expect(h.lying()).toMatchObject([{ ...AT, itemKey: 'oran_berry', count: 3 }]);
    expect(h.redrawFloorItems).toHaveBeenCalled();
    expect(h.say).toHaveBeenCalledExactlyOnceWith('dungeon.log.party.claim-out-of-reach');
});

it('gives a Poké pile back from the run money, not the bag', () => {
    const h = setup(POKE_MONEY_ITEM_ID, 40);
    h.store.earnRunMoney(100);
    h.undo(true);
    expect(h.store.runMoney()).toBe(60);
    expect(h.lying()).toHaveLength(1);
});

it('takes nothing from a bag the item never went into', () => {
    const h = setup('oran_berry', 1);
    h.store.addToInventory('oran_berry', 1);
    h.undo(false);
    expect(h.store.looseCount('oran_berry')).toBe(1);
    expect(h.lying()).toHaveLength(1);
    expect(h.say).not.toHaveBeenCalled();
});

it('leaves a tile that holds something else since alone', () => {
    const h = setup('oran_berry', 1);
    h.state.setItemAt(AT.x, AT.y, 'apple', 1);
    h.undo(false);
    expect(h.lying()).toMatchObject([{ itemKey: 'apple' }]);
    expect(h.redrawFloorItems).not.toHaveBeenCalled();
});
