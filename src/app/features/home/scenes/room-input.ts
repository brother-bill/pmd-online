import { worldToCell } from '../../../shared/lib/home-draw/furniture-draw';
import type { Cell } from '../../../shared/lib/home-layout/placement';

/** Only decoration uses the cursor; room gameplay uses the shared walker. */
export function roomInteractionCell(walker: Cell | undefined, origin: Cell, cursor: Cell): Cell {
    return walker ? worldToCell(origin, walker.x, walker.y) : cursor;
}

/** Door, resident, furniture: empty floor deliberately consumes no action. */
export function interactInRoom(actions: {
    atDoor: boolean;
    leave(): void;
    talk(): boolean;
    useFurniture(): void;
}): void {
    if (actions.atDoor) actions.leave();
    else if (!actions.talk()) actions.useFurniture();
}

/** Preserve the active visit before shutdown fires during the scene handoff. */
export async function handoffRoom(
    fade: () => Promise<void>,
    preserveVisit: () => void,
    transition: () => Promise<void>,
): Promise<void> {
    await fade();
    preserveVisit();
    await transition();
}
