import { GameObjects, Scene } from 'phaser';

import { EventBus } from '../EventBus';

export class MainMenu extends Scene {
    background!: GameObjects.Image;
    logo!: GameObjects.Image;
    title!: GameObjects.Text;
    logoTween!: Phaser.Tweens.Tween | null;

    cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
    sprite?: Phaser.GameObjects.Sprite;
    shadow?: Phaser.GameObjects.Sprite;
    fKey?: Phaser.Input.Keyboard.Key;

    private tileSize = 1;
    private grid?: Phaser.GameObjects.Grid;

    private currentGridPosition = { x: 0, y: 0 };
    private targetGridPosition: { x: number; y: number } | null = null;
    private isMoving = false;

    animationData: Record<string, unknown> = {};
    spaceKey?: Phaser.Input.Keyboard.Key;
    isAttacking = false;
    currentDirection = 'down';
    private debugGraphics?: Phaser.GameObjects.Graphics;
    private offsetPointsGraphics?: Phaser.GameObjects.Graphics;
    private debugText?: Phaser.GameObjects.Text;
    showOffsetPoints = false;

    private lastFpsUpdateTime = 0;
    private fpsUpdateInterval = 500; // Update FPS every 500ms
    private currentFps = 0;

    private readonly TILE_SIZE = 24;
    private readonly GRID_WIDTH = 30;
    private readonly GRID_HEIGHT = 17;
    private readonly GRID_BUFFER = 0;
    private readonly TILESET_WIDTH = 432; // Width of your tileset image in pixels
    private readonly TILESET_HEIGHT = 192; // Height of your tileset image in pixels
    private readonly TILES_PER_ROW = 18; // Number of tiles horizontally in your tileset
    private map?: Phaser.Tilemaps.Tilemap;
    private tileset?: Phaser.Tilemaps.Tileset | null;
    private floorLayer?: Phaser.Tilemaps.TilemapLayer | null;
    private wallLayer?: Phaser.Tilemaps.TilemapLayer | null;
    private waterLayer?: Phaser.Tilemaps.TilemapLayer | null;

    private animatedTiles: {
        tile: Phaser.Tilemaps.Tile;
        animationData: any[];
        currentSet: number;
        currentFrame: number;
        elapsedTime: number;
    }[] = [];

    constructor() {
        super('MainMenu');
    }

    parseAnimData(xmlData: unknown) {
        console.log('xmlData', xmlData);
        const animData: Record<string, unknown> = {};
        // const targetAnims = ['Attack', 'Charge', 'Walk'];
        const targetAnims = ['Walk', 'Attack'];

        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error
        const anims = xmlData.querySelectorAll('Anim');
        anims.forEach((anim: Element) => {
            const name = anim.querySelector('Name')?.textContent;

            if (name && targetAnims.includes(name)) {
                const frameWidth = parseInt(anim.querySelector('FrameWidth')?.textContent || '0');
                const frameHeight = parseInt(anim.querySelector('FrameHeight')?.textContent || '0');
                const durations = Array.from(anim.querySelectorAll('Duration')).map(d => parseInt(d.textContent || '0'));

                animData[name] = {
                    frameWidth,
                    frameHeight,
                    durations,
                    rushFrame: parseInt(anim.querySelector('RushFrame')?.textContent || '0') || undefined,
                    hitFrame: parseInt(anim.querySelector('HitFrame')?.textContent || '0') || undefined,
                    returnFrame: parseInt(anim.querySelector('ReturnFrame')?.textContent || '0') || undefined,
                };
            }
        });

        return animData;
    }

    private startWalkAnimation() {
        if (!this.sprite || !this.shadow) return;

        const walkAnimation = `Walk-${this.currentDirection}`;
        const shadowAnimation = `Walk-shadow-${this.currentDirection}`;

        this.sprite.play(walkAnimation, true);
        this.shadow.play(shadowAnimation, true);
    }

