import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_BLUEPRINT_ID } from '../config/restaurant/blueprints';
import type { TableHostOptions, TableState } from '../../multiplayer/lib/seq-table';
import { initialTableState } from '../../multiplayer/lib/seq-table';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { TableSessionService } from '../../multiplayer/services/table-session.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { RESTAURANT_GAME_ID, RESTAURANT_TABLE_ID, parseRestaurantStart, quickStartConfig } from './restaurant-lobby';
import { RestaurantLobbyService } from './restaurant-lobby.service';

/**
 * The chef's table under the Zosma café's card (doc 75 §3.2, §3.6): while
 * the party is the café's crew the card is the café's own room and menu,
 * dealt as one service, and the table seats only who the crew rule lets
 * sit. The table protocol itself is `restaurant-lobby.spec.ts`'s.
 */

const CAFE_MENU = ['apple_slices', 'dream_juice', 'sitrus_sizzle'];

function rig() {
    const state = signal<TableState | null>(null);
    const gameId = signal<string | null>(null);
    let options: TableHostOptions | undefined;
    const table = {
        state: state.asReadonly(),
        gameId: gameId.asReadonly(),
        canStart: () => true,
        openCustom: vi.fn((_def: unknown, game: string, id: string, opts: TableHostOptions) => {
            options = opts;
            gameId.set(game);
            state.set({ ...initialTableState(id, game, 'me'), seats: [{ id: 'me', kind: 'peer', ready: true }] } as TableState);
        }),
        propose: vi.fn((config: unknown) => state.set({ ...state()!, config })),
        start: vi.fn(),
        close: vi.fn(),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: TableSessionService, useValue: table },
            { provide: PartySessionService, useValue: { selfId: 'me', peers: signal([]) } },
            { provide: ProgressService, useValue: { clearedIds: signal(new Set<string>()) } },
            { provide: ServerClock, useValue: { gameDay: () => '2026-11-15' } },
        ],
    });
    return { lobby: TestBed.inject(RestaurantLobbyService), table, options: () => options };
}

describe('RestaurantLobbyService — the Zosma café card (doc 75 §3.6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("locks the layout, menu and run to the café's, and leaves the palette and assists the dealer's", () => {
        const { lobby } = rig();
        lobby.editDraft(() => ({
            ...quickStartConfig('diner'),
            assists: { patience: 2, speed: 0, burn: 1 },
            run: { remix: true },
        }));
        lobby.setCafeCard({ menu: CAFE_MENU }, () => true);
        expect(lobby.draft()).toEqual({
            blueprintId: DEFAULT_BLUEPRINT_ID,
            palette: quickStartConfig('diner').palette,
            menu: CAFE_MENU,
            assists: { patience: 2, speed: 0, burn: 1 },
        });
        expect(lobby.draftProblem()).toBeNull();
        lobby.setCafeCard(null);
        expect(lobby.draft().blueprintId).toBe('diner');
        expect(lobby.draft().run).toEqual({ remix: true });
    });

    it('deals the café card as one service, never a run, even with run facts in hand', () => {
        const { lobby, table } = rig();
        lobby.setCafeCard({ menu: CAFE_MENU }, () => true);
        lobby.joinTable();
        expect(table.propose).toHaveBeenCalled();
        lobby.startTogether('0025', { dishes: CAFE_MENU, playlist: ['a'] });
        const [, setup] = table.start.mock.lastCall!;
        const start = parseRestaurantStart(setup)!;
        expect(start.setup.run).toBeUndefined();
        expect(start.setup.menu).toEqual(CAFE_MENU);
        expect(start.setup.blueprintId).toBe(DEFAULT_BLUEPRINT_ID);
    });

    it('deals the café card to one chef cooking alone as that same one service', () => {
        const { lobby } = rig();
        lobby.setCafeCard({ menu: CAFE_MENU }, () => true);
        const start = lobby.solo('0025', { dishes: CAFE_MENU, playlist: ['a'] })!;
        expect(start.setup.run).toBeUndefined();
        expect(start.setup.menu).toEqual(CAFE_MENU);
        lobby.setCafeCard(null);
        expect(lobby.solo('0025', { dishes: CAFE_MENU, playlist: ['a'] })!.setup.run).toBeDefined();
    });

    it('seats only who the crew rule allows, read live by the table host, and anyone without the card', () => {
        const { lobby, table, options } = rig();
        const crew = new Set(['me']);
        lobby.setCafeCard({ menu: CAFE_MENU }, peer => crew.has(peer));
        lobby.joinTable();
        expect(table.openCustom).toHaveBeenCalledWith(
            expect.anything(),
            RESTAURANT_GAME_ID,
            RESTAURANT_TABLE_ID,
            expect.objectContaining({ requireConfig: true }),
        );
        const maySit = options()!.maySit!;
        expect(maySit('me')).toBe(true);
        expect(maySit('stranger')).toBe(false);
        crew.add('stranger');
        expect(maySit('stranger')).toBe(true);
        lobby.setCafeCard(null, () => false);
        expect(maySit('anyone')).toBe(true);
    });
});
