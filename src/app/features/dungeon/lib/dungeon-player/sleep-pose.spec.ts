import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { DUNGEON_ACTOR_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { TrapType } from '../../../../shared/config/trap-table';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import { DungeonPlayer } from './dungeon-player';
import { EnemyEntity } from '../turn-system/enemy-entity';
import { PlayerEntityAdapter } from '../turn-system/player-entity-adapter';
import { StatusEngine } from '../turn-system/status-engine';
import { TrapEffectHandler } from '../turn-system/trap-effect-handler';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import type { EntityStatus, TurnEngineContext } from '../turn-system/entity-types';
import { reconcilePeerStatusRigs, type GhostAnchor } from '../badges/peer-status-rigs';
import type { StatusBadgeRig } from '../badges/status-badge-rig';

/**
 * The sleep pose (owner playtest 2026-10-07): a Wartortle that stepped on a
 * Sleep Trap stood there in its idle pose. Nothing had ever asked the driver
 * for Sleep — the status engine redrew the badge row and that was all.
 *
 * `PMDAnimationDriver.setAsleep` makes every idle the sleep pose while the
 * sleep family holds, and `updateStatusIndicator` (the one call every apply,
 * expiry, cure, wake and floor change already makes, on every screen) sets
 * it. These pin, in order: the driver's half; every way into and out of
 * sleep, through the real status engine, on a real `EnemyEntity`; the
 * leader, including the swing lock a pose must never strand; and the co-op
 * mirror — an enemy on a non-host screen, and a teammate's ghost.
 *
 * Wartortle's real Sleep sheet is drawn facing `down` only (every Sleep on
 * the CDN is, 2026-10-07 audit), so the fixture's is too.
 */

const ANIMS = ['Idle', 'Walk', 'Attack', 'Hurt', 'Sleep'];
const DOWN_ONLY = ['Sleep', 'EventSleep', 'Laying'];

async function body(
    anims: readonly string[] = ANIMS,
    load: readonly string[] | undefined = DUNGEON_ACTOR_ANIMATIONS,
): Promise<{
    fake: FakePhaserScene;
    manager: PokemonSpriteManager;
    driver: PMDAnimationDriver;
    sprite: FakeSprite;
    key: (name: string, direction: Direction8) => string;
}> {
    const manifest = makeSpriteManifest(anims, { id: '0008', name: 'Wartortle' });
    const animations = manifest.variants['0000'].animations as Record<
        string,
        { available_directions?: string[] }
    >;
    for (const name of DOWN_ONLY) {
        if (animations[name]) animations[name] = { ...animations[name], available_directions: ['down'] };
    }
    const fake = fakePhaserScene(manifest);
    // `EnemyEntity` asks the camera whether a flash is worth drawing.
    Object.assign(fake.scene, { cameras: { main: undefined } });
    const manager = new PokemonSpriteManager(fake.scene, '0008', { animations: load });
    manager.preloadManifest();
    fake.scene.load.start();
    await manager.initialize();
    const driver = new PMDAnimationDriver(fake.scene, manager);
    const { sprite } = driver.initSprites(0, 0);
    return {
        fake,
        manager,
        driver,
        sprite: sprite as unknown as FakeSprite,
        key: (name, direction) => manager.getAnimationKey(name, direction),
    };
}

const last = (sprite: FakeSprite) => sprite.played[sprite.played.length - 1];

describe('PMDAnimationDriver.setAsleep', () => {
    it('lies down the moment sleep lands, looping, in the one direction Sleep is drawn', async () => {
        const { driver, sprite, key } = await body();
        driver.setIdle('left');

        driver.setAsleep(true);

        expect(last(sprite)).toBe(key('Sleep', 'down'));
        expect(sprite.playConfig).toEqual({ key: key('Sleep', 'down'), repeat: -1 });
        expect(driver.isAsleep).toBe(true);
    });

    it('makes every idle the sleep pose, without restarting the one already playing', async () => {
        const { driver, sprite } = await body();
        driver.setAsleep(true);
        const played = sprite.played.length;

        driver.setIdle('left');
        driver.setIdle('left');
        driver.setAsleep(true);

        expect(sprite.played.length).toBe(played);
    });

    it('stands back up in Idle, facing the way it faced before it fell asleep', async () => {
        const { driver, sprite, key } = await body();
        driver.setIdle('up-left');
        driver.setAsleep(true);

        driver.setAsleep(false);

        expect(last(sprite)).toBe(key('Idle', 'up-left'));
    });

    it('a hit while asleep plays Hurt and goes back to SLEEP, not to idle', async () => {
        const { driver, sprite, key } = await body();
        driver.setAsleep(true);

        driver.playNamed('Hurt', 'left');
        expect(last(sprite)).toBe(key('Hurt', 'left'));
        driver.setIdle('left'); // what every flash ends with

        expect(last(sprite)).toBe(key('Sleep', 'down'));
    });

    it('never cuts a one-shot short: the swing ends, THEN the body lies down', async () => {
        const { driver, sprite, key } = await body();
        driver.playAttack('right');

        driver.setAsleep(true);
        // Whoever started the swing waits on its animationcomplete; replacing
        // it would be the stuck swing lock of 2026-10-06.
        expect(last(sprite)).toBe(key('Attack', 'right'));

        driver.setIdle('right'); // the swing's own end
        expect(last(sprite)).toBe(key('Sleep', 'down'));
    });

    it('stops a walk where it is', async () => {
        const { driver, sprite, key } = await body();
        driver.playWalk('left');

        driver.setAsleep(true);

        expect(last(sprite)).toBe(key('Sleep', 'down'));
    });

    it('is loaded with every dungeon combatant, so the first nap needs no fetch', async () => {
        const { manager } = await body();
        expect(DUNGEON_ACTOR_ANIMATIONS).toContain('Sleep');
        expect(manager.getAnimationNames()).toContain('Sleep');
    });
});

describe('the sleep pose on a sheet without Sleep (the documented fallback)', () => {
    it('lies down in EventSleep, which the combatant set loads in its place', async () => {
        const { driver, sprite, manager, key } = await body(['Idle', 'Walk', 'Hurt', 'EventSleep', 'Laying']);
        expect(manager.getAnimationNames()).toContain('EventSleep');
        expect(manager.getAnimationNames()).not.toContain('Laying');

        driver.setAsleep(true);

        expect(last(sprite)).toBe(key('EventSleep', 'down'));
    });

    it('then in Laying', async () => {
        const { driver, sprite, key } = await body(['Idle', 'Walk', 'Hurt', 'Laying']);
        driver.setAsleep(true);
        expect(last(sprite)).toBe(key('Laying', 'down'));
    });

    it('and with none of them, rests in its ordinary Idle and fetches nothing', async () => {
        const { driver, sprite, manager, key } = await body(['Idle', 'Walk', 'Hurt']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        driver.setIdle('left');

        driver.setAsleep(true);
        driver.setIdle('left');

        expect(last(sprite)).toBe(key('Idle', 'left'));
        expect(upgrade).not.toHaveBeenCalled();
    });

    it('a sprite loaded without its sleep art fetches it and lies down when it lands', async () => {
        const { driver, sprite, manager, key } = await body(ANIMS, ['Idle', 'Walk']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        driver.setIdle('left');

        driver.setAsleep(true);
        expect(upgrade).toHaveBeenCalledWith(['Sleep']);
        await Promise.all(upgrade.mock.results.map(result => result.value));

        expect(last(sprite)).toBe(key('Sleep', 'down'));
    });
});

/** A wild Wartortle on a real driver, and a status engine whose rolls the spec picks. */
async function wildSleeper() {
    const parts = await body();
    let roll = 0.9;
    const engine = new StatusEngine(() => roll);
    const enemy = new EnemyEntity(
        'enemy-0', 'Wartortle', '0008', { x: 3, y: 3 }, parts.fake.scene, parts.driver,
        createEntityStats('Wartortle', 10), ['Tackle'],
    );
    // The entity builds its own body (`initSprites` again): body last, shadow before it.
    const sprite = parts.fake.sprites[parts.fake.sprites.length - 1];
    enemy.direction = 'left';
    parts.driver.setIdle('left');
    const context = { addMessage: () => undefined } as unknown as TurnEngineContext;
    const traps = new TrapEffectHandler({} as never, engine);
    return {
        ...parts,
        sprite,
        engine,
        enemy,
        context,
        traps,
        setRoll: (value: number) => void (roll = value),
        asleepPose: () => last(sprite) === parts.key('Sleep', 'down'),
        idlePose: () => last(sprite) === parts.key('Idle', 'left'),
    };
}

describe('every way into sleep, and every way out, on a real EnemyEntity', () => {
    it('a Sleep Trap lays the pose, and the sleep running out stands it up', async () => {
        const w = await wildSleeper();
        w.traps.applyTrapEffect(TrapType.Slumber, w.enemy, w.context);
        expect(w.asleepPose()).toBe(true);

        for (let turn = 0; turn < 20 && w.enemy.statuses?.some(s => s.type === 'sleep'); turn++) {
            w.engine.tick(w.enemy);
            // Still asleep between ticks: a turn spent asleep is a 'wait'.
            if (w.enemy.statuses?.some(s => s.type === 'sleep')) {
                await w.enemy.executeAction({ type: 'wait' }, w.context);
                expect(w.asleepPose()).toBe(true);
            }
        }
        expect(w.idlePose()).toBe(true);
    });

    it('a hit that does not wake it flashes Hurt and lies back down', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.setRoll(0.99); // the wake roll fails
        w.engine.onDamaged(w.enemy);

        await w.enemy.playDamageFlash();

        expect(w.sprite.played).toContain(w.key('Hurt', 'left'));
        expect(w.asleepPose()).toBe(true);
    });

    it('a hit that wakes it flashes Hurt and stands up', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.setRoll(0); // the wake roll succeeds
        w.engine.onDamaged(w.enemy);
        expect(w.idlePose()).toBe(true);

        await w.enemy.playDamageFlash();

        expect(last(w.sprite)).toBe(w.key('Idle', 'left'));
    });

    it('a cure (Heal Seed, a berry) stands it up', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.engine.cure(w.enemy, 'sleep');
        expect(w.idlePose()).toBe(true);
    });

    it('a Wonder Tile stands it up', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.traps.applyTrapEffect(TrapType.WonderTile, w.enemy, w.context);
        expect(w.idlePose()).toBe(true);
    });

    it('a floor change stands it up', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.engine.clearAll(w.enemy);
        expect(w.idlePose()).toBe(true);
    });

    it('Uproar (Sleepless) stands it up', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.engine.apply(w.enemy, 'sleepless');
        expect(w.idlePose()).toBe(true);
    });

    it('a nap (Rest) holds the pose until its full heal wakes it', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'napping');
        expect(w.asleepPose()).toBe(true);
        for (let turn = 0; turn < 20 && w.enemy.statuses?.some(s => s.type === 'napping'); turn++) {
            w.engine.tick(w.enemy);
        }
        expect(w.idlePose()).toBe(true);
    });

    it('a nightmare replaces the sleep without standing the sleeper up in between', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        const played = w.sprite.played.length;

        w.engine.apply(w.enemy, 'nightmare');

        expect(w.enemy.statuses?.map(s => s.type)).toEqual(['nightmare']);
        expect(w.sprite.played.length).toBe(played);
        expect(w.asleepPose()).toBe(true);
    });

    it('a yawn is drawn by its badge alone; the sleep it ends in lies down', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'yawn');
        expect(w.idlePose()).toBe(true);

        for (let turn = 0; turn < 20 && !w.enemy.statuses?.some(s => s.type === 'sleep'); turn++) {
            w.engine.tick(w.enemy);
        }
        expect(w.enemy.statuses?.map(s => s.type)).toContain('sleep');
        expect(w.asleepPose()).toBe(true);
    });

    it('the enemy phase settling every body (returnToIdle) keeps a sleeper asleep', async () => {
        const w = await wildSleeper();
        w.engine.apply(w.enemy, 'sleep');
        w.enemy.returnToIdle();
        expect(w.asleepPose()).toBe(true);
    });
});

