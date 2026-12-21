import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    EXCLUSIVE_ITEM_ADDITION_LOOKS,
    EXCLUSIVE_ITEM_ART,
    EXCLUSIVE_ITEM_ART_PENDING,
    EXCLUSIVE_ITEM_LOOKS,
    exclusiveItemTexture,
    textureOf,
} from './exclusive-item-art.config';
import { EOS_EXCLUSIVE_ITEM_SPRITES } from './exclusive-items/eos-exclusive-item-sprites.generated';
import { EXCLUSIVE_ITEM_ADDITIONS, EXCLUSIVE_ITEMS_TABLE } from './exclusive-items/exclusive-item-additions';

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis: a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

/** PMDO's item key shape: `item/<Shape>_<Tint>.None.png`, words and `_2` only. */
const KEY_SHAPE = /^item\/[A-Z][A-Za-z]*(?:_2)?_[A-Z][A-Za-z]*\.None\.png$/;

const PENDING_REASON = 'owner procuring, #7097';

const looks = Object.entries(EXCLUSIVE_ITEM_LOOKS);

describe('exclusive item art (doc 88 §8 EX-7)', () => {
    it('has one row for every exclusive item table row, once each and in its order', () => {
        expect(EXCLUSIVE_ITEM_ART.map(art => art.name)).toEqual(EXCLUSIVE_ITEMS_TABLE.map(item => item.name));
        expect(EXCLUSIVE_ITEM_ART).toHaveLength(910);
        expect(new Set(EXCLUSIVE_ITEM_ART.map(art => art.name)).size).toBe(910);
    });

    it("draws every EoS row with EoS's own sprite and palette", () => {
        const eosRows = EXCLUSIVE_ITEM_ART.filter(art => !art.addition);
        expect(eosRows).toHaveLength(906);
        expect(Object.keys(EOS_EXCLUSIVE_ITEM_SPRITES).sort()).toEqual(eosRows.map(art => art.name).sort());
        for (const art of eosRows) expect(art.look, art.name).toBe(EOS_EXCLUSIVE_ITEM_SPRITES[art.name]!.join('/'));
    });

    it('writes every key in full and well-formed, one key per look', () => {
        for (const [id, look] of looks) {
            expect(look.key, id).toMatch(KEY_SHAPE);
            expect(look.key, id).toContain(`_${look.tint}.None.png`);
        }
        expect(new Set(looks.map(([, look]) => look.key)).size).toBe(looks.length);
    });

    it('uses every look it lists', () => {
        expect(new Set(EXCLUSIVE_ITEM_ART.map(art => art.look))).toEqual(new Set(Object.keys(EXCLUSIVE_ITEM_LOOKS)));
    });

    it('marks the four Fairy rows as additions and no other row', () => {
        const fairy = EXCLUSIVE_ITEM_ADDITIONS.map(item => item.name);
        expect(fairy).toEqual(['Pixie Silk', 'Fairy Dust', 'Fairy Gem', 'Pixie Globe']);
        expect(Object.keys(EXCLUSIVE_ITEM_ADDITION_LOOKS).sort()).toEqual([...fairy].sort());
        for (const art of EXCLUSIVE_ITEM_ART) {
            const isFairy = fairy.includes(art.name);
            expect(art.addition, art.name).toBe(isFairy);
            if (isFairy) expect([art.shapeFrom, art.tintFrom], art.name).toEqual(['addition', 'addition']);
            else {
                expect(art.shapeFrom, art.name).not.toBe('addition');
                expect(art.tintFrom, art.name).not.toBe('addition');
            }
        }
    });

    it("follows EoS's pattern for the Fairy family: the shared Dust, Gem and Globe, a Silk of its own", () => {
        const lookOf = (name: string) => EXCLUSIVE_ITEM_ART.find(art => art.name === name)!.look;
        expect(lookOf('Fairy Dust')).toBe(lookOf('Grass Dust'));
        expect(lookOf('Fairy Gem')).toBe(lookOf('Grass Gem'));
        expect(lookOf('Pixie Globe')).toBe(lookOf('Soothe Globe'));
        // EoS's 17 Silks and the Pixie Silk: a tint each.
        const silks = EXCLUSIVE_ITEMS_TABLE.filter(item => item.group === 'type' && item.name.endsWith(' Silk'));
        expect(silks).toHaveLength(18);
        expect(new Set(silks.map(item => exclusiveItemTexture(item.name))).size).toBe(18);
    });

    it('names the source of every shape and tint', () => {
        const sources = ['eos', 'pmdo', 'name', 'addition'];
        for (const art of EXCLUSIVE_ITEM_ART) {
            expect(sources, art.name).toContain(art.shapeFrom);
            expect(sources, art.name).toContain(art.tintFrom);
        }
        // `name` is the Silks' rule: the PMDO Silk in the color the EoS Silk is named for.
        for (const [id, look] of looks.filter(([, look]) => look.tintFrom === 'name')) {
            expect(look.shape, id).toBe('Silk');
            expect(look.key, id).toBe(`item/Silk_${look.tint}.None.png`);
        }
    });

    it('gives the ItemDef texture: the key without its folder and extension', () => {
        expect(exclusiveItemTexture('Red Silk')).toBe('Silk_Red.None');
        expect(exclusiveItemTexture('Pixie Silk')).toBe('Silk_Magenta.None');
        expect(exclusiveItemTexture('Bulba-Claw')).toBe('Fang_White.None');
        for (const art of EXCLUSIVE_ITEM_ART) expect(exclusiveItemTexture(art.name)).toBe(textureOf(art.key));
        expect(() => exclusiveItemTexture('Oran Berry')).toThrow(/not an exclusive item/);
    });

    it('puts on PENDING_UPLOAD exactly the keys the CDN does not carry', () => {
        const cdnKeys = new Set(
            (JSON.parse(readFileSync(join(ROOT, 'scripts/assets/cdn-keys.json'), 'utf8')) as { keys: string[] }).keys,
        );
        const pendingSource = readFileSync(join(ROOT, 'scripts/assets/asset-refs.ts'), 'utf8');
        const pending = [...pendingSource.matchAll(/^\s+'([^']+)': '([^']+)',$/gm)]
            .filter(match => match[2] === PENDING_REASON)
            .map(match => match[1]!);
        const keys = looks.map(([, look]) => look.key);
        const missing = keys.filter(key => !cdnKeys.has(key));
        expect(new Set(pending)).toEqual(new Set(missing));
        expect(pending).toHaveLength(missing.length);
        // The game's own copy, read by the Dev tools asset map's Exclusive tab.
        expect(EXCLUSIVE_ITEM_ART_PENDING).toEqual(new Set(missing));
    });
});
