import type { Subscription } from 'rxjs';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type {
    DungeonEntity,
    EntityAction,
    EntityStats,
    EntityStatus,
    GridPosition,
    TurnEngineContext,
} from './entity-types';
import type { EntityGrid } from './entity-grid';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import { STATUS_META } from './status-engine';
import type { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';

/** Pixels above the sprite center where the status glyph floats. */
const STATUS_GLYPH_OFFSET_Y = 18;

export class PlayerEntityAdapter implements DungeonEntity {
    readonly id = 'player';
    readonly isPlayer = true;
    readonly isAlly = false;
    moves: string[] = ['Tackle'];
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** Mega forme suffix when mega-evolved via a held stone (2026-07-16). */
    megaForme?: string;
    private statusGlyph?: Phaser.GameObjects.Text;
    private statusGlyphFollow?: () => void;
    private actionSub?: Subscription;
    private animationCompletePromise?: Promise<void>;
    private animationCompleteResolve?: () => void;
    /** Pending waitForAction resolver for host-side external world ticks. */
    private externalWaitResolve?: () => void;

    constructor(
        private readonly player: DungeonPlayer,
        public readonly speciesName: string,
        public readonly pokemonId: string,
        private readonly level = 5,
        private readonly actionService?: DungeonActionService,
        /**
         * Species to build stats/types/ability from — the MEGA species when
         * mega-evolved, so the entity fights with mega numbers while
         * `speciesName` stays the base name for display/sprite id.
         */
        statsSpecies?: string,
    ) {
        this.stats = createEntityStats(statsSpecies ?? speciesName, level);
    }

    get position(): GridPosition {
        return { ...this.player.currentGridPosition };
    }

    set position(pos: GridPosition) {
        this.player.currentGridPosition = { x: pos.x, y: pos.y };
    }

    get isRunMode(): boolean {
        return this.player.isRunHeld;
    }

    /** Warp: grid + sprite + camera together (see DungeonPlayer.warpTo). */
    warpTo(pos: GridPosition): void {
        this.player.warpTo(pos.x, pos.y);
    }

    get direction(): Direction8 {
        return this.player.direction;
    }

    set direction(_d: Direction8) {
        // Direction is managed by DungeonPlayer internally
    }

    stats: EntityStats;

    async initMoves(): Promise<void> {
        this.moves = await getDefaultMoveset(this.speciesName, this.level);
        this.player.defaultMoveName = this.moves[0] ?? 'Tackle';
    }

    wireEntityGrid(entityGrid: EntityGrid): void {
        this.player.tileOccupiedCheck = (x, y) => {
            const entity = entityGrid.getAt({ x, y });
            // Allies don't block: stepping onto one swaps places (PMD rule);
            // the turn engine performs the swap when it commits the move
            return !!entity && entity.id !== this.id && !entity.isAlly;
        };
    }

    waitForAction(_engine: TurnEngineContext, movementOnly = false): Promise<EntityAction> {
        // Unlock player input so they can move/attack
        this.player.turnLocked = false;

        return new Promise<EntityAction>(resolve => {
            // Called when the player decides (immediately on key press)
            const onDecided = (action: EntityAction) => {
                // In speed sub-rounds, only accept movement or wait
                if (movementOnly && action.type !== 'move' && action.type !== 'wait') {
                    return;
                }

                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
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

            // Called for menu actions
            const onMenuAction = (action: EntityAction) => {
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
                this.player.turnLocked = true;

                if (action.type === 'attack' && action.moveName) {
                    // Play the attack animation for menu-selected moves
                    this.player.useMove(action.moveName);

                    // Set up animation completion tracking
                    this.animationCompletePromise = new Promise<void>(animResolve => {
                        this.animationCompleteResolve = animResolve;
                    });
                    this.player.onTurnActionComplete = () => {
                        this.player.onTurnActionComplete = undefined;
                        this.animationCompleteResolve?.();
                        this.animationCompleteResolve = undefined;
                    };
                } else {
                    // Non-attack menu actions (items, wait) — no animation
                    this.player.onTurnActionComplete = undefined;
                    this.animationCompletePromise = Promise.resolve();
                    this.animationCompleteResolve = undefined;
                }

                resolve(action);
            };

            // Listen for menu actions from Angular UI
            if (this.actionService) {
                this.actionSub = this.actionService.actions$.subscribe(onMenuAction);
            }

            // Listen for Phaser input decisions (fires immediately on key press)
            this.player.onTurnActionDecided = onDecided;

            // MP world tick: the round completed while we idle — resolve
            // this wait as a synthetic no-op turn (no animation, never
            // mirrored as our own action)
            this.externalWaitResolve = () => {
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
                this.player.turnLocked = true;
                this.player.onTurnActionComplete = undefined;
                this.animationCompletePromise = Promise.resolve();
                this.animationCompleteResolve = undefined;
                resolve({ type: 'wait', synthetic: true });
            };
        });
    }

    /**
     * MP round lockstep (doc 10 §3): the round completed — if our player is
     * idle at the action prompt, consume the prompt with a synthetic wait
     * so the engine runs the ally/enemy/world phases. Returns false when
     * the player is mid-action (the engine queues the tick instead).
     */
    tickIdleWait(): boolean {
        if (!this.externalWaitResolve) return false;
        this.externalWaitResolve();
        return true;
    }

    getAttackHitDelayMs(): number {
        return this.player.getAttackHitDelayMs();
    }

    async playDamageFlash(): Promise<void> {
        await this.player.playDamageFlash();
    }

    async playSpeedUpAnim(): Promise<void> {
        await this.player.playSpeedUpAnim();
    }

    async executeAction(_action: EntityAction, _engine: TurnEngineContext): Promise<void> {
        // Wait for the animation to finish (set up during waitForAction)
        await this.animationCompletePromise;
        this.animationCompletePromise = undefined;
    }

    /** Floating status glyph above the leader's sprite (doc 07 §4 entity indicator). */
    updateStatusIndicator(statuses: EntityStatus[]): void {
        const sprite = this.player.sprite;
        if (!sprite?.scene) return;

        const text = statuses.map(s => STATUS_META[s.type].glyph).join('');
        if (!text) {
            this.destroyStatusGlyph();
            return;
        }
        if (this.statusGlyph) {
            this.statusGlyph.setText(text);
            return;
        }

        this.statusGlyph = sprite.scene.add
            .text(sprite.x, sprite.y - STATUS_GLYPH_OFFSET_Y, text, { fontSize: '12px' })
            .setOrigin(0.5, 1)
            .setDepth(sprite.depth + 1);
        // Follow the sprite every frame so the glyph tracks movement tweens
        this.statusGlyphFollow = () => {
            this.statusGlyph?.setPosition(sprite.x, sprite.y - STATUS_GLYPH_OFFSET_Y);
            this.statusGlyph?.setAlpha(sprite.alpha);
        };
        sprite.scene.events.on('update', this.statusGlyphFollow);
    }

    private destroyStatusGlyph(): void {
        if (this.statusGlyphFollow) {
            this.player.sprite?.scene?.events.off('update', this.statusGlyphFollow);
            this.statusGlyphFollow = undefined;
        }
        if (this.statusGlyph?.scene) this.statusGlyph.destroy();
        this.statusGlyph = undefined;
    }

    /** Lock all player input and clear pending action callbacks */
    lockInput(): void {
        this.player.turnLocked = true;
        this.externalWaitResolve = undefined;
        this.actionSub?.unsubscribe();
        this.actionSub = undefined;
        this.player.onTurnActionComplete = undefined;
        this.player.onTurnActionDecided = undefined;
        this.animationCompleteResolve?.();
        this.animationCompleteResolve = undefined;
        this.animationCompletePromise = undefined;
    }

    destroy(): void {
        this.lockInput();
        this.destroyStatusGlyph();
        this.player.tileOccupiedCheck = undefined;
    }
}