/**
 * The leader: `DungeonPlayer`'s own walker, built the way the swing-lock spec
 * builds it (no input, no RxJS loop), on a real driver.
 */
async function sleepingLeader() {
    const parts = await body();
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        sprite: parts.sprite,
        shadow: parts.fake.sprites[0],
        scene: parts.fake.scene,
        animationDriver: parts.driver,
        currentGridPosition: { x: 3, y: 3 },
        currentDirection: 'right',
        isMoving: false,
        isAttacking: false,
        currentActionName: null,
        turnLocked: false,
        asleep: false,
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as Record<string, unknown> & {
        onAnimationComplete(animation: unknown): void;
    };
    const adapter = new PlayerEntityAdapter(player, 'Wartortle', '0008', 10);
    const engine = new StatusEngine(() => 0.9);
    parts.driver.setIdle('right');
    return { ...parts, player, priv, adapter, engine };
}

describe('the leader', () => {
    it('lies down when sleep lands and stands up, facing the same way, when it ends', async () => {
        const l = await sleepingLeader();
        l.engine.apply(l.adapter, 'sleep');
        expect(last(l.sprite)).toBe(l.key('Sleep', 'down'));

        l.engine.cure(l.adapter, 'sleep');
        expect(last(l.sprite)).toBe(l.key('Idle', 'right'));
    });

    it('a hit while asleep flashes Hurt and lies back down', async () => {
        const l = await sleepingLeader();
        l.engine.apply(l.adapter, 'sleep');

        await l.player.playDamageFlash();

        expect(l.sprite.played).toContain(l.key('Hurt', 'right'));
        expect(last(l.sprite)).toBe(l.key('Sleep', 'down'));
    });

    it('sleep landing mid-swing lets the swing finish and free the lock, then lies down', async () => {
        const l = await sleepingLeader();
        const completed = vi.fn();
        l.player.onTurnActionComplete = completed;
        l.player.useMove('Attack');
        expect(l.priv['isAttacking']).toBe(true);

        l.engine.apply(l.adapter, 'sleep'); // an Effect Spore, say
        expect(last(l.sprite)).toBe(l.key('Attack', 'right'));

        l.sprite.anims.isPlaying = false;
        l.priv.onAnimationComplete({}); // Phaser's animationcomplete for the swing

        expect(completed).toHaveBeenCalledOnce();
        expect(l.priv['isAttacking']).toBe(false);
        expect(last(l.sprite)).toBe(l.key('Sleep', 'down'));
        expect(l.player.releaseStaleActionLock()).toBe(false);
    });
});

