import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PLOT_DIRTY_ACTION } from '../lib/protocol';

/**
 * Friend plots are gone (doc 22 §6.4), but an older client in the party still
 * sends its hint. Trystero queues a kind nobody listens to for as long as the
 * room stands, so the session listens and drops it.
 */
describe('an older client\'s plotDirty', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('has a listener that ignores it, and nothing is ever sent', async () => {
        const actions = new Map<string, { send: ReturnType<typeof vi.fn>; onMessage?: (payload: unknown, context: { peerId: string }) => void }>();
        const fake = (() => ({
            makeAction: (name: string) => {
                const action = { send: vi.fn(async () => undefined) };
                actions.set(name, action);
                return action;
            },
            getPeers: () => ({}),
            leave: vi.fn(),
        })) as unknown as typeof joinRoom;
        TestBed.configureTestingModule({ providers: [
            { provide: JOIN_ROOM, useValue: fake },
            { provide: SaveService, useValue: {
                profileChanges: () => NEVER,
                getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                getLeader: async () => ({ species: 'Pikachu' }),
            } },
        ] });
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        await session.joinParty('ABCDEF');
        const action = actions.get(PLOT_DIRTY_ACTION)!;
        expect(action.onMessage).toBeTypeOf('function');
        for (const payload of [{ slot: 1, version: 4 }, null, 'junk']) {
            expect(() => action.onMessage!(payload, { peerId: 'older' })).not.toThrow();
        }
        expect(action.send).not.toHaveBeenCalled();
        await session.leaveParty();
    });
});
