import Phaser from 'phaser';
import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS, tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { DungeonDataManager } from '../dungeon-renderer/dungeon-data-manager';
import type { Subscription } from 'rxjs';
import { Subject, merge, take, tap } from 'rxjs';
import { map, withLatestFrom, filter, share, takeUntil } from 'rxjs/operators';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import type { JointBody } from '../../../../shared/lib/sprites/body-joints';
import type { ConfusionRedirect, EntityAction, SwingGate } from '../turn-system/entity-types';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { activeGamepad, padButtonPressed, padDirection } from '../../../../shared/lib/input/gamepad-poll';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import { DIRECTION_OFFSETS, angleToDir8, chebyshev, manhattan, pmdDirIndex, rotateStepQuarterTurns } from '../../../../shared/lib/grid/grid-util';
import {
    MOVE_TWEEN_GRACE_MS,
    WALK_LANDING_SLACK_PX,
    clampStepDurationMs,
    defaultStepDurationMs,
    gridWalkSpeedPxPerSec,
    maxCatchUpStepPx,
    walkDurationMs,
} from '../grid-walk';
import { movementCornersClear } from '../turn-system/movement-corners';
import { HIT_BLINK_COUNT, HIT_BLINK_INTERVAL_MS, playHitBlink } from '../hit-flash';
import { followDungeonLeader } from '../../../../shared/lib/rendering/camera-pixel-grid';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { playOneShot } from '../../../../shared/lib/cutscene-stage/one-shot';
import { littleDance } from '../../../../shared/lib/cutscene-stage/little-dance';
import { prepareFaintSpin, startFaintSpin } from '../../../../shared/lib/pokemon-sprite/faint-spin';
import type { LoggerService } from '../../../../core/services/logger/logger.service';
import type { DevToolSwitches } from '../dungeon-debugger';
import { RestHold, type RestStopReason, type RestWatch } from './rest-hold';
import { SHIPPED_REST, type RestRoutes } from './rest-routes';
import { HungerStop } from './hunger-stop';
import { RunStop } from './run-stop';
import type { BellyWarningLevel } from '../turn-system/belly-warning';

interface MovementInput {
    dx: number;
    dy: number;
    timestamp: number;
}

/** How a floor of its own draws the Face hold's grid: the lines' color, and the tiles they rule, edges included. */
export interface RotationGridLook {
    readonly color: number;
    readonly alpha: number;
    readonly tiles: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

export class DungeonPlayer {
    public sprite!: Phaser.GameObjects.Sprite;
    public shadow!: Phaser.GameObjects.Sprite;

    public currentGridPosition: { x: number; y: number };
    private targetGridPosition: { x: number; y: number } | null = null;
    private isMoving = false;
    private isAttacking = false;
    private currentDirection = 'down';
    /** A cutscene one-shot is playing (`cinematicPlayOnce`): the idle settle waits. */
    private cinematicOneShot = false;
    /** In the sleep family (`setAsleep`) — kept here so a new driver inherits it. */
    private asleep = false;

    /** Facing for presence broadcasts — ghosts mirror the real rotation. */
    /**
     * The animation driver, for the emote stage (doc 23 §11.3).
     *
     * `swapVisual` can replace it (a mega evolution mid-run), so this is a
     * getter and never a cached reference — an emote played after a forme
     * change must animate the body actually on screen.
     */
    public get driver(): IDungeonAnimationDriver | undefined {
        return this.animationDriver;
    }

    public get direction(): Direction8 {
        return this.currentDirection as Direction8;
    }

    /**
     * Mid-step right now? Presence broadcasts carry it so ghosts animate
     * exactly — and so a teammate's engine treats this body as SOLID while
     * it walks (`DungeonEntity.midStep`). A host-ordered displacement
     * (`displaceWalkTo`) is a step for both purposes.
     */
    public get isMidStep(): boolean {
        return this.isMoving || this.isDisplacing;
    }

    /** Observe the same locks and predicates used by keyboard movement; never consume a tap. */
    shopCheckoutInputDiagnostics(target?: { x: number; y: number }) {
        const key = (value: Phaser.Input.Keyboard.Key | undefined) => ({
            held: !!value?.isDown, latched: this.keyTaps.isDown(value),
            tapped: this.keyTaps.wasTapped(value),
        });
        return {
            gridPosition: { ...this.currentGridPosition },
            targetPosition: this.targetGridPosition ? { ...this.targetGridPosition } : null,
            moving: this.isMoving, attacking: this.isAttacking,
            displacing: this.isDisplacing, warping: this.isWarping,
            turnLocked: this.turnLocked, rotationLocked: this.rotationLocked,
            asleep: this.asleep, uiCaptured: this.isUiCaptured?.() ?? false,
            movementRooted: this.movementRooted?.() ?? false,
            targetStandable: target ? this.canStandOn(target.x, target.y) : null,
            targetOccupied: target ? this.tileOccupiedCheck?.(target.x, target.y) ?? false : null,
            updateSubscribed: !!this.updateSubscription && !this.updateSubscription.closed,
            arrows: { up: key(this.cursors?.up), down: key(this.cursors?.down),
                left: key(this.cursors?.left), right: key(this.cursors?.right) },
        };
    }

    // Turn system integration
    public turnLocked = false;
    public onTurnActionComplete?: (action: EntityAction) => void;
    public tileOccupiedCheck?: (x: number, y: number) => boolean;
    /**
     * Ingrain (doc 30 §1.1, G4c) or a hold (immobilized), wired by the
     * adapter alongside `tileOccupiedCheck` (`walkBlocker`). The leader's
     * step animates straight off the keypress — the engine's `canMoveTo`
     * never sees it — so the block has to be asked here, and it reads like
     * walking into a wall: the sprite turns but does not commit, and no turn
     * is spent. A hold lasts a few turns and never stops an attack, an item
     * or a wait, so it cannot strand the player.
     */
    public movementRooted?: () => boolean;
    /** A step `movementRooted` just refused: the adapter prints why. */
    public onRootedStep?: () => void;
    /**
     * What holds the leader's aim, wired by the adapter: a two-turn move it
     * is charging (from the charge to the release, owner 2026-12-30, doc 83
     * §3.8), or a strike of its own still playing out. Held, nothing the
     * player does turns it: no face-in-place hold or toggle, no pointer, no
     * step. The highlighted tile stays on the aim. Unset is never held.
     */
    public aimHeldBy?: () => 'charge' | 'strike' | null;
    /** A turn the charge just refused: the adapter says why. */
    public onTurnRefused?: () => void;
    /**
     * A step refused ONLY because a body stands on the tile — the walk is
     * otherwise legal. Once per press (a held key asks every frame). The
     * adapter decides whether the body is a teammate to bump (owner
     * 2026-11-06: a swap between two players is mutual).
     */
    public onBodyBlocked?: (x: number, y: number) => void;
    /** The tile `onBodyBlocked` last reported, until the direction is let go. */
    private bodyBlockHeld: string | null = null;
    public onTurnActionDecided?: (action: EntityAction) => void;
    /** Set by the adapter so the player can resolve move-specific animations on basic attack. */
    public defaultMoveName?: string;
    /** When this returns true a UI layer (ground menu) owns input — gameplay polling pauses. */
    public isUiCaptured?: () => boolean;
    /**
     * An attack press (Space, Z's tap, pad Ⓐ) facing somebody you can only
     * talk to (a mission client, a Secret Bazaar keeper): the scene talks to
     * them and returns true, and the swing never happens. A swing at either
     * hits nothing, so nothing a player relies on is lost (owner 2026-12-02,
     * the walk-up prompt). A press of the `mouse` (`attackToward`) talks only
     * to somebody on the faced tile: it never walks.
     */
    public talkInstead?: (facing: Direction8, by?: 'mouse') => boolean;
    /**
     * The HUD toolbar's "Face in place" toggle (doc 69 §3 [E], ticket H7):
     * while it reads true the leader turns instead of walking, exactly as if
     * Z (pad Y) were held. A level, not an edge: releasing a held Z while
     * the toggle is on leaves the lock on. Turning it on also turns the
     * leader to the nearest foe in sight, as the press of Z does.
     */
    public isFaceToggled?: () => boolean;
    /**
     * The right mouse button held on the floor: the same lock, but the leader
     * faces the pointer, so it never turns to a foe by itself.
     */
    public isFacePointerHeld?: () => boolean;
    /**
     * The toggle's value last frame, for its on edge. Undefined until the
     * first read: a toggle left on across a floor or a leader switch was not
     * just turned on.
     */
    private faceToggleWas?: boolean;
    /** Whether the toggle or the pointer asked for the lock last frame, for the off edge. */
    private faceLockWas = false;
    /**
     * Is the player's Sprint binding held on this pad or the keyboard
     * (`INPUT_ACTIONS.SPRINT` — Shift / pad Ⓑ by default)? Wired by the
     * scene to `HeldInputService`, which owns the bindings and the keyboard.
     * Unset, the walker never runs.
     */
    public sprintHeld?: (pad: Gamepad | null) => boolean;
    /**
     * Wait (owner 2026-12-02): the attack press (Space, pad Ⓐ) made while
     * Sprint is held passes the turn instead of swinging, and holding both
     * keeps passing turns (`rest-hold.ts`), unless the player moved Rest to a
     * control of its own (`restRoutes`). This is what a held rest
     * watches, wired by the scene. Unset, each press is still one wait, and
     * a hold adds none.
     */
    public restWatch?: () => RestWatch;
    /**
     * What rests on this pad and the keyboard (`rest-routes.ts`), wired by
     * the scene. Unset, the shipped chord.
     */
    public restRoutes?: (pad: Gamepad | null) => RestRoutes;
    /** Rest's own control was down last frame, and its key's press count then, for the press edge. */
    private restHeldWas = false;
    private restKeyPresses?: number;
    /** A held rest ended for a reason of the game's, not a release: the scene says why. */
    public onRestStopped?: (reason: Exclude<RestStopReason, 'released'>) => void;
    /**
     * The press of the Wait chord being honored, and the hold after it.
     * Made on first use: the walker specs build this class over its
     * prototype, where no field initializer runs.
     */
    private get rest(): RestHold {
        return (this.restHold ??= new RestHold());
    }
    private restHold?: RestHold;
    /**
     * The hunger stop on a held walk or sprint (#5509, `hunger-stop.ts`):
     * the belly's warning level now (`bellyWarningLevel`), wired by the
     * scene. Unset, a held walk never stops for hunger.
     */
    public bellyWarning?: () => BellyWarningLevel;
    /** A held walk just stopped because the belly crossed a warning line: the scene says why. */
    public onHungerStop?: (level: BellyWarningLevel) => void;
    /** Made on first use, like `rest`: the walker specs build this class over its prototype. */
    private get hunger(): HungerStop {
        return (this.hungerStop ??= new HungerStop());
    }
    private hungerStop?: HungerStop;
    /**
     * The run stop beside a buried item (`run-stop.ts`, after Explorers of
     * Sky's dash), wired by the scene beside `sprintHeld`: does this tile
     * hold something a run stops beside (a wall with a buried item)? A step
     * taken with Sprint and a direction held that brings such a tile into
     * the leader's 8 neighbors stops the run until the direction or Sprint
     * is pressed again. Unset, a run never stops for one.
     */
    public runStopAt?: (tile: GridPosition) => boolean;
    /** Made on first use, like `rest`: the walker specs build this class over its prototype. */
    private get run(): RunStop {
        return (this.runStop ??= new RunStop());
    }
    private runStop?: RunStop;
    /**
     * Confusion (doc 07 §1), wired by the turn engine. The leader's step and
     * swing animate straight off the keypress, so the roll has to happen HERE,
     * at the moment of commit — redirecting later would leave the sprite
     * walking one way while the grid moved another.
     */
    public confusionRedirect?: ConfusionRedirect;
    /**
     * Whether the spacebar's swing may play now (doc 55 §4.4), wired by the
     * scene on a host-combat floor. Unset is `'swing'`, which is every solo
     * run and every floor whose strikes resolve here.
     */
    public swingGate?: () => SwingGate;
    /**
     * Co-op (doc 55 §4.6), wired by the scene: true while the floor would
     * drop an action instead of sending it (a desync and its resync, a
     * history recovery, a handover, a cold join). A step is then refused
     * like a wall bump: the leader turns, nothing is spent, and
     * `onActionHeld` lets the scene say why. Unset is never held.
     */
    public actionsHeld?: () => boolean;
    /** A step or swing `actionsHeld` (or `swingGate`) just refused. */
    public onActionHeld?: () => void;
    /**
     * Click walk (#4540), wired by the scene: the next step of a planned
     * walk, or null for none. Asked only on an idle frame where the leader
     * could take a keyboard step — not turn-locked, warping, displaced,
     * bumping, under a menu or rotation-locked — and only while no keyboard
     * or pad direction is held, so a held direction always wins. A step it
     * returns goes through `input$` exactly as a key press does: confusion,
     * rooting, `actionsHeld`, body blocking and one step per turn all apply.
     * Anything but a unit step (each axis -1, 0 or 1, not both 0) is ignored.
     */
    public autoStep?: () => { dx: number; dy: number } | null;
    /**
     * A step of the leader's own landed on `pos` (`updateMovement`), fired
     * after `onTurnActionComplete`, which it does not replace: the adapter
     * owns that one. Warps, displacements and cinematic walks are not steps.
     */
    public onStepLanded?: (pos: GridPosition) => void;
    /**
     * The same landing as `onStepLanded`, fired right after it, for the
     * scene's own count of the leader's steps: the Egg's walk (doc 91 §2.2).
     * A hook of its own because `onStepLanded` is the click walk's, which
     * sets and clears it with the leader it binds.
     */
    public onStepCounted?: () => void;
    private debugText?: Phaser.GameObjects.Text;
    private currentActionName: string | null = null;

