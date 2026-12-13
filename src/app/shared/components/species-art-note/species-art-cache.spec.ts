import type { PortraitManifest, PortraitVariant } from '../../lib/portraits/portrait-loader.service';
import { portraitOf, speciesPortrait } from '../../lib/portraits/species-portrait';
import type { SpeciesPortraitSource } from '../../lib/portraits/species-portrait';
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
            speciesPortrait('Unown'),
            portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }),
            portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-!' } }),
        ]);
        expect(cache.url(speciesPortrait('Unown'))).toBe('portraits/0201/0000/Normal.png');
        expect(cache.url(portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }))).toBe('portraits/0201/0001/Normal.png');
        expect(cache.url(portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-!' } }))).toBe('portraits/0201/0026/Normal.png');
    });

    it('shares one lookup between forms that draw the same, and with the species when no form applies', async () => {
        const { portraits, asked } = source();
        const cache = new SpeciesArtCache(portraits);
        await cache.load([
            portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }),
            portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }),
            portraitOf({ species: 'Unown', arrivedAs: null }),
            // Another species' name draws the species: the plain Unown's lookup.
            portraitOf({ species: 'Unown', arrivedAs: { name: 'Pikachu-Alola-Bias' } }),
        ]);
        expect(asked).toHaveLength(2);
        expect(cache.has(portraitOf({ species: 'Unown', arrivedAs: { name: 'Pikachu-Alola-Bias' } }))).toBe(true);
        expect(cache.url(portraitOf({ species: 'Unown', arrivedAs: { name: 'Pikachu-Alola-Bias' } }))).toBe('portraits/0201/0000/Normal.png');
    });
});
