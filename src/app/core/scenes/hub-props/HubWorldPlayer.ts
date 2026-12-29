import Phaser from 'phaser';
import type { Scene } from 'phaser';
import { inject } from '@angular/core';
import { AssetService } from '../../services/asset.service';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { spriteVariantKey } from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { IntendedSpritePolicy } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../shared/types/grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { spriteDirectoryOf } from '../../../shared/config/substitute-art';
import { angleToDir8 } from '../../../shared/lib/grid/grid-util';
import { dir8ToHeading, headingFromVelocity } from '../../../shared/lib/grid/heading';
import { getPMDMove } from '../../../shared/lib/pokemon-data';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { activeGamepad, padButtonPressed, padVector } from '../../../shared/lib/input/gamepad-poll';
import { HeldInputService } from '../../services/input/held-input.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { PlayerLifetime } from '../../../shared/class/player-lifetime';
import { fitWalkerBody } from '../../../shared/class/walker-body';
import { BALANCE } from '../../../shared/config/balance.config';
import { turnWalkInput } from './walk-input-yaw';
import type { WalkerSteer } from '../district-kit/click-walk';
import { sceneAcceptsInput } from '../base/scene-input';

export class HubWorldPlayer {
    private readonly diagnosticVisit?: number;
    private diagnosticPhase = 'manifest wait';
    private readonly diagnosticReplacements = new Map<number, PokemonSpriteManager>();

    debugLoadSnapshot() {
        return {
            consumer: 'direct player', species: this.pokemonId,
            visit: this.diagnosticVisit, phase: this.diagnosticPhase,
            active: this.lifetime.active, initialized: this.isInitialized,
            manager: this.pokemonManager?.debugLoadSnapshot(),
            replacements: [...this.diagnosticReplacements].slice(0, 24).map(([request, manager]) => ({ request, manager: manager.debugLoadSnapshot() })),
            replacementsTruncated: Math.max(0, this.diagnosticReplacements.size - 24),
        };
    }

    public sprite!: Phaser.GameObjects.Sprite;
    public shadow!: Phaser.GameObjects.Sprite;

    private readonly assetService = inject(AssetService);
    private readonly heldInput = inject(HeldInputService);
    private pokemonManager!: PokemonSpriteManager;
    private animationDriver!: PMDAnimationDriver;
    private currentDirection: Direction8 = 'down';
    /** Degrees clockwise from facing down (doc 73 §2.2): the free facing `currentDirection` snaps. */
    private currentHeading = 0;
    private velocity = { x: 0, y: 0 };
    private readonly WALK_SPEED = BALANCE.walkerWalkPxPerSecond;
    private readonly RUN_SPEED = BALANCE.walkerRunPxPerSecond;
    private isRunning = false;
    private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
    private wasd?: { w: Phaser.Input.Keyboard.Key; a: Phaser.Input.Keyboard.Key; s: Phaser.Input.Keyboard.Key; d: Phaser.Input.Keyboard.Key };
    private prevGamepadA = false;
    private isInitialized = false;
    private readonly lifetime: PlayerLifetime;
    /**
     * Settles when this walker's own load is over, however long the CDN took.
     *
     * Resolves once the sprites exist (`isReady()`), and also when the scene
     * shut down first and the walker retired without building any. Missing
     * art is neither: a manifest that 404'd or timed out, or a coat the CDN
     * lacks, still builds a body, which falls back (`loadArt`, #5083). Only
     * the intended-only policy rejects, with the load's own error. A scene
     * awaits this instead of polling `sprite` against a wall-clock bound: the
     * load has a per-resource transport budget; queueing and decoding remain
     * separate.
     */
    public readonly ready: Promise<void>;
    private unbindSprite?: () => void;
    /** Newest requested species replacement; late atlas loads retire themselves. */
    private replacementVersion = 0;
    /**
     * While a one-shot anim (attack/move flourish) plays, the idle-every-frame
     * refresh in update() must not stomp it. Timestamp (not a bool) so a move
     * whose 'animationcomplete' never fires can't freeze the player forever.
     */
    private oneShotAnimUntil = 0;

    /** Last offset `fitBody()` wrote — see it and `walker-body.ts`. */
    private bodyOffset?: { x: number; y: number };

    /**
     * The animation names this walker loads (see sprite-animation-sets).
     * Undefined keeps the original full-manifest load — the hub scene passes
     * the leader's own set, and anything a flourish names beyond it is
     * loaded on demand by PMDAnimationDriver.
     */
    private animations?: readonly string[];

