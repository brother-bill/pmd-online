import { portraitOf, type PortraitSubject } from '../../../../shared/lib/portraits/species-portrait';
import type { AnglerPhase } from './lake-phase';
import type { PierAngler } from './pier-anglers';

/**
 * The "Fishing now" list (doc 108 §7): one row for each other angler on the
 * pier, drawn on the lake or not. Pure, as the rest of `lib/pier/`.
 */

/** What an angler is doing, as an i18n key and its params. */
export interface AnglerDoing {
    readonly key: string;
    readonly params?: Readonly<Record<string, string>>;
}

export interface PierRow {
    /** `PierAngler.arrival`: the same for as long as they fish, whatever their peer id does. */
    readonly arrival: number;
    readonly name: string;
    readonly shiny: boolean;
    readonly portrait: PortraitSubject;
    readonly doing: AnglerDoing;
    /** Their id in the world, which an invite and its answer go by; null for a party-mate with no world between us. */
    readonly worldId: string | null;
    /**
     * Offers Invite and Mute & hide, on the world roster's terms
     * (`buildWorldRosterRows`): a stranger in the world, never your own
     * party. A muted stranger is not on the pier, so has no row at all.
     */
    readonly stranger: boolean;
}

const DOING_KEYS: Readonly<Record<AnglerPhase, string>> = {
    rest: 'story.fishing.ui.pier.doing.rest',
    'line-out': 'story.fishing.ui.pier.doing.lineOut',
    bite: 'story.fishing.ui.pier.doing.bite',
    reeling: 'story.fishing.ui.pier.doing.reeling',
    landed: 'story.fishing.ui.pier.doing.landed',
    missed: 'story.fishing.ui.pier.doing.missed',
};

/**
 * A catch is named only while it is held up. An angler who landed an item, or
 * whose catch has come down, has their line in and is ready to cast again.
 */
export function anglerDoing({ phase, held }: Pick<PierAngler, 'phase' | 'held'>): AnglerDoing {
    if (phase !== 'landed') return { key: DOING_KEYS[phase] };
    return held ? { key: DOING_KEYS.landed, params: { species: held.species } } : { key: DOING_KEYS.rest };
}

/** The rows, longest here first, as `PierService.anglers` has them. */
export function buildPierRows(anglers: readonly PierAngler[], inWorld: boolean): PierRow[] {
    return anglers.map(angler => {
        const { arrival, peer, party } = angler;
        const portrait = portraitOf(peer);
        return {
            arrival,
            name: peer.name,
            shiny: portrait.shiny,
            portrait,
            doing: anglerDoing(angler),
            worldId: party ? (peer.wid ?? null) : peer.peerId,
            stranger: inWorld && !party,
        };
    });
}
