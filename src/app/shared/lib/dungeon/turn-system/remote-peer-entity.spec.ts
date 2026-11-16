import { vi } from 'vitest';

// The species table behind `createEntityStats` reaches EventBus, which wraps a
// Phaser EventEmitter; the stub comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import {
    RemotePeerEntity,
    applyPeerPresenceToMirror,
    peerPresenceStatuses,
} from './remote-peer-entity';
import { parsePresence } from '../../../../features/multiplayer/lib/parse';

/**
 * A teammate's presence `st` reaches combat (the grid mirror the host swings
 * enemies at) and the badges over their ghost through `peerPresenceStatuses`.
 * It used to cast every comma-separated token to a `StatusType`, so a newer
 * peer's status, or junk, became a "status" this build has no rules for.
 */
describe('peerPresenceStatuses', () => {
    it('keeps the statuses this build knows, as the owner-ticked -1', () => {
        expect(peerPresenceStatuses('burn,sleep')).toEqual([
            { type: 'burn', turnsLeft: -1 },
            { type: 'sleep', turnsLeft: -1 },
        ]);
    });

    it('drops an unknown token instead of casting it', () => {
        expect(peerPresenceStatuses('burn,zombified,,__proto__,toString').map(s => s.type)).toEqual(['burn']);
    });

    it('reads nothing from an absent or empty field', () => {
        expect(peerPresenceStatuses(undefined)).toEqual([]);
        expect(peerPresenceStatuses('')).toEqual([]);
    });
});

describe('a hostile presence onto the mirror', () => {
    it('arrives with a filtered name and only the statuses this build knows', () => {
        const presence = parsePresence({
            name: 'Team b1tch',
            species: 'Pikachu',
            badge: '⚪',
            floor: 3,
            hp: 20,
            maxHp: 40,
            x: 4,
            y: 4,
            st: 'poison,zombified',
        });
        if (!presence) throw new Error('presence refused');
        expect(presence.name).toBe('Team ♪♪♪');

        const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 5, { x: 4, y: 4 });
        applyPeerPresenceToMirror(mirror, presence);
        expect(mirror.statuses).toEqual([{ type: 'poison', turnsLeft: -1 }]);
    });
});
