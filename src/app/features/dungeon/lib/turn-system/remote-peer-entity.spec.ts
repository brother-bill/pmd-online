import { vi } from 'vitest';

// The species table behind `createEntityStats` reaches EventBus, which wraps a
// Phaser EventEmitter; the stub comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import {
    RemotePeerEntity,
    applyCombatSheet,
    applyPeerPresenceToMirror,
    peerPresenceStatuses,
    recordMirrorExclusiveGrant,
} from './remote-peer-entity';
import { createEntityStats } from './entity-stats-factory';
import { parsePresence } from '../../../multiplayer/lib/parse';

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

/**
 * The bag hook's grant on a teammate's mirror (EX-1e): a RECORD, because the
 * owner applies the numbers to its own body and presence carries them here.
 * The floor host reads it where it rebuilds the body from its species.
 */
describe('the exclusive grant on a mirror (EX-1e)', () => {
    it('records the grant without moving a stat, and clears it to nothing', () => {
        const mirror = new RemotePeerEntity('guest', 'Chikorita', 10, { x: 1, y: 1 });
        const before = { ...mirror.stats };
        expect(recordMirrorExclusiveGrant(mirror, { spAtk: 10, spDef: 7, atk: 0 })).toBe(true);
        expect(mirror.stats.exclusiveGrant).toEqual({ spAtk: 10, spDef: 7 });
        expect(recordMirrorExclusiveGrant(mirror, { spDef: 7, spAtk: 10 })).toBe(false);
        expect(mirror.stats.spAtk).toBe(before.spAtk);
        expect(mirror.stats.maxHp).toBe(before.maxHp);
        expect(mirror.stats.combatBonuses).toEqual(before.combatBonuses);
        expect(recordMirrorExclusiveGrant(mirror, {})).toBe(true);
        expect(mirror.stats.exclusiveGrant).toBeUndefined();
    });

    it('carries the defensive items (EX-1c), so a hit the floor host resolves reads them', () => {
        const mirror = new RemotePeerEntity('guest', 'Scizor', 10, { x: 1, y: 1 });
        expect(recordMirrorExclusiveGrant(mirror, { mechanics: ['red-armlet'] })).toBe(true);
        expect(mirror.stats.exclusiveGrant).toEqual({ mechanics: ['red-armlet'] });
        // The same items again change nothing, and keep the same array.
        const kept = mirror.stats.exclusiveGrant?.mechanics;
        expect(recordMirrorExclusiveGrant(mirror, { mechanics: ['red-armlet'] })).toBe(false);
        expect(recordMirrorExclusiveGrant(mirror, { mechanics: ['red-armlet'], atk: 5 })).toBe(true);
        expect(mirror.stats.exclusiveGrant?.mechanics).toBe(kept);
        // Its owner stops carrying it.
        expect(recordMirrorExclusiveGrant(mirror, {})).toBe(true);
        expect(mirror.stats.exclusiveGrant).toBeUndefined();
    });

    it('keeps the record across presence, which rewrites the numbers the owner granted', () => {
        const mirror = new RemotePeerEntity('guest', 'Elekid', 10, { x: 1, y: 1 });
        recordMirrorExclusiveGrant(mirror, { maxHp: 10 });
        applyPeerPresenceToMirror(mirror, { hp: 40, maxHp: 45, atk: 20, def: 20, spa: 20, spd: 20 });
        expect(mirror.stats.maxHp).toBe(45);
        expect(mirror.stats.exclusiveGrant).toEqual({ maxHp: 10 });
    });

    it('adds the bag\'s max HP back when a capped sheet rebuilds the body from its species', () => {
        const capped = (grant: boolean) => {
            const mirror = new RemotePeerEntity('guest', 'Elekid', 30, { x: 1, y: 1 });
            if (grant) recordMirrorExclusiveGrant(mirror, { maxHp: 10 });
            applyCombatSheet(mirror, { level: 30, hp: 1, maxHp: 1 }, 10);
            return mirror.stats;
        };
        const atCap = createEntityStats('Elekid', 10).maxHp;
        expect(capped(false).maxHp).toBe(atCap);
        const helped = capped(true);
        expect(helped.maxHp).toBe(atCap + 10);
        expect(helped.hp).toBe(helped.maxHp);
    });
});
