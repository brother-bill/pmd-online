import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { teamMoves, type TeamMoves } from '../lib/team-moves';

/**
 * The team on this device's save, for the move list's "My team". Read again
 * each time a list is drawn, because a team changes between two readings.
 * Only reads: a visitor to /wiki with no save gets no team, and no profile
 * is made for them.
 *
 * A class so a spec can provide a stand-in.
 */
@Injectable({ providedIn: 'root' })
export class WikiTeamMovesService {
    private readonly save = inject(SaveService);

    /** The team, leader first, and what it can learn; null with nobody on it. */
    async load(): Promise<TeamMoves | null> {
        const [roster, profile] = await Promise.all([this.save.getRoster(), this.save.findProfile()]);
        const party = roster.filter(entry => entry.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
        if (party.length === 0) return null;
        const members = party.map(entry => ({
            id: entry.id, species: entry.species, name: pokemonName(entry), level: entry.level, moves: entry.moves,
        }));
        return teamMoves(members, rankForRp(profile?.rankPoints ?? 0).tier);
    }
}
