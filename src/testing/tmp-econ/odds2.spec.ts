import { writeFileSync } from 'node:fs';
import { dailyShopStock } from '../../app/shared/config/shops/shop.config';
import { dungeonShopStock } from '../../app/shared/config/shops/kecleon-shop.config';
import { bazaarWares } from '../../app/features/dungeon/config/secret-bazaar.config';

it('odds2', () => {
    const N = 60000; const lines: string[] = [];
    for (const tier of [0, 3, 6, 9]) {
        let hit = 0;
        for (let d = 0; d < N; d++) {
            const day = new Date(Date.UTC(2000, 0, 1) + d * 86400000).toISOString().slice(0, 10);
            if (dailyShopStock(day, tier, 'items', 0).some(e => e.itemKey === 'farsight_specs')) hit++;
        }
        lines.push(`town tier ${tier}: ${(100 * hit / N).toFixed(3)}%`);
    }
    let st = 0; let bz = 0; const M = 200000;
    for (let s = 0; s < M; s++) {
        const seed = (s * 2654435761 + 12345) >>> 0;
        if (dungeonShopStock(seed, 15).some(e => e.itemKey === 'farsight_specs')) st++;
        if (bazaarWares(seed, 15).some(e => e.itemKey === 'farsight_specs')) bz++;
    }
    lines.push(`stall ${(100 * st / M).toFixed(3)}%, bazaar ${(100 * bz / M).toFixed(3)}%`);
    writeFileSync('/tmp/odds2.txt', lines.join('\n'));
}, 600_000);
