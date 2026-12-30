import type { BagHolder } from '../../../../shared/components/bag-row/bag-holder.component';
import { bodyFaceSpecies } from '../../../../shared/lib/pokemon-data';
import { portraitOf } from '../../../../shared/lib/portraits/species-portrait';
import { entityName } from '../../lib/turn-system/log-ref';
import type { InventoryItem } from '../../lib/turn-system';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';

/** A row of the dungeon's Items page: a bag stack, or an item a Pokémon on the team holds. */
export interface BagListRow extends InventoryItem {
    /** Who holds it, by entity id, and how the row draws them; absent on a bag stack. */
    readonly heldBy?: BagHolder & { readonly id: string };
}

/** The store reads the held rows are built from. */
export interface HeldRowsSource {
    playerEntity(): DungeonEntitySnapshot | null | undefined;
    allyEntities(): readonly DungeonEntitySnapshot[];
}

/**
 * The items the player's own team is holding, leader first: the Items page's
 * first rows, over the bag's stacks (owner 2026-12-24), where Take is found
 * without going through Team. A teammate's Pokémon is never in the store's entities,
 * so only what this player may take off is listed. `sticky` is the held
 * item's own (doc 30 §1.4): stuck to the holder, not to the bag.
 */
export function heldBagRows(store: HeldRowsSource): BagListRow[] {
    const leader = store.playerEntity();
    return [...(leader ? [leader] : []), ...store.allyEntities()].flatMap(member => {
        if (!member.heldItem) return [];
        const species = bodyFaceSpecies(member.speciesName, member.formeSpecies, member.megaForme);
        return [{
            itemKey: member.heldItem,
            count: 1,
            ...(member.heldItemSticky ? { sticky: true } : {}),
            heldBy: {
                id: member.id,
                name: entityName(member),
                portrait: portraitOf({ ...member.looks, species, shiny: member.isShiny }),
            },
        }];
    });
}
