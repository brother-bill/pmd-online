/**
 * `pnpm sim:pit-formes`: how deep a team gets in the Pit with its leader in a
 * held-item forme and without it (doc 109 §6), on the same seeds, partner,
 * bag and floors (`PitRunSim`, `leaderForm`). The Pit takes a team's own held
 * items along, so a Primal's orb goes down with it; the owner asked for this
 * before the drops are switched on (2026-12-29).
 *
 * Each group is one leader: as it is, with the band it could hold instead,
 * and in its forme. A Mega is here to read the Primals against. Every fight is
 * under the sky the leader's own ability brings, plain or Primal. The change
 * is made on the first floor and its one turn is not counted.
 *
 * It is a tool, not a test (`vitest.pit-sim.config.ts`). PIT_SIM_SEEDS sets
 * the runs per row and partner (default 4), PIT_SIM_LAST_FLOOR how deep one
 * may go (default 150), PIT_SIM_LEADERS a comma list of groups ("Groudon"),
 * PIT_SIM_WEIGHS_STATS ("1") a player who picks moves by the attacking stat too,
 * PIT_SIM_MEGA_ZYGARDE_SPA another base Sp. Atk for Mega Zygarde (doc 114 §8's 180),
 * PIT_SIM_SHARD ("1/3") a share of the seeds, each shard writing its runs to
 * `node_modules/.cache/pit-sim/` and the last one printing the table.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../app/shared/config/balance.config';
import { PIT_BOSS_INTERVAL } from '../../app/shared/config/pit-config';
import { createEntityStats } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import { getPMDSpecies } from '../../app/shared/lib/pokemon-data';
import { PitRunSim, type PitSimOptions } from './pit-run-sim';
import { PACKED } from './pit-sim-teams';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env['PIT_SIM_SEEDS'] ?? 4);
const LAST_FLOOR = Number(env['PIT_SIM_LAST_FLOOR'] ?? 150);
const [SHARD, SHARDS] = (env['PIT_SIM_SHARD'] ?? '1/1').split('/').map(Number);
const WANTED = env['PIT_SIM_LEADERS']?.split(',');
const OUT = resolve(env['PIT_SIM_OUT'] ?? 'node_modules/.cache/pit-sim');
/** Moves picked by the stat behind them as well, which doc 114 measures with and doc 109 did not. */
const WEIGHS_STATS = env['PIT_SIM_WEIGHS_STATS'] === '1';
const MEGA_ZYGARDE_SPA = Number(env['PIT_SIM_MEGA_ZYGARDE_SPA'] ?? 0);
const PARTNERS = ['Metagross', 'Swampert', 'Togekiss'];
const REST: PitSimOptions['rest'] = { rule: { ...BALANCE.pitRest, enabled: true }, use: 'heal' };