describe('co-op: the pose follows the replicated status on every screen', () => {
    it('an enemy on a non-host screen lies down with the host\'s sleep and stands up when it ends', async () => {
        const w = await wildSleeper();
        const store = {
            syncEntities: vi.fn(),
            addMessage: vi.fn(),
            turnNumber: () => 1,
        };
        const player = {
            id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
            position: { x: 1, y: 1 }, direction: 'down',
            stats: createEntityStats('Pikachu', 10), moves: ['Tackle'],
            isPlayer: true, isAlly: false, statuses: [] as EntityStatus[],
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
        };
        const grid = new EntityGrid();
        const turns = new TurnEngine(
            store as never, grid, { getTileAt: () => null } as never, player as never,
            { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
        );
        grid.add(w.enemy);
        turns.setEnemies([w.enemy]);
        turns.puppetEnemyPhase = () => true;

        // The host's Hypnosis, as its enemyEffectSet lands here…
        turns.applyReplicatedEnemyEffect(w.enemy.id, ['sleep'], {}, { quiet: true });
        expect(w.asleepPose()).toBe(true);

        // …and the host's round-end report that it wore off (#704).
        turns.endReplicatedEnemyStatuses(w.enemy.id, ['sleep']);
        expect(w.idlePose()).toBe(true);
    });

    it('a teammate\'s ghost lies down with the sleep its presence reports, and stands up without it', async () => {
        const { fake, driver, sprite, key } = await body();
        driver.setIdle('up');
        const ghosts = new Map<string, GhostAnchor>([
            ['peer-a', { sprite: sprite as unknown as GhostAnchor['sprite'], driver }],
        ]);
        const rigs = new Map<string, StatusBadgeRig>();
        const makeRig = (_scene: unknown, anchor: unknown) =>
            ({
                anchor,
                setStatuses: vi.fn(),
                setStatStages: vi.fn(),
                setVisible: vi.fn(),
                destroy: vi.fn(),
            }) as unknown as StatusBadgeRig;
        const reconcile = (st: string) =>
            reconcilePeerStatusRigs(fake.scene, ghosts, [{ peerId: 'peer-a', st }], rigs, makeRig);

        reconcile('burn,sleep');
        expect(last(sprite)).toBe(key('Sleep', 'down'));
        // Presence repeats every frame; the pose does not restart.
        const played = sprite.played.length;
        reconcile('burn,sleep');
        expect(sprite.played.length).toBe(played);

        reconcile('burn');
        expect(last(sprite)).toBe(key('Idle', 'up'));
    });
});
