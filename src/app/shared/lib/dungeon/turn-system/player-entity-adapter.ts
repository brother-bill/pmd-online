import type { Subscription } from 'rxjs';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type {
    DungeonEntity,
    EntityAction,
    EntityStats,
    GridPosition,
    TurnEngineContext,
} from './entity-types';
import type { EntityGrid } from './entity-grid';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import type { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';

export class PlayerEntityAdapter implements DungeonEntity {
    readonly id = 'player';
    readonly isPlayer = true;
    readonly isAlly = false;
    moves: string[] = ['Tackle'];
    private actionSub?: Subscription;
    private animationCompletePromise?: Promise<void>;
    private animationCompleteResolve?: () => void;

    constructor(
        private readonly player: DungeonPlayer,
        public readonly speciesName: string,
        public readonly pokemonId: string,
        private readonly level = 5,
        private readonly actionService?: DungeonActionService,
    ) {
        this.stats = createEntityStats(speciesName, level);
    }

    get position(): GridPosition {
        return { ...this.player.currentGridPosition };
    }

    set position(pos: GridPosition) {
        this.player.currentGridPosition = { x: pos.x, y: pos.y };
    }

    get isRunMode(): boolean {
        return this.player.isBKeyHeld;
    }

    get direction(): Direction8 {
        return (this.player as any).currentDirection as Direction8;
    }

    set direction(_d: Direction8) {
        // Direction is managed by DungeonPlayer internally
    }

    stats: EntityStats;

    async initMoves(): Promise<void> {
        this.moves = await getDefaultMoveset(this.speciesName, this.level);
    }

    wireEntityGrid(entityGrid: EntityGrid): void {
        this.player.tileOccupiedCheck = (x, y) => {
            const entity = entityGrid.getAt({ x, y });
            return !!entity && entity.id !== this.id;
        };
    }

    waitForAction(_engine: TurnEngineContext): Promise<EntityAction> {
        // Unlock player input so they can move/attack
        this.player.turnLocked = false;

        return new Promise<EntityAction>(resolve => {
            // Called when the player decides (immediately on key press)
            const onDecided = (action: EntityAction) => {
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.player.turnLocked = true;

                // Set up animation completion tracking
                this.animationCompletePromise = new Promise<void>(animResolve => {
                    this.animationCompleteResolve = animResolve;
                });

                // Wire up the animation complete callback
                this.player.onTurnActionComplete = () => {
                    this.player.onTurnActionComplete = undefined;
                    this.animationCompleteResolve?.();
                    this.animationCompleteResolve = undefined;
                };

                // Resolve immediately — don't wait for animation
                resolve(action);
            };

            // Called for menu actions (no animation to wait for)
            const onMenuAction = (action: EntityAction) => {
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.player.onTurnActionComplete = undefined;
                this.player.turnLocked = true;

                // No animation for menu actions — resolve immediately
                this.animationCompletePromise = Promise.resolve();
                this.animationCompleteResolve = undefined;

                resolve(action);
            };

            // Listen for menu actions from Angular UI
            if (this.actionService) {
                this.actionSub = this.actionService.actions$.subscribe(onMenuAction);
            }

            // Listen for Phaser input decisions (fires immediately on key press)
            this.player.onTurnActionDecided = onDecided;
        });
    }

    async executeAction(_action: EntityAction, _engine: TurnEngineContext): Promise<void> {
        // Wait for the animation to finish (set up during waitForAction)
        await this.animationCompletePromise;
        this.animationCompletePromise = undefined;
    }

    destroy(): void {
        this.actionSub?.unsubscribe();
        this.actionSub = undefined;
        this.player.onTurnActionComplete = undefined;
        this.player.onTurnActionDecided = undefined;
        this.player.tileOccupiedCheck = undefined;
        this.animationCompleteResolve?.();
        this.animationCompleteResolve = undefined;
        this.animationCompletePromise = undefined;
        this.player.turnLocked = false;
    }
}