    // Debug tools — built only under ?debug (`setupDebug`)
    private debugGraphics?: Phaser.GameObjects.Graphics;
    private offsetPointsGraphics?: Phaser.GameObjects.Graphics;
    private showOffsetPoints = false;

    // Animation data
    private animationData: Record<string, unknown> = {};

    // Constants
    private readonly TILE_SIZE = DungeonConfig.TILE.TILE_SIZE;

    // Keyboard controls
    private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
    /** WASD movement (alongside arrows). */
    private wasd?: { w: Phaser.Input.Keyboard.Key; a: Phaser.Input.Keyboard.Key; s: Phaser.Input.Keyboard.Key; d: Phaser.Input.Keyboard.Key };
    private spaceKey?: Phaser.Input.Keyboard.Key;
    /**
     * Keydown edges, banked for the frame that follows them.
     *
     * Every movement/attack read below polls `Key.isDown`, and Phaser
     * resolves a keydown and its keyup the instant each DOM event fires —
     * so a press released between two `scene.update` calls leaves nothing to
     * poll and is silently lost (key-tap-latch.ts has the mechanism). The
     * latch makes such a press visible for exactly one frame, which is what
     * holding the key for that frame would have done.
     */
    private readonly keyTaps = new KeyTapLatch();
    /**
     * The camera's quarter turns, clockwise (Giratina's turned arena,
     * `inverted-arena.ts`): 0 on every other floor. While the view is turned
     * the direction pressed turns with it, so "up" walks up the SCREEN. The
     * keyboard, a pad and the touch deck (it feeds the virtual pad) all go
     * through `readKeyboardDirection` and `readGamepadDirection`. A click
     * walk needs nothing: its target is the camera's world point, which
     * already undoes the turn.
     */
    private viewQuarterTurns = 0;
    /** The Face hold's grid on this floor, or null for the usual thin red one over the whole map. */
    private gridLook: RotationGridLook | null = null;
    private hasArrivedAtTile = false;

    private dataManager: DungeonDataManager; // Add this property

    // RxJS Subjects
    private readonly destroy$ = new Subject<void>();
    private readonly input$ = new Subject<MovementInput>();

    private pendingIdleAfterWalk = false;

    /** Run modifier: the Sprint binding, as this frame read it (`sprintHeld`). */
    public get isRunHeld(): boolean {
        return this.runHeld;
    }

    /**
     * Once a frame, before anything moves. A menu owns the pad AND the
     * keyboard, so neither runs underneath it.
     */
    private readRunHeld(pad: Gamepad | null, uiCaptured: boolean): void {
        this.runHeld = !uiCaptured && (this.sprintHeld?.(pad) ?? false);
    }

    // Rotation lock (Z key / gamepad Y)
    private rotationLocked = false;
    private rotationHighlight?: Phaser.GameObjects.Graphics;
    private rotationGrid?: Phaser.GameObjects.Graphics;
    private zKey?: Phaser.Input.Keyboard.Key;
    private prevGamepadY = false;
    /** Ⓨ (or the touch deck's Y) is holding the lock: it went down on a gameplay frame and is still down. */
    private padFaceHeld = false;
    /** A face key (Z / C / R) is holding the lock. */
    private keyFaceHeld = false;
    /** The face keys, for `pollFaceHolds` (a reset key emits no `up`). */
    private faceKeys: Phaser.Input.Keyboard.Key[] = [];
    private prevGamepadA = false;
    private runHeld = false;
    private lastDiagonalTime = 0;
    private readonly DIAGONAL_GRACE_MS = 120;

    // Enemy targeting (Z / gamepad Y): set by the scene, returns the ids and
    // grid positions of enemies the player can currently see
    public getVisibleEnemies?: () => { id: string; x: number; y: number }[];
    private targetCycleIndex = 0;
    /** The nearest foe at the last press: another one nearest restarts the cycle. */
    private nearestTargetId: string | null = null;
    // Z pressed mid-step: the orient runs as soon as the step lands instead
    // of being swallowed (2026-07-21)
    private queuedFaceEnemy = false;

    // Keyboard listeners that must detach on destroy: Phaser Key objects are
    // shared per scene, so a rebuilt player (boss-floor entry) would leave
    // the old player's handlers firing first — on destroyed sprites.
    private keyBindings: {
        key: Phaser.Input.Keyboard.Key;
        event: string;
        handler: (...args: unknown[]) => void;
    }[] = [];

    // Walk-to-idle: let walk cycle finish before switching to idle
    private pendingWalkToIdle = false;
    private walkToIdleHandler?: () => void;

    // Track subscriptions
    private updateSubscription?: Subscription;
    private readonly update$ = new Subject<{ time: number; delta: number }>();

    constructor(
        private scene: Scene,
        startX: number,
        startY: number,
        dungeonDataManager: DungeonDataManager,
        /** The scene's logger; this class is built outside an injection context. */
        private readonly logger: Pick<LoggerService, 'debug'>,
        private animationDriver?: IDungeonAnimationDriver,
        /**
         * The Dev tools switches, when the developer gate was open at build
         * time (`DebugToolsService.canUseDevTools()`); null for a player.
         */
        private readonly devTools: DevToolSwitches | null = null,
    ) {
        this.dataManager = dungeonDataManager;
        this.currentGridPosition = { x: startX, y: startY };

        this.setupSprites(startX, startY); // <- now delegates to driver if present
        this.setupAnimations(); // <- now delegates to driver if present
        this.setupDebug();
        this.setupControls();
        this.setupRxJS();
    }

    public useMove(animName: string): void {
        // treat like a one-shot action (same lock as attack)
        this.isAttacking = true;

        // cancel any pending movement so action starts clean
        this.isMoving = false;
        this.targetGridPosition = null;
        this.hasArrivedAtTile = false;
        this.cancelPendingWalkToIdle();

        const dir = this.currentDirection as Direction8;

        if (this.animationDriver) {
            // Resolve to a playable animation. animName is usually a MOVE
            // name (e.g. "Ember") with no sprite anim of its own — resolve
            // it by animationType (Shoot/Charge/…) exactly like remote
            // ghosts do, instead of collapsing everything to Attack.
            let resolved = animName;
            if (
                this.animationDriver.hasAnimation &&
                !this.animationDriver.hasAnimation(animName, dir)
            ) {
                resolved = this.animationDriver.resolveAttackAnim
                    ? this.animationDriver.resolveAttackAnim(
                          getPMDMove(animName).animationType,
                          animName,
                          dir,
                      )
                    : 'Attack';
            }
            this.currentActionName = resolved;
            if (resolved === 'Attack') {
                this.animationDriver.playAttack(dir);
            } else {
                this.animationDriver.playNamed(resolved, dir);
            }
        } else {
            this.currentActionName = animName;
            this.sprite.play(`${animName}-${this.currentDirection}`);
            this.shadow.play(`${animName}-shadow-${this.currentDirection}`);
        }
    }

