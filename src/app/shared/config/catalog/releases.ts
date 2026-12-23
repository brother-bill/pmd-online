/**
 * The release sidecar (design doc 43 §2.1, ticket M1): the one AUTHORED
 * place that says how a thing is obtainable when the registries cannot.
 *
 * The registries (`item-registry.ts` with the furniture and swatch rows
 * folded in, `accessories.config.ts`, `emote-registry.ts`) describe what a
 * thing IS, and the source tables (the counters, the floor pools, the boxes,
 * the prize walls, the recipes) decide who hands it out. The item manifest
 * (`features/dev-tools/lib/item-manifest/`) DERIVES every id's sources from
 * those tables. This file is for what that derivation cannot see, and it is
 * sparse on purpose: most ids never appear in it.
 *
 * A row may:
 *
 * - add `sources`: a grant site that is code rather than a table (a story
 *   scene handing over a key item, say). Each one names where, so the
 *   manifest's reader can go and check it.
 * - set `retiredIn`: the version from which no source offers the id
 *   (doc 43 §2.6). A retired id keeps its registry row forever; retirement
 *   only empties its source pools.
 *
 * Availability windows, seasons and events (doc 43 §3) are not here yet:
 * they need the calendar (ticket M3) and the code that applies them (M4),
 * and the owner left the calendar decisions open (C-1..C-6, 2026-12-19).
 * Until then every id is `always` available.
 *
 * `item-manifest.spec.ts` fails a row naming an id no registry has, and a
 * row that says nothing.
 *
 * Nothing here imports at runtime, so any layer may read it.
 */

/** The manifest's kinds, one per registry it joins. */
export type ManifestKind = 'item' | 'furniture' | 'swatch' | 'accessory' | 'emote';

/** One extra way in, declared by hand. */
export interface AuthoredSource {
    /** What the player does, in a few English words (dev-tools copy). */
    readonly via: string;
    /** Where the grant is in code, `path:symbol`, for whoever checks it. */
    readonly grantedAt: string;
}

export interface ReleaseRow {
    readonly kind: ManifestKind;
    /** Grant sites the derivation cannot see. */
    readonly sources?: readonly AuthoredSource[];
    /** `YYYY.MM.DD+<sha7>`: the first release that no longer offers it. */
    readonly retiredIn?: string;
}

/** Keyed `<kind>:<id>`, the manifest's own key, because an accessory and an item may share an id. */
export const RELEASES: Readonly<Record<string, ReleaseRow>> = {
    // The Plain Seed is never sold or found (doc 06 §3.12, #6643): it is what
    // a held Reviser Seed leaves in an ally's paws once it has revived them.
    'item:plain_seed': {
        kind: 'item',
        sources: [
            {
                via: 'left held by an ally a Reviser Seed revived',
                grantedAt: 'features/dungeon/lib/turn-system/turn-engine.ts:reviseFromHeldSeed',
            },
        ],
    },
    // The Crafting Table took these five over (the owner, 2026-12-22). Placed
    // ones still open the crafting window. The version is a stand-in until the
    // branch ships.
    'furniture:anvil': { kind: 'furniture', retiredIn: '2026.12.22+0000000' },
    'furniture:loom': { kind: 'furniture', retiredIn: '2026.12.22+0000000' },
    'furniture:potters_wheel': { kind: 'furniture', retiredIn: '2026.12.22+0000000' },
    'furniture:sewing_machine': { kind: 'furniture', retiredIn: '2026.12.22+0000000' },
    'furniture:spinning_wheel': { kind: 'furniture', retiredIn: '2026.12.22+0000000' },
};
