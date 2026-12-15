import type { PmdRosterEntry } from '../../../../../../core/services/database/database.service';
import { validNickname } from '../../../../../../shared/lib/team/pokemon-nickname';
import { entryFormeSpecies } from '../../../../../../shared/lib/pokemon-data';
import { portraitOf } from '../../../../../../shared/lib/portraits/species-portrait';
import type { PortraitSubject } from '../../../../../../shared/lib/portraits/species-portrait';
import type { PartyInviteOutcome } from '../../../../../multiplayer/services/party-invite.service';
import type { PresenceLocation } from '../../../../../../shared/config/scene-registry';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';
import { dungeonNameFor, locationLabelFor } from '../../../../../multiplayer/lib/location-label';

/**
 * The Set Out Exploring footer's party strip (doc 69 §4 [Q] as amended by
 * §13 Q3, ticket G8): everyone who will embark, multiplayer members
 * included, each with a face, a name, a level and whether they are ready,
 * plus the invites still out from the Zosma world roster.
 *
 * Pure, so who goes and what each card says are specified here.
 */

/** Why a card reads the way it does. Every state is also a sentence (1.4.1). */
export type SettingOutState =
    | 'leader'
    | 'ally'
    | 'you'
    | 'ready'
    | 'in-dungeon'
    | 'in-scene'
    | PartyInviteOutcome;

export interface SettingOutMember {
    /** Roster id, peer id, or `invite:<world id>`: the strip's track key. */
    readonly id: string;
    /** The species, as the card's words name it; null for an invite (no face yet). */
    readonly species: string | null;
    /**
     * The species its portrait is drawn as, when that is not `species`: one
     * of your own kept in a forme (`entryFormeSpecies`: a Meloetta kept in
     * Pirouette, the forme it is about to enter in). Absent: `species`.
     */
    readonly face?: string;
    readonly shiny: boolean;
    /**
     * Whose face the card shows (`portraitOf`: the species, its coat and the
     * form it arrived as), null for an invite. A shiny leader is drawn with
     * its shiny portrait, never the plain one under a ✨ (owner 2026-12-10).
     */
    readonly portrait: PortraitSubject | null;
    /** A player's name for a peer or an invitee; your own Pokémon's nickname, or ''. */
    readonly name: string;
    readonly level: number | null;
    /** "Lv 12", or "Lv 12 → Lv 8 (capped)" under the first-clear cap. */
    readonly levelText: string;
    readonly state: SettingOutState;
    readonly stateText: string;
    /** False for a member who will not embark (and says why in `stateText`). */
    readonly goes: boolean;
    /** The card's whole accessible name. */
    readonly ariaLabel: string;
}

/** The presence slice a peer card reads (`PeerPresence`). */
export interface SettingOutPeer {
    readonly peerId: string;
    readonly name: string;
    readonly species: string;
    readonly level?: number;
    readonly shiny?: number;
    readonly location?: PresenceLocation;
    readonly inCutscene?: number;
    /** Which dungeon, in a dungeon ('' or absent on an older peer): the in-dungeon card names it. */
    readonly dungeonId?: string;
    /** The floor, in a dungeon: the in-dungeon card names it beside the place. */
    readonly floor?: number;
    /** The peer's Zosma world id, which is how an invite becomes this card. */
    readonly wid?: string;
}

/** A world-roster entry an invite was sent to. */
export interface SettingOutRosterEntry {
    readonly id: string;
    readonly alias: string;
}

export interface SettingOutInput {
    readonly t: GateTranslate;
    readonly party: readonly PmdRosterEntry[];
    /** An online expedition: the entrants are the players (partners stay home). */
    readonly online: boolean;
    readonly peers: readonly SettingOutPeer[];
    /** `PartyInviteService.outcomes()`: world id → where that invite stands. */
    readonly invites: ReadonlyMap<string, PartyInviteOutcome>;
    readonly roster: readonly SettingOutRosterEntry[];
    /** The first-clear cap the party enters under, or null. */
    readonly levelCap: number | null;
}

const STATE_KEY: Readonly<Record<SettingOutState, string>> = {
    leader: 'set_out.footer.state.leader',
    ally: 'set_out.footer.state.ally',
    you: 'set_out.footer.state.you',
    ready: 'set_out.footer.state.ready',
    'in-dungeon': 'set_out.footer.state.in_dungeon',
    'in-scene': 'set_out.footer.state.in_scene',
    pending: 'set_out.footer.state.pending',
    joined: 'set_out.footer.state.joined',
    declined: 'set_out.footer.state.declined',
    busy: 'set_out.footer.state.busy',
    full: 'set_out.footer.state.full',
    'no-answer': 'set_out.footer.state.no_answer',
};

export function settingOutStateText(t: GateTranslate, state: SettingOutState): string {
    return t(STATE_KEY[state]);
}

