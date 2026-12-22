/**
 * The bag items that keep a thrown item off their holder (doc 88 §8 EX-6c):
 * `thrownGuard` makes every throw miss it, `thrownBounce` sends it back the
 * way it came. Read by both halves of a throw, the thrower's own
 * (`ItemUseHandler.throwItem`) and the floor host's (`resolveHostThrow`), so
 * the two agree on whom it reached.
 *
 * Explorers of Sky asks the holder alone, never what was thrown or by whom
 * (pret/pmd-sky at 0952645: `DoesProjectileHitTarget` for the guard, the
 * flight loop of `asm/overlay_29_02346834.s` and
 * `src/dungeon_projectile_throw.c` for the bounce), so a friend's Oran Berry
 * is turned away as a rock is. Nothing here is a chance: no draw.
 *
 * A teammate CATCHING an item (`throwCatcher`) is this game's own rule and no
 * hit, so the caller asks it first.
 */
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonEntity } from '../turn-system/entity-types';
import { exclusiveItemOfKind } from './exclusive-mechanics';

/** A holder a throw did not touch, the item that saw to it, and how. */
export interface TurnedThrow {
    readonly holder: DungeonEntity;
    readonly item: string;
    readonly bounced: boolean;
}

/** Whom a throw reaches once the bag's guards have had their say. */
export interface ThrowReach {
    /** The bodies it hits, in flight order. */
    readonly reached: DungeonEntity[];
    /** The holders it did not. A bounce is always the last: the flight ends there. */
    readonly turned: TurnedThrow[];
}

/** Split the bodies on a throw's line (`itemThrowPath`'s targets) by whether it hits them. */
export function throwReach(onLine: readonly DungeonEntity[]): ThrowReach {
    const reached: DungeonEntity[] = [];
    const turned: TurnedThrow[] = [];
    for (const body of onLine) {
        const bounce = exclusiveItemOfKind(body.stats, 'thrownBounce');
        if (bounce) {
            turned.push({ holder: body, item: bounce, bounced: true });
            break;
        }
        const guard = exclusiveItemOfKind(body.stats, 'thrownGuard');
        if (guard) turned.push({ holder: body, item: guard, bounced: false });
        else reached.push(body);
    }
    return { reached, turned };
}

/**
 * The tiles a throw that hit nobody may come to rest on, nearest its end
 * last (`thrownItemRest` reads it backwards). A bounced one flies back
 * towards its thrower with the range it has left, as in EoS, and at most to
 * the thrower's own feet; a lobbed one drops where the holder stands.
 */
export function turnedThrowPath(
    path: readonly GridPosition[],
    { turned }: ThrowReach,
    flight: { readonly arc: boolean; readonly range: number },
): readonly GridPosition[] {
    const last = turned[turned.length - 1];
    if (!last?.bounced) return path;
    const { x, y } = last.holder.position;
    const at = path.findIndex(tile => tile.x === x && tile.y === y);
    if (at < 0) return path;
    const end = flight.arc ? at : Math.max(0, 2 * at - flight.range);
    return path.slice(0, end + 1);
}
