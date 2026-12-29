import { InjectionToken, inject } from '@angular/core';
import type { Provider } from '@angular/core';

import { SaveService } from '../../../core/services/save/save.service';
import type { PortraitPokemon } from '../../../shared/lib/portraits/species-portrait';

/**
 * Who this device's save says the team is, for Settings → Account's player
 * card when nobody is signed in (owner, 2026-11-28).
 *
 * A guest has no pseudonym: "Watchful Barboach #9836" is derived on the
 * server from the account id with a server secret (`PlayerCardSchema.alias`),
 * so it cannot exist before an account does. The card shows what a guest
 * IS called instead: the team name party-mates see, and its leader's face.
 */
export interface LocalTeamCard {
    /** `PmdProfile.teamName`, as the save holds it. */
    teamName: string;
    /** The party leader's species, or null with no leader yet. */
    leaderSpecies: string | null;
    /** The leader's coat, arrival form and gender, for its portrait. */
    leaderLook: Pick<PortraitPokemon, 'shiny' | 'arrivedAs' | 'gender'>;
}

export interface LocalTeamCardSource {
    /**
     * The card as the save stands now, or null when this device has no save
     * yet (the main menu opens Settings before one exists). Never creates
     * anything: it only reads.
     */
    read(): Promise<LocalTeamCard | null>;
}

/**
 * Without a provider there is no save to read, which is a card with no team
 * name: the default every spec that builds the section alone gets.
 */
export const LOCAL_TEAM_CARD = new InjectionToken<LocalTeamCardSource>('LOCAL_TEAM_CARD', {
    providedIn: 'root',
    factory: () => ({ read: () => Promise.resolve(null) }),
});

/** The card read from the save. Provided once, in `app.config.ts`. */
export function provideLocalTeamCard(): Provider {
    return {
        provide: LOCAL_TEAM_CARD,
        useFactory: (): LocalTeamCardSource => {
            const save = inject(SaveService);
            return {
                read: async () => {
                    // `findProfile`, not `getProfile`: opening Settings must
                    // not stamp a profile onto a device that has no save.
                    const profile = await save.findProfile();
                    if (!profile) return null;
                    const leader = await save.getLeader();
                    return {
                        teamName: profile.teamName,
                        leaderSpecies: leader?.species ?? null,
                        leaderLook: { shiny: leader?.shiny === true, arrivedAs: leader?.arrivedAs ?? null, gender: leader?.gender ?? null },
                    };
                },
            };
        },
    };
}
