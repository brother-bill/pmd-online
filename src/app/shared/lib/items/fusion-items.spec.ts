import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { ITEM_REGISTRY, describeItem, isFormeItem, isHeldBackItem } from '../../config/item-registry';
import { isNeverCraftable } from '../craft-resolver/craft-catalog';
import { FUSIONS, fusionsByItem } from '../pokemon-data/fusions';
import { HELD_FORMES } from '../pokemon-data/held-formes';
import { depositBoxPrizesFor } from './deposit-box';
import { isTradeable } from './item-trade';

/** The three fusion tools (doc 113 §3): the registry against `FUSIONS`, and nobody can get one yet. */

const TOOLS = Object.values(ITEM_REGISTRY).filter(item => item.formeFusion);

describe('the fusion tools', () => {
    it('are three, and make the four fusions between them', () => {
        expect(TOOLS.map(({ id, name }) => [id, name, fusionsByItem(id).map(row => row.displayName)])).toEqual([
            ['dna_splicers', 'DNA Splicers', ['Black Kyurem', 'White Kyurem']],
            ['n_solarizer', 'N-Solarizer', ['Dusk Mane Necrozma']],
            ['n_lunarizer', 'N-Lunarizer', ['Dawn Wings Necrozma']],
        ]);
        expect(FUSIONS.every(row => ITEM_REGISTRY[row.itemId]?.formeFusion?.includes(row.partner))).toBe(true);
    });

    it.each(TOOLS.map(item => [item.id, item] as const))('%s is a tool nobody holds, sells, buys, trades, finds or crafts', (id, item) => {
        const rows = fusionsByItem(id);
        expect(item).toMatchObject({
            category: 'tool', formeFor: rows[0].base, effect: { kind: 'none' }, stackable: false,
            shopWeight: 0, stallWeight: 0, buyPrice: 0, sellPrice: 0, vaultEligible: false,
        });
        expect(item.formeFusion).toEqual(rows.map(row => row.partner));
        expect(HELD_FORMES.some(row => row.itemId === id)).toBe(false);
        // What keeps it from thieves, a collapse and every counter.
        expect(isFormeItem(id)).toBe(true);
        expect(isTradeable(id)).toBe(false);
        expect(isNeverCraftable(id)).toBe(true);
        expect(item.floorLoot).toBeUndefined();
        for (const box of DEPOSIT_BOXES) expect(depositBoxPrizesFor(box.id), box.id).not.toContain(id);
    });

    it('are handed out by nothing while the switch is off', () => {
        expect(BALANCE.fusions.dropsEnabled).toBe(false);
        for (const item of TOOLS) expect(isHeldBackItem(item), item.id).toBe(true);
    });

    it('say what they do, and that they are kept', () => {
        expect(describeItem('dna_splicers')).toBe(
            'Used in town, from the bag or storage: fuses Kyurem with a Zekrom or Reshiram from the box, or separates them again. It is never used up. Foes cannot take it, and a fallen team keeps it.');
        expect(describeItem('n_solarizer')).toContain('fuses Necrozma with a Solgaleo from the box');
    });

    it('wait for their own icons, and ask for no other picture', () => {
        const pending = readFileSync(join(process.cwd(), 'scripts/assets/asset-refs.ts'), 'utf8');
        for (const { icon, texture } of TOOLS) {
            expect(texture).toBe('');
            expect(pending).toContain(`'${icon}': 'not drawn yet (doc 113 §10)'`);
        }
    });
});
