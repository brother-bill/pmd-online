import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';
import { fakeBadgeScene } from './badge-scene.fake';
import {
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { TrapType } from '../../../../shared/config/trap-table';
import { CombatResolver } from '../turn-system/combat-resolver';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { EnemyEntity } from '../turn-system/enemy-entity';
import { StatusEngine } from '../turn-system/status-engine';
import { TrapEffectHandler } from '../turn-system/trap-effect-handler';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from '../turn-system/entity-types';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { provideBadgeSheets } from './badge-sheets';
import { pushLog } from '../../../../../testing/log-text';

/**
 * What makes a badge appear (design doc 30 §3.1, A2).
 *
 * `status-badge-rig.spec.ts` drives the rig directly. This one drives the
 * two callers that were wired up for it, because "the rig can draw an arrow"
 * and "anything ever asks it to" are different claims:
 *
 *  - the combat resolver reports only the stages that ACTUALLY moved, so a
 *    drop that clamped prints "won't go lower!" and draws nothing;
 *  - an enemy reads its own AI memory for the "!" / "?" edges, and marks
 *    confusion once per bout rather than once per turn.
 *
 * The enemy half goes through `provideBadgeSheets` — the seam the dungeon
 * scene uses — so the handoff that gives fourteen construction sites their
 * loader is exercised rather than assumed.
 */

function makeEntity(overrides: Partial<DungeonEntity> & { id: string; speciesName: string }) {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

describe('stat-stage arrows come from the resolver (doc 30 §3.1)', () => {
    beforeEach(() => {
        setGameplayRng(() => 0.5); // accuracy passes, no crits
        return () => resetGameplayRng();
    });

    it('reports a replicated delta with the stage that moved', () => {
        const showStatStageChange = vi.fn();
        const raikou = makeEntity({ id: 'e', speciesName: 'Raikou', showStatStageChange });

        CombatResolver.applyStatStageDeltas(raikou, { atk: -2 }, []);

        expect(showStatStageChange).toHaveBeenCalledWith({ atk: -2 });
    });

    it('reports a speed change as a travel LEVEL, the thing that moved', () => {
        const showStatStageChange = vi.fn();
        const raikou = makeEntity({ id: 'e', speciesName: 'Raikou', showStatStageChange });

        CombatResolver.applyStatStageDeltas(raikou, { speed: -1 }, []);

        expect(showStatStageChange).toHaveBeenCalledWith({ speed: -1 });
    });

    it('draws nothing for a stage that clamped', () => {
        const showStatStageChange = vi.fn();
        const raikou = makeEntity({ id: 'e', speciesName: 'Raikou', showStatStageChange });
        raikou.stats.statStages.atk = 0;
        const messages: LogLine[] = [];

        CombatResolver.applyStatStageDeltas(raikou, { atk: -2 }, messages);

        expect(showStatStageChange).not.toHaveBeenCalled();
    });

    it('fires through a real move: String Shot slows, so an arrow pops', () => {
        const showStatStageChange = vi.fn();
        const silcoon = makeEntity({ id: 'p', speciesName: 'Silcoon', isPlayer: true });
        const raikou = makeEntity({
            id: 'e',
            speciesName: 'Raikou',
            position: { x: 2, y: 1 },
            showStatStageChange,
        });
        const entities = [silcoon, raikou];
        const context = {
            getEntityAt: (pos: { x: number; y: number }) =>
                entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'enemy',
            addMessage: () => undefined,
            removeEntity: () => undefined,
            addDamageTrace: () => undefined,
            applyStatusToEntity: () => true,
        } as unknown as TurnEngineContext;

        CombatResolver.resolve(silcoon, { type: 'attack', moveName: 'String Shot' }, context);

        expect(showStatStageChange).toHaveBeenCalledWith({ speed: -1 });
    });
});

function settle(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * A live `EnemyEntity` with a real badge rig on a fake floor — the seam the
 * dungeon scene uses (`provideBadgeSheets`), so the handoff that gives
 * fourteen construction sites their loader is exercised rather than assumed.
 */
function enemyWithRig(): { fake: FakePhaserScene; enemy: EnemyEntity } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakeBadgeScene();
    const loader = TestBed.inject(SheetLoaderService);
    fake.seedJson('sheet_icon_manifest', MANIFEST);
    loader.initFromCache(fake.scene, ['icon']);
    // The dungeon scene's one handoff — without it every rig is inert.
    provideBadgeSheets(fake.scene, loader);

    const driver = {
        initSprites: (x: number, y: number) => ({
            sprite: (fake.scene.add as any).sprite(x, y, 'enemy'),
            shadow: (fake.scene.add as any).sprite(x, y, 'enemy-shadow'),
        }),
        ensureAnimations: () => undefined,
        setIdle: () => undefined,
        hasAnimation: () => false,
        playNamed: () => undefined,
    } as unknown as IDungeonAnimationDriver;

    const enemy = new EnemyEntity(
        'e1',
        'Rattata',
        '0019',
        { x: 1, y: 1 },
        fake.scene,
        driver,
        createEntityStats('Rattata', 5),
        ['Tackle'],
    );
    return { fake, enemy };
}

describe('aggro markers come from the AI memory (doc 30 §3.1)', () => {
    let fake: FakePhaserScene;
    let enemy: EnemyEntity;
    let leader: DungeonEntity;

    /** Icon sprites the rig has mounted, newest last. */
    function markers(): FakeSprite[] {
        return fake.sprites.filter(sprite => sprite.texture?.startsWith('sheet:icon:'));
    }

    /** A floor where the leader is visible at (5,1) unless `hidden`. */
    function context(hidden = false): TurnEngineContext {
        return {
            isWalkable: () => true,
            isWalkableFor: () => true,
            canMoveTo: () => true,
            getEntityAt: (pos: { x: number; y: number }) =>
                !hidden && pos.x === leader.position.x && pos.y === leader.position.y
                    ? leader
                    : undefined,
            getEntitiesById: () => undefined,
        } as unknown as TurnEngineContext;
    }

    beforeEach(() => {
        ({ fake, enemy } = enemyWithRig());
        leader = makeEntity({
            id: 'player',
            speciesName: 'Charmander',
            isPlayer: true,
            position: { x: 4, y: 1 },
        });
    });

    it('pops "!" the turn it first picks the leader up, and not every turn after', async () => {
        await enemy.waitForAction(context());
        await settle();

        expect(markers().map(m => m.texture)).toEqual(['sheet:icon:Exclaim_Red.None']);

        await enemy.waitForAction(context());
        await settle();

        // Still chasing: the same mark must not re-pop every single turn.
        expect(markers().length).toBe(1);
    });

    it('pops "?" when its memory of you runs out', async () => {
        await enemy.waitForAction(context());
        await settle();

        // BALANCE.aiMemoryTurns turns of nothing, then the memory is dropped.
        for (let turn = 0; turn < 6; turn++) await enemy.waitForAction(context(true));
        await settle();

        expect(markers().at(-1)?.texture).toBe('sheet:icon:Question_Blue.None');
    });

    it('spins once for a confused AI, whatever it can or cannot see', async () => {
        enemy.statuses = [{ type: 'confusion', turnsLeft: 4, data: {} }];

        await enemy.waitForAction(context());
        await enemy.waitForAction(context());
        await settle();

        // Confusion outranks the sight edges, and marks the bout, not the turn.
        expect(markers().map(m => m.texture)).toEqual(['sheet:icon:Cycle_Purple.None']);
    });
});

/**
 * The persistent stat-stage badge, driven by the real writers (2026-09-20).
 *
 * The rig's own spec proves the badge tracks the numbers. This one proves the
 * numbers are the ones the game actually writes: the resolver's stage drop,
 * its travel-speed step, and the Wonder Tile that puts both back. The rig
 * POLLS the entity's live `stats` every `postupdate`, which is why each of
 * these ticks a frame rather than expecting an announcement.
 */
describe('the persistent stat-stage badge follows the real numbers', () => {
    let fake: FakePhaserScene;
    let enemy: EnemyEntity;

    /** Icon sprites still on screen — the one-shot arrows destroy themselves. */
    function badges(): string[] {
        return fake.sprites
            .filter(sprite => !sprite.destroyed && sprite.texture?.startsWith('sheet:icon:'))
            .map(sprite => sprite.texture);
    }

    /** One rendered frame, plus the sheet load it may have started. */
    async function frame(): Promise<void> {
        fake.fireSceneEvent('postupdate');
        await settle();
    }

    beforeEach(() => {
        ({ fake, enemy } = enemyWithRig());
    });

    it('is still there after the rising arrow has come and gone', async () => {
        CombatResolver.applyStatStageDeltas(enemy, { def: -2 }, []);
        await settle();

        // The one-shot rose, faded and removed itself (the fake completes a
        // tween inline) — which is exactly the gap the owner reported.
        expect(badges()).toEqual([]);

        await frame();

        expect(badges()).toEqual(['sheet:icon:Arrow_Down_Blue.None']);

        // Turns pass, nothing changes, the badge stays.
        await frame();
        await frame();

        expect(badges()).toEqual(['sheet:icon:Arrow_Down_Blue.None']);
    });

    it('clears on the Wonder Tile, which nullifies stages and travel speed alike', async () => {
        const handler = new TrapEffectHandler({} as never, new StatusEngine(() => 0.5));
        const messages: string[] = [];
        const context = {
            addMessage: pushLog(messages),
        } as unknown as TurnEngineContext;

        CombatResolver.applyStatStageDeltas(enemy, { def: -2, speed: -1 }, []);
        await frame();
        expect(badges()).toEqual(['sheet:icon:Arrow_Down_Blue.None']);

        handler.applyTrapEffect(TrapType.WonderTile, enemy, context);
        await frame();

        expect(badges()).toEqual([]);
        expect(messages).toContain(`${enemy.speciesName}'s stat changes were nullified!`);
        expect(enemy.stats.travelSpeed).toBe(1);
    });

    it('clears when the stage itself is handed back', async () => {
        CombatResolver.applyStatStageDeltas(enemy, { def: -2 }, []);
        await frame();

        CombatResolver.applyStatStageDeltas(enemy, { def: 2 }, []);
        await frame();

        expect(badges()).toEqual([]);
    });
});
