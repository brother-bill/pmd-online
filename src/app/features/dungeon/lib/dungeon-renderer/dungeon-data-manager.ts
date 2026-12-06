// dungeon-data-manager.ts
import Phaser from 'phaser';

export interface DungeonTileData {
    type: number; // 0,1,2 for wall/secondary/floor
    variant: string;
    /** Room index from dungeon-mystery: 0xFF=hallway, other values=room id */
    roomIndex?: number;
    /**
     * Whether a wall here can be broken (`canBreakWall`, `lib/wall-break`):
     * false for every non-wall, for unbreakable and impassable walls and for
     * the map border. Filled by the renderer from the generator's tiles.
     */
    breakable: boolean;
    /**
     * Whether this is a protected wall nothing may enter (`isImpassableWall`,
     * `lib/wall-break`): an `f_impassable_wall` or the map border. A Ghost
     * does not phase into it (`canEnterTile`). False for every non-wall.
     */
    impassable: boolean;
    metadata?: {
        // items?: any[];
        // enemies?: any[];
        // exit?: boolean;
    };
}

export class DungeonDataManager {
    private tileData = new Map<string, DungeonTileData>();
    private readonly SECTIONS = ['wall', 'secondary', 'floor'] as const;

    constructor(private variantMap: Map<string, string[]>) {}

    clear() {
        this.tileData.clear();
    }

    getTileAt(x: number, y: number): DungeonTileData | undefined {
        return this.tileData.get(`${x},${y}`);
    }

    setTileAt(x: number, y: number, data: Partial<DungeonTileData>, tileIndex?: number) {
        const variant = this.selectVariant(x, y, data.type!, tileIndex);
        this.tileData.set(`${x},${y}`, {
            type: data.type!,
            variant,
            roomIndex: data.roomIndex,
            breakable: data.breakable ?? false,
            impassable: data.impassable ?? false,
            metadata: data.metadata,
        });
    }

    private selectVariant(x: number, y: number, type: number, tileIndex?: number): string {
        const section = this.SECTIONS[type] || 'wall';
        // Use provided tileIndex if available, otherwise use base index
        const key = `${section}_${tileIndex ?? type}`;

        const variants = this.variantMap.get(key) || ['0'];

        // Use deterministic random selection based on position
        const seed = x * 10000 + y;
        const rand = new Phaser.Math.RandomDataGenerator([String(seed)]);

        // Increased chance of variant selection and using full variant range
        if (variants.length > 1 && rand.frac() < 0.3) {
            return variants[Math.floor(rand.frac() * variants.length)];
        }
        return '0';
    }

    public destroy() {
        this.tileData.clear();
    }
}