    private setupRxJS() {
        // Create core update stream that all other streams will use
        const update$ = this.update$.pipe(takeUntil(this.destroy$), share());

        // Input handling stream
        const movement$ = this.input$.pipe(
            withLatestFrom(update$),
            filter(() => !this.isMoving && !this.isAttacking), // Only process new movement when not already moving
            map(([input, _tick]) => {
                if (this.refusesTurn()) return null;
                this.updateDirection(input.dx, input.dy);

                // The floor would drop this step (co-op recovery): turn, do
                // not walk, and roll nothing — before confusion's draw.
                if (this.actionsHeld?.()) {
                    this.onActionHeld?.();
                    return null;
                }

                // Confusion (doc 07 §1): the step goes somewhere else. Rolled
                // here, before the tween starts, so the sprite and the grid
                // agree on where we actually went.
                let { dx, dy } = input;
                const redirect = this.confusionRedirect?.(
                    'move',
                    this.currentDirection as Direction8,
                );
                if (redirect === 'hold') {
                    this.spendTurnHolding();
                    return null;
                }
                if (redirect) {
                    this.currentDirection = redirect;
                    ({ x: dx, y: dy } = DIRECTION_OFFSETS[redirect]);
                }

                const newX = this.currentGridPosition.x + dx;
                const newY = this.currentGridPosition.y + dy;

                if (
                    this.canMoveToWithDiagonalChecks(
                        this.currentGridPosition.x,
                        this.currentGridPosition.y,
                        dx,
                        dy,
                    )
                ) {
                    return { x: newX, y: newY };
                }
                // A confused step into a wall is a spent turn, not a free
                // re-roll — otherwise the player just taps again until the
                // roll lets them go where they meant to.
                if (redirect) this.spendTurnHolding();
                else if (this.movementRooted?.()) this.onRootedStep?.();
                else if (
                    this.canMoveToWithDiagonalChecks(
                        this.currentGridPosition.x,
                        this.currentGridPosition.y,
                        dx,
                        dy,
                        true,
                    )
                ) {
                    const key = `${newX},${newY}`;
                    if (this.bodyBlockHeld !== key) {
                        this.bodyBlockHeld = key;
                        this.onBodyBlocked?.(newX, newY);
                    }
                }
                return null;
            }),
            filter((val): val is { x: number; y: number } => val !== null),
            takeUntil(this.destroy$),
        );

        // Subscribe to movement inputs
        this.updateSubscription = merge(
            // Movement subscription
            movement$.pipe(
                tap(pos => {
                    if (!this.sprite?.scene || !this.shadow?.scene) return;
                    const stepDx = pos.x - this.currentGridPosition.x;
                    const stepDy = pos.y - this.currentGridPosition.y;
                    const o = this.overshoot;
                    this.stepOvershot = this.settleOvershoot(
                        !!o && o.dx === stepDx && o.dy === stepDy && o.frame + 1 === this.frameNumber(),
                    );
                    this.noteHungerStep();
                    this.noteRunStep(pos);
                    this.startMovement(stepDx, stepDy);
                    this.startWalkAnimation();
                    this.walkFirstFrame();
                }),
            ),
            // Game update subscription
            update$.pipe(
                tap(({ time, delta }) => {
                    // First and unconditional: this frame inherits the key
                    // edges banked since the last one, and retires the
                    // previous frame's whether it read them or not. A frame
                    // that bails below must not leak a tap into the next.
                    this.keyTaps.beginFrame();
                    this.frameDeltaMs = delta;
                    const mousePress = this.mousePress;
                    this.mousePress = null;
                    if (!this.sprite?.scene || !this.shadow?.scene) return;

                    // Gamepad buttons: Y = rotation lock (+ target cycle),
                    // A = attack (mirrors Z / SPACE). Run is the Sprint
                    // binding, read below for the keyboard and pad at once.
                    // Polled straight from navigator.getGamepads — Phaser's
                    // plugin misses pads connected before the canvas booted
                    // (see gamepad-poll.ts).
                    const uiCaptured = this.isUiCaptured?.() ?? false;
                    const gamepad = activeGamepad();
                    let gamepadAttack = false;
                    /** Ⓐ is down this frame, for the Wait chord's hold. */
                    let padAHeld = false;
                    this.pollFaceHolds(gamepad, uiCaptured);
                    if (gamepad && uiCaptured) {
                        // Menu owns the pad: keep edge-detection state current so
                        // the button that closes the menu can't fire an attack
                        // on the frame input returns to gameplay.
                        this.prevGamepadA = padButtonPressed(gamepad, LibGamepadButton.A);
                    } else if (gamepad) {
                        const aPressed = padButtonPressed(gamepad, LibGamepadButton.A);
                        padAHeld = aPressed;
                        gamepadAttack = aPressed && !this.prevGamepadA;
                        this.prevGamepadA = aPressed;
                    }
                    this.readRunHeld(gamepad, uiCaptured);
                    // A direction let go (keys and stick) ends a hunger stop.
                    if (this.bellyWarning) this.hunger.release(this.isDirectionHeld());
                    // …and the direction or Sprint let go ends a run stop.
                    if (this.runStopAt) this.run.release(this.isDirectionHeld(), this.runHeld);

                    const faceToggled = this.isFaceToggled?.();
                    const faceLock = !!faceToggled || !!this.isFacePointerHeld?.();
                    if (faceLock && !this.rotationLocked) {
                        this.rotationLocked = true;
                        this.drawRotationGrid();
                        this.drawRotationHighlight();
                    } else if (!faceLock && this.faceLockWas && this.rotationLocked) {
                        this.rotationLocked = false;
                        this.clearRotationOverlay();
                    }
                    this.faceLockWas = faceLock;
                    if (faceToggled && this.faceToggleWas === false) {
                        this.targetCycleIndex = 0;
                        this.cycleFaceEnemy();
                    }
                    this.faceToggleWas = faceToggled;

                    // A Z press swallowed mid-step fires now that we're free
                    if (
                        this.queuedFaceEnemy &&
                        !this.aimHeldBy?.() &&
                        !this.isMoving &&
                        !this.isAttacking &&
                        !this.isWarping &&
                        !this.isDisplacing &&
                        !uiCaptured
                    ) {
                        this.queuedFaceEnemy = false;
                        this.cycleFaceEnemy();
                    }

                    if (this.isWarping) {
                        this.updateWarpFlight(delta);
                    } else if (this.isAttacking) {
                        this.updateAttackAnimation();
                    } else if (this.isMoving) {
                        this.updateMovement(delta);
                    } else if (uiCaptured) {
                        // Ground menu open: arrows/d-pad navigate the menu, not
                        // the character. In-flight move/attack above still finish,
                        // then the walk cycle settles to idle.
                        if (!this.pendingWalkToIdle) this.scheduleIdleAfterWalkCycle();
                    } else if (this.rotationLocked) {
                        // Rotation lock mode: change direction without moving.
                        // Deliberately NOT gated on turnLocked — facing is
                        // cosmetic aiming, and in MP round lockstep the
                        // non-actor is turnLocked most of the time (Z felt
                        // dead on the client while it worked on the host).
                        const { dx, dy } = this.readRawDirection();
                        if ((dx !== 0 || dy !== 0) && !this.refusesTurn()) {
                            const isDiagonal = dx !== 0 && dy !== 0;
                            const now = this.scene.time.now;

                            if (isDiagonal) {
                                this.lastDiagonalTime = now;
                                this.updateDirection(dx, dy);
                            } else if (now - this.lastDiagonalTime > this.DIAGONAL_GRACE_MS) {
                                this.updateDirection(dx, dy);
                            }
                            // else: within grace period — keep the diagonal direction

                            if (this.animationDriver) {
                                this.animationDriver.setIdle(this.currentDirection as Direction8);
                            }
                            this.drawRotationHighlight();
                        }
                    } else {
                        this.observeHunger();
                        // A charge leaves the leader no prompt, so a step
                        // pressed now is refused here, where it can say so.
                        if (this.aimHeldBy?.() === 'charge' && this.isDirectionHeld()) this.onTurnRefused?.();
                        const { dx, dy } = this.readInput();
                        if ((dx !== 0 || dy !== 0) && (this.hungerStop?.holding || this.runStop?.holding)) {
                            // Hunger stop (`hunger-stop.ts`) or run stop
                            // (`run-stop.ts`): the leader stands until the
                            // direction (for a run, or Sprint) is let go and
                            // pressed again.
                            if (!this.pendingWalkToIdle) this.scheduleIdleAfterWalkCycle();
                        } else if (dx !== 0 || dy !== 0) {
                            this.cancelPendingWalkToIdle();
                            this.input$.next({ dx, dy, timestamp: time });
                        } else if (!this.isDirectionHeld()) {
                            const auto = this.readAutoStep();
                            if (auto) {
                                this.cancelPendingWalkToIdle();
                                this.input$.next({ ...auto, timestamp: time });
                            } else {
                                this.bodyBlockHeld = null;
                                if (!this.pendingWalkToIdle) this.scheduleIdleAfterWalkCycle();
                            }
                        }
                    }

                    // SPACE has the movement keys' hole too: `JustDown` reads
                    // `_justDown`, and `Key.onUp` clears it, so a swing
                    // released between two frames never happened as far as
                    // this poll is concerned (key-tap-latch.ts).
                    //
                    // Both halves are evaluated, never short-circuited:
                    // `JustDown` is what CONSUMES `_justDown`, so skipping it
                    // on a latched tap of a key that is still held would let
                    // the same press swing again next frame.
                    const spaceTapped = this.keyTaps.wasTapped(this.spaceKey);
                    const spaceJustDown =
                        !!this.spaceKey && Phaser.Input.Keyboard.JustDown(this.spaceKey);

                    const spacePressed = spaceTapped || spaceJustDown;

                    // Wait: the attack press with Sprint held passes the turn
                    // and never swings (no animation, no PP, no confusion
                    // roll, no talk). Held, it keeps passing turns. A key or
                    // button the player set for Rest does the same, and the
                    // chord it replaced swings (`rest-routes.ts`).
                    const routes = this.restRoutes?.(gamepad) ?? SHIPPED_REST;
                    const keyChord = this.runHeld && routes.keyChord;
                    const padChord = this.runHeld && routes.padChord;
                    const restKeyTapped = routes.keyPresses !== (this.restKeyPresses ?? routes.keyPresses);
                    const restHeld = routes.held || restKeyTapped;
                    const restPressed = !uiCaptured && (restKeyTapped || (routes.held && !this.restHeldWas));
                    this.restKeyPresses = routes.keyPresses;
                    this.restHeldWas = routes.held;
                    if ((spacePressed && keyChord) || (gamepadAttack && padChord) || restPressed) this.rest.press(time);
                    const rest = this.rest.frame(
                        time,
                        (keyChord && this.keyTaps.isDown(this.spaceKey)) || (padChord && padAHeld) || restHeld,
                        this.canCommitWait(uiCaptured),
                        this.restWatch,
                    );
                    if (rest === 'wait') this.commitWait();
                    else if (rest && rest !== 'released') this.onRestStopped?.(rest);

                    // Attack input check — skip while rotation locked or the
                    // turn engine hasn't granted input (else the animation
                    // plays without an action ever being committed)
                    const swingPressed = (spacePressed && !keyChord) || (gamepadAttack && !padChord);
                    if (rest === 'wait') {
                        // The turn is spent: nothing else this frame.
                    } else if (mousePress) {
                        this.swingAtPointer(mousePress, uiCaptured);
                    } else if (
                        swingPressed &&
                        !this.rotationLocked &&
                        this.canSwing(uiCaptured) &&
                        !this.talkInstead?.(this.currentDirection as Direction8)
                    ) {
                        this.isAttacking = true;
                        this.startAttackAnimation();
                    }

                    this.drawOffsetPoints();

                    // An overshoot is one frame long: the frame after it either
                    // started the step it foresaw, or puts the sprite back.
                    if (this.overshoot && this.overshoot.frame !== this.frameNumber()) this.settleOvershoot(false);
                }),
            ),
        ).subscribe();

        // Setup scene update event
        const updateHandler = (time: number, delta: number) => {
            this.update$.next({ time, delta });
        };

        this.scene.events.on('update', updateHandler);

        // Ensure cleanup of event listener
        this.destroy$.pipe(take(1)).subscribe(() => {
            this.logger.debug('Destroying player turn off update handler');
            this.scene.events.off('update', updateHandler);
        });
    }

    /**
     * How long the leader has been walking the step he is in, and how much of
     * the last frame's travel his previous step had no tile left to spend.
     *
     * The carry is what makes a held direction ONE motion across tiles. A step
     * lands partway through a frame; throwing the rest of that frame away, and
     * then starting the next step a frame after the prompt reopens, is a hold
     * of two frames on every tile (grid-walk.ts, 2026-11-30). It is only
     * spent by a step that starts on the very next frame — anything later is
     * a new walk from a standstill, not a continuation.
     */
    private stepClockMs = 0;
    private stepCarryMs = 0;
    private stepCarryFrame = -1;
    /** The step being started continues an overshoot (`settleOvershoot(true)`). */
    private stepOvershot = false;
    /** The grid direction of the step in progress, or of the last one. */
    private stepHeading: { dx: number; dy: number } | null = null;
    /** This frame's delta, for the step an input starts mid-update. */
    private frameDeltaMs = 0;

    /**
     * The step the leader is in, for followers (`followerWalkPlan`): how long
     * he has walked it and how long it takes in all. Null when he is not
     * stepping.
     */
    public currentStep(): { elapsedMs: number; totalMs: number; from: { x: number; y: number } } | null {
        if (!this.isMoving || !this.targetGridPosition || !this.sprite?.scene) return null;
        return {
            elapsedMs: this.stepClockMs,
            totalMs: this.stepClockMs + this.remainingStepDurationMs(),
            // `currentGridPosition` is the tile he is leaving until he lands.
            from: { ...this.currentGridPosition },
        };
    }

    /**
     * The landing frame drawn past the tile, when the step that follows is
     * expected on the next frame.
     *
     * A step lands partway through a frame. The next one cannot start in that
     * update: the prompt only reopens once the round has heard of the landing,
     * and the round is asynchronous. Clamping to the tile and paying the rest
     * back on the next step's first frame keeps the time honest but not the
     * picture: a short frame, then a long one, on every tile, for the leader
     * and for everything that moves with him (a partner, the camera). At 60Hz
     * out of phase that drew 0.886px then 2.314px against a steady 1.6
     * (measured at render, 2026-11-30).
     *
     * So when the same direction is still held and the next tile can be
     * entered, the sprite is drawn the rest of the frame's travel past the
     * tile. The grid, the landing and every event stay on the tile. The step
     * that follows starts from where the sprite is and adds no carry; a frame
     * that brings no such step puts the sprite back (`settleOvershoot`).
     *
     * `trust` keeps a floor that does not chain steps frame to frame (a co-op
     * round waiting on other players) from overshooting and undoing on every
     * tile: one undone guess stops the guessing until a step chains again.
     */
    private overshoot: {
        tileX: number;
        tileY: number;
        x: number;
        y: number;
        dx: number;
        dy: number;
        frame: number;
        carryMs: number;
    } | null = null;
    private overshootTrust = true;

    /** The overshoot drawn this frame, for a partner that lands with the leader (`EnemyEntity`). */
    public landingOvershoot(): { carryMs: number; tile: { x: number; y: number } } | null {
        const o = this.overshoot;
        if (!o || o.frame !== this.frameNumber()) return null;
        return { carryMs: o.carryMs, tile: { ...this.currentGridPosition } };
    }

    /**
     * End the overshoot. `keep` is the step that follows it, in its direction:
     * the sprite stays where it was drawn. Anything else puts it back on the
     * tile, unless something has already moved it (a warp, a displacement).
     */
    private settleOvershoot(keep: boolean): boolean {
        const o = this.overshoot;
        if (!o) return false;
        this.overshoot = null;
        if (keep) return true;
        this.overshootTrust = false;
        if (this.sprite?.scene && this.sprite.x === o.x && this.sprite.y === o.y && !this.isMoving) {
            this.sprite.setPosition(o.tileX, o.tileY);
            this.shadow?.setPosition(o.tileX, o.tileY);
        }
        return false;
    }

    /** Draw the landing frame's leftover travel past the tile when the held direction carries on. */
    private drawOvershoot(carryPx: number, dx: number, dy: number, worldX: number, worldY: number): void {
        const frame = this.frameNumber();
        if (frame === null || carryPx <= 0 || !this.overshootTrust) return;
        if (this.isMoving || this.isAttacking || this.isWarping || this.isDisplacing || this.rotationLocked) return;
        if (this.isUiCaptured?.()) return;
        // A starving step stops the held walk after it (`hunger-stop.ts`).
        if (this.hungerStop?.holding) return;
        // A run that arrived beside a buried item stops on this tile (`run-stop.ts`).
        if (this.runStop?.holding) return;
        // Something the landing did has already moved the body.
        if (this.sprite.x !== worldX || this.sprite.y !== worldY) return;
        const held = this.readRawDirection();
        if (held.dx !== dx || held.dy !== dy) return;
        const { x, y } = this.currentGridPosition;
        if (!this.canMoveToWithDiagonalChecks(x, y, dx, dy)) return;
        const length = Math.hypot(dx, dy);
        const ox = worldX + (dx / length) * carryPx;
        const oy = worldY + (dy / length) * carryPx;
        this.sprite.setPosition(ox, oy);
        this.shadow.setPosition(ox, oy);
        this.overshoot = {
            tileX: worldX,
            tileY: worldY,
            x: ox,
            y: oy,
            dx,
            dy,
            frame,
            carryMs: this.stepCarryMs,
        };
    }

    /** The game loop's frame counter, or null once the scene is gone. */
    public frameNumber(): number | null {
        return this.scene?.game?.loop?.frame ?? null;
    }

    /**
     * Walk the first frame of a step in the frame its input arrived, plus
     * whatever the previous step overshot its tile by when this one follows
     * it directly. Capped at half a tile so a long frame cannot land the step
     * before the engine has heard it was taken.
     */
    private walkFirstFrame(): void {
        const frame = this.frameNumber();
        const chained = frame !== null && frame - this.stepCarryFrame === 1;
        if (chained) this.overshootTrust = true;
        // An overshoot has already drawn the carry: the sprite stands that far
        // into this step, so only the step's clock still owes it.
        const drawn = chained && this.stepOvershot;
        this.stepOvershot = false;
        if (drawn) this.stepClockMs += this.stepCarryMs;
        const first = this.frameDeltaMs + (chained && !drawn ? this.stepCarryMs : 0);
        this.stepCarryMs = 0;
        this.updateMovement(Math.min(first, defaultStepDurationMs(this.isRunHeld) / 2));
    }

