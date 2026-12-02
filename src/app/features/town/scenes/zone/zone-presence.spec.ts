import { describe, expect, it } from 'vitest';
import { parsePresence } from '../../../multiplayer/lib/parse';
import { peersInZone } from './zone-presence';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';

const wire = {
    name: 'Team', species: 'Pikachu', badge: '', floor: 0,
    hp: 20, maxHp: 20, x: 240, y: 280, location: 'zone', zoneId: 'fixture-zone',
};

describe('zone presence', () => {
    it('parses optional zone identity and bounds untrusted input', () => {
        expect(parsePresence(wire)?.zoneId).toBe('fixture-zone');
        expect(parsePresence({ ...wire, zoneId: undefined })).not.toBeNull();
        expect(parsePresence({ ...wire, zoneId: 3 })).toBeNull();
        expect(parsePresence({ ...wire, zoneId: 'x'.repeat(129) })).toBeNull();
    });

    it('publishes zone identity and clears it on departure without changing the room', () => {
        const sceneStatus = {
            localStatus: { ...wire, accessories: '', zoneId: '' },
            localPresenceRevision: { update: vi.fn() },
            presencePacer: { request: vi.fn() }, syncWorldRoom: vi.fn(),
        };
        PartySessionService.prototype.updateLocalStatus.call(sceneStatus as unknown as PartySessionService,
            { location: 'zone', zoneId: 'fixture-zone' });
        expect(sceneStatus.localStatus.zoneId).toBe('fixture-zone');
        PartySessionService.prototype.updateLocalStatus.call(sceneStatus as unknown as PartySessionService,
            { location: 'hub' });
        expect(sceneStatus.localStatus.zoneId).toBe('');
        // Each was a change, so each asked the pacer for a send.
        expect(sceneStatus.presencePacer.request).toHaveBeenCalledTimes(2);
    });

    it('renders only peers that explicitly stand in this zone', () => {
        const parsed = parsePresence(wire)!;
        const here = { ...parsed, peerId: 'here', lastSeen: 0 };
        const elsewhere = { ...here, peerId: 'elsewhere', zoneId: 'other-zone' };
        const oldClient = { ...here, peerId: 'older', zoneId: undefined };
        const plot = { ...here, peerId: 'plot', location: 'plot' as const };
        expect(peersInZone([here, elsewhere, oldClient, plot], 'fixture-zone')).toEqual([here]);
    });
});