    /**
     * The leader's coat — `spriteVariantFor(leader, 'held-stone')`: its shiny,
     * and the mega forme its own held stone shows in town (`MegaRule`,
     * visual only). The walker builds
     * its own manager rather than borrowing the loader's cached one (it
     * destroys what it holds on a swap), so it hands the coat to
     * `initialize` itself.
     */
    private variant?: SpriteVariant;

    constructor(
        private scene: Scene,
        startX: number,
        startY: number,
        private pokemonId = '0001',
        animations?: readonly string[],
        variant?: SpriteVariant,
        private readonly readinessPolicy?: IntendedSpritePolicy,
    ) {
        this.diagnosticVisit = (scene as Scene & { debugLifecycleVisit?: number }).debugLifecycleVisit;
        this.lifetime = new PlayerLifetime(this.scene.events, () => this.releaseResources());
        this.pokemonId = pokemonId.padStart(4, '0');
        this.animations = animations;
        this.variant = variant;
        // Start async initialization
        this.ready = this.initialize(startX, startY);
        // Logged here for a scene that never awaits `ready`; one that does
        // gets the same error from its own await.
        this.ready.catch(err => {
            if (this.lifetime.active) this.diagnosticPhase = 'error';
            this.scene.events?.emit?.('debug-sprite-ownership');
            console.error('Failed to initialize HubWorldPlayer:', err);
        });
    }

    private async initialize(startX: number, startY: number) {
        // Create sprite manager
        this.pokemonManager = new PokemonSpriteManager(this.scene, spriteDirectoryOf(this.pokemonId, this.variant?.form), {
            resolveUrl: rel => this.assetService.getAssetUrl(rel),
            animations: this.animations,
        });

        const manager = this.pokemonManager;
        // A load the shutdown interrupted is a retirement, not a failure.
        if (!await this.loadArt(manager, this.variant, () => this.lifetime.active)) {
            // A completion callback may have acquired keys after shutdown.
            manager.destroy();
            return;
        }

        this.diagnosticPhase = 'sprite initialization';
        // Create animation driver
        this.animationDriver = new PMDAnimationDriver(this.scene, this.pokemonManager, this.pokemonId, this.readinessPolicy);

        // Initialize sprites
        const sprites = this.animationDriver.initSprites(startX, startY);
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;

        // Setup physics
        this.scene.physics.add.existing(this.sprite);
        const body = this.sprite.body as Phaser.Physics.Arcade.Body;
        this.fitBody();
        body.setCollideWorldBounds(true);

        // Setup controls
        this.setupControls();

        // Setup animation complete handler
        this.bindSprite();

        // Setup update loop
        // The feet box is re-fit in PRE-update, and that ordering is the
        // point: Phaser's UpdateList advances animations on 'preupdate' (so
        // the frame — and its size — changes there), and Arcade's world steps
        // on 'update'. Fitting during 'update' would leave the body on the
        // previous frame's offset for the step after every animation change,
        // which next to a wall is a real separation and a visible shove.
        // Both listeners are registered after the scene's own, so each runs
        // second within its phase.
        this.lifetime.listen(this.scene.events, 'preupdate', () => this.fitBody());
        this.lifetime.listen(this.scene.events, 'update', (time?: number, delta?: number) => this.update(time, delta));
        // Shadow syncs in POST-update: Arcade writes the body's final
        // position to the sprite after the update phase, so copying during
        // 'update' leaves the shadow a frame behind (visible stutter).
        this.lifetime.listen(this.scene.events, 'postupdate', () => this.syncShadow());
        // A click walk's last step is held to what one physics step may
        // cover, step by step (`clampSteerStep`): see `steerSpeed`.
        // 'worldstep' is `Phaser.Physics.Arcade.Events.WORLD_STEP`, emitted
        // after every fixed step with its length in seconds.
        const world = this.scene.physics?.world;
        if (typeof world?.on === 'function') this.lifetime.listen(world, 'worldstep', (stepSeconds: number) => {
            this.restoreWalledVelocity();
            this.clampSteerStep(stepSeconds);
        });

        // Mark as initialized
        this.isInitialized = true;
        this.diagnosticPhase = 'ready';
        this.scene.events?.emit?.('debug-sprite-ownership');
    }

