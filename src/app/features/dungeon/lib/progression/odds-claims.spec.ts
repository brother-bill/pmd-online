import { vi } from 'vitest';

// The spawner builds real EnemyEntity objects; the Phaser package is stubbed
// from the ONE shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Scene } from 'phaser';
import { describe, expect, it } from 'vitest';
import { mulberry32, pmdXpForLevel } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { bossLevel, dungeonEnemyLevel, dungeonExpLadderScale, dungeonLevel, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { cafeMealXpMultiplier } from '../../../../shared/lib/cafe-meal/cafe-meal';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { getPMDSpecies, isLegendarySpecies, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { chance, setGameplayRng, resetGameplayRng, weightedIndex } from '../../../../shared/lib/util/rng';
import { baseExpOf, eosExpToGame, eosKillExp, levelForXp, xpForLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { DERIVED_BASE_EXP } from '../../../../shared/lib/xp-engine/eos-exp.generated';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { recruitInfo } from '../../../wiki/lib/spawn-index';
import { RECRUIT_LEVEL_TABLE, SHINY_TABLE, WIKI_SECTIONS, oneIn } from '../../../wiki/wiki.content';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';
import { bossAlwaysShiny, storyBossShinyChance } from '../boss/boss-variant';
import { EnemySpawner } from '../turn-system/enemy-spawner';
import type { SpawnOptions } from '../turn-system/enemy-spawner';
import { EntityGrid } from '../turn-system/entity-grid';
import type { DungeonEntity, EntityStats } from '../turn-system/entity-types';
import { FAST_FRIEND_RECRUIT_BONUS, iqFastFriendBonus, iqXpMultiplier } from '../turn-system/iq-skills';
import { tierWildlife } from '../wildlife/wildlife-tiers';
import { applyLevelUps } from './level-up';
import { PMD_RECRUIT_DATA } from './pmd-recruit-data.generated';
import { bossOfferOpen, bossRecruitChance, bossRecruitRoll, recruitBase, recruitLevelBand, wildRecruitChance } from './recruitment';

/**
 * Every claim the docs make about recruitment, spawn and shiny odds and the
 * XP/level curve, held to what the code ACTUALLY does (#5448, areas 4 and 5).
 *
 * One `it` per claim. Where a claim is out of date the test asserts the
 * code's behavior and its name says what the stale text said; the text is
 * fixed in place where this lane owns it, and listed in the PR otherwise.
 *
 * Odds are asserted as the probability the code computes, never as a sampled
 * rate: a roll is `draw < p` on a stream whose draws are multiples of 2^-32
 * (`mulberry32`, `unitHash`), so the boundary draw pins the probability
 * exactly.
 *
 * Claim sources:
 *  - doc 03 §1–§5 (`docs/design/03-bosses-and-recruitment.md`);
 *  - the `recruitment.ts`, `xp-engine.ts`, `enemy-spawner.ts`,
 *    `wildlife-tiers.ts` and `boss-variant.ts` comments;
 *  - BALANCE docstrings (`shinySpawnChance`, `expFormula`, `eosExpLadderScale`,
 *    `rosterStorageCap`, `rosterCap`, `multiplayerXpShare`);
 *  - the wiki sections recruitment, where-pokemon-live and shiny, its
 *    `RECRUIT_LEVEL_TABLE` and `SHINY_TABLE`, and the spawn finder's
 *    `recruitInfo`, which recomputes the best recruit odds itself.
 */

const T = PMD_RECRUIT_DATA;
const ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const source = (path: string): string => readFileSync(join(ROOT, 'src/app', path), 'utf8');
/** Whitespace collapsed, so a pinned expression may wrap however Prettier likes. */
const flat = (text: string): string => text.replace(/\s+/g, ' ');
/** The body of a method, from its signature to the next blank-line-separated doc block. */
function methodBody(text: string, signature: string): string {
    const start = text.indexOf(signature);
    expect(start, `${signature} not found`).toBeGreaterThanOrEqual(0);
    const end = text.indexOf('\n    /**', start);
    return text.slice(start, end < 0 ? undefined : end);
}

/** One step of the 2^-32 grid every gameplay draw sits on. */
const ULP = 2 ** -32;

const BEST_RANK = Math.max(...RANK_TIERS.map(tier => tier.recruitBonus));
const BEST_ITEM = Math.max(0, ...Object.values(ITEM_REGISTRY).map(item => item.held?.recruitBonus ?? 0));
const leaderWith = (...iqSkills: string[]): DungeonEntity =>
    ({ stats: { iqSkills } }) as unknown as DungeonEntity;
const FAST_FRIEND = iqFastFriendBonus(leaderWith('Fast Friend'));
const BEST_MODS = { rankBonus: BEST_RANK, itemBonus: BEST_ITEM, iqBonus: FAST_FRIEND };

const bstOf = (name: string): number => {
    const species = getPMDSpecies(name);
    if (!species) throw new Error(`no species ${name}`);
    return Object.values(species.baseStats).reduce((sum, v) => sum + v, 0);
};

function wikiTopic(sectionId: string, title: string) {
    const topic = WIKI_SECTIONS.find(s => s.id === sectionId)?.topics.find(t => t.title === title);
    if (!topic) throw new Error(`no wiki topic ${sectionId} / ${title}`);
    return topic;
}

// ─── Spawner harness (the shape of enemy-spawner-party.spec.ts) ───

const loader = { loadPokemon: async () => ({}) } as unknown as PokemonLoaderService;
const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;
const POOL: PokemonConfig[] = [
    { id: '0019', name: 'Rattata' },
    { id: '0016', name: 'Pidgey' },
];
const OPTIONS = { levelMin: 7, levelMax: 7 };

/** A 20×20 open floor with the generator's enemy flag on four tiles. */
function openFloor(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 20; x++) {
        tiles[x] = [];
        for (let y = 0; y < 20; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0;
            tiles[x][y] = tile;
        }
    }
    for (const [x, y] of [[2, 2], [2, 6], [6, 2], [6, 6]]) tiles[x][y].spawn_or_visibility_flags.f_monster = true;
    return tiles;
}

/** Every draw of the gameplay stream is `draw`, for the length of `body`. */
async function withConstantStream<R>(draw: number, body: () => Promise<R>): Promise<R> {
    setGameplayRng(() => draw);
    try {
        return await body();
    } finally {
        resetGameplayRng();
    }
}

/** The three ways a wild Pokémon reaches a floor, each with its coat roll. */
function spawnPaths(
    pool: PokemonConfig[],
    options: SpawnOptions = OPTIONS,
): Record<string, () => Promise<{ isShiny?: boolean }[]>> {
    return {
        'the opening spawn': () =>
            EnemySpawner.spawnEnemies(scene, openFloor(), new EntityGrid(), loader, pool, options),
        'a Monster House wave': () =>
            EnemySpawner.spawnMonsterHouseWave(
                scene,
                [{ x: 3, y: 3 }, { x: 4, y: 4 }, { x: 5, y: 5 }],
                openFloor(),
                new EntityGrid(),
                loader,
                pool,
                options,
            ),
        'a reinforcement': async () => {
            const enemy = await EnemySpawner.spawnSingleEnemy(
                scene, openFloor(), new EntityGrid(), loader, pool, { x: 19, y: 19 }, 0, options,
            );
            return enemy ? [enemy] : [];
        },
    };
}
const SPAWN_PATHS = spawnPaths(POOL);
/** Two wild legendaries an Explorers of Sky table really holds (Mt. Thunder's, Hidden Land's). */
const LEGENDARY_POOL: PokemonConfig[] = [
    { id: '0145', name: 'Zapdos' },
    { id: '0251', name: 'Celebi' },
];

// ═══ Wild recruitment ═══

describe('wild recruitment (doc 03 §3, recruitment.ts, wiki "Recruiting")', () => {
    it('chance = base + level band + rank + held item + Fast Friend, every term additive', () => {
        // Bulbasaur 8.2% at Lv 50 (+12.5%), Gold rank (+1.5%), Friend Bow (+10%), Fast Friend (+5%)
        const mods = { rankBonus: 0.015, itemBonus: 0.1, iqBonus: 0.05 };
        expect(wildRecruitChance('bulbasaur', 318, 50, T, {}, mods)).toBeCloseTo(0.082 + 0.125 + 0.015 + 0.1 + 0.05, 12);
    });

    it('the result is clamped to 0..100%', () => {
        expect(wildRecruitChance('kecleon', 0, 1, T)).toBe(0); // -49.5% base, no bonuses
        expect(wildRecruitChance('bulbasaur', 318, 99, T, {}, { itemBonus: 5 })).toBe(1);
    });

    it('the best build today adds +44.5%: 52.7% on an 8.2% basic (doc 03 §3, recruitment.ts)', () => {
        expect(recruitLevelBand(MAX_LEVEL) + BEST_RANK + BEST_ITEM + FAST_FRIEND).toBeCloseTo(0.445, 12);
        expect(wildRecruitChance('bulbasaur', 318, MAX_LEVEL, T, {}, BEST_MODS)).toBeCloseTo(0.527, 12);
    });

    it('rank adds 0 at Normal up to +5% at Master (RecruitModifiers.rankBonus, doc 04)', () => {
        expect(RANK_TIERS[0].name).toBe('Normal');
        expect(RANK_TIERS[0].recruitBonus).toBe(0);
        expect(RANK_TIERS.find(t => t.name === 'Master')?.recruitBonus).toBe(0.05);
        expect(BEST_RANK).toBe(0.05); // Guildmaster holds Master's +5%, no more
    });

    it('the Friend Bow is the only held item with a recruit bonus, +10% (wiki: "held items")', () => {
        const carriers = Object.values(ITEM_REGISTRY).filter(item => (item.held?.recruitBonus ?? 0) > 0);
        expect(carriers.map(item => item.id)).toEqual(['friend_bow']);
        expect(BEST_ITEM).toBe(0.1);
    });

    it('Fast Friend is +5% in all three places that state it: the engine, the spawn finder and the wiki', () => {
        expect(FAST_FRIEND).toBe(0.05);
        expect(iqFastFriendBonus(leaderWith())).toBe(0);
        // spawn-index.ts imports FAST_FRIEND_RECRUIT_BONUS; read back through the best rate it computes
        expect(FAST_FRIEND_RECRUIT_BONUS).toBe(FAST_FRIEND);
        const bulbasaur = recruitInfo('Bulbasaur');
        expect(bulbasaur.best).toBe(wildRecruitChance('bulbasaur', 318, MAX_LEVEL, T, { hasPrevo: false }, BEST_MODS));
        // wiki.content.ts writes it as a literal
        const recruiting = wikiTopic('recruitment', 'Recruiting').paragraphs ?? [];
        expect(recruiting.some(p => p.includes(`Fast Friend (${Math.round(FAST_FRIEND * 100)}%)`))).toBe(true);
    });

    it('leader level bands: 1–29 +0, 30–39 +5%, 40–49 +7.5%, 50–98 +12.5%, 99–100 +24.5%', () => {
        const bands: [number, number, number][] = [[1, 29, 0], [30, 39, 0.05], [40, 49, 0.075], [50, 98, 0.125], [99, 100, 0.245]];
        for (const [from, to, bonus] of bands) {
            for (let level = from; level <= to; level++) expect(recruitLevelBand(level), `Lv ${level}`).toBe(bonus);
        }
    });

    it("the wiki's RECRUIT_LEVEL_TABLE shows those same five bands", () => {
        expect(RECRUIT_LEVEL_TABLE.rows).toEqual([
            ['1–29', '+0 points'],
            ['30–39', '+5 points'],
            ['40–49', '+7.5 points'],
            ['50–98', '+12.5 points'],
            ['99–100', '+24.5 points'],
        ]);
    });

    it('a "cannot be boosted" legendary keeps its base rate, whatever the bonuses', () => {
        expect(T['articuno']).toEqual({ baseRate: 0.5, boostable: false });
        expect(wildRecruitChance('articuno', 580, MAX_LEVEL, T, {}, BEST_MODS)).toBe(0.5);
    });

    it('a "will always join" species is 100%', () => {
        expect(T['shaymin'].fixed).toBe(true);
        expect(wildRecruitChance('shaymin', 600, 1, T)).toBe(1);
    });

    it('a negative base needs bonuses (wiki); Kecleon (-49.5%) stays at 0 even at the best build', () => {
        expect(wildRecruitChance('pidgeotto', 349, 1, T)).toBe(0);
        expect(T['pidgeotto'].baseRate).toBeLessThan(0);
        expect(wildRecruitChance('pidgeotto', 349, 50, T)).toBeGreaterThan(0);
        expect(wildRecruitChance('kecleon', 440, MAX_LEVEL, T, {}, BEST_MODS)).toBe(0);
        expect(recruitInfo('Kecleon').recruitable).toBe(false);
    });

    it('the EoS table covers every gen 1–4 species but Arceus, and nothing later (recruitBase: "gen 1-4")', () => {
        const gen = pmdGenerations.get(9);
        const missing: string[] = [];
        for (const species of gen.species) {
            if (species.num < 1 || species.num > 493 || species.forme) continue;
            if (!T[species.id]) missing.push(species.id);
        }
        // Arceus is not in Explorers of Sky: it takes the BST band (720, no prevo: -6%)
        expect(missing).toEqual(['arceus']);
        expect(recruitInfo('Arceus').baseRate).toBe(-0.06);
        const later = Object.keys(T).filter(id => (gen.species.get(id)?.num ?? 0) > 493);
        expect(later).toEqual([]);
    });

    it('species past gen 4 fall back to a BST band: ≤320 8.2%, ≤420 6%, ≤500 4%, ≤540 0.5%, above -6%', () => {
        expect(recruitBase('x', 320, {})).toEqual({ baseRate: 0.082, boostable: true });
        expect(recruitBase('x', 321, {}).baseRate).toBe(0.06);
        expect(recruitBase('x', 420, {}).baseRate).toBe(0.06);
        expect(recruitBase('x', 500, {}).baseRate).toBe(0.04);
        expect(recruitBase('x', 540, {}).baseRate).toBe(0.005);
        expect(recruitBase('x', 541, {}).baseRate).toBe(-0.06);
    });

    it('an evolved fallback species takes 10 points off, so every one starts negative (doc 03 §3)', () => {
        for (const bst of [180, 320, 420, 500, 540, 700]) {
            expect(recruitBase('x', bst, {}, { hasPrevo: true }).baseRate, `BST ${bst}`).toBeLessThan(0);
        }
        expect(recruitBase('x', 300, {}, { hasPrevo: true }).baseRate).toBeCloseTo(-0.018, 12);
    });

    it('a gen 5+ legendary has no case of its own: it takes the BST band like any other species', () => {
        // Reshiram (BST 680, no prevo) is -6% and needs bonuses, like any BST > 540
        expect(T['reshiram']).toBeUndefined();
        expect(recruitInfo('Reshiram').baseRate).toBe(-0.06);
        expect(recruitBase('reshiram', 680, T)).toEqual(recruitBase('x', 680, {}));
    });

    it('the roll joins on draw < chance, the local leader\'s own level and mods (turn-engine tryWildRecruit)', () => {
        const engine = flat(methodBody(source('features/dungeon/lib/turn-system/turn-engine.ts'), 'private async tryWildRecruit('));
        expect(engine).toContain('this.playerAdapter.stats.level, PMD_RECRUIT_DATA, { hasPrevo: species?.hasPrevo ?? false },');
        expect(engine).toContain('this.leaderRecruitMods(),');
        expect(engine).toContain('const roll = gameplayRng(); if (!candidate.shiny && (roll >= chance || !this.plainWildsMayJoin())) return;');
        // So P(join) is the chance itself on the 2^-32 grid: the boundary draw refuses
        const p = 0.207;
        expect(chance(p, () => p - ULP)).toBe(true);
        expect(chance(p, () => p)).toBe(false);
    });

    it('only the leader\'s KO rolls, and never for a boss (doc 03 §3 trigger)', () => {
        const engine = flat(source('features/dungeon/lib/turn-system/turn-engine.ts'));
        expect(engine).toContain('if (killer?.isPlayer && recruitCandidate.isEnemy && !recruitCandidate.isBoss) {');
    });

    it('a shiny always asks (owner 2026-12-06, #5810): the coat is no input to the chance, it skips the roll, and the wild keeps it on joining', () => {
        // wildRecruitChance(speciesId, bst, leaderLevel, table, opts, mods): no coat anywhere
        expect(wildRecruitChance.length).toBeLessThanOrEqual(6);
        // The roll is skipped, not the draw: the stream after the KO is unchanged
        const engine = flat(methodBody(source('features/dungeon/lib/turn-system/turn-engine.ts'), 'private async tryWildRecruit('));
        expect(engine).toContain('const roll = gameplayRng(); if (!candidate.shiny && (roll >= chance || !this.plainWildsMayJoin())) return;');
        const scene = flat(source('features/dungeon/scenes/dungeon.scene.ts'));
        expect(scene).toMatch(/moves: recruit\.moves, shiny: recruit\.shiny === true, (?:\.\.\.\([^)]*\), )*origin: 'wild',/);
    });

    it("the spawn finder's best rate is the engine's best build, rank and item read off the tables", () => {
        for (const name of ['Bulbasaur', 'Pidgeotto', 'Snivy', 'Dreepy']) {
            const species = getPMDSpecies(name)!;
            const opts = { hasPrevo: species.hasPrevo ?? false };
            expect(recruitInfo(name).best, name).toBe(
                wildRecruitChance(species.id, bstOf(name), MAX_LEVEL, T, opts, BEST_MODS),
            );
        }
    });
});

// ═══ Boss recruitment ═══

describe('boss recruitment (doc 03 §2, boss-floor.ts maybeRecruitBoss)', () => {
    it('20% base + rank + held item, capped at 40%', () => {
        expect(bossRecruitChance()).toBe(0.2);
        expect(bossRecruitChance({ rankBonus: 0.02, itemBonus: 0.1 })).toBeCloseTo(0.32, 12);
        expect(bossRecruitChance({ rankBonus: 0.3, itemBonus: 0.3 })).toBe(0.4);
    });

    it("today's best is 35%: 20 + Master's 5 + the Friend Bow's 10", () => {
        expect(bossRecruitChance({ rankBonus: BEST_RANK, itemBonus: BEST_ITEM })).toBeCloseTo(0.35, 12);
    });

    it('NOT "20% plus the same bonuses" (wiki line 1655): no level band and no Fast Friend on the boss roll', () => {
        // No leader-level input at all
        expect(bossRecruitChance.length).toBeLessThanOrEqual(1);
        // And the caller builds its mods from rank and the leader's item only
        const recruit = flat(methodBody(source('features/dungeon/scenes/boss-floor.ts'), 'async maybeRecruitBoss('));
        expect(recruit).toContain('const mods = { rankBonus: rankForRp(profile.rankPoints).recruitBonus,');
        // The item read is Klutz-aware since #2890 (the leader's body can silence its Friend Bow).
        expect(recruit).toContain(
            'itemBonus: heldBonuses({ heldItem: leader?.heldItem, stats: this.host.playerAdapter?.stats })?.recruitBonus ?? 0, };',
        );
        expect(recruit).not.toContain('iqBonus');
        // The wild roll at the same leader is up to 44.5 points better than the boss's 15
        expect(bossRecruitChance({ rankBonus: BEST_RANK, itemBonus: BEST_ITEM }) - 0.2).toBeCloseTo(0.15, 12);
    });

    it('the roll is one shared number per run seed and dungeon, in [0, 1)', () => {
        const a = bossRecruitRoll(12345, 'tiny-woods');
        expect(bossRecruitRoll(12345, 'tiny-woods')).toBe(a);
        expect(bossRecruitRoll(12345, 'mt-steel')).not.toBe(a);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(1);
        // unitHash = hash32 / 2^32: on the same 2^-32 grid as the gameplay stream
        expect(Number.isInteger(a / ULP)).toBe(true);
    });

    it('revisits only unless the boss is shiny, not a guided pass, and a group boss never rolls: only its shinies ask', () => {
        const scene = flat(source('features/dungeon/scenes/dungeon.scene.ts'));
        expect(scene).toMatch(/\(revisit \|\| this\.bossFloor\.guardianShiny\) && !this\.run\.isPit\(\) && !this\.bossFloor\.bossPassedWithoutFight \) \{ await this\.bossFloor\.maybeRecruitBoss\(def\);/);
        const recruit = flat(methodBody(source('features/dungeon/scenes/boss-floor.ts'), 'async maybeRecruitBoss('));
        expect(recruit).toContain('const shiny = this.guardianShiny; const group = (def.boss.count ?? 1) > 1; if (group && !shiny) return;');
        // Owning one no longer ends it before the roll (owner 2026-12-20, #7036):
        // it is read after the roll, and closes the offer only in a party.
        expect(recruit).not.toContain('if (await this.host.saveService.hasBossRecruit(def.boss.species)) return;');
        const roll = recruit.indexOf('if (!shiny && bossRecruitRoll(this.host.run.runSeed(), def.id) >= bossRecruitChance(mods)) return;');
        const owned = recruit.indexOf('const owned = !joinedBefore && (await this.host.saveService.hasBossRecruit(def.boss.species));');
        const gate = recruit.indexOf("if (!bossOfferOpen({ owned, inParty })) { this.host.dungeonTurnStore.addMessage('dungeon.log.recruit.boss-owned-party',");
        const offer = recruit.indexOf('await this.offerBoss(def, shiny,');
        expect(recruit).toContain('const inParty = this.host.session.isActive() && entrantPeers(this.host.session.peers()).length > 0;');
        expect(roll).toBeGreaterThan(-1);
        expect(owned).toBeGreaterThan(roll);
        expect(gate).toBeGreaterThan(owned);
        expect(offer).toBeGreaterThan(gate);
        // The roster cap is asked per offer, before the question
        const asked = flat(source('features/dungeon/scenes/boss-recruit-offer.ts'));
        expect(asked.indexOf('if (!(await host.saveService.canAddToRoster()))')).toBeGreaterThan(-1);
        expect(asked.indexOf('dialogService.confirm(')).toBeGreaterThan(asked.indexOf('canAddToRoster()'));
        expect(bossOfferOpen({ owned: true, inParty: false })).toBe(true);
        expect(bossOfferOpen({ owned: true, inParty: true })).toBe(false);
    });

    it('a recruited boss joins at bossLevel = DL + 5, in its usual colors unless it was shiny', () => {
        expect(BALANCE.dungeonBossLevelOffset).toBe(5);
        expect(bossLevel(dungeonLevel(10))).toBe(dungeonLevel(10) + 5);
        const recruit = flat(methodBody(source('features/dungeon/scenes/boss-floor.ts'), 'private async offerBoss('));
        expect(recruit).toContain('level: this.host.run.bossLevel(), shiny, receipt, once: (handOver, recruit, id) => { joinedAs = id; return this.payBossOnce(handOver, recruit, member, id); },');
        const offer = flat(source('features/dungeon/scenes/boss-recruit-offer.ts'));
        expect(offer).toContain('const joins = { moves, isBossRecruit: true, ...(shiny ? { shiny: true } : {}),');
        // Written now or kept for the next start, it is the same Pokémon
        expect(offer).toContain('() => host.saveService.addToRoster(species, level, { ...joins,');
        expect(offer).toContain('{ species, level, ...joins },');
    });
});

// ═══ Shiny odds ═══

describe('shiny odds (BALANCE, enemy-spawner.ts, boss-floor.ts, wiki "Shiny Pokémon")', () => {
    it('a wild spawn is 1 in 1,024, a story boss 1 in 256 (owner 2026-12-19, epic #85)', () => {
        expect(BALANCE.shinySpawnChance).toBe(1 / 1024);
        expect(BALANCE.shinyBossChance).toBe(1 / 256);
    });

    for (const [path, spawn] of Object.entries(SPAWN_PATHS)) {
        it(`${path} rolls exactly BALANCE.shinySpawnChance per Pokémon`, async () => {
            const below = await withConstantStream(BALANCE.shinySpawnChance - ULP, spawn);
            const at = await withConstantStream(BALANCE.shinySpawnChance, spawn);
            expect(below.length).toBeGreaterThan(0);
            expect(below.every(e => e.isShiny === true)).toBe(true);
            expect(at.length).toBe(below.length);
            expect(at.every(e => e.isShiny !== true)).toBe(true);
        });
    }

    it('so over the seeded stream the odds are exactly 2^22 draws in 2^32', () => {
        // mulberry32 returns k / 2^32, so P(draw < 1/1024) counts the k below 2^22
        const draw = mulberry32(7)();
        expect(Number.isInteger(draw / ULP)).toBe(true);
        expect(Math.ceil(BALANCE.shinySpawnChance / ULP) * ULP).toBe(BALANCE.shinySpawnChance);
    });

    it('a story boss rolls 1 in 256 exactly, from the salted run seed, per boss on the floor', () => {
        const floor = flat(source('features/dungeon/scenes/boss-floor.ts'));
        expect(floor).toContain(
            '(this.host.run.isActive() && storyBossShiny( this.host.run.contentsRunSeed(this.host.dungeonTurnStore.floorNumber()), this.host.dungeonTurnStore.floorNumber(), i, storyBossShinyChance(species), ))',
        );
        // …and the species it reads is the boss in that spawn slot (#2856 moved the read into a parameter).
        expect(floor).toContain('this.rollBossShiny(wave !== null ? crewIndexAt(i) : i, speciesAt(i), isRaid)');
        expect(storyBossShinyChance('Skarmory')).toBe(BALANCE.shinyBossChance);
        const roll = flat(source('features/dungeon/lib/boss/boss-variant.ts'));
        expect(roll).toContain('odds: number = BALANCE.shinyBossChance,');
        expect(roll).toContain('return (floorSeedFrom(contentsRunSeed, floor ^ ((spawnIndex + 1) << 16)) >>> 8) / 0x1000000 < odds;');
        // (h >>> 8) / 2^24 < p over a 32-bit hash h: 2^8 · ceil(p · 2^24) values in 2^32
        for (const p of [BALANCE.shinyBossChance, BALANCE.legendaryShinyChance]) {
            const threshold = Math.ceil(p * 0x1000000);
            expect((threshold * 2 ** 8) / 2 ** 32).toBe(p);
        }
    });

    it('the Pit trial and the weekly raid are always shiny, a story boss never by default', () => {
        expect(bossAlwaysShiny({ isPit: true, isRaid: false })).toBe(true);
        expect(bossAlwaysShiny({ isPit: false, isRaid: true })).toBe(true);
        expect(bossAlwaysShiny({ isPit: false, isRaid: false })).toBe(false);
    });

    // Owner 2026-12-12 (epic #84, replacing 2026-12-10's "never"): a legendary
    // rolls its own odds in a regular dungeon, wild or as a story boss; the
    // Pit trials and the raid keep "always". Owner 2026-12-19 (epic #85): the
    // wild rate 1 in 256 → 1 in 1,024, and a legendary the SAME 1 in 1,024.
    it('a legendary rolls 1 in 1,024, the same as every other wild Pokémon', () => {
        expect(BALANCE.legendaryShinyChance).toBe(1 / 1024);
        expect(BALANCE.shinySpawnChance).toBe(1 / 1024);
        expect(Math.ceil(BALANCE.legendaryShinyChance / ULP) * ULP).toBe(BALANCE.legendaryShinyChance);
    });

    it('the legendary pool below is real: the Explorers of Sky tables put both in the wild', () => {
        const wild = new Set(Object.values(DUNGEON_SPAWN_TABLES).flatMap(pool => pool.map(entry => entry.species)));
        for (const { name } of LEGENDARY_POOL) {
            expect(wild.has(name), name).toBe(true);
            expect(isLegendarySpecies(name), name).toBe(true);
        }
    });

    for (const [path, spawn] of Object.entries(spawnPaths(LEGENDARY_POOL))) {
        it(`${path} rolls exactly BALANCE.legendaryShinyChance per legendary`, async () => {
            const below = await withConstantStream(BALANCE.legendaryShinyChance - ULP, spawn);
            const at = await withConstantStream(BALANCE.legendaryShinyChance, spawn);
            expect(below.length).toBeGreaterThan(0);
            expect(below.every(e => e.isShiny === true)).toBe(true);
            expect(at.length).toBe(below.length);
            expect(at.every(e => e.isShiny !== true)).toBe(true);
            // Anyone else takes the same draw against the wild odds, not the legendary's
            const others = await withConstantStream(BALANCE.legendaryShinyChance, SPAWN_PATHS[path]!);
            expect(others.length).toBeGreaterThan(0);
            const wildShiny = BALANCE.legendaryShinyChance < BALANCE.shinySpawnChance;
            expect(others.every(e => (e.isShiny === true) === wildShiny)).toBe(true);
        });
    }

    for (const [path, spawn] of Object.entries(spawnPaths(LEGENDARY_POOL, { ...OPTIONS, shinyRoll: legendary => legendary }))) {
        it(`${path} on a rescue or a resume asks the salted coat roll for a legendary's odds`, async () => {
            const legendary = await withConstantStream(0.5, spawn);
            expect(legendary.length).toBeGreaterThan(0);
            expect(legendary.every(e => e.isShiny === true)).toBe(true);
            const plain = await withConstantStream(0.5, spawnPaths(POOL, { ...OPTIONS, shinyRoll: legendary => legendary })[path]!);
            expect(plain.every(e => e.isShiny !== true)).toBe(true);
        });
    }

    it('a legendary takes one gameplay draw and one salted draw for its coat, the same as anyone', async () => {
        const counted = async (pool: PokemonConfig[]) => {
            let draws = 0;
            let salted = 0;
            setGameplayRng(() => {
                draws++;
                return 0;
            });
            try {
                await spawnPaths(pool, { ...OPTIONS, shinyRoll: () => (salted++, true) })['the opening spawn']!();
            } finally {
                resetGameplayRng();
            }
            return { draws, salted };
        };
        const legendary = await counted(LEGENDARY_POOL);
        expect(legendary.salted).toBeGreaterThan(0);
        expect(legendary).toEqual(await counted(POOL));
    });

    it('a legendary story boss rolls the legendary 1 in 1,024, not the boss odds; the Pit trial and the raid still always field a shiny one', () => {
        for (const species of ['Zapdos', 'Groudon', 'Deoxys-Attack', 'Darkrai']) {
            expect(storyBossShinyChance(species), species).toBe(BALANCE.legendaryShinyChance);
        }
        expect(bossAlwaysShiny({ isPit: true, isRaid: false })).toBe(true);
        expect(bossAlwaysShiny({ isPit: false, isRaid: true })).toBe(true);
    });

    it("the wiki's SHINY_TABLE prints the odds BALANCE holds", () => {
        expect(SHINY_TABLE.rows[0][1]).toBe('1 in 1,024');
        expect(SHINY_TABLE.rows[1][1]).toBe('1 in 256');
        expect(SHINY_TABLE.rows[2][1]).toBe('1 in 1,024');
        expect(oneIn(BALANCE.shinySpawnChance)).toBe('1 in 1,024');
    });

    it('a beaten shiny boss always asks and joins shiny (wiki SHINY_TABLE, #5810), and in the Pit only a shiny wild does', () => {
        const recruit = flat(methodBody(source('features/dungeon/scenes/boss-floor.ts'), 'async maybeRecruitBoss('));
        expect(recruit).toContain('if (!shiny && bossRecruitRoll(this.host.run.runSeed(), def.id) >= bossRecruitChance(mods)) return;');
        expect(flat(source('features/dungeon/scenes/boss-recruit-offer.ts'))).toContain('...(shiny ? { shiny: true } : {}),');
        // The coat it reads is the one the arena stood the guardian up in
        expect(recruit).toContain('const shiny = this.guardianShiny;');
        expect(flat(source('features/dungeon/scenes/boss-floor.ts'))).toContain('if (!isSwarm && i === 0) this.shinySlots = bossShiny ? [0] : [];');
        expect(SHINY_TABLE.rows[1][2]).toContain('always asks to join');
        const scene = flat(source('features/dungeon/scenes/dungeon.scene.ts'));
        expect(scene).toContain('this.run.isDojo() || this.run.isTutorial?.() ? undefined');
        expect(scene).toContain('this.turnEngine.onlyShiniesJoin = this.run.isPit();');
        expect(SHINY_TABLE.rows[0][2]).toContain('In the Pit, only a shiny one asks');
    });
});

// ═══ Spawn tables and selection ═══

describe('spawn selection (enemy-spawner.ts, wildlife-tiers.ts, the generated tables)', () => {
    it('every generated weight is a whole number ≥ 1, so the roulette\'s max(1, weight) changes nothing', () => {
        const bad: string[] = [];
        for (const [id, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            for (const entry of table) {
                if (!Number.isInteger(entry.weight) || entry.weight < 1) bad.push(`${id}:${entry.species}=${entry.weight}`);
            }
        }
        expect(bad).toEqual([]);
    });

    it('a species is picked with probability weight / total of the floor\'s live weights', () => {
        const weights = [10, 5, 1];
        const total = 16;
        // The draw range that picks entry i is (cum_{i-1}, cum_i] / total: width weight_i / total
        expect(weightedIndex(weights, () => 10 / total)).toBe(0);
        expect(weightedIndex(weights, () => 10 / total + ULP)).toBe(1);
        expect(weightedIndex(weights, () => 15 / total)).toBe(1);
        expect(weightedIndex(weights, () => 15 / total + ULP)).toBe(2);
    });

    it("the gate's share is that same per-floor probability, averaged over the floors that spawn", () => {
        const table = [
            { species: 'A', weight: 3 },
            { species: 'B', weight: 1, floors: [2, 2] as [number, number] },
        ];
        const tiers = tierWildlife(table, 2);
        // floor 1: A 1; floor 2: A 3/4, B 1/4
        expect(tiers.find(e => e.species === 'A')?.share).toBeCloseTo((1 + 3 / 4) / 2, 12);
        expect(tiers.find(e => e.species === 'B')?.share).toBeCloseTo(1 / 4 / 2, 12);
    });

    it('a run floor spawns at one level, the dungeon ramp less the opening ease (SpawnOptions said DL−2..DL+2)', async () => {
        const scene = flat(source('features/dungeon/scenes/dungeon.scene.ts'));
        expect(scene).toContain('levelMin: floorLevel, levelMax: floorLevel,');
        const enemies = await withConstantStream(0.5, SPAWN_PATHS['the opening spawn']);
        expect(enemies.map(e => (e as DungeonEntity).stats.level)).toEqual(enemies.map(() => OPTIONS.levelMin));
        // Tiny Woods: DL 3, ramp 3..7 over its three floors, eased to Beach Cave's Lv 1-2
        const woods = getDungeonById('tiny-woods')!;
        expect([1, 2, 3].map(f => dungeonEnemyLevel(woods, f))).toEqual([1, 2, 2]);
    });

    it('every spawn path fits an explicit table level to ±2 of the floor: the opening spawn, a reinforcement and a trap summon', async () => {
        const hinted: PokemonConfig[] = [{ id: '0019', name: 'Rattata', level: 50 } as PokemonConfig];
        const opts = { levelMin: 12, levelMax: 12, dungeonLevel: 12, floorNumber: 1, totalFloors: 5 };
        const opening = await withConstantStream(0.5, () =>
            EnemySpawner.spawnEnemies(scene, openFloor(), new EntityGrid(), loader, hinted, opts),
        );
        expect(opening.map(e => e.stats.level)).toEqual(opening.map(() => 14)); // floor level 12 + 2
        const reinforcement = await withConstantStream(0.01, () =>
            EnemySpawner.spawnSingleEnemy(scene, openFloor(), new EntityGrid(), loader, hinted, { x: 19, y: 19 }, 0, opts),
        );
        expect(reinforcement?.stats.level).toBe(14);
        const summoned = await withConstantStream(0.01, () =>
            EnemySpawner.spawnEnemyNear(scene, openFloor(), new EntityGrid(), loader, hinted, { x: 10, y: 10 }, 2, 0, opts),
        );
        expect(summoned?.stats.level).toBe(14);
        // An entry with no table level still spawns at the floor's own level
        const plain = await withConstantStream(0.01, () =>
            EnemySpawner.spawnSingleEnemy(scene, openFloor(), new EntityGrid(), loader, POOL, { x: 19, y: 19 }, 0, opts),
        );
        expect(plain?.stats.level).toBe(12);
    });
});

// ═══ XP and the level curve ═══

describe('XP yield, sharing and the level curve (doc 03 §5, xp-engine.ts, level-up.ts)', () => {
    it('the growth curve is level³ for every species, the contract\'s own function', () => {
        expect(xpForLevel).toBe(pmdXpForLevel);
        for (const level of [1, 5, 6, 50, 100]) expect(xpForLevel(level)).toBe(level ** 3);
    });

    it('levelForXp is its exact inverse at every level boundary, capped at 100', () => {
        for (let level = 2; level <= MAX_LEVEL; level++) {
            expect(levelForXp(xpForLevel(level)), `Lv ${level}`).toBe(level);
            expect(levelForXp(xpForLevel(level) - 1), `Lv ${level} - 1`).toBe(level - 1);
        }
        expect(levelForXp(0)).toBe(1);
        expect(levelForXp(xpForLevel(MAX_LEVEL) * 8)).toBe(MAX_LEVEL);
    });

    it('a Lv 5 starter needs 91 XP for Lv 6', () => {
        expect(xpForLevel(6) - xpForLevel(5)).toBe(91);
    });

    it("a kill is worth EoS's GetExp at the species' EoS base EXP: Beach Cave's Corsola Lv 2 → 13 (xp-engine.ts)", () => {
        expect(baseExpOf('Corsola')).toBe(12);
        expect(eosKillExp(baseExpOf('Corsola'), 2)).toBe(13);
        // Bidoof is in EoS's table (119); Fomantis is not, so it takes the derived row.
        expect(baseExpOf('Bidoof')).toBe(119);
        expect(baseExpOf('Fomantis')).toBe(DERIVED_BASE_EXP['Fomantis']);
    });

    it("a kill pays the main games' formula, 0.13 × base × foe level / 7 with the level term to the power 2.5 (BALANCE.expFormula), and at least 1", () => {
        expect(BALANCE.expFormula).toEqual({ scale: 0.13, levelExponent: 2.5 });
        const base = baseExpOf('Charizard');
        for (const [foe, own] of [[30, 30], [30, 60], [60, 30]] as const) {
            const award = 0.13 * base * foe / 7 * ((2 * foe + 10) / (foe + own + 10)) ** 2.5;
            expect(xpYield('Charizard', foe, xpForLevel(own)), `Lv ${foe} foe, Lv ${own} receiver`).toBe(Math.round(award));
        }
        expect(xpYield('Shaymin', 1, xpForLevel(MAX_LEVEL - 1))).toBe(1);
        expect(xpYield('Corsola', 2, xpForLevel(MAX_LEVEL))).toBe(1);
    });

    it("a run with a share of its own pays that share of EoS's award, converted at the receiver's total (the tutorial's 0.4, BALANCE.eosExpLadderScale)", () => {
        expect(BALANCE.eosExpLadderScale).toBe(0.4);
        const xp = xpForLevel(30);
        expect(xpYield('Charizard', 30, xp, BALANCE.eosExpLadderScale)).toBe(eosExpToGame(xp, eosKillExp(baseExpOf('Charizard'), 30) * 0.4));
        expect(xpYield('Shaymin', 1, xpForLevel(MAX_LEVEL - 1), BALANCE.eosExpLadderScale)).toBe(1);
    });

    it("Tiny Woods B1F pays a Lv 5 starter 10–69 XP a kill, by species, partner included", () => {
        const woods = getDungeonById('tiny-woods')!;
        // Lv 1 since the EoS opening (BALANCE.openingFloorLevelEase, 2026-12-06): Beach Cave's
        const level = dungeonEnemyLevel(woods, 1);
        expect(level).toBe(1);
        // EoS's full pace in the opening (BALANCE.openingExpPace, 2026-12-09); 4–28 at 0.4, the share before.
        const scale = dungeonExpLadderScale(woods);
        expect(scale).toBe(1);
        const yields = DUNGEON_SPAWN_TABLES['tiny-woods'].map(e => xpYield(e.species, level, xpForLevel(5), scale));
        expect(Math.min(...yields)).toBe(10);
        expect(Math.max(...yields)).toBe(69);
        // The owner's report (2026-11-03) was 2 XP of the 91; Wingull pays 49 now (19 at 0.4).
        expect(xpYield('Wingull', level, xpForLevel(5), scale)).toBe(49);
        expect(xpYield('Wingull', level, xpForLevel(5), 0.4)).toBe(19);
    });

    it('every human in the fight is paid in full by default (BALANCE.multiplayerXpShare)', () => {
        expect(BALANCE.multiplayerXpShare).toBe('full');
    });

    it('Exp. Elite is ×1.1 and Exp. Go-Getter no XP at all (turn-engine says ×2 and ×1.5)', () => {
        expect(iqXpMultiplier(leaderWith('Exp. Elite'))).toBe(1.1);
        expect(iqXpMultiplier(leaderWith('Exp. Go-Getter'))).toBe(1);
        expect(iqXpMultiplier(leaderWith('Exp. Elite', 'Exp. Go-Getter'))).toBe(1.1);
    });

    it('a bright café meal and Exp. Elite give the larger multiplier, never the product', () => {
        const meal = cafeMealXpMultiplier(1, 'bright');
        expect(meal).toBeGreaterThan(1);
        expect(cafeMealXpMultiplier(1.1, 'bright')).toBe(Math.max(1.1, meal));
        expect(cafeMealXpMultiplier(1.1, null)).toBe(1.1);
    });

    it('a level-up adds the growth delta and raises current HP by the max-HP gain, never healing', () => {
        const stats = { level: 10, hp: 5, maxHp: 30, atk: 20, def: 20, spAtk: 20, spDef: 20, speed: 20 } as EntityStats;
        const result = applyLevelUps(stats, 'Bulbasaur', 12);
        expect(result.levelsGained).toBe(2);
        expect(stats.hp).toBe(5 + result.hpGained);
        expect(stats.maxHp).toBe(30 + result.hpGained);
    });
});

// ═══ Doc 03 §1 and §4 facts this audit touched ═══

describe('doc 03 facts beside the odds', () => {
    it('Tiny Woods opens with Bidoof ×2, not ×4 (doc 03 done-list)', () => {
        expect(getDungeonById('tiny-woods')?.boss).toMatchObject({ species: 'Bidoof', count: 2 });
    });

    it('the roster is capped at BALANCE.rosterCap = 1000, not unbounded (doc 03 §4, rosterStorageCap)', () => {
        expect(BALANCE.rosterCap).toBe(1000);
        expect(BALANCE.rosterStorageCap).toBeLessThan(BALANCE.rosterCap);
    });

    it('xp-engine lives in shared/lib/xp-engine, not features/dungeon/lib/progression (doc 03 §5)', () => {
        expect(() => source('shared/lib/xp-engine/xp-engine.ts')).not.toThrow();
        expect(() => source('features/dungeon/lib/progression/xp-engine.ts')).toThrow();
    });
});
