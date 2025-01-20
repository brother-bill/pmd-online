import { Tile } from '../dungeon-mystery';

export const DmaNeighbor = {
    SOUTH: 0x01,
    SOUTH_EAST: 0x02,
    EAST: 0x04,
    NORTH_EAST: 0x08,
    NORTH: 0x10,
    NORTH_WEST: 0x20,
    WEST: 0x40,
    SOUTH_WEST: 0x80,
};

export const DmaType = {
    WALL: 0,
    SECONDARY: 1,
    FLOOR: 2,
};

export class DungeonTileSelector {
    /**
     * The 47 base rules, exactly matching the original implementation
     * One null entry makes it 48 total positions in the tileset
     */
    // prettier-ignore
    private REMAP_RULES: (number | null)[] = [
        DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.WEST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.WEST | DmaNeighbor.EAST,
        DmaNeighbor.WEST | DmaNeighbor.SOUTH,

        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH | DmaNeighbor.SOUTH,
        0,
        DmaNeighbor.NORTH | DmaNeighbor.WEST,

        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.EAST,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST,
        DmaNeighbor.NORTH | DmaNeighbor.EAST,
        DmaNeighbor.SOUTH,
        null,

        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.EAST,
        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.WEST,

        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST,
        DmaNeighbor.NORTH | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH,
        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.SOUTH,

        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,

        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST,

        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
        DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH | DmaNeighbor.NORTH_EAST | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH_WEST | DmaNeighbor.SOUTH,
        DmaNeighbor.NORTH_WEST | DmaNeighbor.NORTH | DmaNeighbor.WEST | DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST,
    ];

    /**
     * The reduced rule variations, generated from the base rules (refer to getRuleVariations)
     */
    private ruleVariationsCache: Map<number, Set<number>> = new Map([
        [
            0,
            new Set([
                0, 2, 8, 10, 32, 34, 40, 42, 128, 130, 136, 138, 160, 162, 168,
                170,
            ]),
        ],
        [
            1,
            new Set([
                1, 3, 9, 11, 33, 35, 41, 43, 129, 131, 137, 139, 161, 163, 169,
                171,
            ]),
        ],
        [
            4,
            new Set([
                4, 6, 12, 14, 36, 38, 44, 46, 132, 134, 140, 142, 164, 166, 172,
                174,
            ]),
        ],
        [5, new Set([5, 13, 37, 45, 133, 141, 165, 173])],
        [7, new Set([7, 15, 39, 47, 135, 143, 167, 175])],
        [
            16,
            new Set([
                16, 18, 24, 26, 48, 50, 56, 58, 144, 146, 152, 154, 176, 178,
                184, 186,
            ]),
        ],
        [
            17,
            new Set([
                17, 19, 25, 27, 49, 51, 57, 59, 145, 147, 153, 155, 177, 179,
                185, 187,
            ]),
        ],
        [20, new Set([20, 22, 52, 54, 148, 150, 180, 182])],
        [21, new Set([21, 53, 149, 181])],
        [23, new Set([23, 55, 151, 183])],
        [28, new Set([28, 30, 60, 62, 156, 158, 188, 190])],
        [29, new Set([29, 61, 157, 189])],
        [31, new Set([31, 63, 159, 191])],
        [
            64,
            new Set([
                64, 66, 72, 74, 96, 98, 104, 106, 192, 194, 200, 202, 224, 226,
                232, 234,
            ]),
        ],
        [65, new Set([65, 67, 73, 75, 97, 99, 105, 107])],
        [
            68,
            new Set([
                68, 70, 76, 78, 100, 102, 108, 110, 196, 198, 204, 206, 228,
                230, 236, 238,
            ]),
        ],
        [69, new Set([69, 77, 101, 109])],
        [71, new Set([71, 79, 103, 111])],
        [80, new Set([80, 82, 88, 90, 208, 210, 216, 218])],
        [81, new Set([81, 83, 89, 91])],
        [84, new Set([84, 86, 212, 214])],
        [85, new Set([85])],
        [87, new Set([87])],
        [92, new Set([92, 94, 220, 222])],
        [93, new Set([93])],
        [95, new Set([95])],
        [112, new Set([112, 114, 120, 122, 240, 242, 248, 250])],
        [113, new Set([113, 115, 121, 123])],
        [116, new Set([116, 118, 244, 246])],
        [117, new Set([117])],
        [119, new Set([119])],
        [124, new Set([124, 126, 252, 254])],
        [125, new Set([125])],
        [127, new Set([127])],
        [193, new Set([193, 195, 201, 203, 225, 227, 233, 235])],
        [197, new Set([197, 205, 229, 237])],
        [199, new Set([199, 207, 231, 239])],
        [209, new Set([209, 211, 217, 219])],
        [213, new Set([213])],
        [215, new Set([215])],
        [221, new Set([221])],
        [223, new Set([223])],
        [241, new Set([241, 243, 249, 251])],
        [245, new Set([245])],
        [247, new Set([247])],
        [253, new Set([253])],
        [255, new Set([255])],
    ]);

