import type { GameObjects } from 'phaser';
import { inject, isDevMode } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { Scenes } from '../../../shared/enums/scenes';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { DungeonScene } from '../index';
import { AssetService } from '../../services/asset.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { ProgressService } from '../../services/progress/progress.service';
import { DungeonSelectDialogComponent } from '../../../shared/components/dialog/dungeon-select-dialog/dungeon-select-dialog.component';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    private obstacles!: Phaser.Physics.Arcade.StaticGroup;
    private player!: HubWorldPlayer;

    constructor() {
        super(Scenes.HubWorld);
    }

    override onPreload() {
        this.load.image('tiles', this.assetService.getAssetUrl('feature/hub-world/5327.png'));
        // this.load.image('tiles', 'assets/feature/hub-world/5327-2.png');
        this.load.tilemapTiledJSON(
            'map',
            this.assetService.getAssetUrl('feature/hub-world/pokemon-square-final.json'),
        );

        // Preload the default Pokemon sprite data
        const defaultPokemonId = '0000';
        const pokemonIdPadded = defaultPokemonId.padStart(4, '0');

        // Preload manifest for default Pokemon
        this.load.json(
            `pokemon_${pokemonIdPadded}_manifest`,
            this.assetService.getAssetUrl(`sprites/${pokemonIdPadded}/manifest.json`),
        );
    }

    override onInit() {}

    override async onCreate() {
        // Dungeon gate: pick from the unlocked chain (doc 02); Enter reopens it
        void this.openDungeonSelect();
        this.input.keyboard?.on('keydown-ENTER', () => void this.openDungeonSelect());

        // Add background image
        this.background = this.add.image(0, 0, 'tiles');
        this.background.setOrigin(0, 0);

        // Create tilemap
        const map = this.make.tilemap({ key: 'map' });
        const tileset = map.addTilesetImage('pokemon-square-base', 'tiles');
        if (!tileset) {
            console.error('Tileset not found');
            return;
        }

        // Create layers
        const _belowLayer = map.createLayer('Below Player', tileset, 0, 0);
        const _worldLayer = map.createLayer('World (Collide)', tileset, 0, 0);
        const _aboveLayer = map.createLayer('Above Player', tileset, 0, 0);

        // Initialize player at spawn position
        const spawnX = 300;
        const spawnY = 300;

        // Create player and wait for initialization
        this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            spawnX,
            spawnY,
        ]);

        // Wait for player to be fully initialized
        await this.waitForPlayerInitialization();

        // Handle collisions (needs player.sprite to exist)
        this.createColliders(map);

        // Set up camera (needs player.sprite to exist)
        this.setupCamera();

        // Development mode controls
        if (isDevMode()) {
            this.setupDevControls();
        }
    }

    private async waitForPlayerInitialization(): Promise<void> {
        // Poll until sprite is ready (max 5 seconds)
        const maxWait = 5000;
        const pollInterval = 50;
        let waited = 0;

        while (!this.player?.sprite && waited < maxWait) {
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            waited += pollInterval;
        }

        if (!this.player?.sprite) {
            throw new Error('Player sprite failed to initialize');
        }
    }

    private createColliders(map: Phaser.Tilemaps.Tilemap) {
        const obstaclesLayer = map.getObjectLayer('obstacles');

        if (obstaclesLayer && obstaclesLayer.objects) {
            this.obstacles = this.physics.add.staticGroup();

            const debugGraphics = isDevMode() ? this.add.graphics().setAlpha(0.75) : null;

            obstaclesLayer.objects.forEach((object: Phaser.Types.Tilemaps.TiledObject) => {
                let collider: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle;

                if (object.ellipse) {
                    const radius = object.width ? object.width / 2 : 32;

                    collider = this.add.circle(
                        object.x! + radius,
                        object.y! + radius,
                        radius,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);

                    const body = collider.body as Phaser.Physics.Arcade.StaticBody;
                    body.setCircle(radius);
                } else {
                    collider = this.add.rectangle(
                        object.x! + (object.width ?? 0) / 2,
                        object.y! + (object.height ?? 0) / 2,
                        object.width!,
                        object.height!,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);
                }

                this.obstacles.add(collider);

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
                    } else if (collider instanceof Phaser.GameObjects.Rectangle) {
                        const geomRect = new Phaser.Geom.Rectangle(
                            collider.x - collider.width / 2,
                            collider.y - collider.height / 2,
                            collider.width,
                            collider.height,
                        );
                        debugGraphics.strokeRectShape(geomRect);
                    }
                }
            });

            // Add collision between player and obstacles
            if (this.player?.sprite) {
                this.physics.add.collider(this.player.sprite, this.obstacles, () => {
                    console.info('Collision detected');
                });
            }
        } else {
            console.warn('No obstacles layer found or it contains no objects.');
        }
    }

    private setupCamera() {
        this.camera = this.cameras.main;
        this.camera.setBounds(0, 0, this.background.width, this.background.height);

        if (this.player?.sprite) {
            this.camera.startFollow(this.player.sprite, true, 0.1, 0.1);
            this.camera.setZoom(1.5);
            this.camera.roundPixels = true;
        }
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

            if (zoomInKey && Phaser.Input.Keyboard.JustDown(zoomInKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom + 0.1, 0.5, 5);
            }
            if (zoomOutKey && Phaser.Input.Keyboard.JustDown(zoomOutKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom - 0.1, 0.5, 5);
            }
        });
    }

    protected override onShutdown(): void {
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
    }

    private selectOpen = false;

    private async openDungeonSelect(): Promise<void> {
        if (this.selectOpen) return;
        this.selectOpen = true;
        await this.progress.whenLoaded();
        const ref = this.dialogService.open<DungeonSelectDialogComponent>(
            DungeonSelectDialogComponent,
        );
        ref.closed.subscribe(result => {
            this.selectOpen = false;
            const def = result as DungeonDef | undefined;
            if (def) {
                this.run.startRun(def);
                void this.changeScene();
            }
        });
    }

    async changeScene() {
        const nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.Dungeon, DungeonScene);
        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
