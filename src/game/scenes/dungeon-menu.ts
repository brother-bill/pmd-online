import { GameObjects, Scene } from 'phaser';
import { AppEvents, EventBus } from '../EventBus';
import {
    DungeonGenerationResult,
    DungeonGenerator,
} from '../dungeon/dungeon-generator';
import { UserService } from '../../app/core/services/user/user.service';
import { DungeonDebugger } from '../dungeon/dungeon-debugger';
import { DungeonConfig } from '../dungeon/dungeon.config';
import { DungeonPlayer, GameTick } from '../dungeon/dungeon-player';
import { SimpleDungeonRenderer } from '../dungeon/simple-dungeon-renderer';
import { Observable, Subject } from 'rxjs';
import { DungeonObjectManager } from '../dungeon/dungeon-object-manager';
import { DungeonItemManager } from '../dungeon/dungeon-item-manager';
import { DungeonStateManager } from '../dungeon/dungeon-state';
import createWasmModule from '../../../public/assets/damage-eos/libdamage.js';
import { PokemonManager } from '../dungeon/pokemon-manager';

// interface DungeonTilesetNames {
//     [key: string]: string[];
// }

export class DungeonMenu extends Scene {
    background!: GameObjects.Image;
    private tileSizeFactor = 1;
    private wallsLayer!: Phaser.Physics.Arcade.StaticGroup;
    private groundLayer!: Phaser.Tilemaps.TilemapLayer | null;
    private objectManager!: DungeonObjectManager;
    private itemManager!: DungeonItemManager;

    private dungeonDebugger!: DungeonDebugger;
    dungeonGenerationResult!: DungeonGenerationResult;
    private dungeonRenderer!: SimpleDungeonRenderer;
    private player!: DungeonPlayer;
    mapName = 'MagmaCavern2';
    private tilesetNames: any;
    private dungeonState!: DungeonStateManager;
    private pokemonManager!: PokemonManager;

    private gameLoop$!: Observable<GameTick>;
    private readonly destroy$ = new Subject<void>();
    private damageModule: any;

    constructor() {
        super('DungeonMenuUnleashed');
    }

    preload() {
        console.log('MainMenu preload');
        this.tilesetNames = this.cache.json.get('dungeon-tileset');

        // const mapIndex = 180;
        // this.mapName = Object.keys(this.tilesetNames)[mapIndex];
        // this.mapFileNames = this.tilesetNames[this.mapName];
        // Load all tileset images
        // this.mapFileNames.forEach(filename => {
        //     const key = this.mapName + '-' + filename;
        //     this.load.image(key, `assets/tilesets/${this.mapName}/${filename}`);
        // });

        // todo-bt hmm
        this.load.image(
            'tiles',
            `assets/tilesets/${this.mapName}/dungeon-atlas.png`,
        );

        // todo preload other managers
        this.itemManager = new DungeonItemManager(this);
        this.itemManager.preloadItemTextures();

        // todo test objects
        this.load.image(
            'Stairs_Down.None',
            'assets/objects/Stairs_Down.None.png',
        );
        this.load.spritesheet(
            'Portal_Small.None',
            'assets/objects/Portal_Small.None.png',
            {
                frameWidth: 64,
                frameHeight: 64,
            },
        );

        // todo optimize this
        this.load.atlas(
            `${this.mapName}-atlas`,
            `assets/tilesets/${this.mapName}/dungeon-atlas.png`,
            `assets/tilesets/${this.mapName}/dungeon-atlas.json`,
        );

        // player
        this.load.atlas(
            'Walk-Anim',
            'assets/sprites/0001/Walk-Anim.png',
            'assets/sprites/0001/Walk-Anim.json',
        );
        this.load.atlas(
            'Walk-Shadow',
            'assets/sprites/0001/Walk-Shadow.png',
            'assets/sprites/0001/Walk-Shadow.json',
        );
        this.load.atlas(
            'Attack-Anim',
            'assets/sprites/0001/Attack-Anim.png',
            'assets/sprites/0001/Attack-Anim.json',
        );
        this.load.atlas(
            'Attack-Shadow',
            'assets/sprites/0001/Attack-Shadow.png',
            'assets/sprites/0001/Attack-Shadow.json',
        );
        this.load.xml('animData_0001', 'assets/sprites/0001/AnimData.xml');
        this.load.json(
            'Walk-Offsets-Data',
            'assets/sprites/0001/Walk-Offsets-Data.json',
        );
        this.load.json(
            'Attack-Offsets-Data',
            'assets/sprites/0001/Attack-Offsets-Data.json',
        );
    }