    /**
     * Load a manager's manifest and first coat for the body this walker is
     * about to build on it. True: build the body. False: `current()` went
     * false meanwhile (a shutdown, a newer swap), and nothing is built.
     *
     * Missing art is never a reason to build nothing (#5083: a leader whose
     * sprite has no manifest on the CDN, Trumbeak's 0732, left the square
     * black with its music playing). A manifest that 404'd or timed out
     * still goes through `initialize()`, which finds none in the cache and
     * records it as `fault() === 'manifest-missing'`; a coat the manifest
     * lacks already loads the base coat (`drawnVariantId`). The body is
     * built either way, and `PMDAnimationDriver`'s chain draws what it can
     * (sprite-fallback.ts: the base coat, then the Substitute doll, then the
     * placeholder), with one `sprite-fallback` breadcrumb.
     *
     * It rejects, with the load's own error, in two cases. The intended-only
     * policy (the Stadium) shows only the body it asked for, so a failed load
     * there leaves the room without an avatar, as it always has. And a swap
     * (`replacing`) whose species HAS a manifest but whose atlases failed
     * keeps the body it already has, for the next refresh to retry; a
     * manifest the CDN does not have will not come on a retry, so that swap
     * goes ahead and the new body falls back.
     */
    private async loadArt(
        manager: PokemonSpriteManager,
        variant: SpriteVariant | undefined,
        current: () => boolean,
        replacing = false,
    ): Promise<boolean> {
        let manifestFailed = false;
        try {
            await manager.loadManifest();
        } catch (error) {
            if (current() && this.readinessPolicy) throw error;
            manifestFailed = true;
        }
        if (!current()) return false;
        // The walker's own load; a swap's replacement keeps the phase `ready`.
        if (manager === this.pokemonManager) this.diagnosticPhase = 'variant wait';
        try {
            await manager.initialize(variant);
        } catch (error) {
            if (!current()) return false;
            if (this.readinessPolicy || (replacing && manager.fault() !== 'manifest-missing')) throw error;
            // The driver's breadcrumb names a missing manifest; anything else
            // (an atlas that never came) is said here.
            if (!manifestFailed) {
                console.warn(`[HubWorldPlayer] ${manager.getPokemonId()}: sprite load failed, drawing what arrived`, error);
            }
        }
        return current();
    }

    public isReady(): boolean {
        return this.isInitialized && this.sprite !== undefined;
    }

    /**
     * Put the 16×16 feet box under the frame the sprite is showing now.
     *
     * Re-run every update rather than once at creation, because the frame it
     * sits on changes twice over: the atlas arrives AFTER `initialize()` has
     * already given Phaser's `__MISSING` frame a body, and from then on every
     * animation brings its own `FrameWidth` (a PMDO sprite's Attack frame is
     * routinely half again its Walk). `walker-body.ts` has the arithmetic and
     * the story; `bodyOffset` is its memo, so the common frame costs a compare.
     */
    private fitBody(): void {
        const body = this.sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (!body) return;
        this.bodyOffset = fitWalkerBody(this.sprite, body, this.bodyOffset);
    }

    private setupControls() {
        const kb = this.scene.input.keyboard;
        this.cursors = kb?.createCursorKeys();
        // WASD moves alongside the arrows (2026-07-15)
        if (kb) {
            this.wasd = { w: kb.addKey('W'), a: kb.addKey('A'), s: kb.addKey('S'), d: kb.addKey('D') };
        }

        // Space for testing animations (never while a dialog owns input)
        const attackKey = kb?.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
        if (attackKey) this.lifetime.listen(attackKey, 'down', () => {
            if (!this.isInitialized || !this.takesInput()) return;
            this.playAttack();
        });
    }

    /** Facing for presence broadcasts — ghosts mirror the real rotation. */
    /**
     * The animation driver, for the emote stage (doc 23 §11.3).
     *
     * Exposed read-only and nothing more: an emote plays an animation and
     * returns to idle, and widening this to the manager would put the
     * walker's load state in reach of a cosmetic.
     */
    public get driver(): PMDAnimationDriver | undefined {
        return this.animationDriver;
    }

    public get direction(): Direction8 {
        return this.currentDirection;
    }

    /**
     * The facing before the 8-way snap (doc 73 §2.2), from the last velocity
     * that moved us: presence sends it as `hd` so a ghost can turn freely.
     */
    public get heading(): number {
        return this.currentHeading;
    }

    /** Walking right now? Presence broadcasts carry it so ghosts animate exactly. */
    public get isMoving(): boolean {
        return this.velocity.x !== 0 || this.velocity.y !== 0;
    }

    /** Sprinting right now — held sprint while actually walking (the 3D view's legs). */
    public get running(): boolean {
        return this.isRunning && this.isMoving;
    }

    /** Cutscenes freeze player control; the sprite stays visible. */
    public inputLocked = false;

    /**
     * Stop where the body is, this physics step. `inputLocked` alone is read
     * by the next `update`, after every step the frame still holds: at 4fps
     * that is ~15 steps of coasting. What input asked for goes with the
     * velocity, or `restoreWalledVelocity` gives it straight back: an overlap
     * (a road's trigger) marks the body as touching, as a wall does.
     */
    public halt(): void {
        this.autoWalk?.cancel();
        this.steerSpeed = 0;
        this.lastPace = 0;
        this.velocity.x = 0;
        this.velocity.y = 0;
        this.intended.x = 0;
        this.intended.y = 0;
        (this.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined)?.setVelocity(0, 0);
    }

