import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import type { TownGuildMark } from '../../../multiplayer/lib/guild-mark.contract';
import { PartySessionService, type PeerPresence } from '../../../multiplayer/services/party-session.service';
import type { MarkedGuildResponse } from '../../lib/guild-mark/guild-mark.route';
import { GuildMarkService } from './guild-mark.service';
import { GuildRollService } from './guild-roll.service';

const EMBLEM = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' } as const;
const standing = (guild: { id: number; tag: string } | null, markShown?: boolean): MarkedGuildResponse => ({
    membership: guild && {
        guild: { ...guild, name: 'Lamp Bearers', emblem: EMBLEM } as NonNullable<MarkedGuildResponse['membership']>['guild'],
        role: 'member', joinedAt: '2026-12-02T00:00:00.000Z', renameAvailableAt: null, applications: [],
        ...(markShown === undefined ? {} : { markShown }),
    },
    invites: [], applications: [], rejoinAvailableAt: null,
});
const LAMP = { id: 7, tag: 'LAMP' };
const PEER = { peerId: 'w-eve' } as PeerPresence;

function setup(first: MarkedGuildResponse | null = null) {
    const mine = signal(first);
    const auth = { accountVersion: 1 };
    const loadMine = vi.fn(async () => undefined);
    const renewWorldName = vi.fn();
    const worn: { mark: TownGuildMark | null } = { mark: { ...LAMP, emblem: EMBLEM } };
    TestBed.configureTestingModule({
        providers: [
            { provide: GuildRollService, useValue: {
                mine, loadMine, myGuild: () => mine()?.membership?.guild ?? null, signedIn: () => true, setMarkShown: vi.fn(async () => 'ok'),
            } },
            { provide: PartySessionService, useValue: { guildMarkOf: () => worn.mark, renewWorldName } },
            { provide: PmdAuthService, useValue: auth },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const service = TestBed.inject(GuildMarkService);
    TestBed.tick();
    const answer = (next: MarkedGuildResponse | null) => {
        mine.set(next);
        TestBed.tick();
    };
    return { service, auth, loadMine, renewWorldName, worn, answer };
}

describe('GuildMarkService (doc 102 §4 idea 5)', () => {
    it("says a peer's tag and emblem, and Guildmate for my own Guild only", () => {
        const h = setup(standing(LAMP));
        expect(h.service.of(PEER)).toEqual({ tag: 'LAMP', emblem: EMBLEM, note: 'story.player-card.guildmate' });
        h.worn.mark = { id: 8, tag: 'LAMP', emblem: EMBLEM };
        expect(h.service.of(PEER)?.note).toBe('');
        h.worn.mark = null;
        expect(h.service.of(PEER)).toBeNull();
        expect(h.loadMine).not.toHaveBeenCalled();
    });

    it('asks which Guild is mine once an account, and only when somebody wears a mark', () => {
        const h = setup();
        h.worn.mark = null;
        h.service.of(PEER);
        expect(h.loadMine).not.toHaveBeenCalled();
        h.worn.mark = { ...LAMP, emblem: EMBLEM };
        h.service.of(PEER);
        h.service.of(PEER);
        expect(h.loadMine).toHaveBeenCalledTimes(1);
    });

    it('knows no switch until the server says', () => {
        const h = setup(standing(LAMP));
        expect(h.service.shown()).toBeNull();
        h.answer(standing(LAMP, false));
        expect(h.service.shown()).toBe(false);
        h.answer(standing(null));
        expect(h.service.shown()).toBeNull();
    });

    it('takes a new town session when my mark changes, and never on its first answer', () => {
        const h = setup(standing(LAMP, true));
        expect(h.renewWorldName).not.toHaveBeenCalled();
        h.answer(standing(LAMP, true));
        expect(h.renewWorldName).not.toHaveBeenCalled();
        h.answer(standing(LAMP, false));
        expect(h.renewWorldName).toHaveBeenCalledTimes(1);
        h.answer(standing({ id: 7, tag: 'GLOW' }, true));
        expect(h.renewWorldName).toHaveBeenCalledTimes(2);
        h.answer(standing(null));
        expect(h.renewWorldName).toHaveBeenCalledTimes(3);
        // Another account's Guild is its own first answer.
        h.auth.accountVersion = 2;
        h.answer(standing(LAMP, true));
        expect(h.renewWorldName).toHaveBeenCalledTimes(3);
    });

    it('leaves the town session alone while the server sends no marks', () => {
        const h = setup(standing(null));
        h.answer(standing(LAMP));
        h.answer(standing({ id: 7, tag: 'GLOW' }));
        expect(h.renewWorldName).not.toHaveBeenCalled();
    });
});