function levelText(t: GateTranslate, level: number | null, cap: number | null): string {
    if (level === null) return '';
    if (cap === null || level <= cap) return t('dungeon_select.info.member_level', { level });
    return t('dungeon_select.info.member_level_capped', { level, cap });
}

/**
 * Whether a peer will come along, read off its presence. A missing
 * `location` reads as 'dungeon' (`PresenceLocation`'s rule for older
 * payloads), and a peer in a dungeon or a cutscene sits the run out.
 */
export function peerState(peer: SettingOutPeer): 'ready' | 'in-dungeon' | 'in-scene' {
    if ((peer.location ?? 'dungeon') === 'dungeon') return 'in-dungeon';
    if (peer.inCutscene) return 'in-scene';
    return 'ready';
}

/**
 * A peer card's state in words. In a dungeon it names the place and floor
 * when presence carries a dungeon this build knows ("In Tiny Woods B3F,
 * will not come"); an older peer, or an unknown id, keeps the plain line.
 */
function peerStateText(t: GateTranslate, peer: SettingOutPeer, state: SettingOutState): string {
    if (state === 'in-dungeon' && dungeonNameFor(peer.dungeonId, t) !== null) {
        const place = locationLabelFor({ location: 'dungeon', dungeonId: peer.dungeonId, floor: peer.floor ?? 0 }, t);
        return t('set_out.footer.state.in_dungeon_at', { place });
    }
    return settingOutStateText(t, state);
}

function card(
    t: GateTranslate,
    base: Omit<SettingOutMember, 'stateText' | 'ariaLabel' | 'levelText' | 'portrait'>,
    cap: number | null,
    pokemon: Parameters<typeof portraitOf>[0] | null,
    stateText = settingOutStateText(t, base.state),
): SettingOutMember {
    const lvl = levelText(t, base.level, cap);
    const who = base.name && base.species ? `${base.species} (${base.name})` : base.species ?? base.name;
    return {
        ...base,
        // Its own coat and arrival, in the forme it is kept in (`face`).
        portrait: pokemon ? portraitOf({ ...pokemon, species: base.face ?? pokemon.species }) : null,
        levelText: lvl,
        stateText,
        // Parts, not a sentence key: an invitee has no level to state.
        ariaLabel: [who, lvl, stateText].filter(part => part !== '').join(', '),
    };
}

/** `SettingOutMember.face` for one of your own: set only when it is kept in another forme. */
function faceOf(member: PmdRosterEntry): { face?: string } {
    const face = entryFormeSpecies(member);
    return face === member.species ? {} : { face };
}

export function settingOutMembers(input: SettingOutInput): SettingOutMember[] {
    const { t, levelCap } = input;
    const out: SettingOutMember[] = [];
    const party = [...input.party].sort((a, b) => a.partySlot - b.partySlot);
    if (input.online) {
        // Online: you and every connected player; partners stay home.
        const leader = party.find(member => member.partySlot === 0);
        if (leader) {
            out.push(
                card(
                    t,
                    {
                        id: leader.id,
                        species: leader.species,
                        ...faceOf(leader),
                        shiny: !!leader.shiny,
                        name: validNickname(leader.nickname) ?? '',
                        level: leader.level,
                        state: 'you',
                        goes: true,
                    },
                    levelCap,
                    leader,
                ),
            );
        }
        for (const peer of input.peers) {
            const state = peerState(peer);
            out.push(
                card(
                    t,
                    {
                        id: peer.peerId,
                        species: peer.species,
                        shiny: !!peer.shiny,
                        name: peer.name,
                        level: peer.level ?? null,
                        state,
                        goes: state === 'ready',
                    },
                    levelCap,
                    peer,
                    peerStateText(t, peer, state),
                ),
            );
        }
    } else {
        for (const member of party) {
            out.push(
                card(
                    t,
                    {
                        id: member.id,
                        species: member.species,
                        ...faceOf(member),
                        shiny: !!member.shiny,
                        name: validNickname(member.nickname) ?? '',
                        level: member.level,
                        state: member.partySlot === 0 ? 'leader' : 'ally',
                        goes: true,
                    },
                    levelCap,
                    member,
                ),
            );
        }
    }
    // Invites still out (or answered) from the world roster. One that was
    // accepted becomes the peer's own card as soon as its presence arrives,
    // matched by world id, so a joiner is never listed twice.
    const peerWorldIds = new Set(input.peers.map(peer => peer.wid).filter((wid): wid is string => !!wid));
    for (const [worldId, outcome] of input.invites) {
        if (peerWorldIds.has(worldId)) continue;
        const alias = input.roster.find(entry => entry.id === worldId)?.alias;
        if (alias === undefined) continue;
        out.push(
            card(
                t,
                {
                    id: `invite:${worldId}`,
                    species: null,
                    shiny: false,
                    name: alias,
                    level: null,
                    state: outcome,
                    goes: false,
                },
                levelCap,
                null,
            ),
        );
    }
    return out;
}
