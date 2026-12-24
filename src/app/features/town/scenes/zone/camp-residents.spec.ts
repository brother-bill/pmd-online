import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest, type FakeSprite } from '../../../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { CampGround } from '../../../home/lib/camps/camp-layout';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { CAMP_RESIDENT_ANIMATIONS, CampResidents, type CampResidentsDeps } from './camp-residents';

const OPEN: CampGround = { width: 320, height: 240, colliders: [], exits: [], stations: [], spawn: { x: 160, y: 220 } };

function resident(id: string): PmdRosterEntry {
    return {
        id, species: 'Gyarados', dexNo: 130, level: 30, xp: 0, moves: [], partySlot: -1, isBossRecruit: false,
        recruitedAt: '2026-10-26T00:00:00.000Z',
    };
}

/** A camp of two Gyarados on the fake scene, both drawn from one loaded sheet. */
async function campOfTwo() {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk', 'Sleep'], { id: '0130' }));
    const manager = new PokemonSpriteManager(fake.scene, '0130', { animations: CAMP_RESIDENT_ANIMATIONS });
    manager.preloadManifest();
    fake.scene.load.start();
    await manager.initialize();
    const deps: CampResidentsDeps = {
        load: () => Promise.resolve(manager),
        current: () => true,
        reducedMotion: () => true,
        zoom: () => 2,
        translate: key => key,
        talking: () => false,
        swims: () => true,
    };
    const camp = await CampResidents.mount(fake.scene, OPEN, [resident('a'), resident('b')], deps, 'spec');
    return { fake, manager, camp: camp! };
}

describe('CampResidents and the sheets they draw from (doc 65 §5)', () => {
    it('takes a resident down the moment its sheet is unloaded, before the next frame steps it', async () => {
        const { fake, manager, camp } = await campOfTwo();
        expect(camp.report().map(r => r.id).sort()).toEqual(['a', 'b']);
        const bodies = fake.sprites.filter((s: FakeSprite) => !s.destroyed);
        expect(bodies.length).toBeGreaterThanOrEqual(2);

        // What the square's (or a dungeon's) entry does to everything but the
        // leader, while this scene still has a frame to draw.
        manager.destroy();

        expect(fake.liveTextureKeys().some(key => key.includes('_0130_'))).toBe(false);
        expect(camp.report()).toEqual([]);
        // Every sprite the camp made is gone, so nothing is left to step its
        // animation onto a destroyed frame (the `sourceSize` crash).
        expect(bodies.every(s => s.destroyed)).toBe(true);
        expect(() => fake.fireSceneEvent('update')).not.toThrow();
        camp.destroy();
    });

    it('leaves the camp alone when some other sheet is unloaded', async () => {
        const { fake, camp } = await campOfTwo();
        const other = new PokemonSpriteManager(fake.scene, '0130', { animations: ['Idle'] });
        fake.scene.textures.remove('Unrelated_Anim_0001_0000');
        other.destroy();
        expect(camp.report().map(r => r.id).sort()).toEqual(['a', 'b']);
        camp.destroy();
    });

    it.each<[string, Partial<PmdRosterEntry>, object]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { form: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }, { form: '0001' }],
        ['alternate colors', { species: 'Bulbasaur', dexNo: 1, look: 1 }, { look: '0001' }],
        ['a shiny in alternate colors', { species: 'Bulbasaur', dexNo: 1, look: 1, shiny: true }, { shiny: true, look: '0001' }],
        ['the usual look', {}, {}],
    ])('loads the body of %s in its own form and coat', async (_name, look, variant) => {
        const load = vi.fn<CampResidentsDeps['load']>(async () => undefined);
        const deps: CampResidentsDeps = {
            load, current: () => true, reducedMotion: () => true, zoom: () => 2, translate: key => key, talking: () => false, swims: () => false,
        };
        const entry = { ...resident('a'), ...look };
        await CampResidents.mount(fakePhaserScene(makeSpriteManifest(['Idle'], { id: '0001' })).scene, OPEN, [entry], deps, 'spec');
        expect(load.mock.calls).toEqual([[expect.any(String), entry.species, { ...variant, animations: CAMP_RESIDENT_ANIMATIONS }]]);
    });
});
