import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { partyTag } from '../../../lib/multiplayer/party-tag';
import { partyTagMark } from '../../../config/party-tag.config';
import { buildWorldRosterRows, type WorldRosterInput } from './world-roster-rows';

/** The world roster's rows (doc 50 §7a.3, §10.3, §13 `roster`). */

const OUR_TAG = partyTag('QK7PW3');

const ME: WorldRosterEntry = { id: 'me', alias: 'Quiet Eevee #0001', room: 'hub', pt: OUR_TAG };
const MATE: WorldRosterEntry = { id: 'mate', alias: 'Brave Charizard #4821', room: null, away: 'tiny-woods', pt: OUR_TAG };
const HOMEBODY: WorldRosterEntry = { id: 'home', alias: 'Calm Squirtle #0007', room: null };
const STRANGER: WorldRosterEntry = { id: 'x', alias: 'Bold Mudkip #0420', room: 'north', pt: OUR_TAG };
const ODD: WorldRosterEntry = { id: 'odd', alias: 'Shy Pichu #0003', room: null, away: 'not-a-dungeon' };

function rows(overrides: Partial<WorldRosterInput> = {}) {
    return buildWorldRosterRows({
        roster: [STRANGER, HOMEBODY, MATE, ME, ODD],
        selfId: 'me',
        partyWorldIds: new Set(['mate']),
        isMuted: () => false,
        ...overrides,
    });
}

const row = (id: string, overrides?: Partial<WorldRosterInput>) => rows(overrides).find(r => r.id === id)!;

describe('world roster rows', () => {
    it('lists ourselves, then our party, then everyone else by pseudonym', () => {
        expect(rows().map(r => r.id)).toEqual(['me', 'mate', 'x', 'home', 'odd']);
    });

    it('says where each player is: a town room, away in a named dungeon, or at home', () => {
        expect(row('x').where).toEqual({ kind: 'room', room: 'north' });
        expect(row('mate').where).toEqual({ kind: 'away', dungeonName: 'Tiny Woods' });
        expect(row('home').where).toEqual({ kind: 'home' });
        // An id this build's registry does not know still reads as away.
        expect(row('odd').where).toEqual({ kind: 'away', dungeonName: null });
    });

    it('carries the party tag as a mark, and no mark for a solo player', () => {
        expect(row('mate').tag).toEqual(partyTagMark(OUR_TAG));
        expect(row('mate').tag).not.toBeNull();
        expect(row('home').tag).toBeNull();
    });

    it('marks our party through wid, never through the tag', () => {
        // The stranger carries OUR tag (a collision): still a stranger.
        expect(row('x')).toMatchObject({ yourParty: false, canMute: true });
        expect(row('mate')).toMatchObject({ yourParty: true, canMute: false });
        expect(row('me')).toMatchObject({ isSelf: true, yourParty: false, canMute: false });
    });

    it('marks a muted pseudonym, and never ourselves', () => {
        const isMuted = (alias: string) => alias === STRANGER.alias || alias === ME.alias;
        expect(row('x', { isMuted }).muted).toBe(true);
        expect(row('home', { isMuted }).muted).toBe(false);
        expect(row('me', { isMuted }).muted).toBe(false);
    });

    it('offers Invite to strangers only: never ourselves, our party or a muted pseudonym', () => {
        const isMuted = (alias: string) => alias === HOMEBODY.alias;
        expect(row('x', { isMuted }).canInvite).toBe(true);
        // Away still offers it: they answer "is busy".
        expect(row('odd', { isMuted }).canInvite).toBe(true);
        expect(row('home', { isMuted }).canInvite).toBe(false);
        expect(row('mate', { isMuted }).canInvite).toBe(false);
        expect(row('me', { isMuted }).canInvite).toBe(false);
    });

    it('has no self row before welcome, and no party outside one', () => {
        const list = rows({ selfId: null, partyWorldIds: new Set() });
        expect(list.some(r => r.isSelf || r.yourParty)).toBe(false);
    });
});
