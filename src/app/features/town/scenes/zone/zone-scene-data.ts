/**
 * What a handoff into the zone scene carries (`transitionTo(Scenes.Zone, data)`).
 *
 * `camp: true` is a Friend Area visit (doc 65): the zone's painting with the
 * player's own Pokémon living in it, and the road out leading back to the
 * plot's sign rather than the square.
 */
export interface ZoneSceneData { slug: string; from?: string; camp?: boolean }
