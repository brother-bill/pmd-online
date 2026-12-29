import { HOME_LIMITS } from '@singularity/pmd-contracts';
import { mostPieces } from '../app/features/home/view-3d/rooms/pack-home';
import { BIG_HOME } from '../app/features/home/view-3d/rooms/pack-room';
import { YARD_ID } from '../app/features/home/view-3d/rooms/pack-yard';

/**
 * A saved home with every list full: the 400 placements the contract takes,
 * as garden beds in full bloom, the heaviest rows the old furniture has
 * left, and as many of the packs' pieces as its rooms and its yard hold.
 */
export function fullestSavedHome(): Record<string, unknown> {
    const room = (id: string, w: number, h: number, count: number) => ({
        id, w, h,
        placed: Array.from({ length: count }, (_, i) => ({
            instanceId: `${id}-${String(i).padStart(3, '0')}-4000-8000-000000000000`,
            furnitureId: 'flowers_windflower_wild',
            x: i % w, y: Math.floor(i / w) % h, rot: 0, layer: 'floor',
            state: { genes: '111', stage: 'bloom', wateredDay: '2026-12-29', birthDay: '2026-12-01', plantedAt: 1_798_070_400_000, boostMs: 3_600_000 },
        })),
    });
    const pieces = (count: number) => Array.from({ length: count }, (_, i) => ({
        id: `R1_Armchair_with_Blanket_1+${i + 1}`, file: 1, name: 'R1_Armchair_with_Blanket_1',
        x: -(i % 10) - 0.25, y: 0, z: -(i % 7) - 0.75, turn: 187, on: null,
    }));
    return {
        id: 'main',
        tier: 4,
        terrain: 'forest',
        house: 'house',
        visibility: 'public',
        updatedAt: '2026-12-29T00:00:00.000Z',
        rooms: [room('main', 12, 8, 150), room('ext', 12, 8, 150), room('yard', 19, 19, HOME_LIMITS.maxPlaced - 300)],
        placed: [{
            id: 'pack-home', owned: {}, tracked: [], designs: [],
            rooms: { [BIG_HOME.id]: { pieces: pieces(mostPieces(BIG_HOME.id)) }, [YARD_ID]: { pieces: pieces(mostPieces(YARD_ID)) } },
        }],
    };
}

/** What of a home a visitor is shown, counted: the old pieces room by room, and the packs' inside and in the yard. */
export function countHome(home: { rooms: readonly { placed: readonly unknown[] }[]; pack?: { pieces: readonly unknown[] }; yard?: { pieces: readonly unknown[] } }) {
    return { rooms: home.rooms.map(({ placed }) => placed.length), pack: home.pack?.pieces.length, yard: home.yard?.pieces.length };
}

/** `countHome` of `fullestSavedHome`, with nothing left out. */
export const FULLEST_HOME_COUNT = { rooms: [150, 150, HOME_LIMITS.maxPlaced - 300], pack: HOME_LIMITS.packPieces, yard: HOME_LIMITS.yardPieces };
