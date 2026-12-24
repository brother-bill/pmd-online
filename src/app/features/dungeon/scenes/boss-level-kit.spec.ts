import { afterEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EnemyAI } from '../lib/turn-system/enemy-ai';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import type { DungeonEntity, TurnEngineContext } from '../lib/turn-system/entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import { BALANCE, getEnemyBpCap } from '../../../shared/config/balance.config';
import {
    bossAttackKit,
    bossLevel,
    bossUsesLevelKit,
    bossPhasesOf,
    COSMOG_LINE_BOSS_KIT,
    DEOXYS_BOSS_KIT,
    DEOXYS_PHASES,
    DUNGEON_REGISTRY,
    dungeonBossLevel,
    dungeonLevel,
    getDungeonById,
    WESTERN_CAVE_MEWTWO_KIT,
    type DungeonDef,
} from '../../../shared/config/dungeon-registry';
import { pitBossLevel, pitDungeonLevel, pitSegmentDef, PIT_BOSS_INTERVAL } from '../../../shared/config/pit-config';
import { levelUpLearnset } from '../../../shared/lib/pokemon-data/pmd-learnset';
import { getPMDMove } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import { createEntityStats, getBossMoveset, getDefaultMoveset } from '../lib/turn-system/entity-stats-factory';
import { isMoveImplemented } from '../lib/turn-system/move-support';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { STORY_DESCENTS, storyDescentLevel } from '../../story/config/story-descents.config';
import { CHIME_BELL_MOVES, SKYREACH_BELL_ID, STORY_RUNS, storyRun } from '../../story/config/story-runs.config';

/**
 * Frosty Forest's Articuno, held to its level kit (owner 2026-12-06,
 * Discord: "hail plus a room-wide area attack feels unfair"). It used to
 * fight with `getBossMoveset`'s pick from the gen-9 learnset: Ancient Power,
 * Gust, Ice Shard and Powder Snow. Powder Snow keeps EoS's room range, and
 * the hail stays milder than EoS's, so neither changes.
 *
 * The level kit reads the modern list since #6785: Scarlet/Violet teaches
 * Articuno Gust and Mist at 1 and Powder Snow at 5, and Reflect next at 10,
 * so the guardian knows Gust, Mist and Powder Snow at the Lv 7 it is met at
 * (`dungeonBossLevel`, eased two levels by `BALANCE.openingBossLevelEase`),
 * in the list's order.
 *
 * Every guardian here spawns at `dungeonBossLevel`, which is what
 * `DungeonRunService.bossLevel` hands the boss floor outside a descent; the
 * uneased `bossLevel(dungeonLevel(index))` is a level the player never meets
 * (docs/audit/modern-learnsets.md §3).
 */

const FROSTY = getDungeonById('frosty-forest')!;
const LEVEL = dungeonBossLevel(FROSTY);

/** `spawnBosses` on a stand-in scene, as `boss-spawn-lifecycle.spec.ts` drives it. */
function spawn(def: DungeonDef, where: { raid?: boolean; pit?: boolean; level?: number; slots?: number; loadPokemon?: ReturnType<typeof vi.fn> } = {}): Promise<EnemyEntity[]> {
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => {
        const sprite = { scene: {}, destroy: vi.fn() };
        const shadow = { scene: {}, destroy: vi.fn() };
        return { sprite, shadow } as unknown as ReturnType<PMDAnimationDriver['initSprites']>;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => {});
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => {});
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        player: {},
        entityGrid: new EntityGrid(),
        bossArena: { bossSpawns: Array.from({ length: where.slots ?? 1 }, (_, i) => ({ x: 4 + i, y: 4 })) },
        run: {
            dungeon: () => def,
            runInstanceId: () => 'run-1',
            runSeed: () => 42,
            contentsRunSeed: () => 42,
            bossLevel: () => where.level ?? LEVEL,
            storyRun: () => storyRun(def.id),
            dl: () => dungeonLevel(def.index),
            isRaid: () => where.raid ?? false,
            isPit: () => where.pit ?? false,
            isActive: () => true,
        },
        dungeonTurnStore: { floorNumber: () => FROSTY.floors + 1 },
        session: { isActive: () => false },
        // A Pit or raid boss is shiny, and warms the shiny cue's sound
        battleSfx: { preload: vi.fn() },
        pokemonLoader: { loadPokemon: where.loadPokemon ?? vi.fn(async () => ({ getCurrentVariantId: () => '0000' })) },
    });
    return (scene as unknown as { bossFloor: BossFloor }).bossFloor.spawnBosses();
}