    private updateMovement(delta: number) {
        if (!this.targetGridPosition) return;

        // Convert delta from ms to seconds
        const dt = delta / 1000;

        // Sprint pressed or let go mid-step changes the pace on this frame:
        // `isRunHeld` is re-read every frame. The pace is shared with every follower
        // (grid-walk.ts) — allies and enemies size their walk tween from it.
        const moveDistance = gridWalkSpeedPxPerSec(this.isRunHeld) * dt;

        const targetWorldX = tileToWorld(this.targetGridPosition.x);
        const targetWorldY = tileToWorld(this.targetGridPosition.y);

        const dx = targetWorldX - this.sprite.x;
        const dy = targetWorldY - this.sprite.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        this.stepClockMs += delta;

        if (distance <= moveDistance + WALK_LANDING_SLACK_PX) {
            // We would overshoot => clamp to the tile, and bank the overshoot
            // for a step that follows on the next frame (`walkFirstFrame`).
            this.stepCarryMs = (Math.max(0, moveDistance - distance) / gridWalkSpeedPxPerSec(this.isRunHeld)) * 1000;
            this.stepCarryFrame = this.frameNumber() ?? -1;
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY);
            this.currentGridPosition = { ...this.targetGridPosition };

            // Always complete the turn — enemies move between each player step
            this.isMoving = false;
            this.targetGridPosition = null;
            this.hasArrivedAtTile = true;

            // Taken before the turn completes: a trap sprung by the landing
            // can warp the body before `onStepLanded` hears of the step.
            const landed = { ...this.currentGridPosition };
            const heading = this.stepHeading;
            this.onTurnActionComplete?.({
                type: 'move',
                direction: this.currentDirection as Direction8,
                targetPosition: { ...landed },
            });
            this.onStepLanded?.(landed);
            this.onStepCounted?.();
            if (heading) {
                this.drawOvershoot(Math.max(0, moveDistance - distance), heading.dx, heading.dy, targetWorldX, targetWorldY);
            }
        } else {
            // partial step
            const ndx = dx / distance;
            const ndy = dy / distance;
            this.sprite.x += ndx * moveDistance;
            this.sprite.y += ndy * moveDistance;
            this.shadow.x = this.sprite.x;
            this.shadow.y = this.sprite.y;
        }
    }

    /**
     * Wall-clock left in the leader's own step, or 0 when he is not stepping.
     *
     * Reported for `TurnEngine.stepDurationMs`, and NOT what a follower's
     * walk tween is sized from — that was tried on 2026-09-20 and reverted
     * the same day, because a follower crossing a whole tile in whatever the
     * leader had left moves at a different speed every round (grid-walk.ts
     * has the full account). Followers cover their own distance at the shared
     * pace instead, which is what actually lands the team together.
     *
     * Measured from the SPRITE rather than the grid, so this stays an honest
     * read of the leader's progress through his step.
     */
    public remainingStepDurationMs(): number {
        if (!this.isMoving || !this.targetGridPosition || !this.sprite?.scene) return 0;
        const dx = tileToWorld(this.targetGridPosition.x) - this.sprite.x;
        const dy = tileToWorld(this.targetGridPosition.y) - this.sprite.y;
        return (Math.hypot(dx, dy) / gridWalkSpeedPxPerSec(this.isRunHeld)) * 1000;
    }

    /** Input freeze while the warp flight plays (classic PMD teleport). */
    private isWarping = false;

    /**
     * Teleport (warp trap / warp seed / orb): grid, sprite, shadow and
     * camera all move together — mutating only the grid position leaves
     * the sprite behind and silently desyncs every later move.
     *
     * A warp can land mid-glide (stepping ONTO a warp trap always does):
     * the engine deferred the move-animation await to the enemy phase, and
     * nulling targetGridPosition kills the arrival callback that resolves
     * it — the pending action MUST be completed here or the turn loop
     * deadlocks (the post-warp "can't move, can't open the menu" freeze).
     */
    public warpTo(x: number, y: number): void {
        this.cancelDisplacement();
        const pendingTurnAction = this.onTurnActionComplete;
        this.currentGridPosition = { x, y };
        this.targetGridPosition = null;
        this.isMoving = false;
        this.hasArrivedAtTile = true;
        pendingTurnAction?.({
            type: 'move',
            direction: this.currentDirection as Direction8,
            targetPosition: { x, y },
        });

        const worldX = tileToWorld(x);
        const worldY = tileToWorld(y);
        if (!this.sprite?.scene) {
            return; // torn down mid-warp — grid state is already correct
        }
        this.playWarpFlight(worldX, worldY);
    }

    /**
     * Walking under a host order — the PMD swap seen from the displaced side.
     * Input is held until the body lands, exactly as it is for a warp flight:
     * a keypress mid-tween would start a step from a tile the sprite has not
     * reached, with `updateMovement` and the tween fighting over it.
     */
    private isDisplacing = false;
    private displacement?: { tween: Phaser.Tweens.Tween; settle: Phaser.Time.TimerEvent };

