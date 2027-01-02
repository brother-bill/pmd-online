/**
 * What the HUD says out loud when it changes (doc 69 §6.1, ticket H7).
 *
 * The panels themselves are not live: HP changes every turn and a live card
 * would talk over everything. Instead the overlay keeps a small `HudWatch`
 * of the facts that matter and, on every change, asks `hudAnnouncements`
 * which crossings happened since the last one. Each answer is an i18n key
 * and its params, said through `HudAnnouncerService`.
 *
 * Crossings, never levels: "Bulbasaur is at low HP" is said once when the
 * bar drops to a quarter, not every turn it stays there, and again only
 * after it has climbed back above the line. Pure and Angular-free.
 */

/** A teammate's share of HP at or under which it is "at low HP". */
export const HUD_LOW_HP_SHARE = 0.25;

/** One body the HUD watches: the leader, an AI ally, or a party peer. */
export interface HudWatchMember {
    readonly id: string;
    readonly name: string;
    readonly hp: number;
    readonly maxHp: number;
    readonly down: boolean;
    /** A peer's place in words, when it is not our floor (`locationLabelFor`). */
    readonly place?: string | null;
}

/** The facts the HUD announces changes of. */
export interface HudWatch {
    readonly leader: HudWatchMember | null;
    readonly team: readonly HudWatchMember[];
    readonly requests: readonly { readonly label: string; readonly done: boolean }[];
}

/** One thing to say: a key under `dungeon.hud.announce`, its params, its urgency. */
export interface HudAnnouncement {
    readonly key: string;
    readonly params?: Record<string, string | number>;
    readonly urgent: boolean;
}

export const EMPTY_HUD_WATCH: HudWatch = { leader: null, team: [], requests: [] };

/** At or under `HUD_LOW_HP_SHARE`, and not down. */
export const isLow = (m: HudWatchMember): boolean =>
    !m.down && m.maxHp > 0 && m.hp > 0 && m.hp / m.maxHp <= HUD_LOW_HP_SHARE;

/**
 * The crossings between two watches.
 *
 * `logSpeaksDanger` is true when the "Read battle log aloud" setting already
 * forwards the log's danger lines (Important or Everything): a teammate's
 * faint is then said by its own log line, and saying "is down" as well would
 * be the same news twice (§12 risk 5). Low HP is never in the log, so it is
 * always said here.
 */
export function hudAnnouncements(prev: HudWatch, next: HudWatch, logSpeaksDanger: boolean): HudAnnouncement[] {
    const out: HudAnnouncement[] = [];
    const before = new Map<string, HudWatchMember>();
    if (prev.leader) before.set(prev.leader.id, prev.leader);
    for (const m of prev.team) before.set(m.id, m);

    const members = [...(next.leader ? [next.leader] : []), ...next.team];
    for (const member of members) {
        const was = before.get(member.id);
        // A body we had not seen yet (a new floor, a recruit joining) is a
        // starting state, not a change.
        if (!was) continue;
        const isLeader = member.id === next.leader?.id;
        if (member.down && !was.down) {
            if (!logSpeaksDanger) {
                out.push({ key: 'dungeon.hud.announce.down', params: { name: member.name }, urgent: true });
            }
            continue;
        }
        if (isLow(member) && !isLow(was)) {
            out.push({
                key: isLeader ? 'dungeon.hud.announce.low_hp_self' : 'dungeon.hud.announce.low_hp',
                params: { name: member.name },
                urgent: isLeader,
            });
        }
        if (!isLeader && member.place && member.place !== was.place) {
            out.push({
                key: 'dungeon.hud.announce.moved',
                params: { name: member.name, place: member.place },
                urgent: false,
            });
        }
    }

    const doneBefore = new Set(prev.requests.filter(r => r.done).map(r => r.label));
    const knownBefore = new Set(prev.requests.map(r => r.label));
    for (const request of next.requests) {
        if (request.done && !doneBefore.has(request.label) && knownBefore.has(request.label)) {
            out.push({ key: 'dungeon.hud.announce.request_done', params: { label: request.label }, urgent: false });
        }
    }
    return out;
}
