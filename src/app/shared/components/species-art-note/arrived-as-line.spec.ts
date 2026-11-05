import { arrivedAsLine } from './arrived-as-line';

/**
 * The "Shown as …, arrived as …" line (`speciesArt.arrivedAs`): the words a
 * Minecraft arrival's row and info line carry, so what it came as is never
 * told by its portrait alone.
 */
describe('arrivedAsLine', () => {
    const translate = (key: string, params: Record<string, string>) =>
        `${key}(${params['shown']} → ${params['arrived']})`;

    it('names what it is shown as and what it arrived as', () => {
        expect(arrivedAsLine(translate, 'Unown', { name: 'Unown-B' })).toBe('speciesArt.arrivedAs(Unown → Unown-B)');
        expect(arrivedAsLine(translate, 'Venusaur', { name: 'Venusaur-Mega' })).toBe(
            'speciesArt.arrivedAs(Venusaur → Venusaur-Mega)',
        );
    });

    it('is empty for a Pokémon shown as itself', () => {
        expect(arrivedAsLine(translate, 'Unown', null)).toBe('');
        expect(arrivedAsLine(translate, 'Unown', undefined)).toBe('');
        expect(arrivedAsLine(translate, 'Unown', { name: 'Unown' })).toBe('');
    });
});