    /**
     * We and a teammate walked into each other (the PMD swap, mutual
     * between players, doc 10 §3.1) and the host moved us into their tile.
     * That is a STEP, and it is played
     * as one — the same distance-over-a-constant-pace walk every follower
     * tweens (`EnemyEntity.executeMove`, grid-walk.ts) — not the warp flight
     * `rollbackPlayerTo` plays for a genuine race. The flight is what the
     * owner saw as teammates "teleporting" (2026-09-22).
     *
     * The grid position is final the moment this is called (the `warpTo`
     * rule): the engine, and every enemy that acts during the walk, reads the
     * landed tile; only the sprite is still travelling.
     *
     * Returns false when the body is not free to walk — mid-step, mid-swing,
     * in a warp flight, already being displaced, torn down, or further from
     * the tile than one step can honestly cover (`maxCatchUpStepPx`). The
     * caller warps instead, which is what every displacement used to do.
     */
    public displaceWalkTo(x: number, y: number): boolean {
        if (this.isMoving || this.isAttacking || this.isWarping || this.isDisplacing) return false;
        if (!this.sprite?.scene || !this.shadow?.scene) return false;
        const worldX = tileToWorld(x);
        const worldY = tileToWorld(y);
        const stepPx = Math.hypot(worldX - this.sprite.x, worldY - this.sprite.y);
        if (stepPx > maxCatchUpStepPx()) return false;

        const dx = Math.sign(x - this.currentGridPosition.x);
        const dy = Math.sign(y - this.currentGridPosition.y);
        // Carried in the middle of a charge, it keeps facing its aim.
        if ((dx !== 0 || dy !== 0) && !this.aimHeldBy?.()) this.updateDirection(dx, dy);
        this.currentGridPosition = { x, y };
        this.targetGridPosition = null;

        const fast = this.isRunHeld;
        const duration = clampStepDurationMs(walkDurationMs(stepPx, fast), fast);
        this.isDisplacing = true;
        this.startWalkAnimation();
        const finish = () => {
            if (!this.isDisplacing) return;
            this.isDisplacing = false;
            this.displacement = undefined;
            if (!this.sprite?.scene || !this.shadow?.scene) return;
            this.sprite.setPosition(worldX, worldY);
            this.shadow.setPosition(worldX, worldY);
            this.setIdleFrame();
        };
        this.displacement = {
            tween: this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: worldX,
                y: worldY,
                duration,
                ease: 'Linear',
                onComplete: finish,
            }),
            // Safety net, the follower's (`MOVE_TWEEN_GRACE_MS`): a tween
            // killed mid-flight never fires onComplete, and input must not
            // stay held for it.
            settle: this.scene.time.delayedCall(duration + MOVE_TWEEN_GRACE_MS, finish),
        };
        return true;
    }

    /**
     * Bump toward a neighbouring tile and back (owner 2026-11-06): the step
     * into a teammate player that a one-sided walk cannot take. Faces that
     * way; the sprite nudges `BALANCE.teammateBump.px` and returns. The grid
     * position never changes, input is not held, and nothing is spent.
     * Reduced motion keeps the turn to face and drops the nudge.
     */
    public bump(dx: number, dy: number): void {
        if (this.isMoving || this.isAttacking || this.isWarping || this.isDisplacing || this.isBumping) return;
        if (!this.sprite?.scene || !this.shadow?.scene) return;
        this.updateDirection(dx, dy);
        this.setIdleFrame();
        if (prefersReducedMotion()) return;
        const homeX = tileToWorld(this.currentGridPosition.x);
        const homeY = tileToWorld(this.currentGridPosition.y);
        const { px, ms } = BALANCE.teammateBump;
        const length = Math.hypot(dx, dy) || 1;
        this.isBumping = true;
        this.scene.tweens.add({
            targets: [this.sprite, this.shadow],
            x: homeX + (dx / length) * px,
            y: homeY + (dy / length) * px,
            duration: ms,
            yoyo: true,
            ease: 'Sine.easeOut',
            onComplete: () => {
                this.isBumping = false;
                if (!this.sprite?.scene || !this.shadow?.scene || this.isMoving || this.isWarping || this.isDisplacing) {
                    return;
                }
                this.sprite.setPosition(homeX, homeY);
                this.shadow.setPosition(homeX, homeY);
            },
        });
    }

    /** A bump's nudge is in flight (`bump`). */
    private isBumping = false;

    /** A warp landing on top of a displacement takes the body: end the walk. */
    private cancelDisplacement(): void {
        if (!this.isDisplacing) return;
        this.displacement?.tween.remove();
        this.displacement?.settle.remove(false);
        this.displacement = undefined;
        this.isDisplacing = false;
    }

    /**
     * Classic PMD teleport visual: a ring bursts at take-off, the sprite
     * flies up off screen, the camera snaps to the destination, and the
     * sprite drops back down onto the landing tile. Input holds via
     * isWarping until touchdown; grid state is already final, so enemies
     * acting during the flight stay consistent.
     */
    /** Manual flight state — driven from update$ each frame. (A scene tween
     *  proved unreliable here: it sat ACTIVE at totalElapsed 0 while the
     *  scene ran at full fps, so the flight animates the way the walk glide
     *  does — per-frame delta math in the update pipeline.) */
    private warpFlight?: {
        stage: 'up' | 'down';
        elapsed: number;
        fromY: number;
        apexY: number;
        landX: number;
        landY: number;
    };
    private static readonly WARP_STAGE_MS = 320;

    private playWarpFlight(worldX: number, worldY: number): void {
        const cam = this.scene.cameras.main;
        this.isWarping = true;
        // The camera follows the sprite — unhook it or the flight drags the
        // view off the map (classic PMD: the camera holds, the mon flies)
        cam.stopFollow();
        this.spawnWarpRing(this.sprite.x, this.sprite.y);
        this.shadow.setVisible(false);
        const flyHeight = (cam.worldView.height || 480) / 2 + this.TILE_SIZE * 3;
        this.warpFlight = {
            stage: 'up',
            elapsed: 0,
            fromY: this.sprite.y,
            apexY: this.sprite.y - flyHeight,
            landX: worldX,
            landY: worldY,
        };
    }

    /** Per-frame flight step (see warpFlight note). */
    private updateWarpFlight(delta: number): void {
        const flight = this.warpFlight;
        if (!flight) {
            this.isWarping = false;
            return;
        }
        flight.elapsed += delta;
        const t = Math.min(1, flight.elapsed / DungeonPlayer.WARP_STAGE_MS);
        if (flight.stage === 'up') {
            const eased = t * t * t; // cubic ease-in
            this.sprite.y = flight.fromY + (flight.apexY - flight.fromY) * eased;
            this.shadow.y = this.sprite.y;
            if (t >= 1) {
                const cam = this.scene.cameras.main;
                cam.centerOn(flight.landX, flight.landY);
                this.shadow.setPosition(flight.landX, flight.landY);
                const flyHeight = flight.fromY - flight.apexY;
                this.sprite.setPosition(flight.landX, flight.landY - flyHeight);
                flight.stage = 'down';
                flight.elapsed = 0;
                flight.fromY = flight.landY - flyHeight;
            }
        } else {
            const eased = 1 - Math.pow(1 - t, 3); // cubic ease-out
            this.sprite.y = flight.fromY + (flight.landY - flight.fromY) * eased;
            if (t >= 1) {
                this.sprite.setPosition(flight.landX, flight.landY);
                this.shadow.setVisible(true);
                this.spawnWarpRing(flight.landX, flight.landY);
                if (this.animationDriver) {
                    this.animationDriver.setIdle(this.currentDirection as Direction8);
                }
                // Same follow helper the scene uses — params and the
                // screen-pixel scroll grid both (camera-pixel-grid.ts).
                followDungeonLeader(
                    this.scene.cameras.main,
                    this.sprite,
                    BALANCE.dungeonCameraLerp,
                );
                this.warpFlight = undefined;
                this.isWarping = false;
            }
        }
    }

    /**
     * Expanding teleport ring at take-off and landing (update-driven).
     *
     * The frame listener ends with the RING, however the ring goes. A scene
     * that shuts down inside the ring's 350ms destroys it with the rest of
     * its display list, but `scene.events` outlives the visit, so the
     * listener used to stay. On the scene's next run it called `setRadius`
     * on a destroyed circle, whose geometry is null, and the throw inside
     * Phaser's frame step stopped the game loop for good: a party guest
     * following the next runStart froze in the square with the dungeon's
     * HUD up (e2e `boss-scene-party`, 2026-12-02).
     */
    private spawnWarpRing(x: number, y: number): void {
        const events = this.scene.events;
        const ring = this.scene.add
            .circle(x, y, 4)
            .setStrokeStyle(2, 0x80d8ff, 1)
            .setDepth(this.sprite.depth + 1);
        let elapsed = 0;
        const step = (_time: number, delta: number) => {
            elapsed += delta;
            const t = Math.min(1, elapsed / 350);
            ring.setRadius(4 + (this.TILE_SIZE - 4) * t);
            ring.setAlpha(1 - t);
            if (t >= 1) ring.destroy();
        };
        ring.once(Phaser.GameObjects.Events.DESTROY, () => events.off('update', step));
        events.on('update', step);
    }

    /**
     * Swap the visual to a new animation driver in place (mega evolution,
     * 2026-07-16): destroy the old sprite/shadow, re-init from the new
     * driver at the current tile + facing, and re-point the camera. Grid
     * position / input / turn state are untouched.
     */
    swapVisual(driver: IDungeonAnimationDriver): void {
        const old = this.sprite;
        const oldShadow = this.shadow;
        old?.off('animationcomplete', this.onAnimationComplete, this);

        // The look's nudges come along with its pieces (parent #7316).
        driver.setAccessories?.(this.animationDriver?.getAccessories?.() ?? [], this.animationDriver?.getAccessoryFit?.());
        // A mega evolution mid-nap is still asleep in its new body.
        driver.setAsleep?.(this.asleep);
        // The leader always stands on the team's shadow (entity-shadow.config.ts).
        driver.setShadowTone?.('team');
        this.animationDriver = driver;
        const worldX = old?.x ?? tileToWorld(this.currentGridPosition.x);
        const worldY = old?.y ?? tileToWorld(this.currentGridPosition.y);
        const { sprite, shadow } = driver.initSprites(worldX, worldY);
        this.sprite = sprite;
        this.shadow = shadow;
        driver.ensureAnimations();
        driver.setIdle(this.currentDirection as Direction8);
        this.sprite.on('animationcomplete', this.onAnimationComplete, this);
        followDungeonLeader(this.scene.cameras.main, this.sprite, BALANCE.dungeonCameraLerp);

        old?.destroy();
        oldShadow?.destroy();
    }

    private setupSprites(_startX?: number, _startY?: number) {
        const worldX = tileToWorld(this.currentGridPosition.x);
        const worldY = tileToWorld(this.currentGridPosition.y);

        if (this.animationDriver) {
            // The leader always stands on the team's shadow (entity-shadow.config.ts).
            this.animationDriver.setShadowTone?.('team');
            const { sprite, shadow } = this.animationDriver.initSprites(worldX, worldY);
            this.sprite = sprite;
            this.shadow = shadow;
        }

        this.sprite.on('animationcomplete', this.onAnimationComplete, this);
    }

    private readInput() {
        if (this.turnLocked || this.isWarping || this.isDisplacing || this.isBumping) return { dx: 0, dy: 0 };
        const kb = this.readKeyboardDirection();
        if (kb.dx !== 0 || kb.dy !== 0) return kb;
        return this.readGamepadDirection();
    }

    /**
     * The click walk's next step (`autoStep`), under the same locks as
     * `readInput`. The update loop asks only from its idle branch, after the
     * menu and rotation-lock branches, once no direction is held.
     */
    private readAutoStep(): { dx: number; dy: number } | null {
        if (!this.autoStep) return null;
        if (this.turnLocked || this.isWarping || this.isDisplacing || this.isBumping) return null;
        if (this.rotationLocked || (this.isUiCaptured?.() ?? false)) return null;
        const step = this.autoStep();
        if (!step) return null;
        const unit = (n: number) => n === -1 || n === 0 || n === 1;
        if (!unit(step.dx) || !unit(step.dy) || (step.dx === 0 && step.dy === 0)) return null;
        return { dx: step.dx, dy: step.dy };
    }

    /**
     * Would the leader's own rule let a step of (dx, dy) from (sx, sy)
     * through? Walls, corner cutting, terrain, rooting and bodies — the
     * check a key press makes (`canMoveToWithDiagonalChecks`), so the click
     * walk's planner cannot disagree with it. `ignoreBodies` asks whether the
     * step is legal with nobody standing on the tile. A planned walk never
     * digs: breaking an Absolute Mover's wall opens the floor for good (and
     * digs out what is buried there), so it is a step the player takes on
     * purpose, and a tapped walk goes round the rock.
     */
    public canWalkStep(sx: number, sy: number, dx: number, dy: number, ignoreBodies = false): boolean {
        return this.canMoveToWithDiagonalChecks(sx, sy, dx, dy, ignoreBodies, false);
    }

    /** Facing in place: Z / C / R or pad Y held, or the HUD's face toggle on. */
    public get isRotationLocked(): boolean {
        return this.rotationLocked;
    }

    /**
     * Turn to face `direction` in place (the pointer held on the right
     * button, #4540): the facing, the idle pose and, while rotation-locked,
     * the highlighted tile. Spends no turn and fires neither turn callback.
     *
     * Ignored mid-step, mid-swing, mid-flight, mid-displacement and mid-bump:
     * an idle played over any of those replaces an animation whose end
     * something is waiting on (the swing-lock softlock in
     * `releaseStaleActionLock`). Facing the way the leader already faces is
     * a no-op, so a pointer held still does not restart the idle every frame.
     */
    public faceToward(direction: Direction8): void {
        if (this.isMoving || this.isAttacking || this.isWarping || this.isDisplacing || this.isBumping) return;
        if (direction === this.currentDirection || this.refusesTurn()) return;
        this.currentDirection = direction;
        this.animationDriver?.setIdle(direction);
        if (this.rotationLocked) this.drawRotationHighlight();
    }

    /**
     * A left mouse press while the right button aims (owner 2026-12-30): the
     * regular attack toward `direction`, or the way the leader faces already
     * (null: the pointer is on its own tile). Taken by the next frame or
     * dropped, exactly as a press of Space is, so holding the button swings
     * once. Unlike Space it is not stopped by the face lock, which the right
     * button itself holds, and Sprint does not make it a rest.
     */
    public attackToward(direction: Direction8 | null): void {
        this.mousePress = { direction };
    }
    private mousePress: { direction: Direction8 | null } | null = null;

    /** Is the regular attack the leader's to make this frame, the face lock aside? */
    private canSwing(uiCaptured: boolean): boolean {
        return !uiCaptured && !this.isAttacking && !this.turnLocked && !this.isWarping && !this.isDisplacing;
    }

    /** Take this frame's mouse press, if the leader can turn to it and swing. */
    private swingAtPointer(press: { direction: Direction8 | null }, uiCaptured: boolean): void {
        // Turned first, as the right button alone turns it on anybody's turn:
        // a charge that holds the aim refuses here, and says why.
        if (press.direction && !uiCaptured) this.faceToward(press.direction);
        if (!this.canSwing(uiCaptured) || this.isMoving || this.isBumping || this.aimHeldBy?.()) return;
        if (this.talkInstead?.(this.currentDirection as Direction8, 'mouse')) return;
        this.isAttacking = true;
        this.startAttackAnimation();
    }

    /** Is the leader's aim held (`aimHeldBy`)? A charge that refuses a turn says so. */
    private refusesTurn(): boolean {
        const held = this.aimHeldBy?.() ?? null;
        if (held === 'charge') this.onTurnRefused?.();
        return held !== null;
    }

    /**
     * Each idle frame: the belly's level, for the hunger stop. A rise while a
     * direction is held stops the walk and the scene says why.
     */
    private observeHunger(): void {
        if (!this.bellyWarning) return;
        const stopped = this.hunger.observe(this.bellyWarning(), this.isDirectionHeld());
        if (stopped !== null) this.onHungerStop?.(stopped);
    }

    /**
     * A turn a held or pressed direction spent (a step, a confused stumble).
     * Starving, the next one needs a fresh press. A click walk's step holds
     * no direction and keeps its own stop rule.
     */
    private noteHungerStep(): void {
        if (!this.bellyWarning || !this.isDirectionHeld()) return;
        this.hunger.stepped(this.bellyWarning());
    }

    /**
     * A step committed toward `to`: with Sprint and a direction held, an
     * arrival beside a buried item stops the run once it lands. A click
     * walk's step holds no direction and is never stopped.
     */
    private noteRunStep(to: GridPosition): void {
        if (!this.runStopAt) return;
        this.run.stepped(this.currentGridPosition, to, this.runHeld && this.isDirectionHeld(), this.runStopAt);
    }

    /** Check raw cursor/gamepad state regardless of turnLocked — used to keep walk animation smooth */
    private isDirectionHeld(): boolean {
        const kb = this.readKeyboardDirection();
        if (kb.dx !== 0 || kb.dy !== 0) return true;
        const pad = this.readGamepadDirection();
        return pad.dx !== 0 || pad.dy !== 0;
    }

    /** Read raw cursor + gamepad direction, ignoring turnLocked — for rotation mode */
    private readRawDirection(): { dx: number; dy: number } {
        // Gamepad overrides keyboard if actively held
        const pad = this.readGamepadDirection();
        if (pad.dx !== 0 || pad.dy !== 0) return pad;
        return this.readKeyboardDirection();
    }

    /** Turn the directions read from now on by the view's `quarterTurns` (0 = as pressed). */
    public setViewQuarterTurns(quarterTurns: number): void {
        this.viewQuarterTurns = ((Math.round(quarterTurns) % 4) + 4) % 4;
    }

    /** The view's quarter turns the directional input follows (`setViewQuarterTurns`). */
    public get viewTurns(): number {
        return this.viewQuarterTurns;
    }

    /** Draw the Face hold's grid as `look` from now on (null: as usual), at once when it is up. */
    public setRotationGridLook(look: RotationGridLook | null): void {
        if (look === this.gridLook) return;
        this.gridLook = look;
        if (this.rotationLocked) this.drawRotationGrid();
    }

    /** A direction pressed on the screen, as a step on the board under a turned view. */
    private fromScreen(step: { dx: number; dy: number }): { dx: number; dy: number } {
        if (!this.viewQuarterTurns) return step;
        return rotateStepQuarterTurns(step.dx, step.dy, -this.viewQuarterTurns);
    }

    private readKeyboardDirection(): { dx: number; dy: number } {
        // Held now, or tapped and released since the last frame — a press
        // too short to survive to a poll still steps (key-tap-latch.ts).
        const down = (key?: Phaser.Input.Keyboard.Key) => this.keyTaps.isDown(key);
        let dx = 0;
        // Arrow keys OR WASD (2026-07-15) — either drives movement
        if (down(this.cursors?.left) || down(this.wasd?.a)) dx = -1;
        if (down(this.cursors?.right) || down(this.wasd?.d)) dx = 1;
        let dy = 0;
        if (down(this.cursors?.up) || down(this.wasd?.w)) dy = -1;
        if (down(this.cursors?.down) || down(this.wasd?.s)) dy = 1;
        return this.fromScreen({ dx, dy });
    }

    /** Left stick (with deadzone), falling back to the d-pad; turned with the view. */
    private readGamepadDirection(): { dx: number; dy: number } {
        return this.fromScreen(padDirection(activeGamepad()));
    }

    private drawRotationGrid(): void {
        if (!this.rotationGrid) {
            this.rotationGrid = this.scene.add.graphics();
            this.rotationGrid.setDepth(998);
        }
        this.rotationGrid.clear();

        const tileSize = this.TILE_SIZE;
        const look = this.gridLook;
        if (look) {
            const { left, top, right, bottom } = look.tiles;
            this.rotationGrid.lineStyle(1, look.color, look.alpha);
            for (let x = left; x <= right + 1; x++) {
                this.rotationGrid.lineBetween(x * tileSize, top * tileSize, x * tileSize, (bottom + 1) * tileSize);
            }
            for (let y = top; y <= bottom + 1; y++) {
                this.rotationGrid.lineBetween(left * tileSize, y * tileSize, (right + 1) * tileSize, y * tileSize);
            }
            return;
        }
        const worldWidth = DungeonConfig.TILE.PATCHED.FLOOR_MAX_X * tileSize;
        const worldHeight = DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y * tileSize;

        this.rotationGrid.lineStyle(1, 0xff0000, 0.2);

        for (let x = 0; x <= DungeonConfig.TILE.PATCHED.FLOOR_MAX_X; x++) {
            this.rotationGrid.beginPath();
            this.rotationGrid.moveTo(x * tileSize, 0);
            this.rotationGrid.lineTo(x * tileSize, worldHeight);
            this.rotationGrid.strokePath();
        }

        for (let y = 0; y <= DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y; y++) {
            this.rotationGrid.beginPath();
            this.rotationGrid.moveTo(0, y * tileSize);
            this.rotationGrid.lineTo(worldWidth, y * tileSize);
            this.rotationGrid.strokePath();
        }
    }

    private drawRotationHighlight(): void {
        if (!this.rotationHighlight) {
            this.rotationHighlight = this.scene.add.graphics();
            this.rotationHighlight.setDepth(999);
        }
        this.rotationHighlight.clear();

        const offset = (DIRECTION_OFFSETS as Record<string, { x: number; y: number }>)[
            this.currentDirection
        ];
        if (!offset) return;

        const tileX = this.currentGridPosition.x + offset.x;
        const tileY = this.currentGridPosition.y + offset.y;
        const worldX = tileX * this.TILE_SIZE;
        const worldY = tileY * this.TILE_SIZE;

        // Cyan fill with low alpha + border
        this.rotationHighlight.fillStyle(0x00ffff, 0.25);
        this.rotationHighlight.fillRect(worldX, worldY, this.TILE_SIZE, this.TILE_SIZE);
        this.rotationHighlight.lineStyle(1, 0x00ffff, 0.8);
        this.rotationHighlight.strokeRect(worldX, worldY, this.TILE_SIZE, this.TILE_SIZE);
    }

    /**
     * The face-in-place holds' release, read as a LEVEL every frame, menu or
     * not, pad or none (in-game report 2026.12.19: "Holding Y let me stuck,
     * I can't move anymore").
     *
     * Ⓨ's down edge still starts the hold only on a frame gameplay owns, so
     * a Y pressed inside a menu (the item wheel's top slot, the move wheel's
     * up) never turns into a lock when the menu closes. Its release, though,
     * is honored wherever it happens. It used to be read only on a frame with
     * no menu up, so a Y let go while the move wheel, a floor card, a message
     * or a dialog owned input was banked as "up" and never cleared the lock:
     * the leader could only turn, with no step, swing or wait, until Y was
     * pressed and let go again. A pad that disappears mid-hold reads as
     * released too (`activeGamepad()` null).
     *
     * The keys' hold (Z / C / R) is event-driven, and Phaser's
     * `KeyboardPlugin.resetKeys` (on a window blur, a scene pause or sleep)
     * zeroes `Key.isDown` with no `up` event: a hold whose keys all read up is
     * let go here.
     */
    private pollFaceHolds(gamepad: Gamepad | null, uiCaptured: boolean): void {
        const yPressed = padButtonPressed(gamepad, FACE_IN_PLACE_BUTTON);
        if (yPressed && !this.prevGamepadY && !uiCaptured) {
            this.padFaceHeld = true;
            this.startFaceHold();
        } else if (!yPressed && this.padFaceHeld) {
            this.padFaceHeld = false;
            this.endFaceHold();
        }
        this.prevGamepadY = yPressed;

        if (this.keyFaceHeld && !this.faceKeys?.some(key => key.isDown)) {
            this.keyFaceHeld = false;
            this.endFaceHold();
        }
    }

    /** A hold (a key or Ⓨ) went down: lock, draw, and turn to the next foe in sight. */
    private startFaceHold(): void {
        this.rotationLocked = true;
        this.drawRotationGrid();
        this.drawRotationHighlight();
        this.cycleFaceEnemy();
    }

    /**
     * A hold let go: unlock unless the other hold is still down. The HUD
     * toggle is a level the update loop re-asserts right after.
     */
    private endFaceHold(): void {
        if (this.padFaceHeld || this.keyFaceHeld) return;
        this.rotationLocked = false;
        this.clearRotationOverlay();
    }

    private clearRotationOverlay(): void {
        this.rotationHighlight?.clear();
        this.rotationGrid?.clear();
    }

    /**
     * Drop every scrap of Z-target state: the held rotation lock, the
     * cycle position, a swallowed mid-step press, and the overlay.
     *
     * Called on a mid-dungeon leader switch (doc 30 §1.5). A switch usually
     * builds a fresh DungeonPlayer, where all of this is already zero — but
     * the invariant is "the new leader aims from scratch", and an aim struck
     * from the old leader's tile at an enemy the new one may not even see is
     * exactly the thing that must not survive. Stating it here means the
     * switch does not depend on the rebuild happening to be total.
     */
    resetTargeting(): void {
        this.rotationLocked = false;
        this.padFaceHeld = false;
        this.keyFaceHeld = false;
        this.targetCycleIndex = 0;
        this.queuedFaceEnemy = false;
        this.clearRotationOverlay();
    }

    /**
     * Z / gamepad-Y targeting: snap facing to the nearest visible enemy;
     * each press cycles to the next one (nearest first). The cycle starts
     * over when another foe has become the nearest: the leader standing
     * still while one walks up would otherwise be turned past it.
     *
     * Nearest is in steps, diagonals counting one, so a foe touching the
     * leader's corner comes before one two tiles down a straight line.
     */
    private cycleFaceEnemy(): void {
        // turnLocked deliberately allowed: snapping facing consumes no turn
        if (this.isMoving || this.isAttacking) {
            // Mid-step press: honor it once the step lands instead of
            // silently dropping it (a very common timing on approach)
            this.queuedFaceEnemy = true;
            return;
        }
        const held = this.aimHeldBy?.() ?? null;
        if (held === 'charge') {
            this.onTurnRefused?.();
            return;
        }
        if (held === 'strike') {
            // As a press mid-swing: honored once the strike is over.
            this.queuedFaceEnemy = true;
            return;
        }
        const enemies = this.getVisibleEnemies?.() ?? [];
        if (enemies.length === 0) return;

        const px = this.currentGridPosition.x;
        const py = this.currentGridPosition.y;
        const origin = this.currentGridPosition;
        const sorted = [...enemies].sort(
            (a, b) =>
                chebyshev(a, origin) - chebyshev(b, origin) ||
                manhattan(a, origin) - manhattan(b, origin) ||
                a.y - b.y ||
                a.x - b.x,
        );
        if (sorted[0].id !== this.nearestTargetId) this.targetCycleIndex = 0;
        this.nearestTargetId = sorted[0].id;
        const target = sorted[this.targetCycleIndex % sorted.length];
        this.targetCycleIndex++;

        // Snap to the octant closest to the actual angle toward the target
        this.currentDirection = angleToDir8(Math.atan2(target.y - py, target.x - px));

        if (this.animationDriver) {
            this.animationDriver.setIdle(this.currentDirection as Direction8);
        }
        this.drawRotationHighlight();
    }

    private startWalkAnimation() {
        this.pendingIdleAfterWalk = false;
        this.cancelPendingWalkToIdle();
        if (this.animationDriver) {
            this.animationDriver.playWalk(this.currentDirection as Direction8, this.isRunHeld);
            return;
        }
        const walkKey = `Walk-${this.currentDirection}`;
        const shadowKey = `Walk-shadow-${this.currentDirection}`;
        // Don't restart if already playing the same walk direction
        if (this.sprite.anims.currentAnim?.key !== walkKey || !this.sprite.anims.isPlaying) {
            this.sprite.play(walkKey, true);
        }
        if (this.shadow.anims.currentAnim?.key !== shadowKey || !this.shadow.anims.isPlaying) {
            this.shadow.play(shadowKey, true);
        }
    }

    private onAnimationComplete(_animation: Phaser.Animations.Animation) {
        // Driver path: don't rely on key prefixes
        if (this.animationDriver) {
            if (this.isAttacking) {
                this.isAttacking = false;
                this.currentActionName = null;
                this.setIdleFrame();
                this.onTurnActionComplete?.({
                    type: 'attack',
                    direction: this.currentDirection as Direction8,
                });
                return;
            }
            // Walk cycle finished — transition to idle if no direction is held
            if (this.pendingIdleAfterWalk) {
                this.pendingIdleAfterWalk = false;
                this.setIdleFrame();
                return;
            }
            if (this.isMoving) {
                if (this.hasArrivedAtTile) {
                    // Movement already completed in updateMovement — just clean up anim state
                    this.hasArrivedAtTile = false;
                    this.isMoving = false;
                    if (!this.isDirectionHeld()) {
                        this.pendingIdleAfterWalk = true;
                    }
                } else {
                    // keep stepping while we haven't reached the tile yet
                    this.startWalkAnimation();
                }
            }
            return;
        }
    }

    /**
     * Let the current walk animation cycle finish before transitioning to idle.
     * Uses the `animationrepeat` event for looping walk animations.
     */
    private scheduleIdleAfterWalkCycle(): void {
        if (this.pendingWalkToIdle || this.cinematicOneShot) return;

        // Only delay for animation driver path with looping walk animations
        if (this.animationDriver && this.sprite.anims.isPlaying) {
            const currentAnim = this.sprite.anims.currentAnim;
            if (currentAnim?.key.includes('_Walk_')) {
                this.pendingWalkToIdle = true;
                this.walkToIdleHandler = () => {
                    this.cancelPendingWalkToIdle();
                    this.setIdleFrame();
                };
                this.sprite.once('animationrepeat', this.walkToIdleHandler);
                return;
            }
        }

        // Fallback: immediate idle (non-driver path or non-walk animation)
        this.setIdleFrame();
    }

    private cancelPendingWalkToIdle(): void {
        if (this.walkToIdleHandler) {
            this.sprite.off('animationrepeat', this.walkToIdleHandler);
            this.walkToIdleHandler = undefined;
        }
        this.pendingWalkToIdle = false;
    }

    /**
     * Settle the body into its idle pose. The walk-to-idle hand-off waits on
     * the walk cycle's `animationrepeat` (`scheduleIdleAfterWalkCycle`), but
     * that method's fallback still lands here on every frame the player
     * stands with no key held, so this must be cheap when nothing changed:
     * the driver's `setIdle` leaves an idle loop that is already playing
     * alone. The non-driver path (no manifest sprite) re-sets one frame.
     */
    private setIdleFrame() {
        if (!this.sprite || !this.shadow) return;

        if (this.animationDriver) {
            this.animationDriver.setIdle(this.currentDirection as Direction8);
            this.drawOffsetPoints(); // keep your debug accurate
            return;
        }
        try {
            // Stop any current animations
            this.sprite.stop();
            this.shadow.stop();

            const directionIndex = pmdDirIndex(this.currentDirection);

            const paddedIndex = directionIndex.toString().padStart(3, '0');

            // Set the idle frame
            this.sprite.setTexture('Walk-Anim', `Walk-Anim_${paddedIndex}_000.png`);
            this.shadow.setTexture('Walk-Shadow', `Walk-Shadow_${paddedIndex}_000.png`);

            // Ensure current animation is updated -
            // todo - used for draw offset points for some reason? otherwise inaccurate when idling
            const spriteAnim = this.scene.anims.get(`Walk-${this.currentDirection}`);
            const shadowAnim = this.scene.anims.get(`Walk-shadow-${this.currentDirection}`);

            if (spriteAnim) {
                this.sprite.anims.currentAnim = spriteAnim;
                this.sprite.anims.setCurrentFrame(spriteAnim.frames[0]);
            }
            if (spriteAnim && shadowAnim) {
                this.shadow.anims.currentAnim = shadowAnim;
                this.shadow.anims.setCurrentFrame(shadowAnim.frames[0]);
            }

            this.drawOffsetPoints();
        } catch (error) {
            console.warn('Error in setIdleFrame, sprite might be destroyed:', error);
        }
    }

    /**
     * Main logic for checking whether we can move from (sx, sy) with (dx, dy),
     * taking diagonal corner-block logic into account and special type 0 / type 1 rules.
     */
    /**
     * `ignoreBodies`: would the step be legal with nobody standing on the
     * tile? `dig`: may a wall breaker's step land on a breakable wall (the
     * engine breaks it as the step commits)? False for a planned walk.
     */
    private canMoveToWithDiagonalChecks(
        sx: number,
        sy: number,
        dx: number,
        dy: number,
        ignoreBodies = false,
        dig = true,
    ): boolean {
        // Held or rooted: no direction is walkable (see the hook).
        if (this.movementRooted?.()) return false;

        const nx = sx + dx;
        const ny = sy + dy;

        // Check out of bounds
        if (
            nx < 0 ||
            nx >= DungeonConfig.TILE.PATCHED.FLOOR_MAX_X ||
            ny < 0 ||
            ny >= DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y
        ) {
            return false;
        }

        return (
            movementCornersClear(
                { x: sx, y: sy },
                { x: nx, y: ny },
                // A breaker's corner is cleared by a wall it COULD break,
                // exactly as a phaser's is by one it could enter. Only the
                // destination breaks; the corners stay rock.
                pos =>
                    this.isWall(pos.x, pos.y) &&
                    !(
                        this.terrainPolicy?.(
                            0,
                            dig && this.isBreakable(pos.x, pos.y),
                            this.isImpassable(pos.x, pos.y),
                        ) ?? false
                    ),
            ) && this.canStandOn(nx, ny, ignoreBodies, dig)
        );
    }

    /**
     * Type-based terrain rules for the leader (terrain-traversal.ts): the
     * scene wires this to canEnterTile with the leader's stats + the
     * dungeon's water/lava kind. Called with the DmaType tile type
     * (0 wall, 1 secondary, 2 floor) and, for a wall, whether that wall is
     * breakable (`DungeonTileData.breakable`), which an Absolute Mover may
     * step onto, and whether it is protected (`DungeonTileData.impassable`),
     * which a Ghost may not phase into. Absent → walls and secondary block.
     */
    private terrainPolicy?: (tileType: number, breakable?: boolean, impassable?: boolean) => boolean;

    setTerrainPolicy(
        policy: (tileType: number, breakable?: boolean, impassable?: boolean) => boolean,
    ): void {
        this.terrainPolicy = policy;
    }

    /**
     * canStandOn(x, y): can we stand on tile (x,y) orthogonally?
     * DmaType: 0 = wall, 1 = secondary (water/lava), 2 = floor.
     */
    private canStandOn(x: number, y: number, ignoreBodies = false, dig = true): boolean {
        const tile = this.dataManager.getTileAt(x, y);
        if (!tile) return false;

        if (tile.type === 0 || tile.type === 1) {
            const breakable = dig && tile.type === 0 && tile.breakable;
            const impassable = tile.type === 0 && tile.impassable;
            if (!(this.terrainPolicy?.(tile.type, breakable, impassable) ?? false)) return false;
        }

        // Body blocking: check if another entity occupies this tile
        if (!ignoreBodies && this.tileOccupiedCheck?.(x, y)) return false;

        return true;
    }

    /**
     * Check if tile is a wall (DmaType 0).
     */
    private isWall(x: number, y: number): boolean {
        const tile = this.dataManager.getTileAt(x, y);
        if (!tile) return true; // out of bounds => treat as wall
        return tile.type === 0;
    }

    /** Whether the wall at (x, y) can be broken (`DungeonTileData.breakable`). */
    private isBreakable(x: number, y: number): boolean {
        return this.dataManager.getTileAt(x, y)?.breakable === true;
    }

    /**
     * Whether the wall at (x, y) is protected (`DungeonTileData.impassable`).
     * Off the map reads as protected, like `isWall`'s out-of-bounds wall.
     */
    private isImpassable(x: number, y: number): boolean {
        return this.dataManager.getTileAt(x, y)?.impassable ?? true;
    }

    private updateDirection(dx: number, dy: number) {
        if (dy < 0) {
            this.currentDirection = dx < 0 ? 'up-left' : dx > 0 ? 'up-right' : 'up';
        } else if (dy > 0) {
            this.currentDirection = dx < 0 ? 'down-left' : dx > 0 ? 'down-right' : 'down';
        } else {
            this.currentDirection = dx < 0 ? 'left' : dx > 0 ? 'right' : this.currentDirection;
        }
    }

    /**
     * Confusion sent the action into a wall, or Nontraitor IQ boxed us in:
     * the turn is spent standing still. Both callbacks fire together — there
     * is no animation for the engine to wait on.
     */
    private spendTurnHolding(): void {
        const decided = this.onTurnActionDecided;
        if (!decided) return; // no prompt open — nothing to spend
        // A held direction spent a turn as surely as a step does.
        this.noteHungerStep();
        const held: EntityAction = { type: 'wait', confused: true };
        this.isAttacking = false;
        decided(held);
        // The completion callback is installed by the prompt during the call
        // above; firing it now unblocks the engine with no animation to await.
        this.onTurnActionComplete?.(held);
    }

    /**
     * Could a wait be the leader's action right now? The attack's own gates,
     * plus an open prompt to take it, no step in flight (a wait pressed
     * mid-step is spent when it lands) and a floor that would not drop it.
     */
    private canCommitWait(uiCaptured: boolean): boolean {
        return (
            !uiCaptured &&
            !this.isAttacking &&
            !this.isMoving &&
            !this.isBumping &&
            !this.rotationLocked &&
            !this.turnLocked &&
            !this.isWarping &&
            !this.isDisplacing &&
            !!this.onTurnActionDecided &&
            !(this.actionsHeld?.() ?? false)
        );
    }

    /**
     * Wait: pass the turn standing still. The same `{ type: 'wait' }` as a
     * status-skipped turn, so the engine runs the round and the leader's
     * upkeep (belly, regen, damage over time) exactly as it does for those.
     * Both callbacks fire together, as in `spendTurnHolding`: nothing plays.
     */
    private commitWait(): void {
        const decided = this.onTurnActionDecided;
        if (!decided) return;
        const action: EntityAction = { type: 'wait' };
        decided(action);
        this.onTurnActionComplete?.(action);
    }

    /**
     * A swing whose direction is the floor host's roll (`SwingGate` 'defer'):
     * commit the attack, play nothing, and let the engine go on — it swings
     * the leader when the outcome arrives. Both callbacks fire together, as
     * in `spendTurnHolding`, because there is no animation to wait on.
     */
    private commitDeferredSwing(): void {
        this.isAttacking = false;
        const decided = this.onTurnActionDecided;
        if (!decided) return;
        const action: EntityAction = {
            type: 'attack',
            direction: this.currentDirection as Direction8,
            deferredSwing: true,
        };
        decided(action);
        this.onTurnActionComplete?.(action);
    }

    private startMovement(dx: number, dy: number) {
        this.targetGridPosition = {
            x: this.currentGridPosition.x + dx,
            y: this.currentGridPosition.y + dy,
        };
        this.isMoving = true;
        this.hasArrivedAtTile = false;
        this.stepClockMs = 0;
        this.stepHeading = { dx: Math.sign(dx), dy: Math.sign(dy) };
        // Moving invalidates the target cycle — next Z faces the nearest enemy again
        this.targetCycleIndex = 0;

        // Fire immediately on input — before animation completes
        this.onTurnActionDecided?.({
            type: 'move',
            direction: this.currentDirection as Direction8,
            targetPosition: { ...this.targetGridPosition },
        });
    }

    private setupAnimations() {
        if (this.animationDriver) {
            this.animationDriver.ensureAnimations();
            return; // keys are created by PMD manager; we’re done
        }
    }

    private setupControls() {
        const kb = this.scene.input.keyboard;
        this.cursors = kb?.createCursorKeys();
        this.spaceKey = kb?.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

        // WASD moves alongside the arrow keys (2026-07-15).
        if (kb) {
            this.wasd = {
                w: kb.addKey('W'),
                a: kb.addKey('A'),
                s: kb.addKey('S'),
                d: kb.addKey('D'),
            };
        }

        // **Important**: We do NOT rely on input$ for space toggles.
        // Instead, we simply set flags here:
        const bindKey = (
            key: Phaser.Input.Keyboard.Key | undefined,
            event: string,
            handler: (...args: unknown[]) => void,
        ) => {
            if (!key) return;
            key.on(event, handler);
            this.keyBindings.push({ key, event, handler });
        };
        // Bank the keydown edge of every POLLED key, so a press that is
        // released before the next `scene.update` still moves/swings once
        // (key-tap-latch.ts — the whole reason this class needed a latch).
        // Bound through `bindKey` on purpose: these detach with the rest on
        // destroy, so a rebuilt walker cannot bank taps into the new one.
        for (const key of [
            this.cursors?.left,
            this.cursors?.right,
            this.cursors?.up,
            this.cursors?.down,
            this.wasd?.w,
            this.wasd?.a,
            this.wasd?.s,
            this.wasd?.d,
            this.spaceKey,
        ]) {
            if (!key) continue;
            bindKey(key, 'down', () => this.keyTaps.tapped(key));
        }

        // Rotation lock + enemy target cycling. Z is the default; C and R
        // are alternates so WASD players aren't reaching across the board
        // (Z sits under the left hand's movement keys).
        const startRotation = (_key: unknown, event?: KeyboardEvent) => {
            if (event?.repeat) return;
            this.keyFaceHeld = true;
            this.startFaceHold();
        };
        const endRotation = () => {
            // Another of the keys still down keeps the hold.
            if (this.faceKeys.some(key => key.isDown)) return;
            this.keyFaceHeld = false;
            this.endFaceHold();
        };
        this.zKey = kb?.addKey(FACE_IN_PLACE_KEYS[0]);
        this.faceKeys = [];
        for (const keyName of FACE_IN_PLACE_KEYS) {
            const key = kb?.addKey(keyName);
            if (key) this.faceKeys.push(key);
            bindKey(key, 'down', startRotation as (...args: unknown[]) => void);
            bindKey(key, 'up', endRotation);
        }
    }

    /**
     * The offset-point overlay (Dev tools → Dungeon → Offset points: dims the
     * walker, plots its frame offsets). Built only behind the developer gate
     * (`devTools`): outside it nothing is built and O is not captured, so a
     * player's O press does nothing and reaches the page.
     *
     * What it shows is the hub's `offsetOverlay` switch, off by default. O
     * flips the same switch as the hub's checkbox, and each drawn frame
     * re-reads it (`syncOffsetOverlay`), so a flip in the hub applies at once.
     */
    private setupDebug() {
        if (!this.devTools) return;
        const devTools = this.devTools;
        this.debugGraphics = this.scene.add.graphics();
        this.offsetPointsGraphics = this.scene.add.graphics();
        this.debugGraphics.setDepth(1000);
        this.offsetPointsGraphics.setDepth(1001);

        // Add debug text
        this.debugText = this.scene.add.text(10, 10, '', {
            color: '#ffffff',
            backgroundColor: '#000000',
            padding: { x: 5, y: 5 },
            fontSize: '14px',
        });
        this.debugText.setScrollFactor(0);
        this.debugText.setDepth(1001);
        this.debugText.setVisible(false);

        // O flips the switch. Kept in `keyBindings` so it detaches with the
        // rest when a rebuilt player replaces this one.
        const key = this.scene.input.keyboard?.addKey('O');
        if (key) {
            const toggle = () => {
                devTools.flipToggle('offsetOverlay');
                this.syncOffsetOverlay();
            };
            key.on('down', toggle);
            this.keyBindings.push({ key, event: 'down', handler: toggle });
        }
        this.syncOffsetOverlay();
    }

    /** Match the overlay to the hub's switch. */
    private syncOffsetOverlay(): void {
        const on = this.devTools?.isOn('offsetOverlay') ?? false;
        if (on === this.showOffsetPoints) return;
        this.showOffsetPoints = on;
        if (!on) {
            this.sprite.setAlpha(1);
            this.shadow.setAlpha(1);
            this.offsetPointsGraphics?.clear();
            this.debugText?.setVisible(false);
        } else {
            this.sprite.setAlpha(0.3);
            this.shadow.setAlpha(0.3);
            this.debugText?.setVisible(true);
        }
    }

    private startAttackAnimation() {
        const gate = this.swingGate?.() ?? 'swing';
        if (gate === 'refuse') {
            this.isAttacking = false;
            if (this.actionsHeld?.()) this.onActionHeld?.();
            return;
        }
        this.isMoving = false;
        this.targetGridPosition = null;
        this.hasArrivedAtTile = false;
        this.cancelPendingWalkToIdle();
        if (gate === 'defer') {
            this.commitDeferredSwing();
            return;
        }

        // Confusion (doc 07 §1): swing somewhere else entirely. Rotating
        // before the animation keeps the swing, the log and the targeting
        // (which reads our facing) pointing at the same tile.
        const redirect = this.confusionRedirect?.('attack', this.currentDirection as Direction8);
        if (redirect === 'hold') {
            this.spendTurnHolding();
            return;
        }
        if (redirect) this.currentDirection = redirect;

        this.isAttacking = true;
        this.currentActionName = 'Attack';

        // Fire immediately on input — basic attack has no moveName
        this.onTurnActionDecided?.({
            type: 'attack',
            direction: this.currentDirection as Direction8,
            confused: !!redirect,
        });

        if (this.animationDriver) {
            this.animationDriver.playAttack(this.currentDirection as Direction8);
            return;
        }
        this.sprite.play(`Attack-${this.currentDirection}`);
        this.shadow.play(`Attack-shadow-${this.currentDirection}`);
    }

    private updateAttackAnimation() {
        const action = this.currentActionName ?? 'Attack';
        const currentAnim = this.sprite.anims.currentAnim;
        if (!currentAnim) return;

        // Only do the “acting” logic while the current anim is the action we kicked off
        const isThisAction = currentAnim.key.includes(`_${action}_`);
        if (!isThisAction) return;

        const idx = this.sprite.anims.currentFrame?.index ?? 0;

        // Optional tinted markers only for Attack
        if (action === 'Attack' && this.animationDriver?.updateAttackTint) {
            this.animationDriver.updateAttackTint(this.sprite, idx);
            return;
        }

        const frameIndex = this.sprite.anims.currentFrame?.index ?? 0;
        const animData = this.animationData['Attack'];
        if (!animData) return;

        // Example “rush/hit/return” frames:
        if (
            (animData as any).rushFrame !== undefined &&
            frameIndex === (animData as any).rushFrame
        ) {
            this.sprite.setTint(0xff0000);
        } else if (
            (animData as any).hitFrame !== undefined &&
            frameIndex === (animData as any).hitFrame
        ) {
            this.sprite.setTint(0x00ff00);
        } else if (
            (animData as any).returnFrame !== undefined &&
            frameIndex === (animData as any).returnFrame
        ) {
            this.sprite.setTint(0x0000ff);
        } else {
            this.sprite.clearTint();
        }
    }

    private drawOffsetPoints() {
        if (this.devTools) this.syncOffsetOverlay();
        if (!this.showOffsetPoints || !this.offsetPointsGraphics) return;

        // Which anim are we showing?
        const currentAnim = this.sprite.anims.currentAnim;
        const action = this.isAttacking && this.currentActionName ? this.currentActionName : 'Walk';

        const offsetData =
            this.animationDriver?.getOffsets(action as any) ??
            (action === 'Attack'
                ? this.scene.cache.json.get('Attack-Offsets-Data')
                : this.scene.cache.json.get('Walk-Offsets-Data'));

        let frameIndex = 0;
        if (currentAnim) {
            frameIndex = this.sprite.anims.currentFrame?.index ?? 0;
            frameIndex = frameIndex > 0 ? frameIndex - 1 : 0; // your original one-based guard
        }

        const dirIndex = pmdDirIndex(this.currentDirection);

        const frameOffsets = offsetData?.[dirIndex]?.frames?.[frameIndex];
        this.offsetPointsGraphics.clear();
        if (!frameOffsets) return;

        const colors: Record<string, number> = {
            green: 0x00ff00,
            red: 0xff0000,
            blue: 0x0000ff,
            black: 0x000000,
        };
        for (const [color, points] of Object.entries(frameOffsets)) {
            this.offsetPointsGraphics.fillStyle(colors[color] ?? 0xffffff);
            for (const point of points as any[]) {
                const x = this.sprite.x + (point.x - this.sprite.width / 2) * this.sprite.scaleX;
                const y = this.sprite.y + (point.y - this.sprite.height / 2) * this.sprite.scaleY;
                this.offsetPointsGraphics.fillPoint(x, y, 1);
            }
        }
    }

    public getAttackHitDelayMs(): number {
        return this.animationDriver?.getAttackHitDelayMs?.() ?? 0;
    }

    /** The swing now playing — a move's named animation, or Attack — start to end. */
    public getAttackAnimMs(): number {
        return this.animationDriver?.getAnimDurationMs?.(this.currentActionName ?? 'Attack') ?? 0;
    }

    /**
     * Lie down in the sleep pose, or stand back up (the adapter calls this
     * from `updateStatusIndicator`). The pose is the driver's
     * (`PMDAnimationDriver.setAsleep`): every idle this walker sets while it
     * holds is the sleep pose instead, a Hurt flash included, and a swing
     * still on screen is never cut short by it.
     */
    public setAsleep(asleep: boolean): void {
        this.asleep = asleep;
        this.animationDriver?.setAsleep?.(asleep);
    }

    /** Cutscene: face a direction without moving (idle pose). */
    public face(direction: Direction8): void {
        this.currentDirection = direction;
        if (this.animationDriver) {
            this.animationDriver.setIdle(direction);
        }
    }

    /**
     * Cutscene: tween-walk straight to a grid tile, bypassing the turn
     * system entirely (no action callbacks fire). Caller is responsible
     * for keeping `turnLocked` set and picking a clear path.
     */
    public async cinematicWalkTo(targetX: number, targetY: number, speedPxPerSec = 96): Promise<void> {
        const worldX = tileToWorld(targetX);
        const worldY = tileToWorld(targetY);
        const dx = Math.sign(targetX - this.currentGridPosition.x);
        const dy = Math.sign(targetY - this.currentGridPosition.y);
        if (dx !== 0 || dy !== 0) this.updateDirection(dx, dy);
        this.startWalkAnimation();

        const dist = Math.hypot(worldX - this.sprite.x, worldY - this.sprite.y);
        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: worldX,
                y: worldY,
                duration: Math.max(1, (dist / speedPxPerSec) * 1000),
                ease: 'Linear',
                onComplete: () => resolve(),
            });
        });
        this.currentGridPosition = { x: targetX, y: targetY };
        this.setIdleFrame();
    }

    /**
     * Cutscene: stand on a grid tile at once, facing `direction` (a walk cut
     * short under Reduce motion). Bypasses the turn system as
     * `cinematicWalkTo` does, so the caller resyncs the entity grid.
     */
    public cinematicStandAt(targetX: number, targetY: number, direction?: Direction8): void {
        if (direction) this.currentDirection = direction;
        this.scene.tweens.killTweensOf([this.sprite, this.shadow]);
        const worldX = tileToWorld(targetX);
        const worldY = tileToWorld(targetY);
        this.sprite.setPosition(worldX, worldY);
        this.shadow.setPosition(worldX, worldY);
        this.currentGridPosition = { x: targetX, y: targetY };
        this.setIdleFrame();
    }

    /**
     * Cutscene: the leader's sprite and joint dots, for an effect bound to
     * its hands (Pecharunt's chains, `keeper-chains.ts`); null with no
     * sprite. The driver is read on each call: `swapVisual` can replace it.
     */
    public cinematicJoints(): JointBody | null {
        if (!this.sprite?.scene) return null;
        return { sprite: this.sprite, offsets: (animation, texture) => this.animationDriver?.frameOffsets?.(animation, texture) };
    }

    /**
     * Cutscene: play one animation once (`name`, else `fallback` when the
     * manifest lacks it, else nothing) and stand back at rest
     * (`playOneShot`). The idle settle that runs every frame the player
     * stands still is held off for it, so the pose is not cut on frame one.
     * Not a turn action: nothing is reported when it ends.
     */
    public async cinematicPlayOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void> {
        const driver = this.animationDriver;
        if (!driver || !this.sprite?.scene) return;
        this.cinematicOneShot = true;
        try {
            await playOneShot(
                driver,
                { name, fallback, direction: this.currentDirection as Direction8, maxMs },
                ms => new Promise(resolve => this.scene.time.delayedCall(ms, resolve)),
                () => !!this.sprite?.scene,
            );
        } finally {
            this.cinematicOneShot = false;
        }
    }

    /**
     * Cutscene: the little dance where the leader stands (`little-dance.ts`,
     * a Keeper scene's `{ dance: 'hero' }`): two held Walk frames, then a
     * Hop (the two-step alone under Reduce motion), then at rest facing the
     * way it faced. The idle settle is held off for it, as for a one-shot,
     * so the held frames are not stood up on the next frame. Not a turn
     * action.
     */
    public async cinematicDance(reducedMotion: boolean): Promise<void> {
        const driver = this.animationDriver;
        if (!driver || !this.sprite?.scene) return;
        this.cinematicOneShot = true;
        try {
            await littleDance(driver, {
                facing: this.currentDirection as Direction8,
                reducedMotion,
                wait: ms => new Promise(resolve => this.scene.time.delayedCall(ms, resolve)),
                alive: () => !!this.sprite?.scene,
            });
        } finally {
            this.cinematicOneShot = false;
        }
    }

    /**
     * Cutscene: fetch the animations a scene will play on this body before
     * it plays them (`keeperSceneAnimations`), so the first play is the
     * pose and not the stand-in while it loads. Only what the manifest
     * lists; never a full load. Never throws.
     */
    public preloadAnimations(names: readonly string[]): Promise<void> {
        return this.animationDriver?.preloadAnimations?.(names) ?? Promise.resolve();
    }

    /**
     * The speed-up pose, never over a swing, for the reason `playDamageFlash`
     * gives. A move that raises its user's Speed (Trailblaze, Agility) lands
     * the raise at its own hit frame, so this used to replace the swing every
     * time: solo the turn waited out the engine's 2s bound, and a co-op guest
     * fell behind for good (player report 2026-12-23, #7664). The log line and
     * the arrows still say the raise.
     */
    public async playSpeedUpAnim(): Promise<void> {
        if (this.isAttacking) return;
        const dir = this.currentDirection as Direction8;
        if (!this.animationDriver?.hasAnimation?.('Double', dir)) return;

        this.animationDriver.playNamed('Double', dir);
        await new Promise<void>(resolve => {
            let resolved = false;
            const finish = () => {
                if (resolved) return;
                resolved = true;
                this.sprite.off('animationcomplete', handler);
                // A swing that started during the pose (a Quick Seed, then a
                // move) is left to end by itself.
                if (!this.isAttacking) this.animationDriver?.setIdle(dir);
                resolve();
            };
            const handler = () => finish();
            this.sprite.on('animationcomplete', handler);
            this.scene.time.delayedCall(500, finish);
        });
    }

    /**
     * Hits taken (one per damage flash), for a held rest (`RestWatch.hits`):
     * a hit the same turn's regen healed back leaves the HP where it was.
     */
    public get hitsTaken(): number {
        return this.hitCount;
    }
    private hitCount = 0;

    public async playDamageFlash(blinkCount = HIT_BLINK_COUNT, intervalMs = HIT_BLINK_INTERVAL_MS): Promise<void> {
        this.hitCount = (this.hitCount ?? 0) + 1;
        // Play Hurt animation if available — but never over a swing. Playing
        // another animation REPLACES the swing without its `animationcomplete`
        // (Phaser fires none for a replaced animation), and that event is the
        // only thing that clears `isAttacking`: the leader then took no step
        // and no Space press again, while every menu still worked (co-op
        // ticket 2026-10-06). A hit landing mid-swing still blinks.
        prepareFaintSpin(this.animationDriver);
        const dir = this.currentDirection as Direction8;
        const hurt = !this.isAttacking && !!this.animationDriver?.hasAnimation?.('Hurt', dir);
        if (hurt) this.animationDriver?.playNamed('Hurt', dir);

        await playHitBlink(this.scene, [this.sprite, this.shadow], blinkCount, intervalMs);

        // Return to idle after hurt — unless a swing started during the
        // blink (a buffered move fires the moment its prompt opens, which is
        // often while the last round's hits are still flashing): idling now
        // would replace it, and its lock would never clear.
        if (hurt && !this.isAttacking) this.animationDriver?.setIdle(dir);
    }

    /**
     * The leader's HP reached 0: one turn on the spot (`faint-spin.ts`),
     * then at rest, since its body stays up. Never over a swing, for the
     * reason `playDamageFlash` gives. Nothing waits for it.
     */
    public playFaintSpin(): void {
        const driver = this.animationDriver;
        if (!driver || this.isAttacking || !this.sprite?.scene) return;
        void startFaintSpin(driver, {
            facing: this.currentDirection as Direction8,
            wait: ms => new Promise(resolve => this.scene.time.delayedCall(ms, resolve)),
            alive: () => !!this.sprite?.scene && this.animationDriver === driver,
        });
    }

    /**
     * The engine has moved on from the last action — it is asking for a new
     * one, or Unstuck is clearing locks — so a swing lock still held here is
     * stale IF its animation is no longer the one playing: something
     * replaced it (an idle, a hurt, a warp landing), and a replaced
     * animation never fires the completion that clears the lock. A swing
     * still on screen is left alone; it clears itself when it ends.
     *
     * Returns true when it released a lock.
     */
    public releaseStaleActionLock(): boolean {
        if (!this.isAttacking) return false;
        const anims = this.sprite?.anims;
        const key = anims?.isPlaying ? anims.currentAnim?.key : undefined;
        const name = this.currentActionName ?? 'Attack';
        if (key && (key.includes(`_${name}_`) || key.startsWith(`${name}-`))) return false;
        this.isAttacking = false;
        this.currentActionName = null;
        return true;
    }

    public destroy() {
        this.destroy$.next();
        this.destroy$.complete();
        this.cancelPendingWalkToIdle();
        // Detach key handlers — the Key objects outlive this player (shared
        // per scene), and a stale startRotation running against destroyed
        // graphics/sprites threw before the REBUILT player's handler ran,
        // which is why Z went dead after boss-floor entry (2026-07-21).
        for (const { key, event, handler } of this.keyBindings) {
            key.off(event, handler);
        }
        this.keyBindings = [];
        // sprite may not exist yet if the floor is abandoned mid-init (same
        // fast-exit race as HubWorldPlayer.destroy — must not throw in a
        // scene-transition step)
        this.sprite?.off('animationcomplete', this.onAnimationComplete, this);
        if (this.updateSubscription) {
            this.updateSubscription.unsubscribe();
        }

        this.rotationHighlight?.destroy();
        this.rotationHighlight = undefined;
        this.rotationGrid?.destroy();
        this.rotationGrid = undefined;
        this.debugGraphics?.destroy();
        this.debugGraphics = undefined;
        this.offsetPointsGraphics?.destroy();
        this.offsetPointsGraphics = undefined;
        this.debugText?.destroy();
        this.debugText = undefined;

        if (this.sprite?.scene) {
            this.sprite.destroy();
        }
        if (this.shadow?.scene) {
            this.shadow.destroy();
        }
    }
}
