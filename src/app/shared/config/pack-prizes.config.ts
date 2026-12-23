import { furnitureConverts } from './furniture-switch';

/**
 * The art packs' pieces the prize walls hand out for tickets (owner,
 * 2026-12-23), by the id of the prize: a save key, never renamed. They took
 * the places of the prizes the conversion of the old furniture only pays
 * back, and like the conversion they are there once it runs. A prize is had
 * from its wall alone: Sudowoodo's shop shows it and does not sell it.
 */
export type PrizeWall = 'yard' | 'pond';

export const PACK_PRIZES: Readonly<Record<string, { readonly wall: PrizeWall; readonly ware: string }>> = {
    'yard-pack-dance-machine': { wall: 'yard', ware: '410/R410_Arcade_Dance_Game_1' },
    'yard-pack-arcade-machine': { wall: 'yard', ware: '410/R410_Arcade_Machine_2' },
    'yard-pack-robot': { wall: 'yard', ware: '368/R368_Robot_1' },
    'yard-pack-arcade-sign': { wall: 'yard', ware: '410/R410_Arcade_Sign_1' },
    'pond-pack-telescope': { wall: 'pond', ware: '461/R461_Telescope_2' },
};

const WALL_OF = new Map(Object.values(PACK_PRIZES).map(({ wall, ware }) => [ware, wall]));

/** The wall a ware is a prize of; null for one that is sold. */
export function prizeWallOf(ware: string): PrizeWall | null {
    return furnitureConverts() ? WALL_OF.get(ware) ?? null : null;
}
