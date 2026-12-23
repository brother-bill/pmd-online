import { MARKET_CONFIG, parcelPokeFeeFor } from '@singularity/pmd-contracts';
import type { Listing, ParcelSide, Withdrawal } from '@singularity/pmd-contracts';
import type { TradeSummaryLine } from '../../../../../shared/components/trade-summary/trade-summary.component';
import type { PortraitSubject } from '../../../../../shared/lib/portraits/species-portrait';
import { ITEM_REGISTRY } from '../../../../../shared/config/item-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import type { Translate } from '../../../../../shared/lib/log-line/log-line';
import { foldSearchText } from '../../../lib/storage/storage-search';

/**
 * The Trade Post's labels: the words for a listing, a vault pick, a parcel
 * side, a status and a withdrawal. Pure, so every counter and the shell say
 * a good the same way: the strings come through `labels.t` and a species'
 * name through `labels.speciesName`, which is all of the world these read.
 */

/** What a label needs from outside: the translation and the species' names. */
export interface PostLabelContext {
    readonly t: Translate;
    speciesName(species: string): string;
}

/**
 * One picker row, whether it came from `vault.items` or `vault.pokemon`. The
 * pickers on three tabs offer the same rows, so the two arrays are flattened
 * into one shape once rather than branched at every call site.
 */
export type VaultPick =
    | { key: string; kind: 'item'; itemId: string; qty: number }
    | {
          key: string;
          kind: 'pokemon';
          pokemonId: string;
          species: string;
          level: number | null;
          /** The register row's own face (`portraitOf`): its coat and arrived form. */
          portrait: PortraitSubject;
      };

/** `LISTING_STATUSES`, each with the line the Post says out loud. */
const STATUS_KEYS: Record<string, string> = {
    active: 'story.market.status.active',
    sold: 'story.market.status.sold',
    cancelled: 'story.market.status.cancelled',
    expired: 'story.market.status.expired',
};

/** `PARCEL_STATUSES`, likewise. */
const PARCEL_STATUS_KEYS: Record<string, string> = {
    pending: 'story.market.parcels.status.pending',
    accepted: 'story.market.parcels.status.accepted',
    declined: 'story.market.parcels.status.declined',
    cancelled: 'story.market.parcels.status.cancelled',
    expired: 'story.market.parcels.status.expired',
};

/**
 * The typed filter is an EXACT id on the wire (`MarketQuerySchema` has no
 * free-text field — doc 24 §5 item 18), so a player's "Reviver Seed" is
 * resolved to `reviver_seed` here, from either language. An unresolvable name is sent as typed:
 * an empty result is the honest answer, and quietly dropping the filter
 * would show everything and look like the filter had been ignored.
 */
export function resolveItemId(labels: PostLabelContext, text: string): string {
    return matchItemId(labels, text) ?? text.trim().toLowerCase();
}

/**
 * The registered item a typed name or id names exactly, or null. What the
 * Market's search asks first when the kind is Everything: a whole item name
 * is an item filter, and anything else is taken for a species.
 *
 * A name counts in the player's language and in English, with case and
 * accents folded. The name the shelf shows goes first, then the English one.
 * "Lucky Charm" is two items' English name, and means the garden's; in
 * Spanish each has its own.
 */
export function matchItemId(labels: PostLabelContext, text: string): string | null {
    const needle = foldSearchText(text);
    if (!needle) return null;
    if (ITEM_REGISTRY[needle]) return needle;
    const items = Object.values(ITEM_REGISTRY);
    const match =
        items.find(item => foldSearchText(itemName(labels, item.id)) === needle) ??
        items.find(item => foldSearchText(item.name) === needle);
    return match?.id ?? null;
}

/** An item's name in the player's language. Display only: the wire keeps the id. */
export function itemName(labels: PostLabelContext, itemId: string): string {
    return itemNameText(itemId, labels.t);
}

/**
 * A registered Pokémon's level lives in the mirror the client pushes at
 * sync (doc 28 §4), so a row the server minted and nobody has played yet
 * genuinely has no level to quote — it gets the species-only line rather
 * than an invented "Lv1".
 */
export function pokemonLabel(labels: PostLabelContext, species: string, level: number | null): string {
    const name = labels.speciesName(species);
    return level === null
        ? labels.t('story.market.good.species', { name })
        : labels.t('story.market.good.pokemon', { name, level });
}

