/**
 * Every tile of a floor, walls included, for a reveal of the whole map (Map
 * Surveyor on entry, the Luminous Orb).
 *
 * `terrainData` is COLUMN-major, `terrain[x][y]` (the scene builds it that
 * way and the minimap reads it that way). Map Surveyor's reveal used to walk
 * it as `terrain[y][x]`: on a floor wider than it is tall that reveals the
 * first `height` columns, the left half of a 56x32 floor, and nothing of the
 * rest (Discord #bugs, 2026-12-10). Both reveals read it here now.
 *
 * Walls are included because the minimap is a glass overlay that draws
 * explored walls and nothing else: a reveal of the open tiles alone draws
 * none of the floor.
 */
export function wholeFloorTiles(terrain: readonly (readonly number[])[]): { x: number; y: number }[] {
    const tiles: { x: number; y: number }[] = [];
    for (let x = 0; x < terrain.length; x++) {
        const column = terrain[x];
        for (let y = 0; y < column.length; y++) tiles.push({ x, y });
    }
    return tiles;
}
