import { describe, expect, it } from 'vitest';
import en from '../../../../../public/i18n/en.json';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { interactVerbOf } from './home-interact';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * A piece's own `read` lines (crafting v2 follow-ups): the Expedition Map
 * and the Pelipper post box say two or three short lines instead of opening
 * the Team Log, and every line is an English story key.
 */

function english(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
}

describe('furniture read lines', () => {
    it('gives the Expedition Map and the post box two or three lines each', () => {
        for (const id of ['expedition_map_wall', 'pelipper_post_box']) {
            const lines = getFurnitureDef(id)!.readLines ?? [];
            expect(lines.length, id).toBeGreaterThanOrEqual(2);
            expect(lines.length, id).toBeLessThanOrEqual(3);
        }
    });

    it('declares lines only on a piece that reads, and keys each one in English', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (!def.readLines) continue;
            expect(interactVerbOf(def), def.id).toBe('read');
            for (const key of def.readLines) {
                expect(key, def.id).toMatch(/^story\.home\.interact\.read-lines\.[a-z-]+\.\d$/);
                const line = english(key);
                expect(typeof line, key).toBe('string');
                expect((line as string).length, key).toBeLessThanOrEqual(120);
            }
        }
    });

    it('leaves the bookshelf on the Team Log', () => {
        expect(getFurnitureDef('bookshelf')!.readLines).toBeUndefined();
    });
});
