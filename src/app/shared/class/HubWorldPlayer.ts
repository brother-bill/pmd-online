// hub-world-player.ts

import { Scene } from 'phaser';
import {
    animationFrames,
    asyncScheduler,
    from,
    Observable,
    Subject,
    Subscription,
} from 'rxjs';
import { buffer, map, observeOn, takeUntil } from 'rxjs/operators';
import {
    InputManagerService,
    InputDevice,
} from '@core/services/input/input-manager/input-manager.service';
import { inject } from '@angular/core';

interface MovementInput {
    x: number;
    y: number;
}

export class HubWorldPlayer {
    public sprite!: Phaser.Physics.Arcade.Sprite;
    public shadow!: Phaser.GameObjects.Sprite;
    private readonly BASE_SPEED = 200; // pixels per second
    private readonly FAST_SPEED_MULTIPLIER = 1.5; // Speed multiplier when holding shift

    private currentDirection = 'down';
    private isAttacking = false;

    private debugText?: Phaser.GameObjects.Text;

    private inputManager: InputManagerService = inject(InputManagerService);
    private destroy$ = new Subject<void>();
    private subscriptions: Subscription[] = [];
    private animationData: Record<string, unknown> = {};

    constructor(
        private scene: Scene,
        startX: number,
        startY: number,
    ) {
        // this.inputManager = scene.registry.get(
        //     'inputManager',
        // ) as InputManagerService;
        this.setupSprites(startX, startY);
        this.setupAnimations();
        this.setupControls();
        this.setupDebug();
    }

