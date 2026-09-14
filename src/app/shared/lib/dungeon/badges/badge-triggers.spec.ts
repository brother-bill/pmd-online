import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { CombatResolver } from '../turn-system/combat-resolver';
import { EnemyEntity } from '../turn-system/enemy-entity';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../rng';
import type { DungeonEntity, TurnEngineContext } from '../turn-system/entity-types';
import type { IDungeonAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import { SheetLoaderService } from '../sheets/sheet-loader.service';
import { provideBadgeSheets } from './badge-sheets';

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
        const messages: string[] = [];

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

describe('aggro markers come from the AI memory (doc 30 §3.1)', () => {
    let fake: FakePhaserScene;
    let enemy: EnemyEntity;
    let leader: DungeonEntity;

    /** Icon sprites the rig has mounted, newest last. */
    function markers(): FakeSprite[] {
        return fake.sprites.filter(sprite => sprite.texture?.startsWith('sheet:icon:'));
    }

    function settle(): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, 0));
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
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
                },
            ],
        });
        fake = fakePhaserScene(makeSpriteManifest(['Idle']));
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

        enemy = new EnemyEntity(
            'e1',
            'Rattata',
            '0019',
            { x: 1, y: 1 },
            fake.scene,
            driver,
            createEntityStats('Rattata', 5),
            ['Tackle'],
        );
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
