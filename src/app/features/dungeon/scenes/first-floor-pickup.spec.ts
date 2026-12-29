import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { enter, stopEntry } from '../../../../testing/dungeon-entry';
import { EnemySpawner, PlayerEntityAdapter } from '../lib/turn-system';
import { resetGameplayRng } from '../../../shared/lib/util/rng';

/**
 * An ally's Pickup on the first floor of a visit (player report 2026-12-25,
 * Frosty Forest B1F: "the tile keeps showing the item even though it has been
 * picked. Works every time").
 *
 * Pickup takes its item as the turn loop starts (`applyFloorEntryPickup`),
 * and the scene hears of it on `FLOOR_ITEMS_CONSUMED`. `onCreate` wired its
 * bus handlers after `initTurnSystem`, whose last call starts that loop, so
 * on the first floor of every visit the event had no listener: the sprite
 * stayed over an empty tile, no sound played, and a party was never told the
 * tile was spent. Every later floor of the visit had the handlers already.
 *
 * Driven through the scene's own `onCreate` (`src/testing/dungeon-entry.ts`).
 */

describe('an ally\'s Pickup on the first floor of a visit', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
        // The turn loop runs up to the leader's first prompt and stays there.
        vi.spyOn(PlayerEntityAdapter.prototype, 'waitForAction').mockReturnValue(new Promise(() => undefined));
    });
    afterEach(() => {
        stopEntry();
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it.each(['Munchlax', 'Phanpy'])('%s takes the item\'s sprite off the floor with the item, and it sounds once', async species => {
        const { partner, live, drawn, pickedUp } = await enter(species);
        expect(partner.heldItem).not.toBeNull();
        expect(live().length).toBeGreaterThan(0);
        expect(drawn()).toEqual(live());
        expect(pickedUp.mock.calls).toEqual([[partner.heldItem]]);
    });

    it('is claimed for the party, so nobody else can take the same item', async () => {
        const { partner, claimItem } = await enter('Munchlax', true);
        expect(claimItem).toHaveBeenCalledOnce();
        expect(claimItem.mock.lastCall![1]).toBe(partner.heldItem);
    });

    it('leaves every item drawn when nobody has Pickup', async () => {
        const { partner, live, drawn, pickedUp } = await enter('Bulbasaur');
        expect(partner.heldItem).toBeNull();
        expect(drawn()).toEqual(live());
        expect(pickedUp).not.toHaveBeenCalled();
    });
});