    private updateAnimatedTiles(delta: number) {
        this.animatedTiles.forEach(animatedTile => {
            animatedTile.elapsedTime += delta;

            // @ts-ignore
            if (animatedTile.elapsedTime >= animatedTile.frameDuration) {
                // @ts-ignore
                animatedTile.elapsedTime -= animatedTile.frameDuration;
                animatedTile.currentFrame++;

                const currentSet = animatedTile.animationData[animatedTile.currentSet];
                if (animatedTile.currentFrame >= currentSet.length) {
                    animatedTile.currentFrame = 0;
                    animatedTile.currentSet = (animatedTile.currentSet + 1) % animatedTile.animationData.length;
                }

                const frame = animatedTile.animationData[animatedTile.currentSet][animatedTile.currentFrame];
                const texLoc = frame.Frames[0].TexLoc;
                const frameKey = `AmpPlains_frame${animatedTile.currentSet}_${animatedTile.currentFrame}`;

                // Update the tile's texture to the new frame
                // @ts-ignore
                animatedTile.tile.setTexture(frameKey);
                // @ts-ignore
                animatedTile.tile.tilePositionX = texLoc.X * this.TILE_SIZE;
                // @ts-ignore
                animatedTile.tile.tilePositionY = texLoc.Y * this.TILE_SIZE;
            }
        });
    }
    private updateMovement(delta: number) {
        if (!this.targetGridPosition || !this.sprite || !this.shadow) return;

        const speed = (this.tileSize + this.GRID_BUFFER) / 200; // Adjust speed for new grid size
        const targetWorldX = (this.targetGridPosition.x + 0.5) * (this.tileSize + this.GRID_BUFFER);
        const targetWorldY = (this.targetGridPosition.y + 0.5) * (this.tileSize + this.GRID_BUFFER);

        const dx = targetWorldX - this.sprite.x;
        const dy = targetWorldY - this.sprite.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance < 1) {
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY + 5);
            this.currentGridPosition = { ...this.targetGridPosition };
            this.targetGridPosition = null;
            this.isMoving = false;