    init() {
        console.log('MainMenu init');
    }

    testSpecies() {
        const newSpeciesList = new Set();
        const speciesList = this.damageModule.getSpecies();
        for (let species of speciesList) {
            if (species.includes('Unown')) {
                species = 'Unown';
            } else if (species.includes('Celebi')) {
                species = 'Celebi';
            } else if (species.includes('Castform')) {
                species = 'Castform';
            } else if (species.includes('Kecleon')) {
                species = 'Kecleon';
            } else if (species.includes('Deoxys')) {
                species = 'Deoxys';
            } else if (species.includes('Burmy')) {
                species = 'Burmy';
            } else if (species.includes('Wormadam')) {
                species = 'Wormadam';
            } else if (species.includes('Cherrim')) {
                species = 'Cherrim';
            } else if (species.includes('Shellos')) {
                species = 'Shellos';
            } else if (species.includes('Gastrodon')) {
                species = 'Gastrodon';
            } else if (species.includes('Dialga')) {
                species = 'Dialga';
            } else if (species.includes('Giratina')) {
                species = 'Giratina';
            } else if (species.includes('Shaymin')) {
                species = 'Shaymin';
            } else if (species.includes('Arceus')) {
                species = 'Arceus';
            }
            newSpeciesList.add(species);
        }
        console.log('Species List:', newSpeciesList);
        console.log(
            'test details',
            this.damageModule.getSpeciesDetails('Pikachu'),
        );
        console.log('test moves', this.damageModule.getMoves());
        console.log(
            'test projectile moves',
            this.damageModule.getProjectileMoves(),
        );
        console.log('test types', this.damageModule.getTypes());
        console.log('test abilities', this.damageModule.getAbilities());
        console.log('test held items', this.damageModule.getHeldItems());
        console.log('test weather types', this.damageModule.getWeatherTypes());
        console.log('test iq skills', this.damageModule.getIqSkills());
        console.log('test statuses', this.damageModule.getStatuses());
        console.log(
            'test exclusive item effects',
            this.damageModule.getExclusiveItemEffects(),
        );
        const timeDarkness = false;
        console.log(
            'test move details',
            this.damageModule.getMoveDetails('ember', timeDarkness),
        );
    }
    async test() {
        this.damageModule = await createWasmModule({
            locateFile: (file: string) => `assets/damage-eos/${file}`,
        });
        this.pokemonManager = new PokemonManager(this.damageModule);
        // Create a Pokemon
        const pikachu = this.pokemonManager.createPokemon(25, 'Pikachu', 5);
        await this.pokemonManager.initializePokemonStats(pikachu);

        // Add moves
        this.pokemonManager.addMove(pikachu, 'thundershock');
        this.pokemonManager.addMove(pikachu, 'tackle');

        // Calculate damage for moves
        const bulbasaur = this.pokemonManager.createPokemon(1, 'Pikachu', 5);
        const damageResult = this.pokemonManager.calculateDamage(
            pikachu,
            bulbasaur,
            'thundershock',
        );

        console.log('Damage Result:', damageResult);

        console.log('Damage WASM', Object.keys(this.damageModule));
        // The module exposes "calcDamage", not "calcDamageFromJson"
        // todo
        /**
         * level
         * species
         * move
         * belly
         */
        const sampleJson = {
            move: {
                id: 'ember',
                ginseng: 0,
                pp: 0,
                prior_successive_hits: 0,
                time_darkness: false,
            },
            attacker: {
                species: 'charmander',
                is_team_member: true,
                is_team_leader: true,
                level: 5,
                hp: 22,
                max_hp: 22,
                atk: 3,
                sp_atk: 4,
                def: 2,
                sp_def: 3,
                stat_modifiers: {
                    stages: {
                        atk: 10,
                        sp_atk: 10,
                        def: 10,
                        sp_def: 10,
                        accuracy: 10,
                        evasion: 10,
                        speed: 1,
                        stockpile: 0,
                    },
                    multipliers: {
                        atk: 1.0,
                        sp_atk: 1.0,
                        def: 1.0,
                        sp_def: 1.0,
                    },
                    flash_fire_boost: 0,
                },
                iq: 0,
                iq_skills: ['type-advantage master', 'aggressor'],
                belly: 100,
                hidden_power_type: 'normal',
                hidden_power_base_power: 0,
                held_item: {
                    id: 'nothing',
                    sticky: false,
                },
                exclusive_items: {
                    effects: ['exp. boost'],
                    stat_boosts: {
                        atk: 0,
                        sp_atk: 0,
                        def: 0,
                        sp_def: 0,
                    },
                },
                statuses: ['exposed'],
                me_first: false,
                practice_swinger: false,
                anger_point: false,
                n_moves_out_of_pp: 0,
            },
            defender: {
                species: 'bulbasaur (secondary)',
                is_team_member: false,
                is_team_leader: false,
                level: 5,
                hp: 22,
                max_hp: 22,
                atk: 3,
                sp_atk: 4,
                def: 2,
                sp_def: 3,
                stat_modifiers: {
                    stages: {
                        atk: 10,
                        sp_atk: 10,
                        def: 10,
                        sp_def: 10,
                        accuracy: 10,
                        evasion: 10,
                        speed: 1,
                        stockpile: 0,
                    },
                    multipliers: {
                        atk: 1.0,
                        sp_atk: 1.0,
                        def: 1.0,
                        sp_def: 1.0,
                    },
                    flash_fire_boost: 0,
                },
                iq: 0,
                iq_skills: ['course checker', 'status checker'],
                belly: 100,
                hidden_power_type: 'normal',
                hidden_power_base_power: 0,
                held_item: {
                    id: 'nothing',
                    sticky: false,
                },
                exclusive_items: {
                    effects: ['exp. from damage'],
                    stat_boosts: {
                        atk: 0,
                        sp_atk: 0,
                        def: 0,
                        sp_def: 0,
                    },
                },
                statuses: ['guts/marvel scale'],
                me_first: false,
                practice_swinger: false,
                anger_point: false,
                n_moves_out_of_pp: 0,
            },
            dungeon: {
                weather: 'clear',
                mud_sport: false,
                water_sport: false,
                gravity: false,
                plus: {
                    team: false,
                    enemy: false,
                },
                minus: {
                    team: false,
                    enemy: false,
                },
                iq_disabled: false,
                fixed_room_id: 0,
                other_monsters: {
                    iq: ['cheerleader'],
                    abilities: ['flower gift'],
                },
            },
            rng: {
                huge_pure_power: false,
                critical_hit: false,
            },
            misc: {
                version: 'NA',
            },
        };

        // 1) Convert your config to JSON
        const inputStr = JSON.stringify(sampleJson);

        // 2) Pass it into calcDamage (assuming it takes a string)
        const output = this.damageModule.calcDamage(inputStr);

        console.log('Damage Calc Output:', output);

        this.testSpecies();
        // const result = this.damageModule.calcDamage(JSON.stringify(config));
        //
        // // 1) Roll to see if you miss:
        // const didHit = Math.random() * 100 < result.hitChance;
        // if (!didHit) {
        //     console.log('Attack missed!');
        //     return;
        // }
        //
        // // 2) Roll to see if you crit:
        // const isCrit = Math.random() * 100 < result.critChance;
        //
        // // 3) Random damage between [minDamage … maxDamage]:
        // const randomDamage = Math.floor(
        //     result.minDamage +
        //         Math.random() * (result.maxDamage - result.minDamage + 1),
        // );
        //
        // // 4) If it’s a crit, maybe multiply by 1.5 (unless the library does that for you).
        // // Usually Explorers adds a 1.5× multiplier, so:
        // let finalDamage = randomDamage;
        // if (isCrit) {
        //     finalDamage = Math.floor(randomDamage * 1.5);
        // }
        //
        // // 5) Subtract finalDamage from defender’s HP...
    }

