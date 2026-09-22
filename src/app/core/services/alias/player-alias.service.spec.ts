import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PlayerAliasService } from './player-alias.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';

/**
 * The signed-in player's own pseudonym (owner, 2026-09-22).
 *
 * Three properties, and each of them is a way the account line goes wrong:
 * asking while signed out (there is nothing to ask for), asking twice for one
 * answer (the dialog's effect re-runs on every signal it touches), and
 * keeping the previous account's name after a sign-out.
 */

const CARD = {
    userId: 7,
    teamName: 'Team Cinders',
    alias: 'Brave Charizard #4821',
    aliasAvatar: 'Charizard',
    leaderSpecies: 'Charmander',
    rankTier: 3,
};

function build(signedIn: boolean, read: ReturnType<typeof vi.fn>): PlayerAliasService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            PlayerAliasService,
            { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn } },
            { provide: PmdReadService, useValue: { read } },
        ],
    });
    return TestBed.inject(PlayerAliasService);
}

describe('PlayerAliasService', () => {
    let read: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        read = vi.fn(async (_path: string, parse: (body: unknown) => unknown) => ({
            data: parse(CARD),
            source: 'server' as const,
        }));
    });

    it('reads the player card and exposes the pseudonym and its portrait', async () => {
        const service = build(true, read);

        await expect(service.load()).resolves.toEqual({
            name: 'Brave Charizard #4821',
            avatar: 'Charizard',
        });
        expect(read).toHaveBeenCalledWith('/pmd/players/me', expect.any(Function));
        expect(service.alias()).toEqual({ name: 'Brave Charizard #4821', avatar: 'Charizard' });
    });

    it('asks for nothing at all when there is no account', async () => {
        const service = build(false, read);

        await expect(service.load()).resolves.toBeNull();
        expect(read).not.toHaveBeenCalled();
        expect(service.alias()).toBeNull();
    });

    it('shares one in-flight request between concurrent callers', async () => {
        const service = build(true, read);

        await Promise.all([service.load(), service.load(), service.load()]);

        expect(read).toHaveBeenCalledTimes(1);
    });

    it('stays null when the card does not match the contract', async () => {
        const service = build(
            true,
            vi.fn(async (_path: string, parse: (body: unknown) => unknown) => ({
                data: parse({ userId: 'seven' }),
                source: 'server' as const,
            })),
        );

        await expect(service.load()).resolves.toBeNull();
        expect(service.alias()).toBeNull();
    });

    it('forgets the name when the account signs out', async () => {
        const service = build(true, read);
        await service.load();
        expect(service.alias()).not.toBeNull();

        service.reset();

        // Otherwise the next player to sign in on this device reads the
        // previous one's pseudonym above their own email.
        expect(service.alias()).toBeNull();
    });
});
