import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { partyTag } from '../../../lib/party-tag';
import { partyTagMark } from '../../../config/party-tag.config';
import { REGION_MAPS, regionZoneId } from '../../../../town/scenes/region/region-maps';
import { storyPlaceNameKey } from '../../../../../shared/config/regions/story-places';
import { buildWorldRosterRows, ROOM_FALLBACK_KEY, worldRoomLabelKey, type WorldRosterInput } from './world-roster-rows';
import en from '../../../../../../../public/i18n/en.json';
import es from '../../../../../../../public/i18n/es.json';
import ja from '../../../../../../../public/i18n/ja.json';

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

    it('names our party by team name and everyone else, ourselves included, by pseudonym', () => {
        // Owner, 2026-12-04: the party screen, a party-mate's ghost and the
        // chat call them by team name, so their roster row does too.
        const presenceOf = (id: string) =>
            ({ me: { name: 'Team Dawn' }, mate: { name: 'Eternal Dawn' }, x: { name: 'Team Stranger' } })[id];
        expect(row('mate', { presenceOf })).toMatchObject({ name: 'Eternal Dawn', alias: MATE.alias });
        expect(row('me', { presenceOf }).name).toBe(ME.alias);
        // A stranger's name never comes from a presence, even one we hold.
        expect(row('x', { presenceOf }).name).toBe(STRANGER.alias);
        expect(row('home', { presenceOf }).name).toBe(HOMEBODY.alias);
    });

    it("puts a party-mate's world name (their display name) under their team name, and nobody else's", () => {
        const presenceOf = (id: string) =>
            ({ me: { name: 'Team Dawn' }, mate: { name: 'Eternal Dawn' }, x: { name: 'Team Stranger' } })[id];
        expect(row('mate', { presenceOf }).displayName).toBe(MATE.alias);
        // The row already shows it: ourselves and strangers by it, a mate without a team name by it.
        expect(row('me', { presenceOf }).displayName).toBeNull();
        expect(row('x', { presenceOf }).displayName).toBeNull();
        expect(row('mate').displayName).toBeNull();
        // A team name that reads the same as the display name says it once.
        expect(row('mate', { presenceOf: () => ({ name: MATE.alias }) }).displayName).toBeNull();
    });

    it('falls back to the pseudonym while a party-mate has no team name in hand', () => {
        expect(row('mate').name).toBe(MATE.alias);
        expect(row('mate', { presenceOf: () => ({ name: '   ' }) }).name).toBe(MATE.alias);
    });

    it('sorts our party by the team name it shows', () => {
        const SECOND: WorldRosterEntry = { id: 'mate2', alias: 'Aaa Abra #0001', room: 'hub', pt: OUR_TAG };
        const presenceOf = (id: string) => ({ mate: { name: 'Alpha Team' }, mate2: { name: 'Zulu Team' } })[id];
        const list = rows({ roster: [SECOND, MATE, ME], partyWorldIds: new Set(['mate', 'mate2']), presenceOf });
        expect(list.map(r => r.name)).toEqual([ME.alias, 'Alpha Team', 'Zulu Team']);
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

    it('marks a player who wears the opt-in Helper badge, in any room, and nobody else (#5812)', () => {
        const helpers = rows({ roster: [{ ...STRANGER, helper: 1 }, HOMEBODY, { ...ME, helper: 1 }] });
        expect(helpers.filter(r => r.helper).map(r => r.id)).toEqual(['me', 'x']);
        expect(rows().some(r => r.helper)).toBe(false);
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

    it('reads a known zone as out of town, never at home (the relay puts a zone in no room)', () => {
        const presenceOf = (id: string) =>
            id === 'mate' ? { location: 'zone', placeKey: 'the-sealed-coast' }
                : id === 'home' ? { location: 'zone' }
                    : undefined;
        const zoned = rows({
            roster: [ME, { ...MATE, away: undefined }, HOMEBODY],
            presenceOf,
        });
        expect(zoned.find(r => r.id === 'mate')!.where).toEqual({ kind: 'zone', placeKey: 'the-sealed-coast' });
        expect(zoned.find(r => r.id === 'home')!.where).toEqual({ kind: 'zone', placeKey: null });
        // A room or an away marker still wins over what presence says.
        expect(rows({ presenceOf: () => ({ location: 'zone' }) }).find(r => r.id === 'x')!.where.kind).toBe('room');
        expect(rows({ presenceOf: () => ({ location: 'zone' }) }).find(r => r.id === 'mate')!.where.kind).toBe('away');
        // A plot is still home.
        expect(rows({ presenceOf: () => ({ location: 'plot' }) }).find(r => r.id === 'home')!.where).toEqual({ kind: 'home' });
    });

    it('carries a room key this contract does not list yet (a region room) through untouched', () => {
        const wide = { id: 'r', alias: 'Keen Lotad #0101', room: 'region:the-sealed-coast' } as unknown as WorldRosterEntry;
        expect(rows({ roster: [wide] })[0].where).toEqual({ kind: 'room', room: 'region:the-sealed-coast' });
    });
});

describe('worldRoomLabelKey', () => {
    const lookup = (pack: unknown, key: string): unknown =>
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);

    it('names a town room by its location key', () => {
        expect(worldRoomLabelKey('hub')).toBe('story.party.location.hub');
        expect(worldRoomLabelKey('restaurant')).toBe('story.party.location.restaurant');
    });

    it('names a region room by the region, in every pack', () => {
        const key = worldRoomLabelKey('region:the-sealed-coast');
        expect(key).toBe('dungeon_select.region.the-sealed-coast.name');
        for (const pack of [en, es, ja]) {
            const name = lookup(pack, key);
            expect(typeof name).toBe('string');
            expect(name).not.toBe('');
        }
        expect(lookup(es, key)).not.toBe(lookup(en, key));
        expect(lookup(ja, key)).not.toBe(lookup(en, key));
    });

    // Every region map is its region's room (doc 68 §5): the roster names each
    // one, Evensong (a story place, no region) by its own name (#6491).
    it.each(REGION_MAPS.map(region => [region.regionId, regionZoneId(region.regionId)]))(
        'names the %s map\'s room by its region',
        (regionId, room) => {
            const key = worldRoomLabelKey(room);
            expect(key).toBe(storyPlaceNameKey(regionId) ?? `dungeon_select.region.${regionId}.name`);
            for (const pack of [en, es, ja]) expect(typeof lookup(pack, key), key).toBe('string');
        },
    );

    it('names Evensong\'s room, which no region names', () => {
        expect(worldRoomLabelKey('region:evensong')).toBe('story.region.evensong.name');
        expect(lookup(en, 'story.region.evensong.name')).toBe('Evensong');
    });

    it('falls back to a real label, never the raw key, for a room or region it cannot name', () => {
        expect(worldRoomLabelKey('region:nowhere')).toBe(ROOM_FALLBACK_KEY);
        expect(worldRoomLabelKey('rooftop')).toBe(ROOM_FALLBACK_KEY);
        expect(worldRoomLabelKey('')).toBe(ROOM_FALLBACK_KEY);
        for (const pack of [en, es, ja]) expect(typeof lookup(pack, ROOM_FALLBACK_KEY)).toBe('string');
    });
});
