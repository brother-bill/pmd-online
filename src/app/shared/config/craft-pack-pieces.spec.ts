import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../public/i18n/en.json';
import { waresRoom } from '../../features/home/view-3d/rooms/pack-room-wares';
import { craftCategory, materialSources } from '../lib/craft-resolver/craft-catalog';
import { craftOutputName } from '../lib/craft-resolver/craft-output-name';
import { PACK_PIECE_RECIPES as PIECES, PACK_SHOWPIECE_RECIPES, isCraftOffered, isCraftOnly } from './craft-recipes.config';
import { convertFurniture, usePacks } from './pack-assets';
import { PACK_PRIZES } from './pack-prizes.config';

describe('the furniture of the art packs that is made', () => {
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('is there once the old furniture is converted, and not before', () => {
        expect(PIECES.filter(isCraftOffered)).toEqual([]);
        usePacks();
        convertFurniture();
        expect(PIECES).toHaveLength(68);
        expect(PIECES.filter(isCraftOffered)).toEqual(PIECES);
    });

    it('has 32 showpieces nobody sells, every one taught by a scroll', () => {
        expect(PACK_SHOWPIECE_RECIPES).toHaveLength(32);
        expect(PIECES.some(({ output }) => isCraftOnly(output.id))).toBe(false);
        usePacks();
        convertFurniture();
        expect(PIECES.filter(({ output }) => isCraftOnly(output.id))).toEqual(PACK_SHOWPIECE_RECIPES);
        expect(new Set(PACK_SHOWPIECE_RECIPES.map(({ learn }) => learn))).toEqual(new Set(['scroll']));
    });

    it('is of a room the shop sells, each piece once, and never a prize', () => {
        const prizes = new Set(Object.values(PACK_PRIZES).map(({ ware }) => ware));
        for (const { id, output } of PIECES) {
            const [file, picture] = output.id.split('/');
            expect(picture, id).toMatch(new RegExp(`^R${file}_`));
            expect(waresRoom(Number(file)), id).toBeTruthy();
            expect(prizes.has(output.id), id).toBe(false);
        }
        expect(new Set(PIECES.map(({ output }) => output.id)).size).toBe(PIECES.length);
    });

    it('is furniture by its own name, the same in the wiki as in the game', () => {
        const names: Readonly<Record<string, string>> = en.story.crafting.piece;
        expect(Object.keys(names).sort()).toEqual(PIECES.map(({ id }) => id).sort());
        for (const recipe of PIECES) {
            expect(craftCategory(recipe)).toBe('decor');
            expect(names[recipe.id], recipe.id).toBe(recipe.output.name);
            expect(craftOutputName(recipe.id, key => key)).toBe(`story.crafting.piece.${recipe.id}`);
        }
    });

    it('is made of what a player can get, and a scroll of it is found somewhere', () => {
        for (const { id, inputs, tools, learn, themeTags } of PIECES) {
            for (const { itemId } of inputs) expect(materialSources(itemId), `${id}: ${itemId}`).not.toEqual([]);
            for (const tool of tools ?? []) expect(materialSources(tool), `${id}: ${tool}`).not.toEqual([]);
            if (learn === 'scroll') expect(themeTags, id).not.toEqual([]);
        }
    });
});
