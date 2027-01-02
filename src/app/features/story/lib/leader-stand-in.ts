import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { spotSeedOf } from '../../../shared/lib/sprites/spot-seed';
import type { StorySpeakerInfo } from './story-script';

/** The roster fields a stand-in is read from (`PmdRosterEntry` fits). */
export type StandInSource = Pick<
    PmdRosterEntry,
    'id' | 'species' | 'dexNo' | 'shiny' | 'arrivedAs' | 'forme' | 'moves' | 'look' | 'spotSeed' | 'gender'
>;

/**
 * The leader as a cast member, for a scene played on a save with no Partner
 * (the leader fills both slots). It carries what a coat is read from
 * (`StoryCastCoat`), as `StoryStateService`'s own cast does, so an Alolan
 * Marowak leading alone speaks and stands as one. `name` is the
 * protagonist's (`StoryStateService.protagonistName`), not the leader's own.
 */
export function leaderStandIn(leader: StandInSource, name: string): StorySpeakerInfo {
    // Read here because a cast member keeps its roster id as `rosterId`, which an unseeded Spinda's spots are not read from.
    const spotSeed = spotSeedOf(leader);
    return {
        rosterId: leader.id,
        species: leader.species,
        dexNo: leader.dexNo,
        name,
        shiny: leader.shiny === true,
        ...(leader.arrivedAs ? { arrivedAs: leader.arrivedAs } : {}),
        ...(leader.forme ? { forme: leader.forme, moves: leader.moves } : {}),
        ...(leader.look ? { look: leader.look } : {}),
        ...(spotSeed !== null ? { spotSeed } : {}),
        ...(leader.gender ? { gender: leader.gender } : {}),
    };
}
