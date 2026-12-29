import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import { KitchenView } from './kitchen-view';
import { RestaurantScene } from './restaurant.scene';

/**
 * What each chef is drawn as during a service. The machine knows a chef by
 * dex number alone, which a Marowak-Alola shares with Marowak, so the form
 * has to come with the coat: `chefVariant` reads it off the teammate's
 * presence, and `KitchenView` hands it to the loader.
 */
async function drawnAs(peer: { species: string; shiny?: number; tm?: string }): Promise<SpriteVariant> {
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        session: { selfId: 'me', peers: () => [{ peerId: 'mate', ...peer }] },
    }) as unknown as { chefVariant(id: string): SpriteVariant };
    // No manager: nothing is drawn, what was asked for is the subject.
    const loadPokemon = vi.fn<PokemonLoaderService['loadPokemon']>().mockResolvedValue(undefined);
    const view = new KitchenView({} as never, { loadPokemon } as unknown as PokemonLoaderService, id => scene.chefVariant(id));
    await view.mount({ chefs: [{ peer: 'mate', species: '0105' }] } as unknown as KitchenState);
    const [, dexId, , opts] = loadPokemon.mock.calls[0];
    expect(dexId).toBe('0105');
    const { animations: _set, ...coat } = opts!;
    return coat;
}

describe('a teammate cooking beside you', () => {
    it("is drawn in its species' own form", async () => {
        expect(await drawnAs({ species: 'Marowak-Alola' })).toEqual({ form: '0001' });
        expect(await drawnAs({ species: 'Marowak-Alola', shiny: 1 })).toEqual({ shiny: true, form: '0001' });
    });

    it('is drawn plain when it has none', async () => {
        expect(await drawnAs({ species: 'Marowak' })).toEqual({});
    });
});
