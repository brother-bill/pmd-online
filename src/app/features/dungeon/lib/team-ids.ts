import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { HeldBackAlly } from './held-back';

/**
 * Which roster member each ally's body is.
 *
 * A body stands under the roster id its member had when it walked in, and the
 * grid and the turn engine know it by that id until the floor is left. The
 * member's own id can change meanwhile: the Guild Register's receipt lands
 * mid-run (`SaveService.adoptRegisteredId`). So the two ids are the same until
 * they are not, and whatever is written or saved for a member asks here.
 */
type Team = ReadonlyMap<string, Pick<PmdRosterEntry, 'id'>>;

/** The roster id of the member whose body stands under `bodyId`; an escort or a guest is its own. */
export function memberIdOf(team: Team, bodyId: string): string {
    return team.get(bodyId)?.id ?? bodyId;
}

/** The id the body of roster member `memberId` stands under. */
export function bodyIdOf(team: Team, memberId: string): string {
    for (const [bodyId, entry] of team) if (entry.id === memberId) return bodyId;
    return memberId;
}

/** The team's entries by roster id. */
export function teamByMember(team: ReadonlyMap<string, PmdRosterEntry>): Map<string, PmdRosterEntry> {
    return new Map([...team.values()].map(entry => [entry.id, entry]));
}

/** `from` is `to` now: the entry says so, and its body stays where it stands. */
export function renameTeamMember(team: Map<string, PmdRosterEntry>, from: string, to: string): void {
    for (const [bodyId, entry] of team) if (entry.id === from) team.set(bodyId, { ...entry, id: to });
}

/** The same for what is kept by roster id. */
export function renameKey<T>(kept: Map<string, T> | undefined, from: string, to: string): void {
    const value = kept?.get(from);
    if (value === undefined) return;
    kept!.delete(from);
    kept!.set(to, value);
}

/** The same for the allies waiting without a body (`held-back.ts`), whose entry is saved with the run. */
export function renameHeldBack(heldBack: Map<string, HeldBackAlly> | undefined, from: string, to: string): void {
    const ally = heldBack?.get(from);
    if (!ally) return;
    heldBack!.set(from, { ...ally, ...(ally.entry ? { entry: { ...ally.entry, id: to } } : {}) });
    renameKey(heldBack, from, to);
}
