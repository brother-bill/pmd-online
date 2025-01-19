import {
    ChangeDetectionStrategy,
    Component,
    Inject,
    OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    DungeonGenerationResult,
    DungeonGenerator,
} from '../../../core/components/phaser-game/scenes/dungeon/dungeon-generator/dungeon-generator';
import {
    GenerationStepLevel,
    MajorGenerationType,
    MinorGenerationType,
    TerrainType,
} from '../../../core/components/phaser-game/scenes/dungeon/dungeon-mystery';
import { GenerationStep } from '../../../core/components/phaser-game/scenes/dungeon/dungeon-generator/dungeon-generator';
import { AppEvents, EventBus } from '../../../core/services/event-bus/EventBus';
import { BehaviorSubject } from 'rxjs';

interface Theme {
    background: string;
    dungeon: {
        wall: string;
        grid_cell_border: string;
        room: string;
        normal: string;
        secondary_terrain: string;
        player: string;
        item: string;
        enemy: string;
        trap: string;
        stairs: string;
        hidden_stairs: string;
        kecleon_shop: string;
        monster_house: string;
        unknown: string;
    };
}

interface LegendItem {
    color: string;
    label: string;
    hasEntity?: boolean;
    entityColor?: string;
}

interface TileDisplayData {
    tileColor: string;
    isCellBoundary: boolean;
    hasEntity: boolean;
    entityColor: string;
}

export interface DialogDungeonGeneratorData {
    dungeon: DungeonGenerationResult;
}

@Component({
    selector: 'app-dialog-dungeon-generator',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [CommonModule, FormsModule],
    templateUrl: './dialog-dungeon-generator.component.html',
    styleUrls: ['./dialog-dungeon-generator.component.scss'],
})
export class DialogDungeonGeneratorComponent implements OnInit {
    showCellBoundary = true;
    showEntities = true;
    cellSize = 1.75;
    currentMapIndex = 0;
    displayData: TileDisplayData[][] = [];
    dungeonResult!: DungeonGenerationResult;

    theme: Theme = {
        background: '#291d30',
        dungeon: {
            wall: '#3f3740',
            grid_cell_border: '#5f5361',
            room: '#b8b21c',
            normal: '#855225',
            secondary_terrain: '#1e518f',
            player: '#eb3480',
            item: '#18dfed',
            enemy: '#eb0e0e',
            trap: '#eb710e',
            stairs: '#880eeb',
            hidden_stairs: '#4808d4',
            kecleon_shop: '#4ee014',
            monster_house: '#690a1a',
            unknown: '#ff0000',
        },
    };

    get legendItems(): LegendItem[] {
        return [
            { color: this.theme.dungeon.wall, label: 'Wall Tile' },
            {
                color: this.theme.dungeon.grid_cell_border,
                label: 'Grid Cell Border',
            },
            { color: this.theme.dungeon.room, label: 'Room Tile' },
            { color: this.theme.dungeon.normal, label: 'Hallway Tile' },
            {
                color: this.theme.dungeon.secondary_terrain,
                label: 'Secondary Terrain',
            },
            { color: this.theme.dungeon.player, label: 'Player Spawn' },
            { color: this.theme.dungeon.stairs, label: 'Stairs' },
            { color: this.theme.dungeon.hidden_stairs, label: 'Hidden Stairs' },
            { color: this.theme.dungeon.trap, label: 'Trap' },
            { color: this.theme.dungeon.kecleon_shop, label: 'Kecleon Shop' },
            { color: this.theme.dungeon.monster_house, label: 'Monster House' },
            {
                color: this.theme.background,
                hasEntity: true,
                entityColor: this.theme.dungeon.item,
                label: 'Item',
            },
            {
                color: this.theme.background,
                hasEntity: true,
                entityColor: this.theme.dungeon.enemy,
                label: 'Enemy',
            },
        ];
    }
    loading$ = new BehaviorSubject(true);

    constructor(
        private dialogRef: DialogRef,
        @Inject(DIALOG_DATA) public data: DialogDungeonGeneratorData,
    ) {
        // todo-bt
    }

    ngOnInit() {
        // Don't delay the dialog from opening when running long synchronous tasks
        setTimeout(() => {
            // todo-bt explore other option than structuredClone
            this.dungeonResult = structuredClone(this.data.dungeon);
            this.currentMapIndex =
                this.dungeonResult.generationSteps.length - 1;
            this.updateDisplay();
            this.loading$.next(false);
        });
    }

    getEventText(event: GenerationStep): string {
        if (
            event.generation_step_level === GenerationStepLevel.GEN_STEP_MINOR
        ) {
            switch (event.generation_type) {
                case MinorGenerationType.GEN_TYPE_CREATE_ROOM:
                    return 'Create Room';
                case MinorGenerationType.GEN_TYPE_CREATE_ANCHOR:
                    return 'Create Hallway Anchor';
                case MinorGenerationType.GEN_TYPE_CREATE_HALLWAY:
                    return 'Create Hallway';
                default:
                    return 'Minor Generation Step';
            }
        } else {
            switch (event.generation_type) {
                case MajorGenerationType.GEN_TYPE_RESET_FLOOR:
                    return 'Reset Floor';
                case MajorGenerationType.GEN_TYPE_INIT_DUNGEON_GRID:
                    return 'Initialize Dungeon Grid';
                default:
                    return 'Major Generation Step';
            }
        }
    }