    async create() {
        console.log('MainMenu create');
        this.test();
        this.dungeonDebugger = new DungeonDebugger(this);
        this.objectManager = new DungeonObjectManager(this);
        this.dungeonState = new DungeonStateManager();

        // Generate dungeon first
        this.dungeonGenerationResult = DungeonGenerator.generateDungeonSync({
            storeAllSteps: false,
        });
        console.log('Dungeon Generation Result:', this.dungeonGenerationResult);

        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
        );

        const lastStep =
            this.dungeonGenerationResult.generationSteps[
                this.dungeonGenerationResult.generationSteps.length - 1
            ];

        this.dungeonRenderer.renderTiles(lastStep.dungeon_data.list_tiles);

        this.dungeonState.processGenerationResult(
            lastStep.dungeon_data.list_tiles,
        );
        // Render items
        this.itemManager.renderItems(this.dungeonState.getItemLocations());
        // Place stairs
        const stairLocations = this.dungeonState.getStairLocations();
        stairLocations.forEach(stair => {
            this.objectManager.placeStairs(stair.x, stair.y, stair.direction);
        });

        this.player = new DungeonPlayer(
            this,
            lastStep.dungeon_generation_info.player_spawn_x,
            lastStep.dungeon_generation_info.player_spawn_y,
            this.dungeonRenderer.getDataManager(),
        );

