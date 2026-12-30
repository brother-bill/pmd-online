import type { Subscription } from 'rxjs';
import type { Direction8 } from '../../../../shared/types/grid';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type { ConfusionRedirect, DungeonEntity, EntityAction, EntityStats, EntityStatus, ShownStatStages, SwingGate, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { EntityGrid } from './entity-grid';
import type { PortraitLooks } from '../../../../shared/lib/portraits/species-portrait';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import { StatusBadgeRig } from '../badges/status-badge-rig';
import { STATUS_ACTIONS, showsSleepPose, walkBlocker } from './status-engine';
import { isCalmShopkeeper } from './entity-queries';
import { isStoringMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonActionService } from '../../services/dungeon-action.service';
import { hitBlinksAt } from '../hit-flash';
import { who } from './log-ref';

export class PlayerEntityAdapter implements DungeonEntity {
    readonly id = 'player';
    readonly isPlayer = true;
    readonly isAlly = false;
    moves: string[] = ['Tackle'];
    /** The team's move ranks the leader fights with (`DungeonEntity.moveRanks`, doc 87). */
    moveRanks?: Readonly<Record<string, number>>;
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** The leader's held item is stuck (Sticky Trap, doc 30 §1.4). */
    heldItemSticky?: boolean;
    /** The leader's shiny coat (`DungeonEntity.isShiny`), from its roster entry. */
    isShiny?: boolean;
    /** What its face shows beyond that (`DungeonEntity.looks`), from its roster entry. */
    looks?: PortraitLooks;
    /** Mega forme suffix when mega-evolved via a held stone (2026-07-16). */
    megaForme?: string;
    /** The forme Relic Song switched the leader into (`DungeonEntity.formeSpecies`). */
    formeSpecies?: string;
    /** The leader's nickname (`DungeonEntity.nickname`), from its roster entry. */
    nickname?: string;
    /** Status badges / stat arrows above the leader (doc 30 §3.1, A2). */
    private badges?: StatusBadgeRig;
    /** What the badge row's stage arrows read instead of `stats`; see `showStatStages`. */
    private shownStages: ShownStatStages | null = null;
    private actionSub?: Subscription;
    private animationCompletePromise?: Promise<void>;
    private animationCompleteResolve?: () => void;
    /** Pending waitForAction resolver for host-side external world ticks. */
    private externalWaitResolve?: () => void;
    /**
     * Always-on menu-action listener (2026-07-27). The per-prompt
     * subscription only exists while a prompt is open, and an MP world tick
     * closes the prompt out from under the player — so a menu pick that
     * landed in that window (eating an Apple while a teammate's fight
     * advanced the round) went to an unsubscribed Subject and was silently
     * DROPPED. This one never unsubscribes; it parks the action instead,
     * in `DungeonActionService.buffered` — where the HUD shows it and the
     * player can cancel it (co-op ticket 2026-10-06).
     */
    private menuBufferSub?: Subscription;
    /**
     * Engine-owned: is a buffered action still possible when its prompt
     * opens? A line to drop it with (the item is gone, the target is down),
     * or null to run it. Unset = always run.
     */
    private bufferedActionCheck?: (action: EntityAction) => LogLine | null;
    /** True between a waitForAction call and its resolution. */
    private promptActive = false;
    private promptHold?: object;
    /** The engine of the open prompt: where a refused step's line goes. */
    private promptEngine?: TurnEngineContext;
    /** One refused-step line per prompt, however long the key is held. */
    private stepRefusalShown = false;
    /**
     * Scene-owned: the leader walked into a standing teammate PLAYER and
     * bumped (owner 2026-11-06). A swap between two players is mutual, so
     * the step is refused like a wall and no turn is spent; the scene sends
     * the swap offer and prints the line. Once per press, at an open prompt.
     */
    onTeammateBump?: (teammate: DungeonEntity, at: GridPosition) => void;
    /** Engine-owned confusion roll, asked at commit time (doc 07 §1). */
    private confusionRedirect?: ConfusionRedirect;
    /** Engine-owned: a strike of the leader's is playing out, and holds its aim (`TurnEngine.holdingAim`). */
    striking = false;
    /** The charge `reportHeldAim` last spoke for: one line a charge, however long the key is held. */
    private aimRefusedFor?: EntityStats['charging'];
    /** Scene-owned: may the leader swing now (doc 55 §4.4)? Unset = always. */
    private swingGate?: () => SwingGate;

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

    /** Wall-clock left in the leader's step — the party walks to this. */
    remainingStepDurationMs(): number {
        return this.player.remainingStepDurationMs();
    }

    /** The leader's landing frame drawn past his tile, or null (`DungeonPlayer.landingOvershoot`). */
    landingOvershoot(): { carryMs: number; tile: { x: number; y: number } } | null {
        return this.player.landingOvershoot?.() ?? null;
    }

    /** The step the leader is in, or null — followers enter and time their walk from it. */
    currentStep(): { elapsedMs: number; totalMs: number; from?: { x: number; y: number } } | null {
        return this.player.currentStep?.() ?? null;
    }

    /** The scene's frame counter — lets the engine tell a round that spanned a frame from one that did not. */
    frameNumber(): number | null {
        return this.player.frameNumber?.() ?? null;
    }

    /** Warp: grid + sprite + camera together (see DungeonPlayer.warpTo). */
    warpTo(pos: GridPosition): void {
        this.player.warpTo(pos.x, pos.y);
    }

    /**
     * A step the leader did not take (Volt Switch's trade): walked when the
     * body is free to walk, else the warp flight (`DungeonPlayer.displaceWalkTo`).
     */
    displaceWalkTo(pos: GridPosition): void {
        if (!this.player.displaceWalkTo(pos.x, pos.y)) this.player.warpTo(pos.x, pos.y);
    }

    get direction(): Direction8 {
        return this.player.direction;
    }

    set direction(d: Direction8) {
        // DungeonPlayer owns the facing; an engine write turns the sprite
        // (an aimed throw, a confused one that flew off somewhere else).
        if (d !== this.player.direction) this.player.face(d);
    }

    stats: EntityStats;

    async initMoves(): Promise<void> {
        this.moves = await getDefaultMoveset(this.speciesName, this.level);
        this.player.defaultMoveName = this.moves[0] ?? 'Tackle';
    }

    /**
     * The quick-attack binding, which the player's body holds. Whoever
     * changes the leader's moveset through this adapter keeps it on a move
     * the leader still has (`learnLevelUpMoves`, `TurnEngine.teachPartyMove`).
     */
    get defaultMoveName(): string | undefined {
        return this.player.defaultMoveName;
    }

    set defaultMoveName(move: string | undefined) {
        this.player.defaultMoveName = move;
    }

    /**
     * Wire the engine's confusion roll (doc 07 §1). Two commit points need
     * it: Phaser input (step / spacebar swing — DungeonPlayer owns those,
     * they animate before the engine ever sees the action) and menu-selected
     * moves, which this adapter fires itself.
     */
    setConfusionRedirect(redirect: ConfusionRedirect): void {
        this.confusionRedirect = redirect;
        this.player.confusionRedirect = redirect;
    }

    /**
     * Ask, at every attack's commit, whether the leader may swing (doc 55
     * §4.4): the spacebar's in `DungeonPlayer`, a menu move's here. The scene
     * wires it on a host-combat floor, where a swing the floor host will not
     * hear of is refused and a confused one waits for the host's roll.
     */
    setSwingGate(gate: () => SwingGate): void {
        this.swingGate = gate;
        this.player.swingGate = gate;
    }

    /**
     * A menu-picked attack the gate holds back (`SwingGate` 'defer'): the
     * attack still commits, marked, with nothing armed to animate.
     */
    private deferredSwing(action: EntityAction): EntityAction | null {
        if (action.type !== 'attack') return null;
        return this.swingGate?.() === 'defer' ? { ...action, deferredSwing: true } : null;
    }

    /**
     * Roll confusion for a menu-selected action and rotate the leader BEFORE
     * the animation plays, so the swing, the combat log and the targeting all
     * agree on where the flail went.
     */
    private applyConfusion(action: EntityAction): EntityAction {
        if (action.type !== 'attack' || !this.confusionRedirect) return action;
        const dir = this.confusionRedirect('attack', this.direction);
        if (dir === null) return action;
        // Nontraitor IQ boxed in by teammates: the turn is spent, nothing swings
        if (dir === 'hold') return { type: 'wait' };
        this.player.face(dir);
        return { ...action, direction: dir, confused: true };
    }

    /**
     * @param solidTile - tiles nothing standing on the grid occupies but the
     *   leader still may not enter. The Secret Bazaar's keepers (doc 30
     *   §1.3.2) are the only such thing: they are drawn as sprites and held
     *   in tile state, not as grid entities, so without this the leader
     *   would walk through Ursaring while every AI on the floor went round
     *   him (`TurnEngine.canMoveTo` already refuses them).
     *
     *   Deliberately NOT extended to mission clients, on whose tile the
     *   engine lets no other body end a step: they spawn on any free tile,
     *   corridors included, and making one solid for the LEADER could wall
     *   off the only route to the stairs. His allies step past one
     *   (`EnemyAI.stepPastClient`). A bazaar keeper cannot — the hall is
     *   built around its aisle.
     */
    wireEntityGrid(entityGrid: EntityGrid, solidTile?: (x: number, y: number) => boolean): void {
        this.player.tileOccupiedCheck = (x, y) => {
            if (solidTile?.(x, y)) return true;
            const entity = entityGrid.getAt({ x, y });
            if (!entity || entity.id === this.id) return false;
            // Allies don't block: stepping onto one swaps places (PMD rule);
            // the turn engine performs the swap when it commits the move.
            // A teammate MID-STEP is the exception (2026-09-22): a walking
            // body is solid, and the step is refused this frame exactly as a
            // step into an enemy is — the leader waits for them to land.
            // A calm shopkeeper swaps the same way (owner 2026-10-05).
            // A teammate PLAYER is solid too (owner 2026-11-06): a swap
            // between two players is mutual, and a one-sided walk into one
            // is a bump (`onBodyBlocked` below), never a shove.
            if (isCalmShopkeeper(entity)) return false;
            return !entity.isAlly || entity.midStep === true || entity.isRemotePeer === true;
        };
        this.player.onBodyBlocked = (x, y) => {
            const teammate = entityGrid.getAt({ x, y });
            if (!this.promptActive || !teammate?.isRemotePeer || !teammate.isAlly) return;
            if (teammate.midStep || teammate.stats.hp <= 0) return;
            this.player.bump(x - this.position.x, y - this.position.y);
            this.onTeammateBump?.(teammate, { x, y });
        };
        // Ingrain (doc 30 §1.1, G4c) or a hold (immobilized): the engine's
        // `canMoveTo` never sees the leader's step, so the block is asked at
        // the Phaser commit instead.
        this.player.movementRooted = () => walkBlocker(this) !== null;
        this.player.onRootedStep = () => this.reportRefusedStep();
        this.player.aimHeldBy = () => (this.stats.charging ? 'charge' : this.striking ? 'strike' : null);
        this.player.onTurnRefused = () => this.reportHeldAim();
    }

    /** Wire the engine's check on a buffered action (see `bufferedActionCheck`). */
    setBufferedActionCheck(check: (action: EntityAction) => LogLine | null): void {
        this.bufferedActionCheck = check;
    }

    /**
     * Park menu actions that arrive with no prompt open. Subscribed BEFORE
     * the per-prompt handler, so while a prompt IS open this sees the action
     * first, declines it, and the prompt handles it as usual.
     */
    private ensureMenuBuffer(): void {
        if (this.menuBufferSub || !this.actionService) return;
        const service = this.actionService;
        this.menuBufferSub = service.actions$.subscribe(action => {
            if (this.promptActive) return; // the live prompt owns it
            service.park(action);
        });
    }

    /** Is the leader at an open action prompt right now? */
    get promptOpen(): boolean {
        return this.promptActive;
    }

    /** Reversibly hold this exact open prompt while a scene admits a durable
     * settlement. Keeps its resolver/subscriptions, so refused admission resumes
     * the same turn; a floor/input lock invalidates the old release. */
    holdPrompt(): (() => void) | undefined {
        if (!this.promptActive || this.promptHold) return undefined;
        const token = this.promptHold = {};
        const locked = this.player.turnLocked;
        this.player.turnLocked = true;
        return () => {
            if (this.promptHold !== token) return;
            this.promptHold = undefined;
            if (this.promptActive) this.player.turnLocked = locked;
        };
    }

    /**
     * Will an action submitted RIGHT NOW reach the round loop?
     *
     * `DungeonActionService` is a plain Subject — it replays nothing — so an
     * action submitted before this adapter has ever subscribed is dropped on
     * the floor and no amount of waiting brings it back. Once the buffer is
     * up the answer is yes whether or not a prompt happens to be open: a live
     * prompt takes it, and anything else parks it for the next one
     * (`DungeonActionService.buffered`).
     *
     * That distinction is invisible from the store. `phase` reads 'player'
     * from the moment `startDungeon()` runs — before the scene has built an
     * engine, let alone reached its first `waitForAction` — so a probe that
     * gates on the phase and then submits a move is racing the floor build,
     * and loses whenever the box is slow enough (measured: the move landed on
     * a quiet host and vanished on a loaded one). `__pmdTestApi.playerPromptReady()`
     * reports this instead; `lockInput()` takes it back down, which is what
     * makes it also mean "the floor this engine owns is live" across a floor
     * advance.
     */
    get acceptsActions(): boolean {
        return !!this.menuBufferSub;
    }

    /**
     * Consume a parked menu action if one is valid for this prompt, or drop
     * it with a line when it no longer can be (co-op ticket 2026-10-06): a
     * buffered action either runs or is dropped where the player can read
     * why — never spent silently on nothing, never left to fire later.
     */
    private takeQueuedMenuAction(): EntityAction | null {
        const queued = this.actionService?.takeBuffered();
        if (!queued) return null;
        // The floor cannot answer a swing right now (doc 55 §4.4). A live
        // pick is refused and the prompt stays open; a buffered one is
        // dropped the same way, rather than swinging at nothing.
        const dropped =
            queued.type === 'attack' && this.swingGate?.() === 'refuse'
                ? { key: 'dungeon.log.buffer.dropped-refused' }
                : this.bufferedActionCheck?.(queued) ?? null;
        if (dropped) {
            this.promptEngine?.addMessage(dropped);
            return null;
        }
        return queued;
    }

    /**
     * The leader's prompt takes any action, the speed sub-round's included:
     * Explorers of Sky gives a sped-up Pokémon full extra actions (owner
     * 2026-12-06, #5790). Until then a sub-round prompt was movement only,
     * and it dropped a basic attack while its swing still played, so a
     * sped-up leader's attack key did nothing until they stepped (Discord:
     * "Agility breaks basic attacks").
     */
    waitForAction(engine: TurnEngineContext): Promise<EntityAction> {
        // The engine is asking for a NEW action, so nothing of the last one
        // may still hold input: a swing whose animation another one replaced
        // never fires its completion, and its lock used to outlive the turn
        // (co-op ticket 2026-10-06 — the engine's own bound had long moved
        // on). Dropped before anything below arms the next one.
        this.player.onTurnActionComplete = undefined;
        this.animationCompleteResolve?.();
        this.animationCompleteResolve = undefined;
        this.player.releaseStaleActionLock();
        // Unlock player input so they can move/attack
        this.player.turnLocked = false;
        this.promptEngine = engine;
        this.stepRefusalShown = false;
        this.ensureMenuBuffer();

        // A pick made while the prompt was closed (an MP world tick resolved
        // it) is honoured now instead of being lost.
        const queued = this.takeQueuedMenuAction();
        if (queued) {
            this.player.turnLocked = true;
            const action = this.deferredSwing(queued) ?? this.applyConfusion(queued);
            if (action.type === 'attack' && action.moveName && !action.deferredSwing) {
                this.player.useMove(action.moveName);
                this.animationCompletePromise = new Promise<void>(animResolve => {
                    this.animationCompleteResolve = animResolve;
                });
                this.player.onTurnActionComplete = () => {
                    this.player.onTurnActionComplete = undefined;
                    this.animationCompleteResolve?.();
                    this.animationCompleteResolve = undefined;
                };
            } else {
                this.player.onTurnActionComplete = undefined;
                this.animationCompletePromise = Promise.resolve();
                this.animationCompleteResolve = undefined;
            }
            return Promise.resolve(action);
        }

        this.promptActive = true;
        return new Promise<EntityAction>(resolve => {
            // Called when the player decides (immediately on key press)
            const onDecided = (action: EntityAction) => {
                if (this.promptHold) return;

                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
                this.promptActive = false;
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
            const onMenuAction = (picked: EntityAction) => {
                if (this.promptHold) return;
                // Nothing would answer this swing (doc 55 §4.4): the pick is
                // dropped and the prompt stays open for the next one.
                if (picked.type === 'attack' && this.swingGate?.() === 'refuse') return;
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
                this.promptActive = false;
                this.player.turnLocked = true;

                const action = this.deferredSwing(picked) ?? this.applyConfusion(picked);

                if (action.type === 'attack' && action.moveName && !action.deferredSwing) {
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
                if (this.promptHold) return;
                this.actionSub?.unsubscribe();
                this.actionSub = undefined;
                this.player.onTurnActionDecided = undefined;
                this.externalWaitResolve = undefined;
                this.promptActive = false;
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
        if (!this.externalWaitResolve || this.promptHold) return false;
        this.externalWaitResolve();
        return true;
    }

    /**
     * Start the attack animation of a swing no prompt started: one MORE
     * inside the same turn (a linked chain's later moves, doc 30 §1.6; Quick
     * Striker's, a weather ability's or Parental Bond's second swing; the
     * later strikes of a Double Kick), one out of turn (a Dancer's copy), or
     * the release of a two-turn move, whose turn has no prompt.
     *
     * `waitForAction` sets the first cast's animation up when the input
     * commits, and `executeAction` awaits whatever is armed. Without this a
     * three-link played one swing and then resolved two moves against a
     * standing idle sprite, because there was nothing left to await: the
     * promise had already been consumed.
     */
    beginChainedAttack(moveName: string): void {
        this.player.useMove(moveName);
        this.animationCompletePromise = new Promise<void>(resolve => {
            this.animationCompleteResolve = resolve;
        });
        this.player.onTurnActionComplete = () => {
            this.player.onTurnActionComplete = undefined;
            this.animationCompleteResolve?.();
            this.animationCompleteResolve = undefined;
        };
    }

    /**
     * Play one swing the floor host resolved for us (doc 55 §4.4): a later
     * swing of a multi-hit or a chain, or a confused leader's only one, in
     * the direction the host rolled. Nothing is armed — the turn already
     * waits on the outcome, not on this animation.
     */
    playResolvedSwing(direction: Direction8, moveName: string): void {
        this.player.face(direction);
        this.player.useMove(moveName);
    }

    getAttackHitDelayMs(): number {
        return this.player.getAttackHitDelayMs();
    }

    getAttackAnimMs(): number {
        return this.player.getAttackAnimMs();
    }

    async playDamageFlash(pace = 1): Promise<void> {
        await this.player.playDamageFlash(hitBlinksAt(pace));
    }

    playFaintSpin(): void {
        this.player.playFaintSpin();
    }

    async playSpeedUpAnim(): Promise<void> {
        await this.player.playSpeedUpAnim();
    }

    async executeAction(_action: EntityAction, _engine: TurnEngineContext): Promise<void> {
        // Wait for the animation to finish (set up during waitForAction).
        // Taken BEFORE the wait, so it is waited on once whether or not it
        // ever ends. The engine's bound gives up on one that never does, and
        // it used to stay armed: on a co-op floor with world rounds queued no
        // prompt opens to re-arm it, so every later round waited the whole 2s
        // bound on the same lost swing and a guest fell behind for good
        // (player report 2026-12-22, doc 51 §3.2).
        const animation = this.animationCompletePromise;
        this.animationCompletePromise = undefined;
        await animation;
    }

    /** Status badges above the leader's sprite (doc 07 §4), and the sleep pose. */
    updateStatusIndicator(statuses: EntityStatus[]): void {
        this.rig()?.setStatuses(statuses);
        this.player.setAsleep(showsSleepPose(statuses));
    }

    /** Rising arrows for a stage change the resolver just applied. */
    showStatStageChange(changes: Record<string, number>): void {
        this.rig()?.showStatStageChange(changes);
    }

    /** Hold the persistent stage arrows at `reading` until an area hit lands; null: live again. */
    showStatStages(reading: ShownStatStages | null): void {
        this.shownStages = reading;
    }

    /**
     * The rig, built on first use — the leader's sprite does not exist when
     * the adapter is constructed, and it is REPLACED on a mega evolution, so
     * a rig glued to the previous sprite has to be dropped rather than left
     * tracking a destroyed object.
     */
    private rig(): StatusBadgeRig | null {
        const sprite = this.player.sprite;
        if (!sprite?.scene) return null;
        if (this.badges && this.badges.anchor !== sprite) {
            this.badges.destroy();
            this.badges = undefined;
        }
        // `stats` is read through the adapter, not captured: a mega evolution
        // swaps the whole object, and the arrows follow the live one.
        this.badges ??= new StatusBadgeRig(sprite.scene, sprite, { stats: () => this.shownStages ?? this.stats });
        return this.badges;
    }

    /**
     * Take the buffered action away without running it: the engine is
     * halting (a floor change, the run's end), or Unstuck is clearing it.
     * Returns what was dropped, so the caller can say so.
     */
    dropBufferedAction(): EntityAction | null {
        // Only the adapter whose buffer is live speaks for the slot — a torn
        // down one must not empty a buffer the next floor's adapter owns.
        if (!this.menuBufferSub) return null;
        return this.actionService?.clearBuffered() ?? null;
    }

    /**
     * Unstuck, step one (co-op ticket 2026-10-06): free every INPUT lock
     * that is not the turn engine's to hold. Never resolves a prompt, never
     * commits anything, so it can neither spend a turn nor skip one.
     *
     *  - The walker's swing lock, unless a swing is armed for the engine
     *    to await (the engine's own animation bound settles that one).
     *  - `turnLocked`, when the prompt is open: something outside the
     *    adapter (a cutscene's outro, a scene effect) locked the walker
     *    while the engine was waiting on it, and only the next prompt
     *    would have unlocked it.
     *
     * Returns what it released.
     */
    releaseInputLocks(): { walker: boolean; turnLock: boolean } {
        const walker = !this.animationCompleteResolve && this.player.releaseStaleActionLock();
        const turnLock = this.promptActive && this.player.turnLocked;
        if (turnLock) this.player.turnLocked = false;
        return { walker, turnLock };
    }

    /** Lock all player input and clear pending action callbacks */
    lockInput(): void {
        const held = !!this.promptHold;
        this.promptHold = undefined;
        // Teardown must still wake an engine awaiting this held prompt.
        // halt() has already stopped the loop; this does not spend a turn.
        if (held) this.externalWaitResolve?.();
        this.player.turnLocked = true;
        this.externalWaitResolve = undefined;
        this.promptActive = false;
        // A parked pick must not survive an input lock (floor change, run
        // end, cutscene) and fire into the next prompt
        this.dropBufferedAction();
        this.menuBufferSub?.unsubscribe();
        this.menuBufferSub = undefined;
        this.actionSub?.unsubscribe();
        this.actionSub = undefined;
        this.player.onTurnActionComplete = undefined;
        this.player.onTurnActionDecided = undefined;
        this.animationCompleteResolve?.();
        this.animationCompleteResolve = undefined;
        this.animationCompletePromise = undefined;
    }

    /**
     * A step refused by a hold or Ingrain (`walkBlocker`). EoS's rule, as a
     * wall bump: the leader turns to face the way it pressed, the line
     * says why, and the TURN IS NOT SPENT. The prompt stays open for an
     * attack, a move, an item, a throw or a wait. Printed once per prompt,
     * because a held key asks again every frame.
     */
    private reportRefusedStep(): void {
        if (this.stepRefusalShown) return;
        const blocker = walkBlocker(this);
        const key = blocker ? STATUS_ACTIONS[blocker].refusedKey : undefined;
        if (!key || !this.promptEngine) return;
        this.stepRefusalShown = true;
        this.promptEngine.addMessage(key, { name: who(this) });
    }

    /**
     * The player tried to turn a leader in the middle of a two-turn move,
     * which keeps the aim it was charged with (owner 2026-12-30, doc 83
     * §3.8). The log says so by the move's name; a Bide repeats its own wait
     * line.
     */
    private reportHeldAim(): void {
        const { charging } = this.stats;
        if (!charging || charging === this.aimRefusedFor || !this.promptEngine) return;
        this.aimRefusedFor = charging;
        if (isStoringMove(charging.moveName)) {
            this.promptEngine.addMessage('dungeon.log.combat.bide-storing', { name: who(this) });
        } else {
            this.promptEngine.addMessage('dungeon.log.combat.charge-held', { name: who(this), move: charging.moveName });
        }
    }

    destroy(): void {
        this.lockInput();
        this.badges?.destroy();
        this.badges = undefined;
        this.player.tileOccupiedCheck = undefined;
        this.player.movementRooted = undefined;
        this.player.onRootedStep = undefined;
        this.player.aimHeldBy = undefined;
        this.player.onTurnRefused = undefined;
        this.player.onBodyBlocked = undefined;
        this.onTeammateBump = undefined;
    }
}