    private setupSprites(startX: number, startY: number) {
        // Shadow setup remains the same
        this.shadow = this.scene.physics.add.sprite(
            startX,
            startY + 16,
            'Walk-Shadow',
        );
        this.shadow.setDepth(1);

        // Player sprite setup
        this.sprite = this.scene.physics.add.sprite(
            startX,
            startY,
            'Walk-Anim',
        );
        this.sprite.setDepth(2);
        this.sprite.setCollideWorldBounds(true);
        // this.sprite.setDrag(500);

        // Set 16x16 collision box centered on sprite
        this.sprite.body?.setSize(16, 16, true);
        // Optionally adjust offset if needed to center the collision box
        this.sprite.body?.setOffset(
            (this.sprite.width - 16) / 2,
            (this.sprite.height - 16) / 2,
        );

        this.sprite.on('animationcomplete', this.onAnimationComplete, this);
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
                // @ts-expect-error - data.durations is not typed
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
                            // @ts-expect-error - data.durations is not typed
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
                            // @ts-expect-error - data.durations is not typed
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

    private setupControls() {
        // Subscribe to movement inputs
        const movementSubscription = this.inputManager
            .getAnalogState()
            .pipe(takeUntil(this.destroy$))
            .subscribe(analogState => {
                const { leftStick } = analogState;
                const input: MovementInput = {
                    x: leftStick.x,
                    y: leftStick.y,
                };
                this.handleMovementInput(input);
            });

        // Subscribe to attack button events
        const attackSubscription = this.inputManager
            .getButtonEvents()
            .pipe(takeUntil(this.destroy$))
            .subscribe(event => {
                if (event.type === 'down' && event.action === 'attack') {
                    this.startAttack();
                }
            });

        this.subscriptions.push(movementSubscription, attackSubscription);
    }

    private handleMovementInput(input: MovementInput) {
        const speedMultiplier = this.isFastMovement()
            ? this.FAST_SPEED_MULTIPLIER
            : 1;
        const speed = this.BASE_SPEED * speedMultiplier;

        // Set velocity based on input
        this.sprite.setVelocity(input.x * speed, input.y * speed);

        // Update direction based on input
        this.updateDirection(input.x, input.y);

        // Play walking animation
        if (input.x !== 0 || input.y !== 0) {
            this.startWalkAnimation();
        } else {
            this.setIdleFrame();
            this.sprite.setVelocity(0, 0);
        }
    }

    private isFastMovement(): boolean {
        // Example: Check if shift key is held for faster movement
        // Adjust based on your InputManagerService's configuration
        // Here, assuming 'fastMove' is mapped to the shift key
        return false; // Implement logic based on your input mappings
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

    private startWalkAnimation() {
        const walkKey = `Walk-${this.currentDirection}`;
        this.sprite.play(walkKey, true);
        // Optionally, sync shadow animation if needed
    }

    private setIdleFrame() {
        this.sprite.stop();
        const idleFrame = `Walk-Anim_${this.directionToIndex(this.currentDirection)}_000.png`;
        this.sprite.setTexture('Walk-Anim', idleFrame);
        // Optionally, set idle frame for shadow
    }

    private directionToIndex(direction: string): string {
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
        const index = directions.indexOf(direction);
        return index !== -1 ? index.toString().padStart(3, '0') : '000';
    }

    private onAnimationComplete(animation: Phaser.Animations.Animation) {
        if (animation.key.startsWith('Walk-')) {
            this.setIdleFrame();
        } else if (animation.key.startsWith('Attack-')) {
            this.isAttacking = false;
            this.setIdleFrame();
        }
    }

    private startAttack() {
        if (this.isAttacking) return;

        this.isAttacking = true;
        const attackKey = `Attack-${this.currentDirection}`;
        this.sprite.play(attackKey, true);
        // Optionally, trigger attack logic here (e.g., dealing damage)
    }

    private setupDebug() {
        // Optional: Setup debug text to display player state
        this.debugText = this.scene.add.text(10, 10, '', {
            color: '#ffffff',
            backgroundColor: '#000000',
            padding: { x: 5, y: 5 },
            fontSize: '14px',
        });
        this.debugText.setScrollFactor(0);
        this.debugText.setDepth(1001);
        this.debugText.setVisible(false);

        // Toggle debug visibility with 'D' key
        this.scene.input.keyboard?.on('keydown-D', () => {
            if (this.debugText) {
                this.debugText.setVisible(!this.debugText.visible);
            }
        });

        // Update debug text every frame
        // this.scene.events.on('update', () => {
        //     if (this.debugText && this.debugText.visible) {
        //         this.debugText.setText(
        //             [
        //                 `Position: (${this.sprite.x.toFixed(1)}, ${this.sprite.y.toFixed(1)})`,
        //                 // `Velocity: (${this.sprite.body.velocity.x.toFixed(1)}, ${this.sprite.body.velocity.y.toFixed(1)})`,
        //                 `Direction: ${this.currentDirection}`,
        //                 `Attacking: ${this.isAttacking}`,
        //             ].join('\n'),
        //         );
        //     }
        // });

        const updates$ = new Observable<void>(subscriber => {
            const handler = () => subscriber.next();
            this.scene.events.on('update', handler);
            return () => this.scene.events.off('update', handler);
        });

        updates$
            .pipe(
                buffer(animationFrames()),
                map(() => ({
                    position: `(${this.sprite.x.toFixed(1)}, ${this.sprite.y.toFixed(1)})`,
                    direction: this.currentDirection,
                    attacking: this.isAttacking,
                })),
                observeOn(asyncScheduler),
            )
            .subscribe(state => {
                if (this.debugText?.visible) {
                    this.debugText.setText(
                        [
                            `Position: ${state.position}`,
                            `Direction: ${state.direction}`,
                            `Attacking: ${state.attacking}`,
                        ].join('\n'),
                    );
                }
            });
    }

    private setupAnimationsFromData() {
        // Optionally, parse animation data if not already done
        // This method can be implemented based on your animation setup
    }

    public destroy() {
        this.destroy$.next();
        this.destroy$.complete();
        this.subscriptions.forEach(sub => sub.unsubscribe());

        this.sprite.destroy();
        this.shadow.destroy();
        this.debugText?.destroy();
    }
}