            // Check if we should continue moving
            const nextMove = this.getNextMove();
            if (nextMove) {
                this.targetGridPosition = nextMove;
                this.isMoving = true;
                this.updateDirection(nextMove.x - this.currentGridPosition.x, nextMove.y - this.currentGridPosition.y);
                this.startWalkAnimation();
            } else {
                // If no next move, let the current animation cycle complete
                this.sprite.anims.setRepeat(0);
                this.shadow.anims.setRepeat(0);
            }
        } else {
            const moveX = (dx / distance) * speed * delta;
            const moveY = (dy / distance) * speed * delta;
            this.sprite.setPosition(this.sprite.x + moveX, this.sprite.y + moveY);
            this.shadow.setPosition(this.sprite.x, this.sprite.y + 5);
        }
    }

    private getNextMove(): { x: number; y: number } | null {
        if (!this.cursors) return null;

        let dx = 0;
        let dy = 0;

        if (this.cursors.left.isDown) dx = -1;
        if (this.cursors.right.isDown) dx = 1;
        if (this.cursors.up.isDown) dy = -1;
        if (this.cursors.down.isDown) dy = 1;

        if (dx !== 0 || dy !== 0) {
            const newX = Phaser.Math.Clamp(this.currentGridPosition.x + dx, 0, this.GRID_WIDTH - 1);
            const newY = Phaser.Math.Clamp(this.currentGridPosition.y + dy, 0, this.GRID_HEIGHT - 1);

            if (newX !== this.currentGridPosition.x || newY !== this.currentGridPosition.y) {
                return { x: newX, y: newY };
            }
        }

        return null;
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
    preload() {
        console.log('MainMenu preload');
        // this.load.image('earth', 'https://cdn.phaser.io/sandbox/square-earth.png');

        this.load.atlas('Walk-Anim', 'assets/sprites/0001/Walk-Anim.png', 'assets/sprites/0001/Walk-Anim.json');
        this.load.atlas('Walk-Shadow', 'assets/sprites/0001/Walk-Shadow.png', 'assets/sprites/0001/Walk-Shadow.json');
        this.load.atlas('Attack-Anim', 'assets/sprites/0001/Attack-Anim.png', 'assets/sprites/0001/Attack-Anim.json');
        this.load.atlas('Attack-Shadow', 'assets/sprites/0001/Attack-Shadow.png', 'assets/sprites/0001/Attack-Shadow.json');
        this.load.xml('animData_0001', 'assets/sprites/0001/AnimData.xml');
        this.load.json('Walk-Offsets-Data', 'assets/sprites/0001/Walk-Offsets-Data.json');
        this.load.json('Attack-Offsets-Data', 'assets/sprites/0001/Attack-Offsets-Data.json');

        // Load tileset images
        this.load.image('AmpPlains', 'assets/tilesets/AmpPlains/tileset_0.png');
        this.load.image('AmpPlains1', 'assets/tilesets/AmpPlains/tileset_1.png');
        this.load.image('AmpPlains2', 'assets/tilesets/AmpPlains/tileset_2.png');
        this.load.image('AmpPlainsMore', 'assets/tilesets/AmpPlains/tileset_more.png');

        // Load JSON files for layers
        this.load.json('AmpPlainsWall', 'assets/tilesets/AmpPlains/wall.json');
        this.load.json('AmpPlainsFloor', 'assets/tilesets/AmpPlains/floor.json');
        this.load.json('AmpPlainsSecondary', 'assets/tilesets/AmpPlains/secondary.json');

        // Load animation frames
        for (let i = 0; i <= 11; i++) {
            this.load.image(`AmpPlains_frame0_${i}`, `assets/tilesets/AmpPlains/tileset_0_frame0_${i}.18.png`);
            this.load.image(`AmpPlains_frame1_${i}`, `assets/tilesets/AmpPlains/tileset_0_frame1_${i}.6.png`);
        }
    }
    private setupTilemap() {
        // Create a tilemap
        this.map = this.make.tilemap({
            tileWidth: this.TILE_SIZE,
            tileHeight: this.TILE_SIZE,
            width: this.GRID_WIDTH,
            height: this.GRID_HEIGHT,
        });

        // Add tileset
        this.tileset = this.map.addTilesetImage('AmpPlains', 'AmpPlains', this.TILE_SIZE, this.TILE_SIZE, 0, 0, 0);

        if (this.tileset) {
            // Create layers
            this.floorLayer = this.map.createBlankLayer('Floor', this.tileset, 0, 0);
            this.waterLayer = this.map.createBlankLayer('Secondary', this.tileset, 0, 0);
            this.wallLayer = this.map.createBlankLayer('Wall', this.tileset, 0, 0);

            // Fill layers with data
            const wallData = this.cache.json.get('AmpPlainsWall');
            const floorData = this.cache.json.get('AmpPlainsFloor');
            const secondaryData = this.cache.json.get('AmpPlainsSecondary');

            // this.fillLayerFromData(this.wallLayer, wallData);
            // this.fillLayerFromData(this.floorLayer, floorData);
            this.fillLayerFromData(this.waterLayer, secondaryData);

            // Set layer depths
            // if (this.floorLayer) this.floorLayer.setDepth(0);
            if (this.waterLayer) this.waterLayer.setDepth(1);
            // if (this.wallLayer) this.wallLayer.setDepth(2);
        }
    }

    private fillLayerFromData(layer: Phaser.Tilemaps.TilemapLayer | null, data: any) {
        if (!layer || !data || !this.tileset) return;

        const tileData = data.Object.Tiles;
        Object.entries(tileData).forEach(([key, value]: [string, any]) => {
            const [, x, y] = /Tilex([0-9A-F])([0-9A-F])/.exec(key) || [];
            if (x !== undefined && y !== undefined) {
                const tileX = parseInt(x, 16);
                const tileY = parseInt(y, 16);

                const firstFrame = value[0][0].Frames[0];
                const tileIndex = this.getTileIndex(firstFrame.TexLoc);

                if (tileIndex !== -1) {
                    const tile = layer.putTileAt(tileIndex, tileX, tileY);

                    if (value.length > 1 || value[0].length > 1 || value[0][0].Frames.length > 1) {
                        this.animatedTiles.push({
                            tile,
                            animationData: value,
                            currentSet: 0,
                            currentFrame: 0,
                            elapsedTime: 0,
                            // frameDuration: value[0][0].FrameLength,
                        });
                    }
                }
            }
        });
    }

    private setupTileAnimation(tile: Phaser.Tilemaps.Tile, animationSets: any[]) {
        const frames: Phaser.Types.Animations.AnimationFrame[] = [];
        let totalDuration = 0;

        animationSets.forEach(set => {
            set.Frames.forEach((frame: any) => {
                const tileIndex = this.getTileIndex(frame.TexLoc);
                frames.push({
                    key: this.tileset!.name,
                    frame: tileIndex,
                    duration: set.FrameLength,
                });
                totalDuration += set.FrameLength;
            });
        });

        if (frames.length > 0) {
            const animKey = `tile_${tile.x}_${tile.y}`;
            this.anims.create({
                key: animKey,
                frames: frames,
                duration: totalDuration,
                repeat: -1,
            });

            // Store the animation key and initial frame on the tile's properties
            tile.properties.animationKey = animKey;
            tile.properties.currentFrame = 0;
        }
    }
    private getTileIndex(texLoc: { X: number; Y: number }): number {
        return texLoc.Y * this.TILES_PER_ROW + texLoc.X;
    }

    private drawOffsetPoints() {
        if (!this.showOffsetPoints || !this.sprite || !this.offsetPointsGraphics) return;

        let offsetData = this.cache.json.get('Walk-Offsets-Data');
        let frameIndex = 0;

        const currentAnim = this.sprite.anims.currentAnim;
        if (currentAnim) {
            // todo this always true cause cant check if anim currently playing
            if (currentAnim.key.startsWith('Attack-')) {
                offsetData = this.cache.json.get('Attack-Offsets-Data');
            }

            frameIndex = this.sprite.anims.currentFrame?.index ?? 0;
            frameIndex = frameIndex > 0 ? frameIndex - 1 : 0;
        } else {
            // If no animation is playing or it's stopped, we're in idle state
            offsetData = this.cache.json.get('Walk-Offsets-Data');
            frameIndex = 0; // Always use the first frame for idle
        }

        const directionIndex = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'].indexOf(
            this.currentDirection,
        );

        // console.log(`Drawing offsets: Direction=${this.currentDirection}, Index=${directionIndex}, New Frame=${frameIndex}`);

        const frameOffsets = offsetData[directionIndex].frames[frameIndex];

        this.offsetPointsGraphics.clear();

        const colors = {
            green: 0x00ff00,
            red: 0xff0000,
            blue: 0x0000ff,
            black: 0x000000,
        };

        if (!frameOffsets) {
            console.log('No frame offsets found');
            return;
        }

        // console.log('frameOffsets', frameOffsets);
        for (const [color, points] of Object.entries(frameOffsets)) {
            // @ts-ignore
            this.offsetPointsGraphics.fillStyle(colors[color]);
            // @ts-ignore
            for (const point of points) {
                const x = this.sprite.x + (point.x - this.sprite.width / 2) * this.sprite.scaleX;
                const y = this.sprite.y + (point.y - this.sprite.height / 2) * this.sprite.scaleY;
                this.offsetPointsGraphics.fillCircle(x, y, 5);
            }
        }
    }
    create() {
        console.log('MainMenu create');

        // Calculate tile size based on game dimensions
        const { width, height } = this.scale;
        this.tileSize = Math.floor(Math.min(width / this.GRID_WIDTH, height / this.GRID_HEIGHT));

        this.setupTilemap();

        this.debugGraphics = this.add.graphics();
        this.debugGraphics.setDepth(1000);

        this.offsetPointsGraphics = this.add.graphics();
        this.offsetPointsGraphics.setDepth(1001); // Even higher than debugGraphics

        this.input.keyboard?.addKey('O').on('down', () => {
            console.log('O key down');
            this.showOffsetPoints = !this.showOffsetPoints;
            if (!this.showOffsetPoints) {
                this.sprite?.setAlpha(1);
                this.shadow?.setAlpha(1);
                this.offsetPointsGraphics?.clear();
            } else {
                this.sprite?.setAlpha(0.3);
                this.shadow?.setAlpha(0.3);
            }
        });

        this.debugText = this.add.text(10, 10, '', {
            color: 'red',
            fontSize: '36px',
            stroke: '#000000',
            strokeThickness: 2,
        });
        this.debugText.setDepth(1001); // Ensure text is above the graphics
        const animData = this.parseAnimData(this.cache.xml.get('animData_0001'));
        const directions = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

        Object.entries(animData).forEach(([animName, data]) => {
            directions.forEach((direction, index) => {
                // @ts-expect-error
                const frameDurations = data.durations;
                // @ts-expect-error
                const totalDuration = frameDurations.reduce((sum, duration) => sum + duration, 0);

                const frames = this.anims.generateFrameNames(`${animName}-Anim`, {
                    prefix: `${animName}-Anim_${index.toString().padStart(3, '0')}_`,
                    start: 0,
                    // @ts-expect-error
                    end: data.durations.length - 1,
                    zeroPad: 3,
                    suffix: '.png',
                });

                this.anims.create({
                    key: `${animName}-${direction}`,
                    frames: frames.map((frame, i) => {
                        return {
                            key: frame.key,
                            frame: frame.frame,
                            duration: frameDurations[i] * (1000 / 60), // Convert frames to milliseconds
                        };
                    }),
                    frameRate: 60, // Set to 60 FPS
                    repeat: animName === 'Attack' ? 0 : -1,
                    // repeat: animName === 'Attack' ? 0 : 0,
                });

                // Create shadow animations
                const shadowFrames = this.anims.generateFrameNames(`${animName}-Shadow`, {
                    prefix: `${animName}-Shadow_${index.toString().padStart(3, '0')}_`,
                    start: 0,
                    // @ts-expect-error
                    end: data.durations.length - 1,
                    zeroPad: 3,
                    suffix: '.png',
                });

                this.anims.create({
                    key: `${animName}-shadow-${direction}`,
                    frames: shadowFrames.map((frame, i) => ({
                        key: frame.key,
                        frame: frame.frame,
                        duration: frameDurations[i] * (1000 / 60), // Convert frames to milliseconds
                    })),
                    frameRate: 60, // Set to 60 FPS
                    repeat: animName === 'Attack' ? 0 : -1,
                    // repeat: animName === 'Attack' ? 0 : 0,
                });
            });
        });

        // Create the sprite and its shadow
        this.shadow = this.add.sprite(0, 0, 'Walk-Shadow');
        this.sprite = this.add.sprite(0, 0, 'Walk-Anim');
        // Set the initial grid position
        this.currentGridPosition = {
            x: Math.floor(this.GRID_WIDTH / 2),
            y: Math.floor(this.GRID_HEIGHT / 2),
        };
        this.positionSpriteOnGrid(this.currentGridPosition.x, this.currentGridPosition.y);

        // Set initial idle frame
        this.setIdleFrame();

        this.sprite.setScale(3);
        this.shadow.setScale(3);

        this.cursors = this.input.keyboard?.createCursorKeys();
        this.spaceKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
        this.fKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.F);

        this.animationData = animData;
        // this.createGrid();

        this.sprite.on('animationcomplete', this.onAnimationComplete, this);

        EventBus.emit('current-scene-ready', this);
    }
    override update(time: number, delta: number) {
        if (!this.cursors || !this.sprite || !this.shadow) return;

        this.updateAnimatedTiles(delta);

        if (this.isAttacking) {
            this.updateAttackAnimation();
        } else if (this.isMoving) {
            this.updateMovement(delta);
        } else {
            const nextMove = this.getNextMove();
            if (nextMove) {
                this.targetGridPosition = nextMove;
                this.isMoving = true;
                this.updateDirection(nextMove.x - this.currentGridPosition.x, nextMove.y - this.currentGridPosition.y);
                this.startWalkAnimation();
            }
        }

        // Always draw offset points
        this.drawOffsetPoints();

        // @ts-ignore
        if (Phaser.Input.Keyboard.JustDown(this.spaceKey) && !this.isAttacking) {
            this.isAttacking = true;
            this.startAttackAnimation();
        }

        if (time > this.lastFpsUpdateTime + this.fpsUpdateInterval) {
            this.currentFps = Math.round(this.game.loop.actualFps);
            this.lastFpsUpdateTime = time;
        }
        this.updateDebugGraphics();
    }

    private updateDebugGraphics() {
        if (!this.debugGraphics || !this.sprite || !this.debugText) return;
        this.debugGraphics.clear();

        if (!this.showOffsetPoints) {
            return;
        }

        // Draw sprite center point
        this.debugGraphics.fillStyle(0xff0000);
        this.debugGraphics.fillCircle(this.sprite.x, this.sprite.y, 3);

        // Draw current grid cell
        const cellX = this.currentGridPosition.x * (this.tileSize + this.GRID_BUFFER);
        const cellY = this.currentGridPosition.y * (this.tileSize + this.GRID_BUFFER);
        this.debugGraphics.lineStyle(2, 0x00ff00);
        this.debugGraphics.strokeRect(cellX, cellY, this.tileSize + this.GRID_BUFFER, this.tileSize + this.GRID_BUFFER);

        // If moving, draw target grid cell
        if (this.targetGridPosition) {
            const targetX = this.targetGridPosition.x * (this.tileSize + this.GRID_BUFFER);
            const targetY = this.targetGridPosition.y * (this.tileSize + this.GRID_BUFFER);
            this.debugGraphics.lineStyle(2, 0x0000ff);
            this.debugGraphics.strokeRect(targetX, targetY, this.tileSize + this.GRID_BUFFER, this.tileSize + this.GRID_BUFFER);
        }

        // Get current animation key
        const currentAnim = this.sprite.anims.currentAnim;
        const animKey = currentAnim ? currentAnim.key : 'None';

        // Update debug text
        this.debugText.setText(
            [
                `FPS: ${this.currentFps}`,
                `Grid: (${this.currentGridPosition.x}, ${this.currentGridPosition.y})`,
                `Pixel: (${Math.round(this.sprite.x)}, ${Math.round(this.sprite.y)})`,
                `Anim: ${animKey}`,
                `Frame: ${this.sprite.anims.currentFrame ? this.sprite.anims.currentFrame.index : 'N/A'}`,
            ].join('\n'),
        );
    }
    private createGrid() {
        const graphics = this.add.graphics();
        graphics.lineStyle(3, 0x000000, 0.2);

        for (let x = 0; x <= this.GRID_WIDTH; x++) {
            graphics.moveTo(x * (this.tileSize + this.GRID_BUFFER), 0);
            graphics.lineTo(x * (this.tileSize + this.GRID_BUFFER), this.GRID_HEIGHT * (this.tileSize + this.GRID_BUFFER));
        }

        for (let y = 0; y <= this.GRID_HEIGHT; y++) {
            graphics.moveTo(0, y * (this.tileSize + this.GRID_BUFFER));
            graphics.lineTo(this.GRID_WIDTH * (this.tileSize + this.GRID_BUFFER), y * (this.tileSize + this.GRID_BUFFER));
        }

        graphics.strokePath();
    }
    private setIdleFrame() {
        if (this.sprite && this.shadow) {
            this.sprite.stop();
            this.shadow.stop();
            const directionIndex = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'].indexOf(
                this.currentDirection,
            );
            const paddedIndex = directionIndex.toString().padStart(3, '0');
            // todo removing this fixes draw pixel issue, but snaps sprite down
            this.sprite.setTexture('Walk-Anim', `Walk-Anim_${paddedIndex}_000.png`);
            this.shadow.setTexture('Walk-Shadow', `Walk-Shadow_${paddedIndex}_000.png`);

            // Explicitly set the frame index to 0
            this.sprite.setFrame(`Walk-Anim_${paddedIndex}_000.png`);
            this.shadow.setFrame(`Walk-Shadow_${paddedIndex}_000.png`);

            if (this.anims.get(`Walk-${this.currentDirection}`)) {
                // todo spooky setter - claude
                this.sprite.anims.currentAnim = this.anims.get(`Walk-${this.currentDirection}`);
                this.sprite.anims.setCurrentFrame(this.anims.get(`Walk-${this.currentDirection}`).frames[0]);
            }

            // Draw offset points for idle state
            this.drawOffsetPoints();
        }
    }
    private positionSpriteOnGrid(gridX: number, gridY: number) {
        if (!this.sprite) return;

        const worldX = (gridX + 0.5) * (this.tileSize + this.GRID_BUFFER);
        const worldY = (gridY + 0.5) * (this.tileSize + this.GRID_BUFFER);

        this.sprite.setPosition(worldX, worldY);
        if (this.shadow) {
            this.shadow.setPosition(worldX, worldY + 5);
        }
    }

    startAttackAnimation() {
        this.sprite?.play(`Attack-${this.currentDirection}`);
        this.shadow?.play(`Attack-shadow-${this.currentDirection}`);
    }

    updateAttackAnimation() {
        if (!this.sprite || !this.shadow) return;

        const currentAnim = this.sprite.anims.currentAnim;
        if (currentAnim && currentAnim.key.startsWith('Attack-')) {
            const frameIndex = this.sprite.anims.currentFrame?.index ?? 0;
            const animData = this.animationData['Attack'];

            if (animData) {
                // @ts-expect-error
                if (animData.rushFrame !== undefined && frameIndex === animData.rushFrame) {
                    console.log('Rush frame!');
                    this.sprite.setTint(0xff0000); // Red tint for rush frame
                    // @ts-expect-error
                } else if (animData.hitFrame !== undefined && frameIndex === animData.hitFrame) {
                    console.log('Hit frame!');
                    this.sprite.setTint(0x00ff00); // Green tint for hit frame
                    // @ts-expect-error
                } else if (animData.returnFrame !== undefined && frameIndex === animData.returnFrame) {
                    console.log('Return frame!');
                    this.sprite.setTint(0x0000ff); // Blue tint for return frame
                } else {
                    this.sprite.clearTint();
                }
            }
        }
    }
    onAnimationComplete(animation: Phaser.Animations.Animation) {
        if (animation.key.startsWith('Attack-')) {
            this.isAttacking = false;
            this.setIdleFrame();
        } else if (animation.key.startsWith('Walk-')) {
            if (!this.isMoving && !this.getNextMove()) {
                this.setIdleFrame();
            } else {
                this.startWalkAnimation();
            }
        }
        // Always draw offset points after animation completes
        this.drawOffsetPoints();
    }

    changeScene() {
        if (this.logoTween) {
            this.logoTween.stop();
            this.logoTween = null;
        }

        this.scene.start('Game');
    }

    moveLogo(vueCallback: ({ x, y }: { x: number; y: number }) => void) {
        if (this.logoTween) {
            if (this.logoTween.isPlaying()) {
                this.logoTween.pause();
            } else {
                this.logoTween.play();
            }
        } else {
            this.logoTween = this.tweens.add({
                targets: this.logo,
                x: { value: 750, duration: 3000, ease: 'Back.easeInOut' },
                y: { value: 80, duration: 1500, ease: 'Sine.easeOut' },
                yoyo: true, // Go back to the start
                repeat: -1,
                onUpdate: () => {
                    if (vueCallback) {
                        vueCallback({
                            x: Math.floor(this.logo.x),
                            y: Math.floor(this.logo.y),
                        });
                    }
                },
            });
        }
    }
}

// class Player extends Phaser.GameObjects.Sprite {
//     animData;
//     currentAnim;
//     direction;
//     constructor(scene: Scene, x: number, y: number, texture: string | Phaser.Textures.Texture, animData: never) {
//         super(scene, x, y, texture);
//         scene.add.existing(this);
//         this.animData = animData;
//         this.currentAnim = 'Idle';
//         this.direction = 0; // 0-7, corresponding to the 8 directions
//         this.createAnimations();
//     }
//
//     createAnimations() {
//     }
//
//     override update() {
//         // Implement movement and animation switching logic here
//     }
// }