    /**
     * Stand still until every direction is let go: a run in circles has just
     * turned into a spin (`idle-emotes.ts`). The keys still held from the
     * circling would walk on the next frame, and a walk ends a held emote, so
     * the spin would end the moment it started. Letting go clears it; the
     * next press walks and ends the spin, as it ends the wheel's.
     */
    public holdUntilReleased(): void {
        this.releaseLatch = true;
    }
    private releaseLatch = false;

    /** Does this species' sprite have the animation at all (its manifest)? */
    public hasEmoteAnimation(animName: string): boolean {
        return this.animationDriver?.hasAnimationInManifest(animName) ?? false;
    }

    /** End a held emote and rest, facing as now: the AFK nap, woken by input. */
    public endEmote(): void {
        this.animationDriver?.endEmote(this.currentDirection);
    }

    /**
     * Turn in place (wiki comments, owner reply 2026-12-09: "rotate in place
     * without the View Tile option"): while one of these keys, or the pad
     * button, is held, a direction turns the walker and takes no step. The
     * dungeon's own hold (`FACE_IN_PLACE_KEYS` / `FACE_IN_PLACE_BUTTON`),
     * so one hold means one thing in town and on a floor; the map hands
     * over only the routes it does not use for something else
     * (`DistrictScene.faceInPlaceRoutes`). Off until `enableFaceInPlace`.
     */
    private faceKeys: Phaser.Input.Keyboard.Key[] = [];
    private faceButton: number | null = null;

    /** Arm the turn-in-place hold on these keys (Phaser key names) and this pad button (null: none). */
    public enableFaceInPlace(keys: readonly string[], button: number | null): void {
        const kb = this.scene.input?.keyboard;
        this.faceKeys = kb ? keys.map(key => kb.addKey(key)) : [];
        this.faceButton = button;
    }

    /** Is the turn-in-place hold down this frame (a bound key, or the pad's / touch deck's button)? */
    private faceHeld(gamepad: Gamepad | null): boolean {
        if (this.faceKeys.some(key => key.isDown)) return true;
        return this.faceButton !== null && padButtonPressed(gamepad, this.faceButton);
    }

    /** Turning in place right now: the hold is down and the walker takes input (`__pmdTestApi`, specs). */
    public get facingInPlace(): boolean {
        return this.facingHeld;
    }
    private facingHeld = false;

    /**
     * Do the keys, the stick and a click walk move this walker now? Not
     * while a cutscene holds it, a dialog owns input, or its scene is not
     * ready for the player: still loading or already leaving (owner
     * 2026-12-06, dec7: input is ignored until the new scene is ready, and
     * the town froze for players who walked before it had loaded).
     */
    private takesInput(): boolean {
        return !this.inputLocked && !this.isUiCaptured?.() && sceneAcceptsInput(this.scene);
    }

    /**
     * How many world px this walker's body is drawn per texture px: both
     * paces are multiplied by it, so a walker covers the same ground in
     * BODY LENGTHS a second wherever it walks. 1 on every outdoor map (a
     * scale-1 sprite under a zoom-3 camera). The Stadium draws its walker
     * at `CLUB_WALK.scale` under a zoom-1 camera, and without this it
     * walked and sprinted at a third of the square's pace (owner
     * 2026-11-26: "Can't sprint the same"). The sprint/walk ratio and the
     * sprint's leg speed are the same at any value.
     */
    public paceScale = 1;

    /**
     * The pace this frame's velocity was set at, world px a second: the
     * walk or sprint pace (times `paceScale`) times how far the keys, the
     * stick or a click walk asked for. 0 standing or locked. Read by
     * `__pmdTestApi.walkerPace()`, which compares paces between scenes.
     */
    public get pacePxPerSecond(): number {
        return this.lastPace;
    }
    private lastPace = 0;

    /**
     * The azimuth (radians, `orbitPosition`'s) of a 3D camera drawing this
     * walker, which each update turns the keys and the stick by
     * (`turnWalkInput`), so up walks away from the camera as the screen
     * shows it (doc 77 §6, W1). 0 leaves input grid-aligned: 2D, the 3D
     * room, and the camp with its view down. It is this walker's own state,
     * never a module flag; the plot sets it each frame from
     * `Camp3dWalkService.inputYaw`.
     */
    public inputYaw = 0;

    /**
     * DOM UI owns input (open dialog etc.) — Phaser reads key STATE, so a
     * dialog's preventDefault can't stop it; this hook can. Wired by the
     * scene to DialogService.hasOpenDialogs.
     */
    public isUiCaptured?: () => boolean;

