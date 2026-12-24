import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../core/services/asset.service';
import { DecoyEntity } from '../../../features/dungeon/lib/turn-system/decoy-entity';
import { loadEmotePortrait } from '../../../features/multiplayer/lib/emote/emote-portrait';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { COSMETIC_FIT } from '../../config/cosmetic-fit.generated';
import { getPMDSpriteInfo } from '../pokemon-data';
import { PokemonSpriteManager } from '../pokemon-sprite/pokemon-sprite-manager';
import { pickCoatVariant, pickPortraitFace } from '../portraits/portrait-face';
import { PortraitLoaderService } from '../portraits/portrait-loader.service';
import type { PortraitManifest } from '../portraits/portrait-manifest';
import { PmdSpriteSheets } from '../three/pmd-sprite-sheets';
import { bodyFitFrom, cosmeticFitKeys } from './cosmetic-fit';
import { baseVariantId, drawnVariantId, drawsMegaArt, drawsShinyArt } from './sprite-variant';
import type { SpriteVariant, SpriteVariantManifest } from './sprite-variant';
import { SUBSTITUTE_SPRITE_ID, substituteVariantOf } from './substitute-doll';

/**
 * A Pokémon with no sprite is drawn as the Substitute doll, never as the
 * circle with a 1 in it (owner, 2026-12-24). Both live under id 0000: the
 * circle is its base coat, the doll its form 0001. The variants and names
 * below are the live manifests' (2026-12-24).
 */

const SPRITE_VARIANTS: Readonly<Record<string, string>> = {
    '0000': '0000',
    '0000/0001': 'Shiny',
    '0001': 'Substitute',
    '0004': 'Egg',
    '0005': 'Substitute_Altcolor',
    '0007': 'Mikon',
    '0007/0001': 'Mikon_Shiny',
};

function spriteManifest(id = SUBSTITUTE_SPRITE_ID, names = SPRITE_VARIANTS): SpriteVariantManifest {
    return {
        id,
        default_variant: '0000',
        variants: Object.fromEntries(
            Object.entries(names).map(([key, name]) => [
                key,
                { animations: {}, metadata: { id: key, name, path: key.replace('/', '_') } },
            ]),
        ),
    };
}

const face = (path: string) => ({ id: path, path, traits: ['Normal', 'Happy'] });
const PORTRAITS: PortraitManifest = {
    id: '0000',
    default_variant: '0000',
    variants: { '0000': face('0000'), '0000/0001': face('0000_0001'), '0001': face('0001'), '0004': face('0004') },
};

afterEach(() => vi.unstubAllGlobals());

describe('the sprite', () => {
    it.each<[string, SpriteVariant | undefined]>([
        ['no coat', undefined],
        ['a shiny (the doll has none)', { shiny: true }],
        ['a Mega', { mega: 'Mega' }],
        ['a form whose number is the egg here', { form: '0004' }],
        ['a shiny form that exists here', { form: '0007', shiny: true }],
        ['a look whose number is another drawing here', { look: '0005' }],
        ['a fixed variant 0000 does not have', { variantId: '0099' }],
    ])('is the plain doll for %s', (_what, want) => {
        expect(drawnVariantId(spriteManifest(), want)).toBe('0001');
    });

    it('is the base every fallback goes back to', () => {
        expect(baseVariantId(spriteManifest())).toBe('0001');
    });

    it('still shows any drawing of 0000 the sprite viewer names', () => {
        for (const variantId of Object.keys(SPRITE_VARIANTS)) {
            expect(drawnVariantId(spriteManifest(), { variantId })).toBe(variantId);
        }
    });

    it('claims no shiny and no Mega art', () => {
        expect(drawsShinyArt(spriteManifest())).toBe(false);
        expect(drawsMegaArt(spriteManifest(), { mega: 'Mega', shiny: true })).toBe(false);
    });

    it('leaves every other species its own base, a form 0001 included', () => {
        const bulbasaur = spriteManifest('0001', { '0000': '0000', '0000/0001': 'Shiny', '0001': 'Altcolor' });
        expect(substituteVariantOf(bulbasaur)).toBeUndefined();
        expect(baseVariantId(bulbasaur)).toBe('0000');
        expect(drawnVariantId(bulbasaur, { shiny: true })).toBe('0000/0001');
    });

    it('draws what 0000 has when a manifest carries no doll', () => {
        expect(drawnVariantId(spriteManifest('0000', { '0000': '0000' }))).toBe('0000');
    });
});