export function listingLabel(labels: PostLabelContext, listing: Listing): string {
    if (listing.kind === 'pokemon' && listing.pokemon) {
        return pokemonLabel(labels, listing.pokemon.species, listing.pokemon.mirror?.level ?? null);
    }
    return labels.t('story.market.good.item', {
        name: itemName(labels, listing.itemId ?? ''),
        qty: listing.qty,
    });
}

export function pickLabel(labels: PostLabelContext, row: VaultPick): string {
    return row.kind === 'item'
        ? labels.t('story.market.good.item', { name: itemName(labels, row.itemId), qty: row.qty })
        : pokemonLabel(labels, row.species, row.level);
}

/**
 * Both sides of a parcel are vault ids and quantities — a Pokémon side
 * carries uuids and nothing else, so it is counted rather than named.
 */
export function sideLabel(labels: PostLabelContext, side: ParcelSide): string {
    const parts = side.items.map(entry =>
        labels.t('story.market.good.item', { name: itemName(labels, entry.itemId), qty: entry.qty }),
    );
    if (side.pokemonIds.length > 0) {
        parts.push(labels.t('story.market.parcels.side.pokemon', { count: side.pokemonIds.length }));
    }
    if (side.poke > 0) parts.push(labels.t('story.market.good.poke', { amount: side.poke }));
    return parts.length > 0 ? parts.join(' · ') : labels.t('story.market.parcels.side.empty');
}

/**
 * A parcel side as the step header lists it: each item with its icon, the
 * Pokémon COUNTED in one line (the contract carries their uuids and nothing
 * else, so there is no species to draw), and the Poké with its coin.
 */
export function sideLines(labels: PostLabelContext, side: ParcelSide): TradeSummaryLine[] {
    const lines: TradeSummaryLine[] = side.items.map(entry => ({
        kind: 'item',
        itemId: entry.itemId,
        qty: entry.qty,
    }));
    if (side.pokemonIds.length > 0) {
        lines.push({
            kind: 'count',
            label: labels.t('story.market.parcels.side.pokemon', { count: side.pokemonIds.length }),
        });
    }
    if (side.poke > 0) lines.push({ kind: 'poke', amount: side.poke });
    return lines;
}

/**
 * A parcel's offer as it arrives: the Post takes its fee out of the plain
 * Poké (`parcelPokeFeeFor`, doc 100 §4.7), and goods and Pokémon travel free.
 * Only an OFFER pays it, never an ask.
 */
export function offerAsDelivered(offer: ParcelSide): ParcelSide {
    return { ...offer, poke: offer.poke - parcelPokeFeeFor(offer.poke) };
}

/** The parcel fee's rate as a player reads it: 5 for 5%. */
export function parcelFeePercent(): number {
    return Math.round(MARKET_CONFIG.parcelPokeFeeRate * 1000) / 10;
}

/**
 * What the Post's fee takes out of a parcel's offer, in words, or '' when it
 * takes nothing. `sent` is the sender's own parcel: its line adds that a
 * parcel that comes back brings its fee back.
 */
export function parcelFeeLine(labels: PostLabelContext, offer: ParcelSide, sent: boolean): string {
    const fee = parcelPokeFeeFor(offer.poke);
    if (fee <= 0) return '';
    return labels.t(sent ? 'story.market.parcels.fee.sent' : 'story.market.parcels.fee.received', {
        poke: offer.poke,
        percent: parcelFeePercent(),
        fee,
        net: offer.poke - fee,
    });
}

export function statusLabel(labels: PostLabelContext, status: string): string {
    return labels.t(STATUS_KEYS[status] ?? 'story.market.status.active');
}

export function parcelStatusLabel(labels: PostLabelContext, status: string): string {
    return labels.t(PARCEL_STATUS_KEYS[status] ?? 'story.market.parcels.status.pending');
}

export function withdrawalLabel(labels: PostLabelContext, payload: Withdrawal['payload']): string {
    switch (payload.kind) {
        case 'item':
            return labels.t('story.market.good.item', {
                name: itemName(labels, payload.itemId),
                qty: payload.qty,
            });
        case 'pokemon':
            return pokemonLabel(labels, payload.pokemon.species, payload.pokemon.mirror?.level ?? null);
        case 'poke':
            return labels.t('story.market.good.poke', { amount: payload.poke });
    }
}
