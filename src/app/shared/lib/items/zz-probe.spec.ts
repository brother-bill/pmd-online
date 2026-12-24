import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { BALANCE } from '../../config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../config/dungeon-registry';
import { floorLootKey, floorLootPool, TREASURE_SUBPOOL } from './floor-loot-pool';
import { mergeLooseStacks, spendStacks, slotsUsed } from './item-stacking';
import { pitSegmentDef, pitDungeonLevel, isPitBossFloor } from '../../config/pit-config';
import { floorGenerationProfile } from '../../../features/dungeon/lib/dungeon-generator/floor-generation-profile';
import { floorItemCount, buriedItemCount } from '../../../features/wiki/lib/floor-generation';
it('probe', () => {
    const out: string[] = [];
    const stack = Object.values(ITEM_REGISTRY).filter(i => i.stackable);
    const draw = (1 - BALANCE.moneyPileChance) * (1 - BALANCE.floorLoot.treasureShare);
    const tiles = (dl: number) => { const r = floorItemCount(floorGenerationProfile(dl) as never); return (r.min + r.max) / 2; };
    const odds = (key: never) => { const p = floorLootPool(key); const m: Record<string, number> = {}; for (const id of p) m[id] = (m[id] ?? 0) + draw / p.length; return m; };
    const runs: Record<string, number[]> = {};
    const treasure = (id: string) => (1 - BALANCE.moneyPileChance) * BALANCE.floorLoot.treasureShare * TREASURE_SUBPOOL.filter(x => x === id).length / TREASURE_SUBPOOL.length;
    // per dungeon whole run
    for (const d of DUNGEON_REGISTRY) {
        const dl = dungeonLevel(d as never);
        const m: Record<string, number> = {};
        for (let f = 1; f <= d.floors; f++) { const o = odds(floorLootKey({ themeTags: d.themeTags, dungeonId: d.id, dungeonLevel: dl, floor: f }) as never); for (const k in o) m[k] = (m[k] ?? 0) + o[k] * tiles(dl); }
        for (const s of stack) (runs[s.id] ??= []).push((m[s.id] ?? 0));
    }
    const pit = (from: number, to: number) => { const m: Record<string, number> = {}; let t = 0; for (let f = from; f <= to; f++) { if (isPitBossFloor(f)) continue; const d = pitSegmentDef(f); const dl = pitDungeonLevel(f); const n = tiles(dl); t += n; const o = odds(floorLootKey({ themeTags: d.themeTags, dungeonId: d.id, dungeonLevel: dl, floor: f }) as never); for (const k in o) m[k] = (m[k] ?? 0) + o[k] * n; } return { m, t }; };
    const p1 = pit(1, 100), p2 = pit(101, 200);
    out.push(`tiles pit 1-100 ${p1.t} 101-200 ${p2.t}; key/tile ${treasure('key')}; mean floors ${DUNGEON_REGISTRY.reduce((a, d) => a + d.floors, 0) / DUNGEON_REGISTRY.length} max ${Math.max(...DUNGEON_REGISTRY.map(d => d.floors))}`);
    for (const dl of [1, 14, 15, 30, 31, 70, 100]) out.push(`dl ${dl} tiles ${tiles(dl)} ${JSON.stringify(floorItemCount(floorGenerationProfile(dl) as never))} buried ${JSON.stringify(buriedItemCount(floorGenerationProfile(dl) as never))}`);
    for (const s of stack) { const r = runs[s.id]; out.push([s.id, s.name, s.category, s.buyPrice, s.shopWeight, s.floorLoot ? 'F' : '-', (r.reduce((a, b) => a + b, 0) / r.length).toFixed(2), Math.max(...r).toFixed(2), (p1.m[s.id] ?? 0).toFixed(1), (p2.m[s.id] ?? 0).toFixed(1)].join('|')); }
    out.push('MERGE');
    const cap = BALANCE as unknown as { itemStackCap: number }; const was = cap.itemStackCap;
    cap.itemStackCap = 5;
    const bag = [{ itemKey: 'reviver_seed', count: 99 }];
    out.push(`slots of one 99 row at cap 5: ${slotsUsed(bag)}`, `after spending one: ${JSON.stringify(spendStacks(bag, 'reviver_seed', 1))}`, `merge only: ${JSON.stringify(mergeLooseStacks(bag, 'reviver_seed'))}`);
    cap.itemStackCap = was;
    writeFileSync('/tmp/probe.txt', out.join('\n'));
});
