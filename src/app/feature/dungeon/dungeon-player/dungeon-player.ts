import { Scene } from 'phaser';
import { DungeonConfig } from '../dungeon.config';
import { DungeonDataManager } from '../dungeon-renderer/dungeon-data-manager';

// First, let's add the necessary imports
import {
    Subject,
    Observable,
    interval,
    animationFrames,
    merge,
    Subscription,
    take,
    tap,
} from 'rxjs';
import {
    map,
    withLatestFrom,
    filter,
    scan,
    share,
    takeUntil,
} from 'rxjs/operators';
import { TerrainType } from '../dungeon-mystery';

// Types for our movement system
interface MovementInput {
    dx: number;
    dy: number;
    timestamp: number;
}

export interface GameTick {
    deltaTime: number;
    timestamp: number;
}

export class DungeonPlayer {
    public sprite!: Phaser.GameObjects.Sprite;
    public shadow!: Phaser.GameObjects.Sprite;
    private readonly BASE_SPEED = 96; // pixels per second
    private readonly FAST_SPEED_MULTIPLIER = 3; // Speed multiplier when spacebar is held

    private currentGridPosition: { x: number; y: number };
    private targetGridPosition: { x: number; y: number } | null = null;
    private isMoving = false;
    private isAttacking = false;
    private currentDirection = 'down';
    private debugText?: Phaser.GameObjects.Text;

    // Debug tools
    private debugGraphics!: Phaser.GameObjects.Graphics;
    private offsetPointsGraphics!: Phaser.GameObjects.Graphics;
    private showOffsetPoints = false;

    // Animation data
    private animationData: Record<string, unknown> = {};

    // Constants
    private readonly TILE_SIZE = DungeonConfig.TILE.TILE_SIZE;

    // Keyboard controls
    private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
    private spaceKey?: Phaser.Input.Keyboard.Key;
    private hasArrivedAtTile = false;

    private dataManager: DungeonDataManager; // Add this property

    // RxJS Subjects
    private readonly destroy$ = new Subject<void>();
    private readonly input$ = new Subject<MovementInput>();

    private readonly MAX_TURN_SPEED = 3; // Maximum speed multiplier
    private isBKeyHeld = false;

    // Track subscriptions
    private updateSubscription?: Subscription;
    private readonly update$ = new Subject<{ time: number; delta: number }>();

    constructor(
        private scene: Scene,
        startX: number,
        startY: number,
        dungeonDataManager: DungeonDataManager,
    ) {
        this.dataManager = dungeonDataManager;
        this.currentGridPosition = { x: startX, y: startY };

        this.setupSprites();
        this.setupAnimations();
        this.setupDebug();
        this.setupControls();
        this.setupRxJS();
    }

