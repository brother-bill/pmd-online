/**
 * The client a rescue-code mission names. A code says which species is
 * waiting, so `rescue-code.service.ts` stores the client as English text
 * ("Bidoof's team", or "A team far from home" when the code names none), and
 * that text is in players' saves. It stays the stored form (saves and the
 * network keep it as it is), and every place that SHOWS a mission's client
 * passes it through `localizeMissionClient` so Spanish and Japanese players
 * read it in their language. Any other client (a species, a real team name)
 * comes back untouched.
 */
export const RESCUE_CODE_CLIENT_UNKNOWN = 'A team far from home';
const SPECIES_TEAM_SUFFIX = "'s team";

/** The stored client text for a code that names `speciesName` (or none). */
export function rescueCodeClient(speciesName: string | null | undefined): string {
    return speciesName ? `${speciesName}${SPECIES_TEAM_SUFFIX}` : RESCUE_CODE_CLIENT_UNKNOWN;
}

export function localizeMissionClient(
    client: string,
    t: (key: string, params?: Record<string, string>) => string,
): string {
    if (client === RESCUE_CODE_CLIENT_UNKNOWN) return t('story.rescue_code.client.unknown');
    if (client.endsWith(SPECIES_TEAM_SUFFIX) && client.length > SPECIES_TEAM_SUFFIX.length) {
        return t('story.rescue_code.client.species', { species: client.slice(0, -SPECIES_TEAM_SUFFIX.length) });
    }
    return client;
}