    async generateNewDungeon() {
        this.dungeonResult = DungeonGenerator.generateDungeonSync({
            storeAllSteps: false,
        });
        this.currentMapIndex = this.dungeonResult.generationSteps.length - 1;
        this.updateDisplay();
        EventBus.emit(AppEvents.DUNGEON_GENERATED, {
            dungeon: this.dungeonResult,
        });
    }

    setCurrentMapIndex(index: number) {
        if (index < 0) index = 0;
        if (index >= this.dungeonResult.generationSteps.length) {
            index = this.dungeonResult.generationSteps.length - 1;
        }
        this.currentMapIndex = index;
        this.updateDisplay();
    }

    updateDisplay() {
        if (this.dungeonResult.generationSteps[this.currentMapIndex]) {
            this.displayData = this.toTileDisplayData(
                this.dungeonResult.generationSteps[this.currentMapIndex],
            );
        }
    }

    zoomIn() {
        if (this.cellSize < 3) {
            this.cellSize += 0.25;
        }
    }

    zoomOut() {
        if (this.cellSize > 0.5) {
            this.cellSize -= 0.25;
        }
    }

    trackByColumn(index: number): number {
        return index;
    }

    trackByCell(index: number): number {
        return index;
    }

    private toTileDisplayData(step: GenerationStep): TileDisplayData[][] {
        const gridWidth = step.dungeon_data.list_tiles.length;
        // assuming all rows are the same length
        const gridHeight = step.dungeon_data.list_tiles[0].length;

        const new_dungeon_map: TileDisplayData[][] = Array(gridWidth);

        let x_idx = 0,
            y_idx = 0,
            on_x_border = false,
            on_y_border = false;

        for (let x = 0; x < gridWidth; x++) {
            new_dungeon_map[x] = new Array(gridHeight);

            if (
                step.grid_cell_start_x &&
                x_idx < step.grid_cell_start_x.length &&
                x >= step.grid_cell_start_x[x_idx] - 1
            ) {
                if (x >= step.grid_cell_start_x[x_idx]) {
                    x_idx++;
                }
                on_x_border = true;
            } else {
                on_x_border = false;
            }

            y_idx = 0;

            for (let y = 0; y < gridHeight; y++) {
                if (
                    step.grid_cell_start_y &&
                    y_idx < step.grid_cell_start_y.length &&
                    y >= step.grid_cell_start_y[y_idx] - 1
                ) {
                    if (y >= step.grid_cell_start_y[y_idx]) {
                        y_idx++;
                    }
                    on_y_border = true;
                } else {
                    on_y_border = false;
                }

                const tile = step.dungeon_data.list_tiles[x][y];
                let tileColor = this.theme.dungeon.unknown,
                    entityColor = this.theme.dungeon.unknown,
                    hasEntity = false,
                    isCellBoundary = false;

                // Determine tile color based on terrain type
                switch (tile.terrain_flags.terrain_type) {
                    case TerrainType.TERRAIN_NORMAL:
                        tileColor =
                            tile.room_index != 0xff
                                ? this.theme.dungeon.room
                                : this.theme.dungeon.normal;
                        break;
                    case TerrainType.TERRAIN_SECONDARY:
                        tileColor = this.theme.dungeon.secondary_terrain;
                        break;
                    case TerrainType.TERRAIN_WALL:
                        if (on_x_border || on_y_border) {
                            isCellBoundary = true;
                        }
                        tileColor = this.theme.dungeon.wall;
                        break;
                }

                // Special tile types
                if (tile.terrain_flags.f_in_kecleon_shop) {
                    tileColor = this.theme.dungeon.kecleon_shop;
                }
                if (tile.terrain_flags.f_in_monster_house) {
                    tileColor = this.theme.dungeon.monster_house;
                }
                if (tile.spawn_or_visibility_flags.f_trap) {
                    tileColor = this.theme.dungeon.trap;
                }
                if (tile.spawn_or_visibility_flags.f_stairs) {
                    tileColor =
                        x ==
                            step.dungeon_generation_info
                                .hidden_stairs_spawn_x &&
                        y == step.dungeon_generation_info.hidden_stairs_spawn_y
                            ? this.theme.dungeon.hidden_stairs
                            : this.theme.dungeon.stairs;
                }
                if (
                    x == step.dungeon_generation_info.player_spawn_x &&
                    y == step.dungeon_generation_info.player_spawn_y
                ) {
                    tileColor = this.theme.dungeon.player;
                }

                // Entities
                if (tile.spawn_or_visibility_flags.f_item) {
                    entityColor = this.theme.dungeon.item;
                    hasEntity = true;
                }
                if (tile.spawn_or_visibility_flags.f_monster) {
                    entityColor = this.theme.dungeon.enemy;
                    hasEntity = true;
                }

                new_dungeon_map[x][y] = {
                    tileColor,
                    isCellBoundary,
                    hasEntity,
                    entityColor,
                };
            }
        }
        return new_dungeon_map;
    }
}