describe('Frosty Forest\'s Articuno fights with its level kit (owner 2026-12-06)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is a Lv 7 guardian whose registry row holds it to the level kit', () => {
        expect(FROSTY.boss).toMatchObject({ species: 'Articuno', kit: 'level' });
        expect(LEVEL).toBe(7);
    });

    it('stands up knowing Gust, Powder Snow and Mist: no Ancient Power, no Ice Shard', async () => {
        const [boss] = await spawn(FROSTY);
        expect(boss.speciesName).toBe('Articuno');
        expect(boss.moves).toEqual(['Mist', 'Gust', 'Powder Snow']);
    });

    it('knows only moves its level-up list has taught Articuno by its level', async () => {
        const [boss] = await spawn(FROSTY);
        const taught = (await levelUpLearnset('Articuno')).filter(([lv]) => lv <= LEVEL).map(([, move]) => move);
        expect(taught.length).toBeGreaterThan(0);
        for (const move of boss.moves) expect(taught).toContain(move);
    });

    it('keeps Powder Snow at EoS\'s range: every foe in the room', () => {
        expect(getPMDMove('Powder Snow')).toMatchObject({ range: 'room', target: 'enemy' });
    });

    it('chips with hail no harder than EoS (3 HP every 10 turns)', () => {
        // pmdsky-debug: BAD_WEATHER_DAMAGE on a 10-turn counter (balance.config's note).
        const eosPerTurn = 3 / 10;
        expect(BALANCE.damagingWeatherDamage / BALANCE.damagingWeatherTickEvery).toBeLessThanOrEqual(eosPerTurn);
    });

    it('keeps the guardian kit where Articuno is not Frosty Forest\'s own guardian', async () => {
        expect(bossUsesLevelKit(FROSTY.boss, { crew: true, raid: false, pit: false })).toBe(false);
        expect(bossUsesLevelKit(FROSTY.boss, { crew: false, raid: true, pit: false })).toBe(false);
        const [pit] = await spawn(FROSTY, { pit: true });
        expect(pit.moves).toContain('Ancient Power');
    });

    it('changes no other guardian: only Frosty Forest, Mt. Blaze and Western Cave carry a kit, and a swarm keeps the level kit', () => {
        // Moltres and Mewtwo joined Articuno on 2026-12-09 (owner, docs/audit/early-xp.md).
        const flagged = DUNGEON_REGISTRY.filter(def => def.boss.kit !== undefined).map(def => def.id);
        expect(flagged).toEqual(['frosty-forest', 'mt-blaze', 'western-cave']);
        expect(bossUsesLevelKit({ count: 2 }, { crew: false, raid: true, pit: true })).toBe(true);
        expect(bossUsesLevelKit({}, { crew: false, raid: false, pit: false })).toBe(false);
    });
});

