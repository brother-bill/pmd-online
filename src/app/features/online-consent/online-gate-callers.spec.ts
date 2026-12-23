import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, appSourceFiles, appSourceText } from '../../../testing/app-sources';

/**
 * Every online mode a player starts goes through the online-play gate
 * (`OnlineConsentService`) before it opens a room: a P2P party
 * (`PartySessionService.createParty` / `joinParty`, which the tables, spars,
 * the café and home visits all ride) or Zosma (`joinWorld`, and `moveWorld`,
 * which opens another world's room beside the one held).
 *
 * So a file outside the session itself that opens one of those rooms must
 * also ask the gate, or be listed here with why it need not. A new entry
 * point that does neither fails, which is the point: it is how an online
 * mode would ship without the notice.
 */
const OPENS_A_ROOM = /\.(joinParty|createParty|reopenParty|joinWorld|moveWorld)\(/;
const ASKS_THE_GATE = /\bOnlineConsentService\b/;

/** Files that open a room without asking the gate themselves, and why that is right. */
const NEEDS_NO_GATE: Readonly<Record<string, string>> = {
    // The rooms themselves; its own retry reopens a join the player already made.
    'src/app/features/multiplayer/services/party-session.service.ts': 'defines the rooms',
    // Reopens a world the player already joined, after the relay came back.
    // api-time checks the consent and the ban on that world's ticket, and
    // WorldTicketService answers either refusal through the gate.
    'src/app/features/multiplayer/services/world-availability.service.ts': 'resumes a world already joined; the ticket enforces',
};

describe('the online-play gate', () => {
    it('stands in front of every room a player opens', () => {
        const ungated = appSourceFiles('src/app', { extensions: ['.ts'] })
            .map(file => ({ file: relative(APP_ROOT, file).split('\\').join('/'), text: appSourceText(file) }))
            .filter(({ file, text }) => OPENS_A_ROOM.test(text) && !ASKS_THE_GATE.test(text) && !(file in NEEDS_NO_GATE))
            .map(({ file }) => file);
        expect(ungated, 'call OnlineConsentService (gate, or allowedWithoutAsking for what starts by itself) before opening the room').toEqual([]);
    });

    it('lists no file that has stopped opening rooms', () => {
        const stale = Object.keys(NEEDS_NO_GATE).filter(file => !OPENS_A_ROOM.test(appSourceText(file)));
        expect(stale).toEqual([]);
    });
});
