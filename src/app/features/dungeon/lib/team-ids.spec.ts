import { describe, expect, it } from 'vitest';

import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { HeldBackAlly } from './held-back';
import { bodyIdOf, memberIdOf, renameHeldBack, renameKey, renameTeamMember, teamByMember } from './team-ids';

const entry = (id: string) => ({ id, species: 'Munchlax' }) as PmdRosterEntry;

describe('an ally whose roster id changes while its body stands', () => {
    const team = () => {
        const bodies = new Map([['local', entry('local')], ['other', entry('other')]]);
        renameTeamMember(bodies, 'local', 'server');
        return bodies;
    };

    it('keeps the body id, and is written under the new one', () => {
        expect([...team().keys()]).toEqual(['local', 'other']);
        expect(memberIdOf(team(), 'local')).toBe('server');
        expect(bodyIdOf(team(), 'server')).toBe('local');
        expect([...teamByMember(team()).keys()]).toEqual(['server', 'other']);
    });

    it('leaves everyone else, and a body that is no member\'s, as they are', () => {
        expect(memberIdOf(team(), 'other')).toBe('other');
        expect(memberIdOf(team(), 'escort-1')).toBe('escort-1');
        expect(bodyIdOf(team(), 'escort-1')).toBe('escort-1');
    });

    it('takes what is kept by roster id with it', () => {
        const carry = new Map([['local', 1], ['escort-1', 2]]);
        renameKey(carry, 'local', 'server');
        renameKey(carry, 'nobody', 'server-2');
        expect(Object.fromEntries(carry)).toEqual({ server: 1, 'escort-1': 2 });
        const waiting = new Map<string, HeldBackAlly>([['local', { name: 'Munchlax', entry: entry('local') }]]);
        renameHeldBack(waiting, 'local', 'server');
        expect([...waiting]).toEqual([['server', { name: 'Munchlax', entry: entry('server') }]]);
    });
});