    constructor() {}

    public getTileIndexFromNeighbors(
        x: number,
        y: number,
        tileMap: Tile[][],
    ): number {
        const neighborBits = this.getTileNeighborBits(x, y, tileMap);

        for (const [
            baseRule,
            derivedRules,
        ] of this.ruleVariationsCache.entries()) {
            if (derivedRules.has(neighborBits)) {
                return this.REMAP_RULES.indexOf(baseRule);
            }
        }
        return 0;
    }

    private isSameType(
        checkX: number,
        checkY: number,
        x: number,
        y: number,
        tileMap: Tile[][],
    ): boolean {
        if (
            checkX < 0 ||
            checkX >= tileMap.length ||
            checkY < 0 ||
            checkY >= tileMap[0].length
        ) {
            return false;
        }
        return (
            tileMap[checkX][checkY].terrain_flags.terrain_type ===
            tileMap[x][y].terrain_flags.terrain_type
        );
    }

    private getTileNeighborBits(
        x: number,
        y: number,
        tileMap: Tile[][],
    ): number {
        let neighborBits = 0;

        // Check all 8 neighbors
        if (this.isSameType(x - 1, y - 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.NORTH_WEST;
        if (this.isSameType(x, y - 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.NORTH;
        if (this.isSameType(x + 1, y - 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.NORTH_EAST;
        if (this.isSameType(x + 1, y, x, y, tileMap))
            neighborBits |= DmaNeighbor.EAST;
        if (this.isSameType(x + 1, y + 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.SOUTH_EAST;
        if (this.isSameType(x, y + 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.SOUTH;
        if (this.isSameType(x - 1, y + 1, x, y, tileMap))
            neighborBits |= DmaNeighbor.SOUTH_WEST;
        if (this.isSameType(x - 1, y, x, y, tileMap))
            neighborBits |= DmaNeighbor.WEST;

        return neighborBits;
    }

    /**
     * Responsible for generating the cached rule variations
     */
    // private getRuleVariations(): Map<number, Set<number>> {
    //     if (this.ruleVariationsCache) return this.ruleVariationsCache;
    //
    //     const rules = new Map<number, Set<number>>();
    //
    //     // Initialize with base rules
    //     this.REMAP_RULES.forEach(baseRule => {
    //         if (baseRule !== null) {
    //             rules.set(baseRule, new Set<number>());
    //         }
    //     });
    //
    //     // Generate all 256 possible combinations
    //     for (let rule = 0; rule < 256; rule++) {
    //         let simplifiedRule = rule;
    //
    //         // Match SkyTemple's diagonal neighbor logic
    //         if (simplifiedRule & DmaNeighbor.NORTH_WEST) {
    //             if (
    //                 !(simplifiedRule & DmaNeighbor.NORTH) ||
    //                 !(simplifiedRule & DmaNeighbor.WEST)
    //             ) {
    //                 simplifiedRule &= ~DmaNeighbor.NORTH_WEST;
    //             }
    //         }
    //         if (simplifiedRule & DmaNeighbor.NORTH_EAST) {
    //             if (
    //                 !(simplifiedRule & DmaNeighbor.NORTH) ||
    //                 !(simplifiedRule & DmaNeighbor.EAST)
    //             ) {
    //                 simplifiedRule &= ~DmaNeighbor.NORTH_EAST;
    //             }
    //         }
    //         if (simplifiedRule & DmaNeighbor.SOUTH_WEST) {
    //             if (
    //                 !(simplifiedRule & DmaNeighbor.SOUTH) ||
    //                 !(simplifiedRule & DmaNeighbor.WEST)
    //             ) {
    //                 simplifiedRule &= ~DmaNeighbor.SOUTH_WEST;
    //             }
    //         }
    //         if (simplifiedRule & DmaNeighbor.SOUTH_EAST) {
    //             if (
    //                 !(simplifiedRule & DmaNeighbor.SOUTH) ||
    //                 !(simplifiedRule & DmaNeighbor.EAST)
    //             ) {
    //                 simplifiedRule &= ~DmaNeighbor.SOUTH_EAST;
    //             }
    //         }
    //
    //         const baseRule = this.REMAP_RULES.find(r => r === simplifiedRule);
    //         if (baseRule !== undefined && baseRule !== null) {
    //             rules.get(baseRule)?.add(rule);
    //         }
    //     }
    //
    //     this.ruleVariationsCache = rules;
    //     console.log('Generated rule variations cache', rules);
    //
    //     // Serialize the Map into a plain object
    //     const serializedRules: any = {};
    //     rules.forEach((derivedRules, baseRule) => {
    //         serializedRules[baseRule] = Array.from(derivedRules);
    //     });
    //
    //     // Log the serialized object as a JSON-like string
    //     console.log(
    //         'Serialized Rule Variations:',
    //         JSON.stringify(serializedRules, null, 4),
    //     );
    //
    //     return rules;
    // }
}
