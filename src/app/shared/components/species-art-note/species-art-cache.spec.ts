import type { PortraitManifest, PortraitVariant } from '../../../features/dungeon/lib/dungeon-player/portrait-loader.service';
import type { SpeciesPortraitSource } from '../../../features/dungeon/lib/dungeon-player/species-portrait';
import { SpeciesArtCache } from './species-art-cache';

/**
 * One lookup per species, coat and ARRIVED FORM: an Unown that came from
 * Minecraft as Unown-B is not drawn with the plain Unown's portrait beside
 * it, and two Unown B share one lookup.
 */
describe('SpeciesArtCache', () => {
    const variant = (path: string): PortraitVariant => ({ id: path, path, traits: ['Normal'] });
    const unown: PortraitManifest = {
        id: '0201',
        default_variant: '0000',
        variants: { '0000': variant('0000'), '0001': variant('0001'), '0026': variant('0026') },
    };

    function source() {
        const asked: string[] = [];
        const portraits: SpeciesPortraitSource = {
            getManifest: async (dexId: string) => {
                asked.push(dexId);
                return dexId === '0201' ? unown : null;
            },
            preloadTraits: async () => undefined,
            buildImageUrl: (dexId: string, found: PortraitVariant, trait: string) =>
                `portraits/${dexId}/${found.path}/${trait}.png`,
        } as unknown as SpeciesPortraitSource;
        return { portraits, asked };
    }

    it('keys each arrived form apart from the plain species', async () => {
        const { portraits } = source();
        const cache = new SpeciesArtCache(portraits);
        await cache.load([
            { species: 'Unown' },
            { species: 'Unown', arrivedAs: { name: 'Unown-B' } },
            { species: 'Unown', arrivedAs: { name: 'Unown-!' } },
        ]);
        expect(cache.url('Unown')).toBe('portraits/0201/0000/Normal.png');
        expect(cache.url('Unown', false, { name: 'Unown-B' })).toBe('portraits/0201/0001/Normal.png');
        expect(cache.url('Unown', false, { name: 'Unown-!' })).toBe('portraits/0201/0026/Normal.png');
    });

    it('shares one lookup between forms that draw the same, and with the species when no form applies', async () => {
        const { portraits, asked } = source();
        const cache = new SpeciesArtCache(portraits);
        await cache.load([
            { species: 'Unown', arrivedAs: { name: 'Unown-B' } },
            { species: 'Unown', arrivedAs: { name: 'Unown-B' } },
            { species: 'Unown', arrivedAs: null },
            // Another species' name draws the species: the plain Unown's lookup.
            { species: 'Unown', arrivedAs: { name: 'Pikachu-Alola-Bias' } },
        ]);
        expect(asked).toHaveLength(2);
        expect(cache.has('Unown', false, { name: 'Pikachu-Alola-Bias' })).toBe(true);
        expect(cache.url('Unown', false, { name: 'Pikachu-Alola-Bias' })).toBe('portraits/0201/0000/Normal.png');
    });
});