    private setupRxJS() {
        // Create core update stream that all other streams will use
        const update$ = this.update$.pipe(takeUntil(this.destroy$), share());

        // Input handling stream
        const movement$ = this.input$.pipe(
            withLatestFrom(update$),
            filter(() => !this.isMoving && !this.isAttacking), // Only process new movement when not already moving
            map(([input, _tick]) => {
                this.updateDirection(input.dx, input.dy);
                const newX = this.currentGridPosition.x + input.dx;
                const newY = this.currentGridPosition.y + input.dy;

                if (
                    this.canMoveToWithDiagonalChecks(
                        this.currentGridPosition.x,
                        this.currentGridPosition.y,
                        input.dx,
                        input.dy,
                    )
                ) {
                    return { x: newX, y: newY };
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
                    this.startMovement(
                        pos.x - this.currentGridPosition.x,
                        pos.y - this.currentGridPosition.y,
                    );
                    this.startWalkAnimation();
                }),
            ),
            // Game update subscription
            update$.pipe(
                tap(({ time, delta }) => {
                    if (!this.sprite?.scene || !this.shadow?.scene) return;

                    if (this.isAttacking) {
                        this.updateAttackAnimation();
                    } else if (this.isMoving) {
                        this.updateMovement(delta);
                    } else {
                        const { dx, dy } = this.readInput();
                        if (dx !== 0 || dy !== 0) {
                            this.input$.next({ dx, dy, timestamp: time });
                        } else {
                            this.setIdleFrame();
                        }
                    }

                    // Attack input check
                    if (
                        this.spaceKey &&
                        Phaser.Input.Keyboard.JustDown(this.spaceKey) &&
                        !this.isAttacking
                    ) {
                        this.isAttacking = true;
                        this.startAttackAnimation();
                    }

                    this.drawOffsetPoints();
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
            console.log('Destroying player turn off update handler');
            this.scene.events.off('update', updateHandler);
        });
    }

    private updateMovement(delta: number) {
        if (!this.targetGridPosition) return;

        // Convert delta from ms to seconds
        const dt = delta / 1000;

        // If user toggles space mid-step, we read this.isSpaceHeld each frame
        // to adjust movement speed
        const baseSpeed = this.BASE_SPEED;
        const fastSpeed = this.BASE_SPEED * this.FAST_SPEED_MULTIPLIER;
        const currentSpeed = this.isBKeyHeld ? fastSpeed : baseSpeed;

        const moveDistance = currentSpeed * dt;

        const targetWorldX = (this.targetGridPosition.x + 0.5) * this.TILE_SIZE;
        const targetWorldY = (this.targetGridPosition.y + 0.5) * this.TILE_SIZE;

        const dx = targetWorldX - this.sprite.x;
        const dy = targetWorldY - this.sprite.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance <= moveDistance) {
            // We would overshoot => just clamp to final position
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY);
            this.currentGridPosition = { ...this.targetGridPosition };

            // Check if user is still pressing direction
            const { dx: ndx, dy: ndy } = this.readInput();
            if (ndx !== 0 || ndy !== 0) {
                if (
                    this.canMoveToWithDiagonalChecks(
                        this.currentGridPosition.x,
                        this.currentGridPosition.y,
                        ndx,
                        ndy,
                    )
                ) {
                    this.startMovement(ndx, ndy);
                    this.updateDirection(ndx, ndy);
                    this.startWalkAnimation();
                    return;
                }
            }

            // Otherwise, no new move => mark arrived
            this.hasArrivedAtTile = true;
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
    private getNextMove(): { x: number; y: number } | null {
        if (!this.cursors || this.isMoving) return null;

        let dx = 0;
        let dy = 0;

        // Get raw input
        if (this.cursors.left.isDown) dx = -1;
        if (this.cursors.right.isDown) dx = 1;
        if (this.cursors.up.isDown) dy = -1;
        if (this.cursors.down.isDown) dy = 1;

        // Always update direction when there's input, regardless of movement possibility
        if (dx !== 0 || dy !== 0) {
            this.updateDirection(dx, dy);
        }

        // Only check movement if we have input
        if (dx === 0 && dy === 0) {
            // No input, return null to maintain current state
            this.setIdleFrame();
            return null;
        }

        const newX = this.currentGridPosition.x + dx;
        const newY = this.currentGridPosition.y + dy;

        // Check bounds
        if (
            newX < 0 ||
            newX >= DungeonConfig.TILE.PATCHED.FLOOR_MAX_X ||
            newY < 0 ||
            newY >= DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y
        ) {
            // Out of bounds - update direction but don't move
            return null;
        }

        // Handle diagonal movement with more flexibility
        if (dx !== 0 && dy !== 0) {
            // Check both orthogonal directions and diagonal
            const canMoveX = this.canMoveTo(newX, this.currentGridPosition.y);
            const canMoveY = this.canMoveTo(this.currentGridPosition.x, newY);
            const canMoveDiagonal = this.canMoveTo(newX, newY);

            // If either orthogonal path is blocked, prevent diagonal
            if (!canMoveX || !canMoveY) {
                return null;
            }

            // If diagonal is blocked, still allow direction change
            if (!canMoveDiagonal) {
                return null;
            }
        } else {
            // Non-diagonal movement - simple collision check
            if (!this.canMoveTo(newX, newY)) {
                return null;
            }
        }

        return { x: newX, y: newY };
    }

    private setupSprites() {
        const worldX = (this.currentGridPosition.x + 0.5) * this.TILE_SIZE;
        const worldY = (this.currentGridPosition.y + 0.5) * this.TILE_SIZE;

        // Just normal GameObjects, not physics
        this.shadow = this.scene.add.sprite(worldX, worldY, 'Walk-Shadow');
        this.sprite = this.scene.add.sprite(worldX, worldY, 'Walk-Anim');

        // Listen for animation complete
        this.sprite.on('animationcomplete', this.onAnimationComplete, this);
    }

    private update(time: number, delta: number) {
        if (!this.cursors) return;

        if (this.isAttacking) {
            this.updateAttackAnimation();
        } else if (this.isMoving) {
            this.updateMovement(delta);
        } else {
            // If not moving, check user input
            const { dx, dy } = this.readInput();
            if (dx !== 0 || dy !== 0) {
                this.updateDirection(dx, dy);
                // Attempt next tile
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
                    this.startMovement(dx, dy);
                    this.startWalkAnimation();
                } else {
                    this.setIdleFrame();
                }
            } else {
                // Idle
                this.setIdleFrame();
            }
        }

        // Attack input check
        if (
            this.spaceKey &&
            Phaser.Input.Keyboard.JustDown(this.spaceKey) &&
            !this.isAttacking
        ) {
            this.isAttacking = true;
            this.startAttackAnimation();
        }

        this.drawOffsetPoints();
    }

    private readInput() {
        let dx = 0;
        let dy = 0;
        if (this.cursors?.left.isDown) dx = -1;
        if (this.cursors?.right.isDown) dx = 1;
        if (this.cursors?.up.isDown) dy = -1;
        if (this.cursors?.down.isDown) dy = 1;
        return { dx, dy };
    }

    private canMoveTo(x: number, y: number): boolean {
        const tile = this.dataManager.getTileAt(x, y);

        // No movement if tile doesn't exist or is a wall (type 0)
        // todo fix discrepancy between type 0 and type 1
        if (
            !tile ||
            tile.type === TerrainType.TERRAIN_WALL ||
            tile.type === 1
        ) {
            return false;
        }

        return true;
    }

    // private startWalkAnimation() {
    //     const walkKey = `Walk-${this.currentDirection}`;
    //     const shadowKey = `Walk-shadow-${this.currentDirection}`;
    //
    //     if (
    //         !this.sprite.anims.isPlaying ||
    //         this.sprite.anims.currentAnim?.key !== walkKey
    //     ) {
    //         this.sprite.play(walkKey, true);
    //         this.shadow.play(shadowKey, true);
    //     }
    // }
    private startWalkAnimation() {
        const walkKey = `Walk-${this.currentDirection}`;
        const shadowKey = `Walk-shadow-${this.currentDirection}`;
        this.sprite.play(walkKey, true);
        this.shadow.play(shadowKey, true);
    }

    private onAnimationComplete(animation: Phaser.Animations.Animation) {
        if (animation.key.startsWith('Walk-')) {
            if (this.hasArrivedAtTile) {
                // finalize
                this.hasArrivedAtTile = false;
                this.isMoving = false;

                const { dx, dy } = this.readInput();
                if (dx !== 0 || dy !== 0) {
                    if (
                        this.canMoveToWithDiagonalChecks(
                            this.currentGridPosition.x,
                            this.currentGridPosition.y,
                            dx,
                            dy,
                        )
                    ) {
                        this.startMovement(dx, dy);
                        this.startWalkAnimation();
                    } else {
                        this.setIdleFrame();
                    }
                } else {
                    this.setIdleFrame();
                }
            } else {
                // We haven't arrived physically, so keep walking
                this.startWalkAnimation();
            }
        } else if (animation.key.startsWith('Attack-')) {
            this.isAttacking = false;
            this.setIdleFrame();
        }
    }

    // todo-bt important, this gets called on tick. not gud
    private setIdleFrame() {
        if (!this.sprite || !this.shadow) return;
        // if (!this.sprite.scene || !this.shadow.scene) return;

        try {
            // Stop any current animations
            this.sprite.stop();
            this.shadow.stop();

            const directionIndex = [
                'down',
                'down-right',
                'right',
                'up-right',
                'up',
                'up-left',
                'left',
                'down-left',
            ].indexOf(this.currentDirection);

            const paddedIndex = directionIndex.toString().padStart(3, '0');

            // Set the idle frame
            this.sprite.setTexture(
                'Walk-Anim',
                `Walk-Anim_${paddedIndex}_000.png`,
            );
            this.shadow.setTexture(
                'Walk-Shadow',
                `Walk-Shadow_${paddedIndex}_000.png`,
            );

            // Ensure current animation is updated -
            // todo - used for draw offset points for some reason? otherwise inaccurate when idling
            const spriteAnim = this.scene.anims.get(
                `Walk-${this.currentDirection}`,
            );
            const shadowAnim = this.scene.anims.get(
                `Walk-shadow-${this.currentDirection}`,
            );

            if (spriteAnim) {
                this.sprite.anims.currentAnim = spriteAnim;
                this.sprite.anims.setCurrentFrame(spriteAnim.frames[0]);

                this.shadow.anims.currentAnim = shadowAnim;
                this.shadow.anims.setCurrentFrame(shadowAnim.frames[0]);
            }

            this.drawOffsetPoints();
        } catch (error) {
            console.warn(
                'Error in setIdleFrame, sprite might be destroyed:',
                error,
            );
        }
    }

    /**
     * Main logic for checking whether we can move from (sx, sy) with (dx, dy),
     * taking diagonal corner-block logic into account and special type 0 / type 1 rules.
     */
    private canMoveToWithDiagonalChecks(
        sx: number,
        sy: number,
        dx: number,
        dy: number,
    ): boolean {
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

        // If purely orth
        if (dx === 0 || dy === 0) {
            // We stand directly on that tile => must be standable
            return this.canStandOn(nx, ny);
        }

        // Diagonal => typical corner blocking logic
        // We do *not* let you pass if either orth side is type 1 (wall).
        // We DO allow you to pass if the orth side is type 0 (lava),
        // as long as the diagonal tile is actually standable (type≥2 or a tile that is lava but we can stand on, if you override).
        const canOrthX = this.canStandOn(sx + dx, sy); // horizontally
        const canOrthY = this.canStandOn(sx, sy + dy); // vertically

        // If EITHER orth side is a wall => block diagonal
        // i.e. canStandOn(...) would be false if it's type=1.
        // If it's type=0 => that might also be false, but we *don't* block diagonal for that alone,
        // so let's *not* require both orth to be standable, we only require that they are *not walls (type=1)*.
        const orthXIsWall = this.isWall(sx + dx, sy);
        const orthYIsWall = this.isWall(sx, sy + dy);
        if (orthXIsWall || orthYIsWall) {
            return false;
        }

        // Also check if the diagonal tile itself is standable
        // If the diagonal tile is type=0 lava, canStandOn(...) is false by default
        // => can't stand on it unless you override canStandOnLava(...) to true
        return this.canStandOn(nx, ny);
    }

    /**
     * canStandOn(x, y): can we stand on tile (x,y) orthogonally?
     *  - type=1 => wall => false
     *  - type=0 => lava => default false (unless overridden in a subclass or property)
     *  - otherwise => true
     */
    private canStandOn(x: number, y: number): boolean {
        const tile = this.dataManager.getTileAt(x, y);
        if (!tile) return false;

        // type=1 => wall => never pass
        if (tile.type === 0) return false;

        // type=0 => lava => check if this player can walk on lava
        if (tile.type === 1) {
            return this.canStandOnLava(x, y);
        }

        // Any other type => assume passable
        return true;
    }

    /**
     * Decide if you can stand on tile=0 (lava).
     * By default => false, but your game might let certain Pokémon override this.
     */
    protected canStandOnLava(x: number, y: number): boolean {
        // For now, assume normal Pokémon cannot stand on lava orthogonally
        return false;
    }

    /**
     * Check if tile is a wall (type=1).
     */
    private isWall(x: number, y: number): boolean {
        const tile = this.dataManager.getTileAt(x, y);
        if (!tile) return true; // out of bounds => treat as wall
        return tile.type === 0;
    }

    private updateDirection(dx: number, dy: number) {
        if (dy < 0) {
            this.currentDirection =
                dx < 0 ? 'up-left' : dx > 0 ? 'up-right' : 'up';
        } else if (dy > 0) {
            this.currentDirection =
                dx < 0 ? 'down-left' : dx > 0 ? 'down-right' : 'down';
        } else {
            this.currentDirection =
                dx < 0 ? 'left' : dx > 0 ? 'right' : this.currentDirection;
        }
    }

    private startMovement(dx: number, dy: number) {
        this.targetGridPosition = {
            x: this.currentGridPosition.x + dx,
            y: this.currentGridPosition.y + dy,
        };
        this.isMoving = true;
        this.hasArrivedAtTile = false;
    }

    private completeMovement(targetWorldX: number, targetWorldY: number) {
        if (!this.targetGridPosition) return;

        // Update grid position
        this.currentGridPosition = { ...this.targetGridPosition };
        this.targetGridPosition = null;
        this.isMoving = false;

        // Check for next move
        const nextMove = this.getNextMove();
        if (nextMove) {
            this.startMovement(
                nextMove.x - this.currentGridPosition.x,
                nextMove.y - this.currentGridPosition.y,
            );
        }
    }

    private setupAnimations() {
        // Parse animation XML data
        const xmlData = this.scene.cache.xml.get('animData_0001');
        this.animationData = this.parseAnimData(xmlData);

        // Create animations for each direction
        const directions = [
            'down',
            'down-right',
            'right',
            'up-right',
            'up',
            'up-left',
            'left',
            'down-left',
        ];

        // Create all animations (walk and attack) for both sprite and shadow
        Object.entries(this.animationData).forEach(([animName, data]) => {
            directions.forEach((direction, index) => {
                // @ts-expect-error
                const frameDurations = data.durations;

                // Check if animations already exist
                const spriteKey = `${animName}-${direction}`;
                if (!this.scene.anims.exists(spriteKey)) {
                    // Create sprite animation
                    const frames = this.scene.anims.generateFrameNames(
                        `${animName}-Anim`,
                        {
                            prefix: `${animName}-Anim_${index
                                .toString()
                                .padStart(3, '0')}_`,
                            start: 0,
                            // @ts-expect-error
                            end: data.durations.length - 1,
                            zeroPad: 3,
                            suffix: '.png',
                        },
                    );

                    this.scene.anims.create({
                        key: `${animName}-${direction}`,
                        frames: frames.map((frame, i) => ({
                            key: frame.key,
                            frame: frame.frame,
                            duration: frameDurations[i] * (1000 / 60),
                        })),
                        frameRate: 60,
                        // repeat: animName === 'Attack' ? 0 : -1, // Walk animations should loop
                        repeat: 0,
                    });
                }

                const shadowKey = `${animName}-shadow-${direction}`;
                if (!this.scene.anims.exists(shadowKey)) {
                    // Create shadow animation
                    const shadowFrames = this.scene.anims.generateFrameNames(
                        `${animName}-Shadow`,
                        {
                            prefix: `${animName}-Shadow_${index
                                .toString()
                                .padStart(3, '0')}_`,
                            start: 0,
                            // @ts-expect-error
                            end: data.durations.length - 1,
                            zeroPad: 3,
                            suffix: '.png',
                        },
                    );

                    this.scene.anims.create({
                        key: `${animName}-shadow-${direction}`,
                        frames: shadowFrames.map((frame, i) => ({
                            key: frame.key,
                            frame: frame.frame,
                            duration: frameDurations[i] * (1000 / 60),
                        })),
                        frameRate: 60,
                        // repeat: animName === 'Attack' ? 0 : -1, // Walk animations should loop
                        repeat: 0,
                    });
                }
            });
        });
    }

    private setupControls() {
        this.cursors = this.scene.input.keyboard?.createCursorKeys();
        this.spaceKey = this.scene.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.SPACE,
        );

        // **Important**: We do NOT rely on input$ for space toggles.
        // Instead, we simply set flags here:
        const BKey = this.scene.input.keyboard?.addKey('B');
        BKey?.on('down', () => {
            this.isBKeyHeld = true;
        });

        BKey?.on('up', () => {
            this.isBKeyHeld = false;
        });
    }