        // Camera setup
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1, 0, 0);
        this.cameras.main.setZoom(5);
        this.cameras.main.roundPixels = true;

        this.input.on(
            'wheel',
            (pointer: any, gameObjects: any, deltaX: any, deltaY: number) => {
                const camera = this.cameras.main;
                let newZoom = camera.zoom;

                if (deltaY < 0) {
                    // Zoom in
                    newZoom = Math.min(newZoom + 1, 10); // example max = 10
                } else if (deltaY > 0) {
                    // Zoom out
                    newZoom = Math.max(newZoom - 1, 1); // example min = 0.5
                }

                camera.setZoom(newZoom);
            },
        );

        this.setupEventHandlers();
        this.verifyViewportSetup();
    }

    private setupEventHandlers() {
        // ESC to open dungeon dialog
        this.input.keyboard?.on('keydown-ESC', () => {
            EventBus.emit(AppEvents.OPEN_DUNGEON_DIALOG, {
                dungeon: this.dungeonGenerationResult,
            });
        });

        // Handle new dungeon generation
        EventBus.on(AppEvents.DUNGEON_GENERATED, data => {
            this.dungeonGenerationResult = data.dungeon;
            this.dungeonRenderer?.renderTiles(
                data.dungeon.generationSteps[
                    data.dungeon.generationSteps.length - 1
                ].dungeon_data.list_tiles,
            );
        });

        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    private verifyViewportSetup() {
        const worldWidth =
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X *
            DungeonConfig.TILE.TILE_SIZE;
        const worldHeight =
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y *
            DungeonConfig.TILE.TILE_SIZE;

        console.log('Viewport Verification:', {
            camera: {
                main: this.cameras.main,
                bounds: this.cameras.main.getBounds(),
                worldView: {
                    x: this.cameras.main.worldView.x,
                    y: this.cameras.main.worldView.y,
                    width: this.cameras.main.worldView.width,
                    height: this.cameras.main.worldView.height,
                },
            },
            world: {
                width: worldWidth,
                height: worldHeight,
                config: {
                    maxX: DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
                    maxY: DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
                    tileSize: DungeonConfig.TILE.TILE_SIZE,
                },
            },
            game: {
                width: this.scale.width,
                height: this.scale.height,
                canvas: {
                    width: this.game.canvas.width,
                    height: this.game.canvas.height,
                },
            },
        });
    }

    destroy() {
        console.log('DungeonMenu Destroyed');
        this.destroy$.next();
        this.destroy$.complete();
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
    }

    changeScene() {
        this.scene.start('HubWorld');
    }
}
