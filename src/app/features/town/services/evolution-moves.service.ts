import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MOVE_REPLACE_DIALOG } from '../../../core/dialogs/move-replace.dialog';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { entryMoveUser, getPMDMove } from '../../../shared/lib/pokemon-data';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';
import { evolutionMoves, normalizeMoveLinks } from '../../dungeon/lib/progression';
import { ppAfterSeedMoves, walkOfferedMoves } from '../../dungeon/services/stat-item-feed/stat-item-feed';

/**
 * Teaches a Pokémon that has just evolved the moves its new species learns on
 * evolving (doc 12; `evolutionMoves`), free, by the rule every level-up
 * follows: a known move is skipped, a free slot takes it, and a full moveset
 * asks the keep-4 prompt (doc 03 §5).
 *
 * In-game report on build d678648f8: a Sylveon had only its Eevee's moves.
 * Its list teaches Disarming Voice on evolving, and until this service only
 * Electivire's counter ever offered that row.
 *
 * It runs after the evolution is saved, so a tab closed at the prompt keeps
 * the evolution, and the move is still Electivire's to teach.
 */
@Injectable({ providedIn: 'root' })
export class EvolutionMovesService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);

    /** Offers `memberId` its species' evolution moves; one line for each move offered. */
    async teach(memberId: string): Promise<LogLine[]> {
        const member = await this.member(memberId);
        if (!member) return [];
        const walk = await walkOfferedMoves(member.moves, await evolutionMoves(member.species), (moves, move) =>
            this.askForget(member, moves, move),
        );
        const name = pokemonName(member);
        const kept = walk.kept.map(move => logLine('story.spring.move-kept', { name, move }));
        if (walk.learned.length + walk.replaced.length === 0) return kept;

        // The prompt waited on the player: another tab may have changed the
        // moves it showed, and its choice was not about those.
        const fresh = await this.member(memberId);
        if (!fresh || fresh.species !== member.species || !sameMoves(fresh.moves, member.moves)) return [];
        const pp = ppAfterSeedMoves(fresh.pp, walk.replaced, move => getPMDMove(move).pp);
        await this.save.updateRosterEntry(memberId, {
            moves: walk.moves,
            // Replaced in place, so the links the player set stay on their gaps.
            moveLinks: normalizeMoveLinks(walk.moves, fresh.moveLinks),
            ...(pp ? { pp } : {}),
        });
        this.sync.markDirty();
        return [
            ...walk.learned.map(move => logLine('story.spring.move-learned', { name, move })),
            ...walk.replaced.map(({ forgot, move }) => logLine('story.spring.move-replaced', { name, forgot, move })),
            ...kept,
        ];
    }

    /** The dungeon's keep-4 prompt, by key, with the confirm grace a prompt gets. */
    private async askForget(member: PmdRosterEntry, moves: readonly string[], move: string): Promise<string | null> {
        const ref = this.dialogs.openDialog(
            MOVE_REPLACE_DIALOG,
            { data: { speciesName: pokemonName(member), newMove: move, currentMoves: [...moves], user: entryMoveUser(member) } },
            // The press that closed the evolution scene may still be down when it opens.
            { prompt: true },
        );
        return (await firstValueFrom(ref.closed)) ?? null;
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

function sameMoves(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}
