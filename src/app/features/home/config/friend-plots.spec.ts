import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import {
    FRIEND_PLOT_LOT,
    FRIEND_PLOT_SLOTS,
    friendLotRoom,
    friendPlotKey,
    friendPlotSlotOf,
    showHomeFor,
} from './friend-plots';
import { MODEL_HOMES } from './model-homes';

const card = { userId: 5, teamName: 'Team 5', alias: 'Calm Eevee #5', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2 };
const piece = (furnitureId: string, x: number, y: number, layer = 'object') =>
    ({ instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot: 0, layer });

describe('friend plots (doc 22 §6.4)', () => {
    it('has one slot per server slot, each keyed and each with its own show home', () => {
        expect(FRIEND_PLOT_SLOTS).toEqual([0, 1, 2]);
        expect(FRIEND_PLOT_SLOTS.length).toBe(FRIEND_PLOT_CONFIG.maxPlotsPerHome);
        expect(FRIEND_PLOT_SLOTS.map(slot => friendPlotSlotOf(friendPlotKey(slot)))).toEqual([0, 1, 2]);
        expect(friendPlotSlotOf('plot-3')).toBeNull();
        expect(friendPlotSlotOf('sign')).toBeNull();
        expect(new Set(FRIEND_PLOT_SLOTS.map(slot => showHomeFor(slot).id)).size).toBe(MODEL_HOMES.length);
    });

    it('an unsold slot is its show home\'s yard, copied rather than shared', () => {
        const room = friendLotRoom(1, null);
        const yard = MODEL_HOMES[1].snapshot.rooms.find(row => row.id === EXTERIOR_ID)!;
        expect(room).toMatchObject({ id: EXTERIOR_ID, w: yard.w, h: yard.h });
        expect(room.placed).toEqual(yard.placed);
        room.placed[0].x = 99;
        expect(yard.placed[0].x).not.toBe(99);
    });

    it('a sold slot is the holder\'s pieces on the lot, sanitised like any other player\'s', () => {
        const room = friendLotRoom(0, {
            owner: card,
            placed: [
                piece('crate', 1, 1, 'rug'),
                piece('not_a_real_piece', 2, 2),
                piece('barrel', FRIEND_PLOT_LOT.w, 0),
                piece('barrel', 3, 4),
            ],
        });
        expect(room).toMatchObject({ id: EXTERIOR_ID, ...FRIEND_PLOT_LOT });
        expect(room.placed.map(item => [item.furnitureId, item.x, item.y])).toEqual([['crate', 1, 1], ['barrel', 3, 4]]);
        // The registry decides the layer, never the sender.
        expect(room.placed[0].layer).not.toBe('rug');
    });
});
