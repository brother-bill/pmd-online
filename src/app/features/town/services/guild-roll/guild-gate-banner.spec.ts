import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { GuildEmblem, MyGuildResponse, PlayerCard } from '@singularity/pmd-contracts';
import { GATE_BANNERS } from '../../../home/services/gate-banner';
import type { VisitState } from '../../../home/services/home-visit.store';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { GUILD_GATE_BANNER_SIZE } from '../../ui/guild-emblem/guild-banner';
import { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { provideGuildGateBanner } from './guild-gate-banner';
import { GuildHomesService, type GuildHomesView } from './guild-homes.service';
import { GuildRollService } from './guild-roll.service';

/** The Guild's banner stands at its home of the week and at no other (doc 102 §4 idea 6). */

const KIT: PlayerCard = { userId: 3, teamName: 'The Night Shift', alias: 'Kit', aliasAvatar: 'Umbreon', leaderSpecies: 'Umbreon', rankTier: 3 };
const EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' };
const mineWith = (emblem: GuildEmblem) => ({ membership: { guild: { id: 7, emblem } } }) as unknown as MyGuildResponse;
const visit = (fields: Partial<VisitState>): VisitState =>
    ({ plotKey: 'x', kind: 'async', teamName: KIT.teamName, status: 'ready', source: 'server', snapshot: null, ...fields });
const copyOf = (userId: number) => visit({ plotKey: `async:${userId}`, owner: { ...KIT, userId } });
const partyMate = (peerId: string) => visit({ plotKey: peerId, kind: 'live', source: 'peer' });

function setup(own = false) {
    const mine = signal<MyGuildResponse | null>(mineWith(EMBLEM));
    const view = signal<GuildHomesView | null>({ week: { player: KIT, changed: false, own }, others: [] });
    const ready = signal(true);
    const signedIn = vi.fn(() => true);
    const loadMine = vi.fn(async () => undefined);
    const load = vi.fn(async () => undefined);
    const peers = [{ peerId: 'kit', name: KIT.teamName, species: 'Umbreon' }, { peerId: 'bo', name: 'Berry Patrol', species: 'Eevee' }];
    TestBed.configureTestingModule({ providers: [
        provideGuildGateBanner(),
        { provide: GuildRollService, useValue: { mine, signedIn, loadMine } },
        { provide: GuildHomesService, useValue: { view, load } },
        { provide: GuildEmblemSheetService, useValue: { ready, cell: () => new Uint8ClampedArray(24 * 24 * 4) } },
        { provide: PartySessionService, useValue: { peers: () => peers } },
    ] });
    return { banners: TestBed.inject(GATE_BANNERS), mine, view, ready, signedIn, loadMine, load };
}

describe('the Guild\'s banner at a gate', () => {
    // jsdom draws no canvas: the picture's pixels are `guild-banner.spec.ts`'s.
    beforeEach(() => {
        vi.stubGlobal('ImageData', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: vi.fn() } as never);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('stands on a visit to the home of the week, and at no other home', () => {
        const { banners } = setup();
        expect(banners.at(copyOf(3))).toMatchObject({ picture: GUILD_GATE_BANNER_SIZE });
        expect(banners.at(copyOf(5))).toBeNull();
        expect(banners.at(visit({ plotKey: 'model:bidoof', kind: 'model', source: 'local' }))).toBeNull();
        // The player's own, in somebody else's week.
        expect(banners.at(null)).toBeNull();
    });

    it('stands on a party-mate\'s own plot in their week, and on nobody else\'s', () => {
        const { banners } = setup();
        expect(banners.at(partyMate('kit'))).not.toBeNull();
        expect(banners.at(partyMate('bo'))).toBeNull();
        expect(banners.at(partyMate('gone'))).toBeNull();
    });

    it('stands on the player\'s own plot in their own week', () => {
        const { banners } = setup(true);
        expect(banners.at(null)).not.toBeNull();
        expect(banners.at(copyOf(5))).toBeNull();
    });

    it('stands nowhere for a player with no Guild, with no home of the week, or before the emblem\'s art is in', () => {
        const { banners, mine, view, ready } = setup();
        const there = () => banners.at(copyOf(3));
        ready.set(false);
        expect(there()).toBeNull();
        ready.set(true);
        expect(there()).not.toBeNull();
        view.set({ week: null, others: [] });
        expect(there()).toBeNull();
        view.set(null);
        expect(there()).toBeNull();
        view.set({ week: { player: KIT, changed: false, own: false }, others: [] });
        mine.set({ membership: null } as unknown as MyGuildResponse);
        expect(there()).toBeNull();
    });

    it('is painted once, and again for a changed emblem', () => {
        const { banners, mine } = setup();
        const first = banners.at(copyOf(3));
        expect(banners.at(copyOf(3))).toBe(first);
        mine.set(mineWith({ ...EMBLEM, symbol: 'star' }));
        expect(banners.at(copyOf(3))!.key).not.toBe(first!.key);
    });

    it('asks whose week it is on an arrival, for the Guild first when it is not known, and nothing for a guest', async () => {
        const { banners, mine, signedIn, loadMine, load } = setup();
        await banners.load();
        expect(loadMine).not.toHaveBeenCalled();
        expect(load).toHaveBeenCalledOnce();
        mine.set(null);
        await banners.load();
        expect(loadMine).toHaveBeenCalledOnce();
        expect(load).toHaveBeenCalledTimes(2);
        signedIn.mockReturnValue(false);
        await banners.load();
        expect(load).toHaveBeenCalledTimes(2);
    });
});