    private setupDebug() {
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

        // Toggle offset points with O key
        this.scene.input.keyboard?.addKey('O').on('down', () => {
            this.showOffsetPoints = !this.showOffsetPoints;
            if (!this.showOffsetPoints) {
                this.sprite.setAlpha(1);
                this.shadow.setAlpha(1);
                this.offsetPointsGraphics.clear();
                this.debugText?.setVisible(false);
            } else {
                this.sprite.setAlpha(0.3);
                this.shadow.setAlpha(0.3);
                this.debugText?.setVisible(true);
            }
        });
    }

    private parseAnimData(xmlData: any) {
        const animData: Record<string, unknown> = {};
        const targetAnims = ['Walk', 'Attack'];

        const anims = xmlData.querySelectorAll('Anim');
        anims.forEach((anim: Element) => {
            const name = anim.querySelector('Name')?.textContent;

            if (name && targetAnims.includes(name)) {
                const frameWidth = parseInt(
                    anim.querySelector('FrameWidth')?.textContent || '0',
                );
                const frameHeight = parseInt(
                    anim.querySelector('FrameHeight')?.textContent || '0',
                );
                const durations = Array.from(
                    anim.querySelectorAll('Duration'),
                ).map(d => parseInt(d.textContent || '0'));

                animData[name] = {
                    frameWidth,
                    frameHeight,
                    durations,
                    rushFrame:
                        parseInt(
                            anim.querySelector('RushFrame')?.textContent || '0',
                        ) || undefined,
                    hitFrame:
                        parseInt(
                            anim.querySelector('HitFrame')?.textContent || '0',
                        ) || undefined,
                    returnFrame:
                        parseInt(
                            anim.querySelector('ReturnFrame')?.textContent ||
                                '0',
                        ) || undefined,
                };
            }
        });

        return animData;
    }

