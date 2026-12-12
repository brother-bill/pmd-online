import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { ITEM_REGISTRY } from '../item-registry';
import { EOS_EXCLUSIVE_ITEMS } from './eos-exclusive-items.generated';
import { EXCLUSIVE_EFFECT_ENGINE } from './exclusive-effects';
import {
    EXCLUSIVE_EFFECT_KINDS_WIRED,
    EXCLUSIVE_ITEMS_NOT_BUILT,
    EXCLUSIVE_ITEMS_VERIFIED,
} from './exclusive-items.tracking';
import { exclusiveItemStatuses } from './exclusive-items-status';

/**
 * Fidelity to Explorers of Sky's exclusive items (owner 2026-12-12, doc 88
 * §8). The source table is EoS's; the game may implement an item only
 * exactly as the table says, and every item it has not implemented is
 * counted in `EXCLUSIVE_ITEMS_NOT_BUILT`, which only goes down.
 */
describe('Explorers of Sky exclusive items: fidelity', () => {
    const byName = new Map(EOS_EXCLUSIVE_ITEMS.map(row => [row.name, row]));
    const implemented = Object.values(ITEM_REGISTRY).filter(def => def.exclusive);

    it('classifies every source item: no effect sentence was left unread', () => {
        const unread = EOS_EXCLUSIVE_ITEMS.filter(row => row.effect.kind === 'unclassified').map(row => row.name);
        expect(unread).toEqual([]);
    });

    it('maps every effect kind the source uses onto the engine (doc 88 §4)', () => {
        const kinds = new Set(EOS_EXCLUSIVE_ITEMS.map(row => row.effect.kind));
        const unmapped = [...kinds].filter(kind => kind !== 'unclassified' && !(kind in EXCLUSIVE_EFFECT_ENGINE));
        expect(unmapped).toEqual([]);
    });

    it('implements an item only as the source says: its stars, who it helps and its effect', () => {
        const wrong: string[] = [];
        for (const def of implemented) {
            const facts = def.exclusive!;
            const source = byName.get(facts.eosName);
            if (!source) {
                wrong.push(`${def.id}: no source item named ${facts.eosName}`);
                continue;
            }
            const mine = JSON.stringify({ stars: facts.stars, appliesTo: facts.appliesTo, effect: facts.effect });
            const theirs = JSON.stringify({ stars: source.stars, appliesTo: source.appliesTo, effect: source.effect });
            if (mine !== theirs) wrong.push(`${def.id}: ${mine} differs from EoS's ${theirs}`);
        }
        expect(wrong).toEqual([]);
    });

    it('implements each source item at most once', () => {
        const names = implemented.map(def => def.exclusive!.eosName);
        expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    });

    it('counts every unbuilt item, and the count only goes down', () => {
        const unbuilt = exclusiveItemStatuses().filter(entry => entry.status === 'not-started').length;
        // More than the count: an implementation went missing or the source
        // grew. Fewer: lower EXCLUSIVE_ITEMS_NOT_BUILT to the new number.
        expect(unbuilt).toBe(EXCLUSIVE_ITEMS_NOT_BUILT);
    });

    it('verifies only built items, each with a spec that exists', () => {
        const statuses = new Map(exclusiveItemStatuses().map(entry => [entry.name, entry.status]));
        const bad = Object.entries(EXCLUSIVE_ITEMS_VERIFIED)
            .filter(([name, spec]) => statuses.get(name) !== 'verified' || !existsSync(join(process.cwd(), spec)))
            .map(([name, spec]) => `${name} (${spec})`);
        expect(bad).toEqual([]);
    });

    it('wires only kinds the engine map knows', () => {
        expect([...EXCLUSIVE_EFFECT_KINDS_WIRED].filter(kind => !(kind in EXCLUSIVE_EFFECT_ENGINE))).toEqual([]);
    });

    it('holds the families Explorers of Sky has (owner, 2026-12-12)', () => {
        const count = (pred: (row: (typeof EOS_EXCLUSIVE_ITEMS)[number]) => boolean): number =>
            EOS_EXCLUSIVE_ITEMS.filter(pred).length;
        // 17 types (EoS has no Fairy), four tiers each.
        expect(count(row => row.group === 'type')).toBe(68);
        for (const type of new Set(EOS_EXCLUSIVE_ITEMS.filter(row => row.group === 'type').map(row => row.family))) {
            const stars = EOS_EXCLUSIVE_ITEMS.filter(row => row.family === type).map(row => row.stars).sort();
            expect(stars, type).toEqual([1, 1, 2, 3]);
        }
        // One 3★ item per legendary, at a fixed floor behind a Key.
        expect(count(row => row.group === 'legend' && row.stars === 3 && row.sources[0]?.kind === 'locked-chamber')).toBe(33);
        // The Swap Shop's inputs all exist.
        const names = new Set(byName.keys());
        const missing = EOS_EXCLUSIVE_ITEMS.flatMap(row =>
            row.sources.flatMap(source => (source.kind === 'swap' ? source.inputs.filter(input => !names.has(input)) : [])),
        );
        expect(missing).toEqual([]);
        // The request's two families (phearow, Discord): the Grass Silk line and Scizor's.
        expect(byName.get('Soothe Globe')?.effect).toEqual({ kind: 'typeGuard', type: 'Fire' });
        expect(byName.get('Red Armlet')?.effect).toEqual({ kind: 'typeAbsorb', type: 'Flying' });
        expect(byName.get('Grass Silk')?.effect).toEqual({ kind: 'statBoost', spAtk: 10, spDef: 7 });
    });
});
