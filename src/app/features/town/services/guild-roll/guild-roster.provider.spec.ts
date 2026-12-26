import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MyGuildResponse } from '@singularity/pmd-contracts';
import { GUILD_ROSTER } from '../../../multiplayer/services/guild-roster';
import { GuildRollService } from './guild-roll.service';
import { provideGuildRoster } from './guild-roster.provider';

const NO_GUILD: MyGuildResponse = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };

describe('provideGuildRoster', () => {
    it('is the Guild Roll\'s standing: not known, none, or the members by the names the card shows', async () => {
        const mine = signal<MyGuildResponse | null>(null);
        const loadMine = vi.fn(async () => ({ ok: false }));
        TestBed.configureTestingModule({
            providers: [{ provide: GuildRollService, useValue: { mine, loadMine } }, provideGuildRoster()],
        });
        const roster = TestBed.inject(GUILD_ROSTER);
        expect(roster.guild()).toBeUndefined();
        await expect(roster.read()).resolves.toBe(false);
        mine.set(NO_GUILD);
        expect(roster.guild()).toBeNull();
        const player = { userId: 42, teamName: 'Team Tidepool', alias: 'Brave Totodile #0042', aliasAvatar: '0158', leaderSpecies: 'Totodile', rankTier: 3 };
        mine.set({
            ...NO_GUILD,
            membership: {
                guild: {
                    id: 5, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
                    memberCount: 1, openToNewPlayers: true, foundedAt: '2026-11-03T00:00:00.000Z',
                    members: [{ player, role: 'leader', joinedAt: '2026-11-03T00:00:00.000Z' }],
                    stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
                },
                role: 'leader', joinedAt: '2026-11-03T00:00:00.000Z', renameAvailableAt: null, applications: [],
            },
        });
        expect(roster.guild()).toEqual({
            id: 5,
            members: [{ userId: 42, name: 'Brave Totodile #0042', teamName: 'Team Tidepool', rankTier: 3 }],
        });
    });
});
