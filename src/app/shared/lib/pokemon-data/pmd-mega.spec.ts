import {
    megaFormes,
    megaStoneId,
    resolveMega,
    megaEligibility,
    megaFormeByStone,
} from './pmd-mega';
import { ITEM_REGISTRY, describeItem } from '../../config/item-registry';
import { createEntityStats } from '../../../features/dungeon/lib/turn-system/entity-stats-factory';

describe('pmd-mega', () => {
    it('enumerates the mega formes with stones and pretty names', () => {
        expect(megaFormes().length).toBeGreaterThanOrEqual(40);
        const charX = megaFormes().find(m => m.megaSpecies === 'Charizard-Mega-X');
        expect(charX).toBeDefined();
        expect(charX!.baseSpecies).toBe('Charizard');
        expect(charX!.stoneName).toBe('Charizardite X');
        expect(charX!.stoneId).toBe('charizardite_x');
        expect(charX!.displayName).toBe('Mega Charizard X');
        expect(charX!.types).toEqual(['Fire', 'Dragon']); // X changes type
        // Plain "Mega" formes drop the suffix
        expect(
            megaFormes().find(m => m.megaSpecies === 'Blastoise-Mega')!.displayName,
        ).toBe('Mega Blastoise');
    });

    it('slugs stone names deterministically', () => {
        expect(megaStoneId('Charizardite X')).toBe('charizardite_x');
        expect(megaStoneId('Venusaurite')).toBe('venusaurite');
    });

    it('resolves a held stone to a mega ONLY for the matching base species', () => {
        // Charizard holding Charizardite X → Mega X
        const m = resolveMega('Charizard', 'charizardite_x');
        expect(m?.megaSpecies).toBe('Charizard-Mega-X');
        // Charizard holding a Blastoise stone → nothing
        expect(resolveMega('Charizard', 'blastoisinite')).toBeUndefined();
        // No held item → nothing
        expect(resolveMega('Charizard', null)).toBeUndefined();
        // A non-stone held item → nothing
        expect(resolveMega('Charizard', 'oran_berry')).toBeUndefined();
    });

    it('Rayquaza is a special case: mega via Dragon Ascent, no stone', () => {
        const ray = megaFormes().find(m => m.megaSpecies === 'Rayquaza-Mega');
        expect(ray).toBeDefined();
        expect(ray!.stoneId).toBe(''); // no stone
        expect(ray!.viaMove).toBe('Dragon Ascent');
        // No stone item id maps to it
        expect(resolveMega('Rayquaza', 'rayquazite')).toBeUndefined();
        // Eligible only when it KNOWS Dragon Ascent
        expect(megaEligibility('Rayquaza', null, ['Dragon Ascent', 'Outrage'])?.megaSpecies).toBe(
            'Rayquaza-Mega',
        );
        expect(megaEligibility('Rayquaza', null, ['Outrage'])).toBeUndefined();
    });

    it('megaEligibility covers both the stone and move paths', () => {
        // Stone path (a held stone), moves irrelevant
        expect(megaEligibility('Charizard', 'charizardite_x', [])?.forme).toBe('Mega-X');
        // No stone, no qualifying move → not eligible
        expect(megaEligibility('Charizard', null, ['Ember'])).toBeUndefined();
        // Wrong species for the stone
        expect(megaEligibility('Blastoise', 'charizardite_x', [])).toBeUndefined();
    });

    it('the mega species yields boosted stats vs the base (the actual payoff)', () => {
        const base = createEntityStats('Charizard', 50);
        const mega = createEntityStats('Charizard-Mega-X', 50);
        const bst = (s: ReturnType<typeof createEntityStats>) =>
            s.atk + s.def + s.spAtk + s.spDef + s.speed + s.maxHp;
        expect(bst(mega)).toBeGreaterThan(bst(base));
        // Mega X gains the Dragon type + Tough Claws
        expect(mega.types).toEqual(['Fire', 'Dragon']);
        expect(mega.ability).toBe('Tough Claws');
    });

    it('names whose stone it is, whoever holds it (the wrong-stone hint)', () => {
        expect(megaFormeByStone('sceptilite')?.baseSpecies).toBe('Sceptile');
        expect(megaFormeByStone('charizardite_y')?.forme).toBe('Mega-Y');
        expect(megaFormeByStone('power_band')).toBeUndefined();
        expect(megaFormeByStone(null)).toBeUndefined();
    });

    it('every registry stone names the species the runtime rule Mega Evolves with it', () => {
        const stones = Object.values(ITEM_REGISTRY).filter(item => item.megaStone);
        expect(stones.length).toBeGreaterThanOrEqual(40);
        for (const stone of stones) {
            const forme = megaFormeByStone(stone.id);
            expect(forme, stone.id).toBeDefined();
            expect(stone.megaFor, stone.id).toBe(forme!.baseSpecies);
            expect(resolveMega(stone.megaFor!, stone.id), stone.id).toBe(forme);
        }
    });

    it('a stone’s description says how it is used: its species, the leader, the dungeon menu', () => {
        const text = describeItem('sceptilite');
        expect(text).toContain('Sceptile’s Mega Stone');
        expect(text).toContain('leader');
        expect(text).toContain('choose Mega Evolve');
        expect(text).not.toMatch(/enters dungeons/);
    });
});