type Form = NonNullable<PitSimOptions['leaderForm']> & Pick<PitSimOptions, 'abilityForme' | 'megaWhenOffered' | 'growsAsOwn'> & {
    /** A what-if: this base Attack for the row's forme, in place of the dex's. */
    readonly baseAtk?: number;
};
const GROUPS: Readonly<Record<string, Readonly<Record<string, Form>>>> = {
    Groudon: {
        Groudon: {},
        'Groudon, Power Band': { heldItem: 'power_band' },
        'Primal Groudon': { species: 'Groudon-Primal', mega: 'Primal', heldItem: 'red_orb' },
    },
    Kyogre: {
        Kyogre: {},
        'Kyogre, Special Band': { heldItem: 'special_band' },
        'Primal Kyogre': { species: 'Kyogre-Primal', mega: 'Primal', heldItem: 'blue_orb' },
    },
    Dialga: { Dialga: {}, 'Origin Dialga': { species: 'Dialga-Origin', heldItem: 'adamant_crystal' } },
    Palkia: { Palkia: {}, 'Origin Palkia': { species: 'Palkia-Origin', heldItem: 'lustrous_globe' } },
    Giratina: { Giratina: {}, 'Origin Giratina': { species: 'Giratina-Origin', heldItem: 'griseous_core' } },
    // Power Construct is an ability, not an item: it changes the leader in the middle of a fight (doc 114)
    Zygarde: {
        Zygarde: {},
        'Zygarde, Power Band': { heldItem: 'power_band' },
        'Zygarde, turns Complete': { abilityForme: true },
        'Mega Zygarde, once it is Complete': { abilityForme: true, megaWhenOffered: true, heldItem: 'zygardite' },
        'Mega Zygarde from the first floor': { species: 'Zygarde-Mega', mega: 'Mega', heldItem: 'zygardite' },
    },
    Rayquaza: {
        Rayquaza: {},
        'Mega Rayquaza': { species: 'Rayquaza-Mega', mega: 'Mega' },
        'Mega Rayquaza, with the growth it has today': { species: 'Rayquaza-Mega', mega: 'Mega', growsAsOwn: true },
    },
    Ogerpon: {
        Ogerpon: {},
        'Ogerpon, Power Band': { heldItem: 'power_band' },
        'Wellspring Mask': { species: 'Ogerpon-Wellspring', heldItem: 'wellspring_mask' },
        'Hearthflame Mask': { species: 'Ogerpon-Hearthflame', heldItem: 'hearthflame_mask' },
        'Cornerstone Mask': { species: 'Ogerpon-Cornerstone', heldItem: 'cornerstone_mask' },
    },
    // The crowned forms raise base stats, where a mask does not, so they are measured beside Mega Rayquaza, Zacian with less Attack too (doc 109 §12)
    Zacian: {
        Zacian: {},
        'Zacian, Power Band': { heldItem: 'power_band' },
        'Crowned Zacian': { species: 'Zacian-Crowned', heldItem: 'rusted_sword' },
        'Crowned Zacian, 140 Attack': { species: 'Zacian-Crowned', heldItem: 'rusted_sword', baseAtk: 140 },
        'Crowned Zacian, 130 Attack': { species: 'Zacian-Crowned', heldItem: 'rusted_sword', baseAtk: 130 },
        'Crowned Zacian, 120 Attack': { species: 'Zacian-Crowned', heldItem: 'rusted_sword', baseAtk: 120 },
    },
    Zamazenta: {
        Zamazenta: {},
        'Zamazenta, Power Band': { heldItem: 'power_band' },
        'Crowned Zamazenta': { species: 'Zamazenta-Crowned', heldItem: 'rusted_shield' },
    },
    Mewtwo: { Mewtwo: {}, 'Mega Mewtwo Y': { species: 'Mewtwo-Mega-Y', mega: 'Mega-Y', heldItem: 'mewtwonite_y' } },
};

type Floors = Record<string, Record<string, number[]>>;
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const margin = (xs: readonly number[]) => 1.96 * Math.sqrt(mean(xs.map(x => (x - mean(xs)) ** 2)) / Math.max(1, xs.length));

/** `run` with `species`' base Attack at `atk`, and the dex's own again after it. */
async function withBaseAtk<T>(species: string | undefined, atk: number | undefined, run: () => Promise<T>): Promise<T> {
    if (!species || !atk) return run();
    const stats = getPMDSpecies(species)!.baseStats as { atk: number };
    const [own, before] = [stats.atk, createEntityStats(species, 50).atk];
    stats.atk = atk;
    expect(createEntityStats(species, 50).atk - before).toBe(atk - own);
    try {
        return await run();
    } finally {
        stats.atk = own;
    }
}