    /**
     * A click walk (`click-walk.ts`), set by an outdoor map: steers the
     * walker whenever no key or stick is held, and is cancelled by one that
     * is, and by anything that takes input away (a dialog, a cutscene).
     */
    public autoWalk?: WalkerSteer;
    /**
     * The pace this frame's click-walk velocity was steered at, or 0 when
     * the velocity is not a click walk's (a key, the stick, standing).
     *
     * A click walk ended up to a frame's walk off its spot, or never ended
     * and stopped as stuck (the 3D room's two-cells-left click, 7-10 px off
     * on every e2e run, 2026-11-25): the velocity set in `update` is spent
     * by the NEXT frame's physics, in however many fixed steps that frame
     * holds, so a step sized by this frame's `delta` overshot whenever the
     * next frame ran longer, and swung back past the spot again. So the
     * steer is sized to ONE physics step, and after every step the world
     * takes, a step that would carry the walker past the corner it is
     * walking at is shortened to land on it.
     */
    private steerSpeed = 0;

    /**
     * The velocity this frame's input asked for, world px a second: what
     * `update` gave the body, kept so `restoreWalledVelocity` can give an
     * axis back after a wall stopped it mid-frame. Zero standing or locked.
     */
    private readonly intended = { x: 0, y: 0 };