describe('Moltres fights with its modern level kit (#6785), Mewtwo with its Explorers kit', () => {
    afterEach(() => vi.restoreAllMocks());

    // They are met at Lv 9 and 10 (`dungeonBossLevel`, eased two levels off
    // `bossLevel` by `BALANCE.openingBossLevelEase`). Their Explorers kits
    // there were Wing Attack / Ember / Fire Spin (Moltres) and Disable /
    // Confusion / Barrier (Mewtwo). Scarlet/Violet teaches Moltres Gust and
    // Leer at 1 and Ember at 5 (Safeguard not until 10). Within a level the
    // list puts status moves first, so Leer comes before Gust
    // (docs/audit/modern-learnsets.md §2.3).
    it('Moltres stands up at Lv 9 knowing Leer, Gust, Ember', async () => {
        const def = getDungeonById('mt-blaze')!;
        expect(def.boss).toMatchObject({ species: 'Moltres', kit: 'level' });
        const bossLv = dungeonBossLevel(def);
        expect(bossLv).toBe(9);
        const [boss] = await spawn(def, { level: bossLv });
        expect(boss.speciesName).toBe('Moltres');
        expect(boss.moves).toEqual(['Leer', 'Gust', 'Ember']);
    });

    // The modern list's Lv 10 kit (Life Dew, Confusion, Swift, Ancient
    // Power) took a played party's Western Cave clear to 76%; the registry
    // names the Explorers kit instead (doc 01, "Western Cave's Mewtwo
    // retuned", 2026-12-16).
    const WESTERN_CAVE = getDungeonById('western-cave')!;

    it('Mewtwo stands up at Lv 10 knowing Disable, Confusion, Barrier: no Swift, no Ancient Power, no Life Dew', async () => {
        expect(WESTERN_CAVE.boss).toMatchObject({ species: 'Mewtwo', kit: WESTERN_CAVE_MEWTWO_KIT });
        const bossLv = dungeonBossLevel(WESTERN_CAVE);
        expect(bossLv).toBe(10);
        const [boss] = await spawn(WESTERN_CAVE, { level: bossLv });
        expect(boss.speciesName).toBe('Mewtwo');
        expect(boss.moves).toEqual(['Disable', 'Confusion', 'Barrier']);
    });

    it('knows only moves the game plays, with one attack under the boss cap', async () => {
        const attacks = WESTERN_CAVE_MEWTWO_KIT.filter(move => (getPMDMove(move)?.basePower ?? 0) > 0);
        expect(attacks).toEqual(['Confusion']);
        for (const move of WESTERN_CAVE_MEWTWO_KIT) {
            const data = getPMDMove(move);
            expect(data, move).toBeDefined();
            expect(data!.basePower, move).toBeLessThanOrEqual(BALANCE.bossMoveBpCap);
            expect(isMoveImplemented(move), move).toBe(true);
        }
        // Disable and Confusion are still on the modern list at Lv 1. Barrier
        // is the Explorers list's Lv 8 move, which the modern list dropped.
        const modern = (await levelUpLearnset('Mewtwo')).filter(([lv]) => lv <= dungeonBossLevel(WESTERN_CAVE)).map(([, move]) => move);
        expect(WESTERN_CAVE_MEWTWO_KIT.filter(move => !modern.includes(move))).toEqual(['Barrier']);
    });

    it('keeps the guardian kit in the Pit, where the level kit never held', async () => {
        const [pit] = await spawn(WESTERN_CAVE, { pit: true, level: dungeonBossLevel(WESTERN_CAVE) });
        expect(pit.moves).not.toEqual([...WESTERN_CAVE_MEWTWO_KIT]);
    });
});

