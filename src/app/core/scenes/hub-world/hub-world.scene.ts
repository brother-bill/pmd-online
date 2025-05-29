import { GameObjects } from 'phaser';
import { inject, isDevMode } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { Scenes } from '../../../shared/enums/scenes';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { DungeonScene } from '../index';
import { AssetService } from '../../services/asset.service';

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    private obstacles!: Phaser.Physics.Arcade.StaticGroup; // Class property for obstacles
    private player!: HubWorldPlayer; // Instance of HubWorldPlayer

    constructor() {
        super(Scenes.HubWorld);
    }

    override onPreload() {
        this.load.image(
            'tiles',
            this.assetService.getAssetUrl('feature/hub-world/5327.png'),
        );
        // this.load.image('tiles', 'assets/feature/hub-world/5327-2.png');
        this.load.tilemapTiledJSON(
            'map',
            this.assetService.getAssetUrl(
                'feature/hub-world/pokemon-square-final.json',
            ),
        );
        // Load player sprites
        this.load.xml(
            'animData_0001',
            this.assetService.getAssetUrl('sprites/0001/AnimData.xml'),
        );

        this.load.atlas(
            'Walk-Anim',
            this.assetService.getAssetUrl('sprites/0001/Walk-Anim.png'),
            this.assetService.getAssetUrl('sprites/0001/Walk-Anim.json'),
        );
        this.load.atlas(
            'Walk-Shadow',
            this.assetService.getAssetUrl('sprites/0001/Walk-Shadow.png'),
            this.assetService.getAssetUrl('sprites/0001/Walk-Shadow.json'),
        );
        this.load.atlas(
            'Attack-Anim',
            this.assetService.getAssetUrl('sprites/0001/Attack-Anim.png'),
            this.assetService.getAssetUrl('sprites/0001/Attack-Anim.json'),
        );
        this.load.atlas(
            'Attack-Shadow',
            this.assetService.getAssetUrl('sprites/0001/Attack-Shadow.png'),
            this.assetService.getAssetUrl('sprites/0001/Attack-Shadow.json'),
        );
        this.load.xml(
            'animData_0001',
            this.assetService.getAssetUrl('sprites/0001/AnimData.xml'),
        );
        this.load.json(
            'Walk-Offsets-Data',
            this.assetService.getAssetUrl(
                'sprites/0001/Walk-Offsets-Data.json',
            ),
        );
        this.load.json(
            'Attack-Offsets-Data',
            this.assetService.getAssetUrl(
                'sprites/0001/Attack-Offsets-Data.json',
            ),
        );
    }

    override onInit() {}

    // updateItemsTOIndividuals$ = updateItems$.pipe(
    //     concatMap(action =>
    //         from(action.items).pipe(
    //             map(item => ({ action: action.action, item: item })),
    //         ),
    //     ),
    // );
    // updateItemBatched$ = merge(updateItems$, updateItemsToIndividuals$).pipe(
    //     buffer(animationFrames()),
    //     concatMap(actions =>
    //         from(actions).pipe(
    //             bufferCount(20),
    //             concatMap(batchedActions =>
    //                 from(batchedActions).pipe(observeOn(asyncScheduler)),
    //             ),
    //         ),
    //     ),
    // );

    override onCreate() {
        // this.menuController.initialize(this, 3, 0.2);
        // this.menuController
        //     .getSelectionEvents()
        //     .pipe(takeUntil(this.shutdown$))
        //     .subscribe(() => this.changeScene());
        setTimeout(() => {
            console.log('change scene');
            this.changeScene();
        }, 15000);

        // Add background image
        this.background = this.add.image(0, 0, 'tiles');
        this.background.setOrigin(0, 0); // Top-left corner

        // Create tilemap
        const map = this.make.tilemap({ key: 'map' });
        const tileset = map.addTilesetImage('pokemon-square-base', 'tiles');
        if (!tileset) {
            console.error('Tileset not found');
            return;
        }

        // Create layers
        const belowLayer = map.createLayer('Below Player', tileset, 0, 0);
        const worldLayer = map.createLayer('World (Collide)', tileset, 0, 0);
        const aboveLayer = map.createLayer('Above Player', tileset, 0, 0);

        // Initialize player at spawn position
        const spawnX = 300; // Replace with desired spawn coordinates
        const spawnY = 300;

        this.player = this.injectableService.createInjectableClass(
            HubWorldPlayer,
            [this, spawnX, spawnY],
        );

        // Handle collisions
        this.createColliders(map);

        // Set up camera
        this.setupCamera();

        // Add camera follow
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
        this.cameras.main.setZoom(1.5);
        this.cameras.main.roundPixels = true;

        // Development mode controls
        if (isDevMode()) {
            this.setupDevControls();
        }
    }

    private createColliders(map: Phaser.Tilemaps.Tilemap) {
        const obstaclesLayer = map.getObjectLayer('obstacles'); // Ensure this matches your Tiled layer name

        if (obstaclesLayer && obstaclesLayer.objects) {
            // Assign the static group to the class property
            this.obstacles = this.physics.add.staticGroup();

            // Create a graphics object for debugging (optional)
            const debugGraphics = isDevMode()
                ? this.add.graphics().setAlpha(0.75)
                : null;

            obstaclesLayer.objects.forEach(
                (object: Phaser.Types.Tilemaps.TiledObject) => {
                    let collider:
                        | Phaser.GameObjects.Arc
                        | Phaser.GameObjects.Rectangle;

                    // Determine the shape type
                    if (object.ellipse) {
                        // Calculate radius (assuming ellipse is a circle)
                        const radius = object.width ? object.width / 2 : 32; // Default radius if width is undefined

                        // Create a circle collider
                        collider = this.add.circle(
                            object.x! + radius,
                            object.y! + radius,
                            radius,
                            0xff0000, // Color for debugging
                            isDevMode() ? 0 : 0, // Semi-transparent if in dev mode
                        );

                        // Add physics body
                        this.physics.add.existing(collider, true); // true for static

                        // Set the physics body as a circle
                        const body =
                            collider.body as Phaser.Physics.Arcade.StaticBody;
                        body.setCircle(radius);
                    } else {
                        // Default to rectangle collider
                        collider = this.add.rectangle(
                            object.x! + (object.width || 0) / 2,
                            object.y! + (object.height || 0) / 2,
                            object.width!,
                            object.height!,
                            0xff0000, // Color for debugging
                            isDevMode() ? 0 : 0, // Semi-transparent if in dev mode
                        );

                        // Add physics body
                        this.physics.add.existing(collider, true); // true for static
                    }

                    // Add collider to the static group
                    this.obstacles.add(collider);

                    // Optional: Draw debug outlines
                    if (debugGraphics) {
                        debugGraphics.lineStyle(2, 0x00ff00, 1); // Green outline
                        if (collider instanceof Phaser.GameObjects.Arc) {
                            const ellipse = new Phaser.Geom.Ellipse(
                                collider.x,
                                collider.y,
                                collider.radius * 2,
                                collider.radius * 2,
                            );
                            debugGraphics.strokeEllipseShape(ellipse);
                        } else if (
                            collider instanceof Phaser.GameObjects.Rectangle
                        ) {
                            const geomRect = new Phaser.Geom.Rectangle(
                                collider.x - collider.width / 2,
                                collider.y - collider.height / 2,
                                collider.width,
                                collider.height,
                            );
                            debugGraphics.strokeRectShape(geomRect);
                        }
                    }
                },
            );

            this.physics.add.collider(
                this.player.sprite,
                this.obstacles,
                () => {
                    console.log('Collision detected');
                },
            );
        } else {
            console.warn('No obstacles layer found or it contains no objects.');
        }
    }

    private setupCamera() {
        this.camera = this.cameras.main;
        this.camera.setBounds(
            0,
            0,
            this.background.width,
            this.background.height,
        );
        this.camera.startFollow(this.player.sprite, true, 0.1, 0.1); // Slight lag for smoother follow
        this.camera.setZoom(1.5);
        this.camera.roundPixels = true;
    }

    private setupDevControls() {
        const cursors = this.input.keyboard?.createCursorKeys();
        const zoomInKey = this.input.keyboard?.addKey('Q');
        const zoomOutKey = this.input.keyboard?.addKey('E');

        this.events.on('update', () => {
            const speed = 8;
            if (cursors?.left.isDown) {
                this.camera.scrollX -= speed;
            }
            if (cursors?.right.isDown) {
                this.camera.scrollX += speed;
            }
            if (cursors?.up.isDown) {
                this.camera.scrollY -= speed;
            }
            if (cursors?.down.isDown) {
                this.camera.scrollY += speed;
            }

            // Zoom controls
            if (zoomInKey && Phaser.Input.Keyboard.JustDown(zoomInKey)) {
                this.camera.zoom = Phaser.Math.Clamp(
                    this.camera.zoom + 0.1,
                    0.5,
                    5,
                );
            }
            if (zoomOutKey && Phaser.Input.Keyboard.JustDown(zoomOutKey)) {
                this.camera.zoom = Phaser.Math.Clamp(
                    this.camera.zoom - 0.1,
                    0.5,
                    5,
                );
            }
        });
    }

    protected override onShutdown(): void {
        this.player.destroy();
        this.obstacles.destroy(true, true);
    }

    async changeScene() {
        const nextSceneKey = await this.addInjectableSceneIfNotExists(
            Scenes.Dungeon,
            DungeonScene,
        );
        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
