import { writeFileSync } from 'node:fs';
import { fingerprintFloor } from '../floor-fingerprint';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../app/shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../app/shared/config/item-registry';
import { clearMoney } from '../../app/features/dungeon/scenes/expedition-settlement';

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length * p)]; };

it('economy', () => {
    const SEEDS = 12;
    const acts: [string, number, number][] = [['Act 1', 1, 10], ['Act 2', 11, 25]];
    const lines: string[] = [];
    for (const [name, a, b] of acts) {
        const cash: number[] = []; const withLoot: number[] = []; const piles: number[] = []; const clears: number[] = [];
        for (const def of DUNGEON_REGISTRY.filter(d => d.index >= a && d.index <= b)) {
            const dl = dungeonLevel(def.index);
            const perDungeon: number[] = [];
            for (let s = 0; s < SEEDS; s++) {
                const runSeed = (def.index * 7919 + s * 104729) >>> 0;
                let money = 0; let loot = 0;
                for (let f = 1; f <= def.floors; f++) {
                    const fp = fingerprintFloor(def.id, f, runSeed);
                    if (!fp.items) continue;
                    for (const row of fp.items.split('|')) {
                        const [, key, count] = row.split(':');
                        if (key === 'poke_money') money += Number(count);
                        else loot += (ITEM_REGISTRY[key]?.sellPrice ?? 0) * Number(count);
                    }
                }
                const clear = clearMoney(dl);
                cash.push(money + clear); withLoot.push(money + clear + loot); piles.push(money); clears.push(clear);
                perDungeon.push(money + clear);
            }
            lines.push(`  D${def.index} ${def.id} DL${dl} floors${def.floors}: median cash ${median(perDungeon)}`);
        }
        lines.push(`${name}: median cash/run ${median(cash)} (p25 ${pct(cash, 0.25)}, p75 ${pct(cash, 0.75)}); piles ${median(piles)}; clear ${median(clears)}; cash+loot@sell ${median(withLoot)}`);
    }
    writeFileSync('/tmp/econ-out.txt', lines.join('\n'));
}, 600_000);
