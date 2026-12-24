import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { BALANCE, getEnemyBpCap } from '../../../shared/config/balance.config';
import {
    bossPitKit,
    bossUsesLevelKit,
    COSMOG_PIT_KIT,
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
import { getBossMoveset, getDefaultMoveset } from '../lib/turn-system/entity-stats-factory';
import { isMoveImplemented } from '../lib/turn-system/move-support';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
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
function spawn(def: DungeonDef, where: { raid?: boolean; pit?: boolean; level?: number; loadPokemon?: ReturnType<typeof vi.fn> } = {}): Promise<EnemyEntity[]> {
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
        bossArena: { bossSpawns: [{ x: 4, y: 4 }] },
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

describe('every Pit trial has an attack (owner 2026-12-24)', () => {
    afterEach(() => vi.restoreAllMocks());

    const isAttack = (move: string) => getPMDMove(move).category !== 'Status' && isMoveImplemented(move);
    /** The first floor each registry dungeon's guardian is a trial on; the Pit repeats them from there. */
    const trials = new Map<string, { def: DungeonDef; floor: number }>();
    for (let n = 1; n <= DUNGEON_REGISTRY.length; n++) {
        const floor = n * PIT_BOSS_INTERVAL;
        const def = pitSegmentDef(floor);
        if (!trials.has(def.id)) trials.set(def.id, { def, floor });
    }
    const COSMOG = getDungeonById('sky-peak-7th-pass')!;

    it('names a Pit kit for exactly the trials whose own kit holds no attack', async () => {
        const without: string[] = [];
        for (const { def, floor } of trials.values()) {
            const level = pitBossLevel(floor);
            const cap = Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(pitDungeonLevel(floor)));
            const kit = bossUsesLevelKit(def.boss, { crew: false, raid: false, pit: true })
                ? await getDefaultMoveset(def.boss.species, level)
                : await getBossMoveset(def.boss.species, level, 9, cap);
            if (!kit.some(isAttack)) without.push(def.boss.species);
        }
        const named = [...trials.values()].filter(({ def }) => bossPitKit(def.boss, def.boss.species, { pit: true }));
        expect(without).toEqual(['Cosmog']);
        expect(named.map(({ def }) => def.boss.species)).toEqual(without);
    });

    it('Cosmog stands on floor 300 with its Pit kit', async () => {
        const trial = trials.get(COSMOG.id)!;
        expect(trial.floor).toBe(300);
        const [boss] = await spawn(COSMOG, { pit: true, level: pitBossLevel(trial.floor) });
        expect(boss.speciesName).toBe('Cosmog');
        expect(boss.moves).toEqual([...COSMOG_PIT_KIT]);
    });

    it('keeps the kit out of its own dungeon and off any other body', async () => {
        const [boss] = await spawn(COSMOG, { level: dungeonBossLevel(COSMOG) });
        expect(boss.moves).toEqual(['Teleport']);
        expect(bossPitKit(COSMOG.boss, 'Cosmog', { pit: false })).toBeUndefined();
        expect(bossPitKit(COSMOG.boss, 'Cosmoem', { pit: true })).toBeUndefined();
    });

    it('is four attacks the game plays that Lunala learns by level, at least one of them ranged', async () => {
        const lunala = (await levelUpLearnset('Lunala')).map(([, move]) => move);
        expect(COSMOG_PIT_KIT).toHaveLength(4);
        for (const move of COSMOG_PIT_KIT) {
            expect(isAttack(move), move).toBe(true);
            expect(lunala, move).toContain(move);
        }
        expect(COSMOG_PIT_KIT.some(move => getPMDMove(move).range === 'front-10')).toBe(true);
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
