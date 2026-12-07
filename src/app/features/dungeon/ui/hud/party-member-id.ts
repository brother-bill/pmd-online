/**
 * The id a party member goes by in the ground menu's Party pages
 * (`DungeonGroundMenuComponent.partyMembers`): the leader and each AI ally
 * by their entity id, an online teammate by `peer:` + their presence peer
 * id (their body is not one of this game's entities). The party panel's
 * rows name a member the same way when a click opens that member's menu
 * (`openMemberFromHud`), so the two can never disagree about who is who.
 */
export const PEER_MEMBER_PREFIX = 'peer:';

/** The menu id of the online teammate with presence peer id `peerId`. */
export function peerMemberId(peerId: string): string {
    return `${PEER_MEMBER_PREFIX}${peerId}`;
}