describe('every story boss and every Pit guardian has an attack its AI uses (owner 2026-12-24)', () => {
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    interface Fight {
        name: string;
        species: string;
        moves: readonly string[];
        level: number;
        dl: number;
        /** The body's own flag, as the boss floor set it. */
        ignoresPowerCap?: boolean;
    }

    /** The kit attacks the boss AI picks beside a target, over 120 turns of a fixed roll sequence. */
    function attacksUsed({ species, moves, level, dl, ignoresPowerCap }: Fight): string[] {
        const body = (id: string, over: Partial<DungeonEntity>): DungeonEntity => ({
            id,
            speciesName: species,
            pokemonId: '0000',
            position: { x: 5, y: 5 },
            direction: 'right',
            stats: createEntityStats(over.speciesName ?? species, level),
            moves: [...moves],
            isPlayer: false,
            isAlly: false,
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
            ...over,
        });
        const boss = body('boss-0', { isBoss: true, ignoresPowerCap });
        const target = body('player', { speciesName: 'Charizard', position: { x: 6, y: 5 }, isPlayer: true, moves: ['Tackle'] });
        const grid = new EntityGrid();
        grid.add(boss);
        grid.add(target);
        const context = {
            isWalkable: () => true,
            isWalkableFor: () => true,
            getEntityAt: (at: GridPosition) => grid.getAt(at),
            getEntitiesById: (id: string) => [boss, target].find(e => e.id === id),
            getDungeonLevel: () => dl,
            canMoveTo: (_entity: DungeonEntity, at: GridPosition) => !grid.getAt(at),
            canEntityUseMove: () => true,
            // The boss and its target share a 9x9 room.
            getRoomIndex: ({ x, y }: GridPosition) => (x >= 1 && x < 10 && y >= 1 && y < 10 ? 0 : 0xff),
        } as unknown as TurnEngineContext;
        setGameplayRng(mulberry32(7));
        const used = new Set<string>();
        for (let turn = 0; turn < 120; turn++) {
            const action = EnemyAI.decide(boss, context);
            const move = action.type === 'attack' ? action.moveName : undefined;
            if (move && moves.includes(move) && getPMDMove(move).category !== 'Status' && isMoveImplemented(move)) used.add(move);
        }
        return [...used];
    }

    const withoutAttack = (fights: readonly Fight[]): string[] =>
        fights.filter(fight => attacksUsed(fight).length === 0).map(fight => fight.name);

    /** `spawnBosses`' own body or bodies for a registry row or a story run. */
    async function stand(def: DungeonDef, dl: number, level: number, where: { pit?: boolean; slots?: number } = {}): Promise<Fight[]> {
        // A forme's tint and nameplate need a real sprite; its kit does not.
        vi.spyOn(EnemyEntity.prototype, 'dressAsForme').mockImplementation(() => {});
        const bosses = await spawn(def, { ...where, level });
        expect(bosses.length, def.id).toBeGreaterThan(0);
        return bosses.map(boss => ({ name: `${def.id}: ${boss.speciesName}`, species: boss.speciesName, moves: boss.moves, level, dl, ignoresPowerCap: boss.ignoresPowerCap }));
    }

    const COSMOG = getDungeonById('sky-peak-7th-pass')!;
    const COSMOEM = getDungeonById('spacial-cliffs')!;
    const METEOR = getDungeonById('meteor-cave')!;
    /** The first floor each registry dungeon's guardian is a trial on; the Pit repeats them from there. */
    const trials = new Map<string, { def: DungeonDef; floor: number }>();
    for (let n = 1; n <= DUNGEON_REGISTRY.length; n++) {
        const floor = n * PIT_BOSS_INTERVAL;
        const def = pitSegmentDef(floor);
        if (!trials.has(def.id)) trials.set(def.id, { def, floor });
    }

    it('in every dungeon of the registry, each forme included', async () => {
        const fights: Fight[] = [];
        for (const def of DUNGEON_REGISTRY) {
            const level = dungeonBossLevel(def);
            const dl = dungeonLevel(def.index);
            fights.push(...(await stand(def, dl, level)));
            for (const forme of (def.boss.phases ?? []).slice(1)) {
                // As `standForme` builds a later forme (`boss-forme-phases.spec.ts` drives it).
                const attacks = bossAttackKit(def.boss, forme, { pit: false });
                const moves = attacks ?? await getBossMoveset(forme, level, 9, Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dl)));
                fights.push({ name: `${def.id}: ${forme}`, species: forme, moves, level, dl, ignoresPowerCap: !!attacks });
            }
        }
        expect(fights.length).toBeGreaterThan(DUNGEON_REGISTRY.length);
        expect(withoutAttack(fights)).toEqual([]);
    });

    it('in every story run and story descent, each crew member included', async () => {
        const fights: Fight[] = [];
        for (const run of Object.values(STORY_RUNS)) {
            const stood = await stand(run.def, dungeonLevel(run.def.index), dungeonBossLevel(run.def), { slots: run.crew.length });
            expect(stood.map(fight => fight.species)).toEqual(run.crew.map(member => member.species));
            fights.push(...stood);
        }
        for (const descent of STORY_DESCENTS) {
            const dl = storyDescentLevel(descent);
            const level = bossLevel(dl);
            const guardian = getDungeonById(descent.dungeonId)!.boss.species;
            for (const species of descent.crew?.map(member => member.species) ?? [guardian]) {
                const moves = await getBossMoveset(species, level, 9, Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dl)));
                fights.push({ name: `${descent.beat}: ${species}`, species, moves, level, dl });
            }
        }
        expect(withoutAttack(fights)).toEqual([]);
    });

    it('on every Pit trial', async () => {
        const fights: Fight[] = [];
        for (const { def, floor } of trials.values()) {
            fights.push(...(await stand(def, pitDungeonLevel(floor), pitBossLevel(floor), { pit: true })));
        }
        expect(withoutAttack(fights)).toEqual([]);
    });

    it('names the attacks for exactly the guardians whose own kit gives them none', async () => {
        const without: Fight[] = [];
        for (const def of DUNGEON_REGISTRY) {
            if (bossUsesLevelKit(def.boss, { crew: false, raid: false, pit: false })) continue;
            const level = dungeonBossLevel(def);
            const dl = dungeonLevel(def.index);
            for (const species of bossPhasesOf(def.boss) ?? [def.boss.species]) {
                const moves = await getBossMoveset(species, level, 9, Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dl)));
                const fight = { name: species, species, moves, level, dl };
                if (attacksUsed(fight).length === 0) without.push(fight);
            }
        }
        const named = DUNGEON_REGISTRY.flatMap(def =>
            (bossPhasesOf(def.boss) ?? [def.boss.species]).filter(species => bossAttackKit(def.boss, species, { pit: false })));
        expect(without.map(fight => fight.name)).toEqual([...DEOXYS_PHASES, 'Cosmog', 'Cosmoem']);
        expect(named).toEqual([...DEOXYS_PHASES, 'Cosmog', 'Cosmoem']);
    });

    it('Cosmog and Cosmoem use all four attacks, in their own dungeons and in the Pit', async () => {
        const trial = trials.get(COSMOG.id)!;
        expect(trial.floor).toBe(300);
        expect(trials.has(COSMOEM.id)).toBe(false); // no trial floor lands on its segment
        const fights = [
            ...(await stand(COSMOG, dungeonLevel(COSMOG.index), dungeonBossLevel(COSMOG))),
            ...(await stand(COSMOEM, dungeonLevel(COSMOEM.index), dungeonBossLevel(COSMOEM))),
            ...(await stand(COSMOG, pitDungeonLevel(trial.floor), pitBossLevel(trial.floor), { pit: true })),
        ];
        expect(fights.map(fight => fight.species)).toEqual(['Cosmog', 'Cosmoem', 'Cosmog']);
        for (const fight of fights) {
            expect(fight.moves, fight.name).toEqual([...COSMOG_LINE_BOSS_KIT]);
            expect(attacksUsed(fight).sort(), fight.name).toEqual([...COSMOG_LINE_BOSS_KIT].sort());
        }
    });

    it('changes only their moves: level and stats are the species\' own, and one that joins keeps its own moves', async () => {
        for (const def of [COSMOG, COSMOEM]) {
            const level = dungeonBossLevel(def);
            const [boss] = await spawn(def, { level });
            const plain = createEntityStats(def.boss.species, level);
            for (const stat of ['level', 'atk', 'def', 'spAtk', 'spDef'] as const) expect(boss.stats[stat], stat).toBe(plain[stat]);
            // What `offerBoss` and the Pit's prize hand the roster.
            const joins = await getDefaultMoveset(def.boss.species, level);
            expect(joins).toContain('Teleport');
            for (const move of COSMOG_LINE_BOSS_KIT) expect(joins).not.toContain(move);
        }
        expect(bossAttackKit(COSMOG.boss, 'Cosmoem', { pit: false })).toBeUndefined();
    });

    it('Deoxys uses Knock Off and Psyshock at Meteor Cave in every forme, over the 60 the cap leaves everybody else', async () => {
        const level = dungeonBossLevel(METEOR);
        const dl = dungeonLevel(METEOR.index);
        const cap = Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dl));
        expect(cap).toBe(60);
        const [defense] = await stand(METEOR, dl, level);
        expect(defense).toMatchObject({ species: 'Deoxys-Defense', moves: [...DEOXYS_BOSS_KIT], ignoresPowerCap: true });
        for (const species of DEOXYS_PHASES) {
            const fight = { ...defense, name: species, species };
            expect(attacksUsed(fight).sort(), species).toEqual([...DEOXYS_BOSS_KIT].sort());
            // The same moves on a body without the row's exemption are refused, as for any other boss there.
            expect(attacksUsed({ ...fight, ignoresPowerCap: false }), species).toEqual([]);
        }
        for (const move of DEOXYS_BOSS_KIT) {
            expect(getPMDMove(move).basePower, move).toBeGreaterThan(cap);
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('lifts the power cap for no boss without a named attack list', async () => {
        const lifted: string[] = [];
        for (const def of DUNGEON_REGISTRY) {
            const fights = await stand(def, dungeonLevel(def.index), dungeonBossLevel(def));
            if (fights.some(fight => fight.ignoresPowerCap)) lifted.push(def.id);
        }
        expect(lifted).toEqual(['meteor-cave', 'sky-peak-7th-pass', 'spacial-cliffs']);
    });

    it('leaves Deoxys\'s Pit trial and a Deoxys that joins as they were', async () => {
        const trial = trials.get(METEOR.id)!;
        const level = pitBossLevel(trial.floor);
        const [pit] = await stand(METEOR, pitDungeonLevel(trial.floor), level, { pit: true });
        expect(pit.moves).toEqual(await getBossMoveset('Deoxys-Defense', level, 9, Infinity));
        expect(pit.moves).toContain('Hyper Beam');
        expect(pit.ignoresPowerCap).toBe(false);
        // What `offerBoss` hands the roster.
        expect(await getDefaultMoveset('Deoxys', dungeonBossLevel(METEOR))).toEqual(['Teleport', 'Taunt', 'Knock Off', 'Psyshock']);
    });

    it('are four attacks the game plays that Lunala learns by level, at least one of them ranged', async () => {
        const lunala = (await levelUpLearnset('Lunala')).map(([, move]) => move);
        expect(COSMOG_LINE_BOSS_KIT).toHaveLength(4);
        for (const move of COSMOG_LINE_BOSS_KIT) {
            expect(getPMDMove(move).category, move).not.toBe('Status');
            expect(isMoveImplemented(move), move).toBe(true);
            expect(lunala, move).toContain(move);
        }
        expect(COSMOG_LINE_BOSS_KIT.some(move => getPMDMove(move).range === 'front-10')).toBe(true);
    });
});

