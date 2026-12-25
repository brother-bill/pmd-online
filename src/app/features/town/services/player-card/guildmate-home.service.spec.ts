import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { HomeService } from '../../../home/services/home.service';
import { HomeVisitRequestService } from '../../../home/services/home-visit-request.service';
import { GuildmateHomeService } from './guildmate-home.service';

/** Visiting a guildmate, and "changed since your last visit" (doc 102 §4 ideas 1 and 6). */

const KIT: PlayerCard = { userId: 3, teamName: 'The Night Shift', alias: 'Kit', aliasAvatar: 'Eevee', leaderSpecies: 'Umbreon', rankTier: 3 };
const BEFORE = '2026-12-24T11:00:00.000Z';
const AFTER = '2026-12-24T13:00:00.000Z';

function setup() {
    const user = signal<{ id: number } | null>({ id: 1 });
    const request = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            { provide: HomeService, useValue: { fetchHome: async () => null } },
            { provide: HomeVisitRequestService, useValue: { request } },
            { provide: PmdAuthService, useValue: { user } },
            { provide: GAME_CLOCK, useValue: { now: () => new Date('2026-12-24T12:00:00Z') } },
        ],
    });
    return { service: TestBed.inject(GuildmateHomeService), user, request };
}

describe('GuildmateHomeService', () => {
    it('walks to their home, and from then on says when it has changed', async () => {
        const { service, request } = setup();
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(false);
        await service.visit(KIT);
        expect(request).toHaveBeenCalledWith({ kind: 'async', userId: '3', teamName: 'The Night Shift' });
        expect(service.changedSinceVisit(KIT, BEFORE)).toBe(false);
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(true);
        expect(service.changedSinceVisit({ userId: 4 }, AFTER)).toBe(false);
    });

    it('keeps each account\'s visits apart', async () => {
        const { service, user } = setup();
        await service.visit(KIT);
        user.set({ id: 2 });
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(false);
        user.set(null);
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(false);
    });

    it('reads a damaged note as no visits, and still visits', async () => {
        const { service, request } = setup();
        await service.visit(KIT);
        for (const key of Object.keys(localStorage)) localStorage.setItem(key, '[not json');
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(false);
        await service.visit(KIT);
        expect(request).toHaveBeenCalledTimes(2);
        expect(service.changedSinceVisit(KIT, AFTER)).toBe(true);
    });
});
