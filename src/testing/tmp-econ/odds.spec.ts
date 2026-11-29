import { writeFileSync } from 'node:fs';
import { dailyShopStock } from '../../app/shared/config/shops/shop.config';
import { dungeonShopStock } from '../../app/shared/config/shops/kecleon-shop.config';
import { bazaarWares } from '../../app/features/dungeon/config/secret-bazaar.config';
import { ITEM_REGISTRY } from '../../app/shared/config/item-registry';

it('odds', () => {
    const N = 20000;
    const held = Object.values(ITEM_REGISTRY).filter(i => i.category === 'held' && !i.megaStone && i.shopWeight > 0).map(i => i.id);
    const town = new Map<string, { in: number; dup: number; qty: number }>();
    for (const id of held) town.set(id, { in: 0, dup: 0, qty: 0 });
    for (let d = 0; d < N; d++) {
        const day = new Date(Date.UTC(2020, 0, 1) + d * 86400000).toISOString().slice(0, 10);
        for (const e of dailyShopStock(day, 0, 'items', 0)) {
            const t = town.get(e.itemKey); if (!t) continue;
            t.in++; t.qty += e.qty; if (e.qty > 1) t.dup++;
        }
    }
    const stall = new Map<string, number>(); const bazaar = new Map<string, number>();
    for (let s = 0; s < N; s++) {
        const seed = (s * 2654435761) >>> 0;
        for (const e of dungeonShopStock(seed, 15)) stall.set(e.itemKey, (stall.get(e.itemKey) ?? 0) + 1);
        for (const e of bazaarWares(seed, 15)) bazaar.set(e.itemKey, (bazaar.get(e.itemKey) ?? 0) + 1);
    }
    const lines = held.map(id => {
        const t = town.get(id)!; const def = ITEM_REGISTRY[id];
        return `${id} buy ${def.buyPrice} sell ${def.sellPrice} w ${def.shopWeight}: town ${(100 * t.in / N).toFixed(2)}%/restock, >1 copy ${(100 * t.dup / N).toFixed(2)}%, mean qty ${(t.qty / Math.max(1, t.in)).toFixed(2)}; stall ${(100 * (stall.get(id) ?? 0) / N).toFixed(3)}%/stall; bazaar ${(100 * (bazaar.get(id) ?? 0) / N).toFixed(3)}%`;
    });
    writeFileSync(process.env.ODDS_OUT ?? '/tmp/odds-before.txt', lines.join('\n'));
}, 600_000);