describe('Chime rings Heal Bell under the Skyreach bell (doc 70 §14 item 8)', () => {
    afterEach(() => vi.restoreAllMocks());

    const SKYREACH = STORY_RUNS[SKYREACH_BELL_ID].def;
    const CHIME_LEVEL = dungeonBossLevel(SKYREACH);

    it('fights with its fixed kit, Heal Bell in it, in place of the generic boss kit', async () => {
        const loadPokemon = vi.fn(async () => ({ getCurrentVariantId: () => '0000' }));
        const [chime] = await spawn(SKYREACH, { level: CHIME_LEVEL, loadPokemon });
        expect(chime.speciesName).toBe('Chimecho');
        expect(chime.moves).toEqual([...CHIME_BELL_MOVES]);
        expect(chime.moves).toContain('Heal Bell');
        // Its sprite set is the kit's, so Heal Bell plays its own animation.
        expect(loadPokemon).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            'Chimecho',
            expect.objectContaining({ animations: animationsForMoves(CHIME_BELL_MOVES) }),
        );
    });

    it('knows only moves that exist, from Chimecho\'s own learnset, under the run\'s boss BP cap', async () => {
        const learnset = (await levelUpLearnset('Chimecho')).map(([, move]) => move);
        const cap = Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dungeonLevel(SKYREACH.index)));
        expect(CHIME_BELL_MOVES).toHaveLength(4);
        for (const move of CHIME_BELL_MOVES) {
            const data = getPMDMove(move);
            expect(data, move).toBeDefined();
            expect(data!.basePower, move).toBeLessThanOrEqual(cap);
            expect(learnset, move).toContain(move);
        }
    });

    it('leaves every other crew on the generic kit', () => {
        for (const [id, run] of Object.entries(STORY_RUNS)) {
            for (const member of run.crew) {
                if (id === SKYREACH_BELL_ID) continue;
                expect(member.moves, `${id} ${member.species}`).toBeUndefined();
            }
        }
    });
});
