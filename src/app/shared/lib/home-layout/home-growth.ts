import { EXTERIOR_ID, exteriorSize, roomDoor, roomsForTier, yardDoorCell } from './placement';

/**
 * Forward-only upgrade of the existing free-form room records. No new save
 * fields: w/h are the upgrade marker. Missing rooms are created; existing
 * rooms, swatches, instance state and unknown fields survive.
 *
 * Interiors widen about the door and deepen toward the entrance. Keeping y
 * fixed leaves wall hangings on row zero, and the old door opens onto the
 * new floor. Yard coordinates move with its centre so props stay in the
 * same world position as the owned radius grows.
 */
export function growHomeRooms(
    tier: number,
    saved: readonly Record<string, unknown>[] = [],
): Record<string, unknown>[] {
    const shapes = roomsForTier(tier).map((size, index) => ({
        id: index === 0 ? 'main' : 'ext', ...size,
    }));
    if (shapes.length === 0) return [...saved];
    shapes.push({ id: EXTERIOR_ID, ...exteriorSize(tier) });
    const rooms = shapes.map(shape => {
        const raw = saved.find(room => room['id'] === shape.id);
        if (!raw) return { ...shape, placed: [] };
        const side = (value: unknown, fallback: number): number =>
            typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback;
        const before = { w: side(raw['w'], shape.w), h: side(raw['h'], shape.h) };
        // Never shrink a saved room, including a room from a later build.
        const after = { w: Math.max(before.w, shape.w), h: Math.max(before.h, shape.h) };
        const yard = shape.id === EXTERIOR_ID;
        const oldDoor = yard ? yardDoorCell(before) : roomDoor(before);
        const newDoor = yard ? yardDoorCell(after) : roomDoor(after);
        const dx = newDoor.x - oldDoor.x;
        const dy = yard ? newDoor.y - oldDoor.y : 0;
        const placed = Array.isArray(raw['placed']) ? raw['placed'] : [];
        return {
            ...raw, ...after,
            placed: dx || dy ? placed.map((item: Record<string, unknown>) => ({
                ...item,
                ...(typeof item['x'] === 'number' ? { x: item['x'] + dx } : {}),
                ...(typeof item['y'] === 'number' ? { y: item['y'] + dy } : {}),
            })) : placed,
        };
    });
    return [...rooms, ...saved.filter(room => !shapes.some(shape => shape.id === room['id']))];
}
