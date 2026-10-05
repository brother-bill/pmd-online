import { describe, expect, it, vi } from 'vitest';
import { homeCraftingOpening, resolveHomeInteract } from '../../../shared/lib/home/home-interact';
import type { RoomLayout } from '../../../shared/lib/home/placement';
import { atRoomDoor } from './room-map';
import { handoffRoom, interactInRoom, roomInteractionCell } from './room-input';

const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [{
    instanceId: 'chair-1', furnitureId: 'chair_wood', x: 2, y: 2, rot: 0, layer: 'object',
}] };

// Exercise the scene's actual input/handoff helpers without importing the
// Angular scene graph and Trystero into Vitest's shared module cache.
describe('dedicated base room input', () => {
    it('preserves the visit after fading and before transitioning', async () => {
        const order: string[] = [];
        await handoffRoom(
            async () => { order.push('fade'); },
            () => { order.push('preserve'); },
            async () => { order.push('transition'); },
        );
        expect(order).toEqual(['fade', 'preserve', 'transition']);
    });

    it('uses the walker for reach and reserves the cursor for decoration', () => {
        const origin = { x: 0, y: 0 };
        const cursor = { x: 6, y: 3 };
        const cell = roomInteractionCell({ x: 24, y: 40 }, origin, cursor);
        expect(cell).toEqual({ x: 1, y: 2 });
        expect(resolveHomeInteract(room, cell, { readOnly: false })).toMatchObject({
            kind: 'verb', target: { verb: { verb: 'sit' } },
        });
        expect(roomInteractionCell(undefined, origin, cursor)).toEqual(cursor);
    });

    it('does not leave on empty floor and dispatches nearby furniture', () => {
        const leave = vi.fn();
        const use = vi.fn();
        for (const cell of [{ x: 1, y: 1 }, { x: 1, y: 2 }]) {
            interactInRoom({ atDoor: atRoomDoor(room, cell), leave, talk: () => false,
                useFurniture: () => {
                    const interaction = resolveHomeInteract(room, cell, { readOnly: false });
                    if (interaction) use(interaction);
                },
            });
        }
        expect(leave).not.toHaveBeenCalled();
        expect(use).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'verb' }));
    });

    it('leaves only at the actual threshold before resolving other actions', () => {
        const leave = vi.fn();
        const talk = vi.fn();
        const useFurniture = vi.fn();
        interactInRoom({ atDoor: atRoomDoor(room, { x: 3, y: 5 }), leave, talk, useFurniture });
        expect(leave).toHaveBeenCalledOnce();
        expect(talk).not.toHaveBeenCalled();
        expect(useFurniture).not.toHaveBeenCalled();
    });

    it('prioritizes a nearby resident over furniture', () => {
        const useFurniture = vi.fn();
        interactInRoom({ atDoor: false, leave: vi.fn(), talk: () => true, useFurniture });
        expect(useFurniture).not.toHaveBeenCalled();
    });

    it('dispatches a walk-up to the Crafting Table as the craft verb, opening on its tab', () => {
        // What `PlotScene.dispatch`'s `craft` case hands `CraftingDialogComponent`:
        // the pressed station selected among every station on the plot.
        const workshop: RoomLayout = { id: 'main', w: 8, h: 6, placed: [
            { instanceId: 'bench-1', furnitureId: 'crafting_table', x: 3, y: 2, rot: 0, layer: 'object' },
            { instanceId: 'loom-1', furnitureId: 'loom', x: 0, y: 0, rot: 0, layer: 'object' },
        ] };
        const use = vi.fn();
        interactInRoom({ atDoor: atRoomDoor(workshop, { x: 4, y: 3 }), leave: vi.fn(), talk: () => false,
            useFurniture: () => {
                const interaction = resolveHomeInteract(workshop, { x: 4, y: 3 }, { readOnly: false });
                if (interaction?.kind === 'verb' && interaction.target.verb.verb === 'craft') {
                    use(homeCraftingOpening(interaction.target.def, [workshop]));
                }
            },
        });
        expect(use).toHaveBeenCalledExactlyOnceWith({ station: 'table', stations: ['table', 'loom'] });
    });
});