    private update(time?: number, delta?: number) {
        if (!this.isInitialized) return;
        // Texture eviction can precede GameObject destruction during a handoff.
        // Retire the entity, including its input and postupdate callbacks.
        if (!this.sprite?.scene || !this.sprite.frame?.source ||
            !this.shadow?.scene || !this.shadow.frame?.source) {
            this.destroy();
            return;
        }
        if (!this.sprite.body) return;

        this.steerSpeed = 0;
        this.lastPace = 0;
        this.facingHeld = false;
        if (!this.takesInput()) {
            this.autoWalk?.cancel();
            (this.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
            this.velocity.x = 0;
            this.velocity.y = 0;
            this.intended.x = 0;
            this.intended.y = 0;
            this.shadow.setPosition(this.sprite.x, this.sprite.y);
            if (Date.now() >= this.oneShotAnimUntil) this.setIdle();
            return;
        }

        const body = this.sprite.body as Phaser.Physics.Arcade.Body;
        // navigator-polled (not Phaser's plugin): see gamepad-poll.ts
        const gamepad = activeGamepad();

        // Sprint: the player's binding (Shift / pad Ⓑ by default), held
        this.isRunning = this.heldInput.isHeld(INPUT_ACTIONS.SPRINT, gamepad);
        const speed = (this.isRunning ? this.RUN_SPEED : this.WALK_SPEED) * this.paceScale;

        // Calculate velocity based on input
        this.velocity.x = 0;
        this.velocity.y = 0;

        if (this.cursors?.left.isDown || this.wasd?.a.isDown) this.velocity.x = -1;
        else if (this.cursors?.right.isDown || this.wasd?.d.isDown) this.velocity.x = 1;

        if (this.cursors?.up.isDown || this.wasd?.w.isDown) this.velocity.y = -1;
        else if (this.cursors?.down.isDown || this.wasd?.s.isDown) this.velocity.y = 1;

        // Gamepad / touch stick: full analog fidelity in the hub (the
        // dungeon snaps 8-way because it's grid-locked; here half-tilt
        // means half speed). Helpers are null-safe when no pad exists.
        if (this.velocity.x === 0 && this.velocity.y === 0) {
            const stick = padVector(gamepad);
            this.velocity.x = stick.x;
            this.velocity.y = stick.y;
        }

        // A turned 3D camera (doc 77 §6, W1): up walks away from the lens.
        // Before the clamp and the facing, so both read the turned vector.
        if (this.inputYaw !== 0) {
            const turned = turnWalkInput(this.velocity, this.inputYaw);
            this.velocity.x = turned.x;
            this.velocity.y = turned.y;
        }

        // The spin's stop (`holdUntilReleased`): no step, and no turn, until
        // every direction is let go. The body rests, which a held emote keeps.
        if (this.releaseLatch) {
            if (this.velocity.x === 0 && this.velocity.y === 0) {
                this.releaseLatch = false;
            } else {
                this.autoWalk?.cancel();
                this.velocity.x = 0;
                this.velocity.y = 0;
                this.intended.x = 0;
                this.intended.y = 0;
                body.setVelocity(0, 0);
                this.shadow.setPosition(this.sprite.x, this.sprite.y);
                if (Date.now() >= this.oneShotAnimUntil) this.setIdle();
                return;
            }
        }

        // Turn in place: the direction asked for turns the walker, and no
        // step is taken. A click walk under way stops, as any key ends one.
        if (this.faceHeld(gamepad)) {
            this.facingHeld = true;
            this.autoWalk?.cancel();
            // A turn cuts a flourish short, as a step does, so the new
            // facing shows at once.
            if (this.velocity.x !== 0 || this.velocity.y !== 0) this.oneShotAnimUntil = 0;
            this.updateDirection();
            this.velocity.x = 0;
            this.velocity.y = 0;
            this.intended.x = 0;
            this.intended.y = 0;
            body.setVelocity(0, 0);
            this.shadow.setPosition(this.sprite.x, this.sprite.y);
            if (Date.now() >= this.oneShotAnimUntil) this.setIdle();
            return;
        }

        // A key or the stick always wins over a click walk, and ends it.
        // The walk's direction is the map's own, so no camera turn applies.
        if (this.velocity.x !== 0 || this.velocity.y !== 0) {
            this.autoWalk?.cancel();
        } else if (this.autoWalk?.active) {
            const stepPx = speed * (this.physicsStepMs(delta) / 1000);
            const steer = this.autoWalk.steer(this.livePosition(body), stepPx, time ?? this.scene.time?.now ?? Date.now());
            if (steer) {
                this.velocity.x = steer.x;
                this.velocity.y = steer.y;
                this.steerSpeed = speed;
            }
        }

        const aPressed = padButtonPressed(gamepad, LibGamepadButton.A);
        if (aPressed && !this.prevGamepadA) this.playAttack();
        this.prevGamepadA = aPressed;

        // Clamp to unit length: keyboard diagonals (1,1) normalize as
        // before, analog magnitudes below 1 pass through untouched
        const magnitude = Math.hypot(this.velocity.x, this.velocity.y);
        if (magnitude > 1) {
            this.velocity.x /= magnitude;
            this.velocity.y /= magnitude;
        }

        // Apply velocity
        body.setVelocity(this.velocity.x * speed, this.velocity.y * speed);
        this.intended.x = this.velocity.x * speed;
        this.intended.y = this.velocity.y * speed;
        this.lastPace = Math.hypot(this.velocity.x, this.velocity.y) * speed;

        // Update shadow position
        this.shadow.setPosition(this.sprite.x, this.sprite.y);

        // Update animation and direction (walking cancels a one-shot anim;
        // while idle, a playing one-shot must not be stomped back to Idle)
        if (this.velocity.x !== 0 || this.velocity.y !== 0) {
            this.oneShotAnimUntil = 0;
            this.updateDirection();
            this.playWalk();
        } else if (Date.now() >= this.oneShotAnimUntil) {
            this.setIdle();
        }
    }

    /**
     * How long the step that spends this frame's velocity is, ms: one fixed
     * physics step (Arcade's `fps`, 60 by default), or the frame's own
     * `delta` for a world that steps by the frame (or none, in a spec).
     */
    private physicsStepMs(delta?: number): number {
        const world = this.scene.physics?.world as { fixedStep?: boolean; fps?: number } | undefined;
        if (world && world.fixedStep !== false && world.fps && world.fps > 0) return 1000 / world.fps;
        return delta ?? 1000 / 60;
    }

    /**
     * Where the walker stands NOW, sprite px. Arcade steps the body on
     * 'update', before this player's listener, and only writes the sprite
     * in 'postupdate', so in between the sprite is a frame's walk behind
     * the body. The body's travel since the frame began is added back.
     */
    private livePosition(body: Phaser.Physics.Arcade.Body): { x: number; y: number } {
        const moved = body.position && body.prevFrame
            ? { x: body.position.x - body.prevFrame.x, y: body.position.y - body.prevFrame.y }
            : { x: 0, y: 0 };
        return { x: this.sprite.x + moved.x, y: this.sprite.y + moved.y };
    }

    /**
     * After each physics step: give back an axis a wall stopped, so the next
     * step of the same frame walks the way the player is still asking.
     *
     * Arcade zeroes a body's velocity on the axis it separates it from a wall
     * (bounce 0), and this walker only sets its velocity once a frame, in
     * `update`, after the world has stepped. At 60fps that is one step a
     * frame and nobody can tell. On a slow frame it is many: at 4fps (a CI
     * runner, a struggling phone) ~15 steps, and the first one that touched
     * the wall left the rest of the frame walking along it with the other
     * axis dead. Holding up-left along the square's fences, the walker slid
     * 55px a frame past the Kecleon stall's 24px mouth instead of turning
     * into it once clear of the fence, and on along the fences out to the
     * map's corner (e2e nightly run 45897384232, kecleon-brothers parked at
     * (8,0)). Restored here, every step pushes the way a 60fps step does: a
     * wall still stops the axis (it is separated again next step), and an
     * opening is taken the step it appears.
     *
     * Only an axis Arcade says was blocked or touched, and only back to what
     * input asked for: a velocity something else stopped (`Body.reset`, a
     * cutscene) is left alone, and so is a step nothing touched.
     *
     * It never carries the walker through a wall: a step still moves at
     * input's own pace, well inside the overlap Arcade separates in one step.
     * `HubWorldPlayer.spec.ts` holds that on Phaser's own world at 60, 10, 4
     * and 1 fps. The forest house the walker went through on slow frames
     * (walker-wall-clearance) had no collider yet: `PlotScene.onDistrictCreate`.
     */
    private restoreWalledVelocity(): void {
        if (!this.isInitialized) return;
        const body = this.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
        const v = body?.velocity;
        if (!body || !v) return;
        const hit = (a: boolean | undefined, b: boolean | undefined) => a === true || b === true;
        const blocked = body.blocked;
        const touching = body.touching;
        const walledX = this.intended.x !== 0 && v.x === 0 &&
            hit(blocked?.left || blocked?.right, touching?.left || touching?.right);
        const walledY = this.intended.y !== 0 && v.y === 0 &&
            hit(blocked?.up || blocked?.down, touching?.up || touching?.down);
        if (!walledX && !walledY) return;
        body.setVelocity(walledX ? this.intended.x : v.x, walledY ? this.intended.y : v.y);
    }

    /**
     * After each physics step, while a click walk steers: if the next step
     * at the steered pace would carry the walker past the point it walks at
     * (`WalkerSteer.aim`), shorten it to land there (`steerSpeed`).
     */
    private clampSteerStep(stepSeconds: number): void {
        if (this.steerSpeed <= 0 || !this.autoWalk?.active || !this.sprite?.body) return;
        const aim = this.autoWalk.aim;
        if (!aim) return;
        const body = this.sprite.body as Phaser.Physics.Arcade.Body;
        const at = this.livePosition(body);
        const dx = aim.x - at.x;
        const dy = aim.y - at.y;
        const d = Math.hypot(dx, dy);
        const reach = this.steerSpeed * stepSeconds;
        if (d >= reach) return;
        if (d < 1e-6) {
            body.setVelocity(0, 0);
            return;
        }
        // Speed that covers exactly `d` in one step: d / stepSeconds.
        body.setVelocity((dx / d) * (d / stepSeconds), (dy / d) * (d / stepSeconds));
    }

    /**
     * Cutscene staging: face a direction while input is locked. `heading`
     * (degrees clockwise from down) restores a free facing that `direction`
     * is the snap of; absent, the direction's own.
     */
    public face(direction: Direction8, heading?: number): void {
        this.currentDirection = direction;
        this.currentHeading = heading !== undefined && Number.isFinite(heading) ? heading : dir8ToHeading(direction);
        this.animationDriver?.setIdle(direction);
    }

    private updateDirection() {
        const { x, y } = this.velocity;
        if (x === 0 && y === 0) return;

        // Nearest octant, equal 45° arcs (see angleToDir8 for why not sign-per-axis)
        this.currentDirection = angleToDir8(Math.atan2(y, x));
        this.currentHeading = headingFromVelocity(x, y) ?? this.currentHeading;
    }

    private playWalk() {
        this.animationDriver.playWalk(
            this.currentDirection,
            this.isRunning ? BALANCE.walkerRunLegsTimeScale : false,
        );
    }

    private setIdle() {
        this.animationDriver.setIdle(this.currentDirection);
    }

    private playAttack() {
        this.animationDriver.playAttack(this.currentDirection);
        this.oneShotAnimUntil = Date.now() + 1500;
    }

    /** Hub menu flourish (doc 08): show off a move — animation only, no combat. */
    public playMoveAnim(moveName?: string): void {
        if (!this.isInitialized) return;
        if (!moveName) {
            this.playAttack();
            return;
        }
        const move = getPMDMove(moveName);
        const anim = this.animationDriver.resolveAttackAnim(
            move.animationType,
            moveName,
            this.currentDirection,
        );
        if (anim === 'Attack') {
            this.playAttack();
        } else {
            this.animationDriver.playNamed(anim, this.currentDirection);
            this.oneShotAnimUntil = Date.now() + 1500;
        }
    }

    private onAnimationComplete(animation: Phaser.Animations.Animation) {
        // Return to idle after attack or other one-shot animations
        if (!animation.key.includes('Walk')) {
            this.oneShotAnimUntil = 0;
            this.setIdle();
        }
    }

    /** 4-digit dex id of the sprite currently walking (leader-swap checks). */
    public get currentPokemonId(): string {
        return this.pokemonId;
    }

    /** The walking coat as `spriteVariantKey` spells it ('' = the base coat). */
    public get currentCoat(): string {
        return spriteVariantKey(this.variant);
    }

    /**
     * Swap the walking sprite to another species — or the same species in
     * another coat (a shiny made leader over a normal one). `animations` is
     * the new leader's set — a swap changes whose moves are in the pool, so
     * the set is re-stated rather than carried over from the previous
     * walker; so is `variant`, since it describes the new leader too.
     */
    public async switchPokemon(
        pokemonId: string,
        animations = this.animations,
        variant?: SpriteVariant,
    ) {
        if (!this.isInitialized || !this.lifetime.active) return;
        const version = ++this.replacementVersion;
        for (const manager of this.diagnosticReplacements.values()) manager.destroy();
        const nextId = pokemonId.padStart(4, '0');
        const nextManager = new PokemonSpriteManager(this.scene, spriteDirectoryOf(nextId, variant?.form), {
            resolveUrl: rel => this.assetService.getAssetUrl(rel),
            animations,
        });

        this.diagnosticReplacements.set(version, nextManager);
        try {
            // Keep the current body live while the replacement is fetched.
            // Apart from avoiding a blank walker, this gives a newer
            // evolution request a stable position to inherit while an older
            // atlas is still in flight. A species the CDN has no art for (a
            // Pikipek evolving into Trumbeak, #5083) still swaps: the new
            // body falls back, as a walker built on it at boot does (`loadArt`).
            const current = () => this.lifetime.active && version === this.replacementVersion;
            if (!await this.loadArt(nextManager, variant, current, true)) {
                // The superseded manager may have acquired its atlases after
                // the newer request began. It owns no sprite, so release now.
                nextManager.destroy();
                return;
            }
        } catch (error) {
            nextManager.destroy();
            throw error;
        } finally {
            this.diagnosticReplacements.delete(version);
        }

        const accessories = this.animationDriver.getAccessories();
        // The look's nudges ride with its pieces onto the new driver (parent #7316).
        const accessoryFit = this.animationDriver.getAccessoryFit();
        const oldX = this.sprite.x;
        const oldY = this.sprite.y;
        const oldManager = this.pokemonManager;

        this.isInitialized = false;
        // An intentional replacement keeps the player lifetime, not the old
        // sprite's listeners. An external sprite destroy retires the player.
        this.unbindSprite?.();
        this.sprite.destroy();
        this.shadow.destroy();

        this.pokemonId = nextId;
        this.animations = animations;
        this.variant = variant;
        this.pokemonManager = nextManager;
        this.animationDriver = new PMDAnimationDriver(this.scene, nextManager, nextId, this.readinessPolicy);

        this.animationDriver.setAccessories(accessories, accessoryFit);

        // Create new sprites at same position
        const sprites = this.animationDriver.initSprites(oldX, oldY);
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;

        // Re-setup physics
        this.scene.physics.add.existing(this.sprite);
        const body = this.sprite.body as Phaser.Physics.Arcade.Body;
        this.bodyOffset = undefined;
        this.fitBody();
        body.setCollideWorldBounds(true);

        this.bindSprite();
        this.isInitialized = true;

        // Only after the new body is mounted: shared keys stay held across the
        // handoff, while species-specific keys from the old body are released.
        oldManager.destroy();
    }

    private bindSprite(): void {
        const unbindComplete = this.lifetime.listen(this.sprite, 'animationcomplete',
            (animation: Phaser.Animations.Animation) => this.onAnimationComplete(animation));
        const unbindDestroy = this.lifetime.listen(this.sprite, 'destroy', () => this.destroy());
        const unbindShadow = this.lifetime.listen(this.shadow, 'destroy', () => this.destroy());
        this.unbindSprite = () => {
            unbindComplete();
            unbindDestroy();
            unbindShadow();
        };
    }

    private syncShadow() {
        if (this.isInitialized && this.sprite && this.shadow) {
            this.shadow.setPosition(this.sprite.x, this.sprite.y);
        }
    }

    public destroy() {
        this.lifetime.release();
    }

    private releaseResources(): void {
        this.diagnosticPhase = 'retired';
        this.replacementVersion++;
        this.isInitialized = false;
        for (const manager of this.diagnosticReplacements.values()) manager.destroy();
        this.velocity.x = 0;
        this.velocity.y = 0;
        // Sprite.preDestroy clears anims BEFORE emitting destroy, while scene
        // is still set. Do not recursively destroy that same sprite here.
        if (this.sprite?.anims) this.sprite.destroy();
        if (this.shadow?.anims) this.shadow.destroy();
        this.pokemonManager?.destroy();
    }
}