    private startAttackAnimation() {
        this.sprite.play(`Attack-${this.currentDirection}`);
        this.shadow.play(`Attack-shadow-${this.currentDirection}`);
    }

    private updateAttackAnimation() {
        const currentAnim = this.sprite.anims.currentAnim;
        if (!currentAnim || !currentAnim.key.startsWith('Attack-')) return;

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
        if (!this.showOffsetPoints || !this.offsetPointsGraphics) return;

        let offsetData = this.scene.cache.json.get('Walk-Offsets-Data');
        let frameIndex = 0;

        const currentAnim = this.sprite.anims.currentAnim;
        if (currentAnim) {
            if (currentAnim.key.startsWith('Attack-')) {
                offsetData = this.scene.cache.json.get('Attack-Offsets-Data');
            }
            frameIndex = this.sprite.anims.currentFrame?.index ?? 0;
            frameIndex = frameIndex > 0 ? frameIndex - 1 : 0;
        }

        const directionIndex = [
            'down',
            'down-right',
            'right',
            'up-right',
            'up',
            'up-left',
            'left',
            'down-left',
        ].indexOf(this.currentDirection);

        const frameOffsets = offsetData[directionIndex].frames[frameIndex];
        this.offsetPointsGraphics.clear();

        if (!frameOffsets) return;

        const colors = {
            green: 0x00ff00,
            red: 0xff0000,
            blue: 0x0000ff,
            black: 0x000000,
        };

        for (const [color, points] of Object.entries(frameOffsets)) {
            this.offsetPointsGraphics.fillStyle((colors as any)[color]);
            for (const point of points as any) {
                const x =
                    this.sprite.x +
                    (point.x - this.sprite.width / 2) * this.sprite.scaleX;
                const y =
                    this.sprite.y +
                    (point.y - this.sprite.height / 2) * this.sprite.scaleY;
                this.offsetPointsGraphics.fillPoint(x, y, 1);
            }
        }
    }

