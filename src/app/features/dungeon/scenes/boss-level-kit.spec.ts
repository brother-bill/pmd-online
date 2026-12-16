import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { BALANCE, getEnemyBpCap } from '../../../shared/config/balance.config';
import {
    bossUsesLevelKit,
    DUNGEON_REGISTRY,
    dungeonBossLevel,
    dungeonLevel,
    getDungeonById,
    type DungeonDef,
} from '../../../shared/config/dungeon-registry';
import { levelUpLearnset } from '../../../shared/lib/pokemon-data/pmd-learnset';
import { getPMDMove } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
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

    it('changes no other guardian: only Frosty Forest, Mt. Blaze and Western Cave carry the flag, and a swarm keeps the level kit', () => {
        // Moltres and Mewtwo joined Articuno on 2026-12-09 (owner, docs/audit/early-xp.md).
        const flagged = DUNGEON_REGISTRY.filter(def => def.boss.kit === 'level').map(def => def.id);
        expect(flagged).toEqual(['frosty-forest', 'mt-blaze', 'western-cave']);
        expect(bossUsesLevelKit({ count: 2 }, { crew: false, raid: true, pit: true })).toBe(true);
        expect(bossUsesLevelKit({}, { crew: false, raid: false, pit: false })).toBe(false);
    });
});

describe('Moltres and Mewtwo fight with their modern level kits (#6785)', () => {
    afterEach(() => vi.restoreAllMocks());

    // They are met at Lv 9 and 10 (`dungeonBossLevel`, eased two levels off
    // `bossLevel` by `BALANCE.openingBossLevelEase`). Their Explorers kits
    // there were Wing Attack / Ember / Fire Spin (Moltres) and Disable /
    // Confusion / Barrier (Mewtwo). Scarlet/Violet teaches Moltres Gust and
    // Leer at 1 and Ember at 5 (Safeguard not until 10), and Mewtwo
    // Confusion, Disable, Life Dew and Swift at 1 and Ancient Power at 8.
    // Within a level the list puts status moves first (Leer before Gust;
    // Disable, Life Dew, then Confusion, Swift), so Mewtwo's last four
    // distinct drop Disable (docs/audit/modern-learnsets.md §2.3).
    const KITS: { id: string; species: string; level: number; moves: string[] }[] = [
        { id: 'mt-blaze', species: 'Moltres', level: 9, moves: ['Leer', 'Gust', 'Ember'] },
        { id: 'western-cave', species: 'Mewtwo', level: 10, moves: ['Life Dew', 'Confusion', 'Swift', 'Ancient Power'] },
    ];

    for (const { id, species, level, moves } of KITS) {
        it(`${species} stands up at Lv ${level} knowing ${moves.join(', ')}`, async () => {
            const def = getDungeonById(id)!;
            expect(def.boss).toMatchObject({ species, kit: 'level' });
            const bossLv = dungeonBossLevel(def);
            expect(bossLv).toBe(level);
            const [boss] = await spawn(def, { level: bossLv });
            expect(boss.speciesName).toBe(species);
            expect(boss.moves).toEqual(moves);
        });
    }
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
