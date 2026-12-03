import type { StatusType } from '../../types/status';

/**
 * The pack key of a dungeon status's name (`dungeon.status.name.<type>`).
 * In shared/ so any feature can name a status in the player's language
 * without importing the dungeon feature (`pmd/feature-order`);
 * `features/dungeon/lib/status/status-name.ts` re-exports it beside the
 * family's list and its resolver.
 */
export function statusNameKey(type: StatusType): string {
    return `dungeon.status.name.${type}`;
}