    private updateDebugVisualization() {
        if (!this.debugGraphics || !this.sprite || !this.debugText) return;
        this.debugGraphics.clear();

        if (!this.showOffsetPoints) return;

        // Draw sprite center point
        this.debugGraphics.fillStyle(0xff0000);
        this.debugGraphics.fillCircle(this.sprite.x, this.sprite.y, 3);

        // Draw current grid cell
        const cellX = Math.round(this.currentGridPosition.x * this.TILE_SIZE);
        const cellY = Math.round(this.currentGridPosition.y * this.TILE_SIZE);

        this.debugGraphics.lineStyle(2, 0x00ff00);
        this.debugGraphics.strokeRect(
            cellX,
            cellY,
            this.TILE_SIZE,
            this.TILE_SIZE,
        );

        // Draw target grid cell if moving
        if (this.targetGridPosition) {
            const targetX = this.targetGridPosition.x * this.TILE_SIZE;
            const targetY = this.targetGridPosition.y * this.TILE_SIZE;
            this.debugGraphics.lineStyle(2, 0x0000ff);
            this.debugGraphics.strokeRect(
                targetX,
                targetY,
                this.TILE_SIZE,
                this.TILE_SIZE,
            );
        }

        // Update debug text with current state
        this.debugText.setText(
            [
                `Grid: (${this.currentGridPosition.x}, ${this.currentGridPosition.y})`,
                `World: (${Math.round(this.sprite.x)}, ${Math.round(
                    this.sprite.y,
                )})`,
                `Direction: ${this.currentDirection}`,
                `Moving: ${this.isMoving}`,
                `Attacking: ${this.isAttacking}`,
            ].join('\n'),
        );

        if (this.debugText) {
            const existingText = this.debugText.text.split('\n');
            existingText.push(`Speed: ${this.isBKeyHeld ? 'FAST' : 'NORMAL'}`);
            this.debugText.setText(existingText.join('\n'));
        }
    }

    public destroy() {
        this.destroy$.next();
        this.destroy$.complete();
        this.sprite.off('animationcomplete', this.onAnimationComplete, this);
        if (this.updateSubscription) {
            this.updateSubscription.unsubscribe();
        }

        if (this.sprite?.scene) {
            this.sprite.destroy();
        }
        if (this.shadow?.scene) {
            this.shadow.destroy();
        }

        // this.scene.events.off('update', this.update, this);

        // this.sprite.destroy();
        // this.shadow.destroy();
    }
}