describe('everything drawn as 0000 loads the doll', () => {
    it('a species with no sprite and the decoy of the move Substitute name the same doll', () => {
        expect(getPMDSpriteInfo('Tranquill')).toMatchObject({ spriteId: SUBSTITUTE_SPRITE_ID, isSubstitute: true });
        expect(DecoyEntity.SPRITE_ID).toBe(SUBSTITUTE_SPRITE_ID);
    });

    it.each([undefined, { shiny: true }])('a Phaser body in coat %o asks for no sheet of the circle', async coat => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { id: '0025' }));
        fake.seedJson('pokemon_0000_manifest', makeSpriteManifest(['Idle', 'Walk'], {
            id: '0000', name: 'Missingno_', variants: ['0000', '0000/0001', '0001'],
        }));
        const manager = new PokemonSpriteManager(fake.scene, SUBSTITUTE_SPRITE_ID, { animations: ['Idle', 'Walk'] });
        await manager.loadStandalone(coat);

        expect(manager.getCurrentVariantId()).toBe('0001');
        const sheets = fake.loads.map(load => load.key).filter(key => key.includes('_0000_'));
        expect(sheets).toContain('Idle_Anim_0000_0001');
        expect(sheets.filter(key => !key.includes('_0000_0001') && key !== 'pokemon_0000_manifest')).toEqual([]);
    });

    it('a 3D view fetches the doll, shiny or not', async () => {
        const requested: string[] = [];
        const sheets = new PmdSpriteSheets({
            resolveUrl: rel => rel,
            fetchJson: url => {
                requested.push(url);
                return url.endsWith('manifest.json')
                    ? Promise.resolve(makeSpriteManifest(['Idle'], { id: '0000', variants: ['0000', '0000/0001', '0001'] }))
                    : Promise.reject(new Error('the sheets are not this test'));
            },
            loadImage: () => Promise.reject(new Error('the sheets are not this test')),
        });
        await expect(sheets.load('0000', ['Idle'], { shiny: true })).rejects.toThrow();
        expect(requested.filter(url => url.endsWith('Anim.json'))).toEqual(['sprites/0000/0001/Idle-Anim.json']);
    });
});

describe('the portrait', () => {
    it.each([undefined, { shiny: true }, { variantId: '0004' }, { shiny: true, variantId: '0004' }])(
        'is the doll\'s own face for coat %o', coat => {
            expect(pickPortraitFace(PORTRAITS, coat, 'Happy')).toMatchObject({ variantId: '0001', trait: 'Happy' });
            expect(pickCoatVariant(PORTRAITS, coat)?.variantId).toBe('0001');
        });

    it('an emote bubble over a doll shows it', async () => {
        const built = vi.fn(() => '');
        await loadEmotePortrait({} as never, { getManifest: async () => PORTRAITS, buildImageUrl: built }, '0000', 'Happy');
        expect(built).toHaveBeenCalledWith('0000', PORTRAITS.variants['0001'], 'Happy');
    });

    it('the loader answers the doll, and the circle\'s set only when it is named', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => PORTRAITS })));
        TestBed.configureTestingModule({
            providers: [{ provide: AssetService, useValue: { getAssetUrl: (rel: string) => rel } }],
        });
        const loader = TestBed.inject(PortraitLoaderService);

        expect((await loader.getTraitsForVariant('0000')).variantId).toBe('0001');
        expect((await loader.getTraitsForVariant('0000', '0000')).variantId).toBe('0000');
        expect(loader.peekTraitsForVariant('0000')?.variantId).toBe('0001');
    });
});

describe('a hat on the doll', () => {
    it('sits on the doll\'s own measured seats, not the circle\'s', () => {
        const doll = bodyFitFrom(COSMETIC_FIT, 'Idle_Anim_0000_0001');
        expect(cosmeticFitKeys('Idle_Anim_0000_0001').find(key => COSMETIC_FIT[key])).toBe('0000');
        expect(doll?.hat).toHaveLength(8);
        expect(doll?.hat?.every(seat => seat !== null)).toBe(true);
        expect(doll).not.toEqual(bodyFitFrom(COSMETIC_FIT, 'Idle_Anim_0000_0000'));
    });
});
