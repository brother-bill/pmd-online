import { filterChatText } from '../../../../shared/lib/chat-filter/chat-filter';
import { findQuickChatGroup } from '../../config/quick-chat.config';
import { parseChatPayload } from '../chat/chat-protocol';

/** The words of a line the relay routed by account: a friend's direct message, a guildmate's Guild line. */
export interface RelayedLine {
    readonly k: 'q' | 't';
    /** Quick Chat phrase id ('' for free text). */
    readonly p: string;
    /** Free text, filtered ('' for Quick Chat). */
    readonly t: string;
}

/**
 * An untrusted payload as such a line, or null for one that is not heard:
 * not chat at all, a phrase this build does not know, free text while the
 * player has Team Talk off, or an emote, which is performed on a body and
 * these have none (`WORLD_DM_KINDS`).
 */
export function relayedLine(payload: unknown, acceptsFreeText: () => boolean): RelayedLine | null {
    const parsed = parseChatPayload(payload);
    if (!parsed || parsed.k === 'e') return null;
    if (parsed.k === 'q') return findQuickChatGroup(parsed.p) ? { k: 'q', p: parsed.p, t: '' } : null;
    return acceptsFreeText() ? { k: 't', p: '', t: filterChatText(parsed.t.trim()) } : null;
}

/** An account id off the wire, or null for anything else. */
export function relayedAccountId(wire: string): number | null {
    if (!/^[1-9]\d{0,15}$/.test(wire)) return null;
    const id = Number(wire);
    return Number.isSafeInteger(id) ? id : null;
}