function table(all: Floors): string {
    const lines = ['| Leader | runs | mean floor | median | best tenth from | past 50 | past 100 | against the plain leader |', '|---|---|---|---|---|---|---|---|'];
    for (const rows of Object.values(all)) {
        const base = Object.values(rows)[0]!;
        for (const [name, floors] of Object.entries(rows)) {
            const sorted = [...floors].sort((a, b) => a - b);
            const past = (floor: number) => `${Math.round((100 * floors.filter(f => f > floor).length) / floors.length)}%`;
            const gained = floors.map((floor, i) => floor - base[i]!);
            const against = floors === base ? '' : `${mean(gained) >= 0 ? '+' : ''}${mean(gained).toFixed(1)} ± ${margin(gained).toFixed(1)}`;
            lines.push(`| ${[name, floors.length, `${mean(floors).toFixed(1)} ± ${margin(floors).toFixed(1)}`, sorted[Math.floor(sorted.length / 2)], sorted[Math.floor(0.9 * sorted.length)], past(PIT_BOSS_INTERVAL), past(2 * PIT_BOSS_INTERVAL), against].join(' | ')} |`);
        }
    }
    return lines.join('\n');
}

describe('Pit forme sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        // Every strike logs a line; a run is tens of thousands of them
        const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
        const mine: Floors = {};
        const changedOn: number[] = [];
        const megaOn: number[] = [];
        // What is measured is the game with the switch on
        (BALANCE.zygardeComplete as { enabled: boolean }).enabled = true;
        if (MEGA_ZYGARDE_SPA) {
            const before = createEntityStats('Zygarde-Mega', 50).spAtk;
            (getPMDSpecies('Zygarde-Mega')!.baseStats as { spa: number }).spa = MEGA_ZYGARDE_SPA;
            expect(createEntityStats('Zygarde-Mega', 50).spAtk).not.toBe(before);
        }
        for (const [group, rows] of Object.entries(GROUPS)) {
            if (WANTED && !WANTED.includes(group)) continue;
            mine[group] = Object.fromEntries(Object.keys(rows).map(name => [name, []]));
            for (const [p, partner] of PARTNERS.entries()) {
                for (let i = 0; i < SEEDS; i++) {
                    if (i % SHARDS !== SHARD - 1) continue;
                    for (const [name, { abilityForme, megaWhenOffered, growsAsOwn, baseAtk, ...leaderForm }] of Object.entries(rows)) {
                        const run = await withBaseAtk(leaderForm.species, baseAtk, () => new PitRunSim({
                            seed: 1 + p * 1000 + i, players: [{ starter: group, partner, bag: PACKED }],
                            rest: REST, leaderForm, abilityForme, megaWhenOffered, growsAsOwn, weighsStats: WEIGHS_STATS, lastFloor: LAST_FLOOR,
                        }).descend());
                        if (abilityForme && !megaWhenOffered) changedOn.push(run.changedOn);
                        if (megaWhenOffered) megaOn.push(run.megaOn);
                        mine[group][name]!.push(run.reached);
                    }
                }
            }
        }
        for (const spy of quiet) spy.mockRestore();
        if (changedOn.length > 0) console.log(`Turned on ${mean(changedOn).toFixed(1)} floors of a run`);
        if (megaOn.length > 0) console.log(`Took its Mega on floor ${mean(megaOn.filter(Boolean)).toFixed(1)} on average, never in ${megaOn.filter(floor => !floor).length} of ${megaOn.length} runs`);
        const file = (shard: number) => join(OUT, `formes-${SEEDS}-to-${LAST_FLOOR}${WANTED ? `-${WANTED.join('-')}` : ''}${MEGA_ZYGARDE_SPA ? `-spa${MEGA_ZYGARDE_SPA}` : ''}-${shard}of${SHARDS}.json`);
        writeFileSync(file(SHARD), JSON.stringify(mine));
        const all: Floors = {};
        for (let shard = 1; shard <= SHARDS; shard++) {
            if (!existsSync(file(shard))) return;
            for (const [group, rows] of Object.entries(JSON.parse(readFileSync(file(shard), 'utf8')) as Floors)) {
                for (const [name, floors] of Object.entries(rows)) ((all[group] ??= {})[name] ??= []).push(...floors);
            }
        }
        console.log(table(all));
    });
});
