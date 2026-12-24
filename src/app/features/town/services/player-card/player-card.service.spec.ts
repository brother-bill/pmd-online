import { describe, expect, it, vi } from 'vitest';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { PlayerCardService } from './player-card.service';
import { ownCardTargetOf, playerCardTargetOf } from './player-card-target';
import type { PlayerCardTarget } from './player-card-target';

const TARGET: PlayerCardTarget = {
    peerId: 'p1',
    worldPeerId: 'w1',
    partyMate: false,
    presence: { name: 'Team Ember', species: 'Charmander', shiny: false, accessories: ['straw-hat'], fit: {}, badge: '', rankTier: 2, level: 9, helper: false },
    figure: null,
};

const PEER: PeerPresence = {
    peerId: 'p1', name: 'Team Ember', species: 'Charmander', badge: '⭐',
    floor: 0, hp: 10, maxHp: 10, x: 0, y: 0, lastSeen: 0,
};

describe('PlayerCardService', () => {
    it('opens, numbers each opening, and closes', () => {
        const card = new PlayerCardService();
        expect(card.isOpen()).toBe(false);
        const first = card.open(TARGET);
        expect(card.target()).toEqual(TARGET);
        expect(card.opening()).toBe(first);
        const second = card.open({ ...TARGET, peerId: 'p2' });
        expect(second).toBeGreaterThan(first);
        expect(card.target()?.peerId).toBe('p2');
        card.close();
        expect(card.target()).toBeNull();
    });

    it('a stale opening closes nothing and publishes nothing', () => {
        const card = new PlayerCardService();
        const first = card.open(TARGET);
        const second = card.open({ ...TARGET, peerId: 'p2' });
        card.setFigure(first, 'data:image/png;base64,old');
        card.setAnchor(first, { left: 1, top: 2, right: 3, bottom: 4 });
        card.close(first);
        expect(card.target()).toEqual({ ...TARGET, peerId: 'p2' });
        expect(card.anchor()).toBeNull();
        card.setFigure(second, 'data:image/png;base64,new');
        card.setAnchor(second, { left: 1, top: 2, right: 3, bottom: 4 });
        expect(card.target()?.figure).toBe('data:image/png;base64,new');
        expect(card.anchor()).toEqual({ left: 1, top: 2, right: 3, bottom: 4 });
        card.close(second);
        expect(card.isOpen()).toBe(false);
        expect(card.anchor()).toBeNull();
    });

    it('records how each opening was made, a key press by default', () => {
        const card = new PlayerCardService();
        card.open(TARGET);
        expect(card.openedBy()).toBe('key');
        card.open(TARGET, 'pointer');
        expect(card.openedBy()).toBe('pointer');
        card.open(TARGET, 'key');
        expect(card.openedBy()).toBe('key');
    });

    it('keeps the same anchor object while the box does not move', () => {
        const card = new PlayerCardService();
        const opening = card.open(TARGET);
        card.setAnchor(opening, { left: 1, top: 2, right: 3, bottom: 4 });
        const before = card.anchor();
        card.setAnchor(opening, { left: 1, top: 2, right: 3, bottom: 4 });
        expect(card.anchor()).toBe(before);
    });

    it('holds the map\'s input for as long as any card is up, however it was opened (owner 2026-12-06)', () => {
        const card = new PlayerCardService();
        expect(card.capturesInput()).toBe(false);
        card.open(TARGET, 'pointer');
        expect(card.capturesInput()).toBe(true);
        card.close();
        expect(card.capturesInput()).toBe(false);
        card.open(TARGET, 'key');
        expect(card.capturesInput()).toBe(true);
        card.close();
        expect(card.capturesInput()).toBe(false);
    });

    it('holds its own copy of the target', () => {
        const card = new PlayerCardService();
        const accessories = ['straw-hat'];
        card.open({ ...TARGET, presence: { ...TARGET.presence, accessories } });
        accessories.push('bow');
        expect(card.target()?.presence.accessories).toEqual(['straw-hat']);
    });
});

describe('playerCardTargetOf', () => {
    const session = (party: boolean, world: boolean) => ({ isPartyPeer: () => party, inWorld: () => world });

    it('reads the presence row through its parsers, with no figure yet', () => {
        expect(playerCardTargetOf(session(true, false), { ...PEER, shiny: 1, accessories: 'not-a-hat', rankTier: 4, level: 20 })).toEqual({
            peerId: 'p1',
            worldPeerId: null,
            partyMate: true,
            presence: { name: 'Team Ember', species: 'Charmander', shiny: true, accessories: [], fit: {}, badge: '⭐', rankTier: 4, level: 20, helper: false },
            figure: null,
        });
    });

    it("carries the leader's alternate colors and spots off the presence row", () => {
        const looks = (more: object) => playerCardTargetOf(session(true, false), { ...PEER, ...more }).presence.looks;
        expect(looks({ lk: 1 })).toEqual({ look: 1 });
        expect(looks({ species: 'Spinda', sp: 77 })).toEqual({ spotSeed: 77 });
        expect(looks({ lk: 0, sp: 0 })).toBeUndefined();
    });

    it('reads the Helper badge as worn only for presence helper 1 (#5812)', () => {
        expect(playerCardTargetOf(session(false, true), { ...PEER, helper: 1 }).presence.helper).toBe(true);
        expect(playerCardTargetOf(session(false, true), { ...PEER, helper: 0 }).presence.helper).toBe(false);
        // An older peer sends none.
        expect(playerCardTargetOf(session(false, true), PEER).presence.helper).toBe(false);
    });

    it('an older peer with no tier or level reads as null', () => {
        const target = playerCardTargetOf(session(true, false), PEER);
        expect(target.presence.rankTier).toBeNull();
        expect(target.presence.level).toBeNull();
        expect(target.presence.shiny).toBe(false);
    });

    it('reads a peer\'s nudges out of the look string, never a nudge for an unworn slot (parent #7316)', () => {
        const target = playerCardTargetOf(session(false, true), { ...PEER, accessories: 'straw-hat,hat_2_-1_b_r15,face_1_1' });
        expect(target.presence.accessories).toEqual(['straw-hat']);
        expect(target.presence.fit).toEqual({ hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } });
        // A legacy string has none.
        expect(playerCardTargetOf(session(false, true), { ...PEER, accessories: 'straw-hat' }).presence.fit).toEqual({});
    });

    it('a party-mate\'s world id is their wid; a stranger\'s is their own id, in a world', () => {
        expect(playerCardTargetOf(session(true, true), { ...PEER, wid: 'w-9' }).worldPeerId).toBe('w-9');
        expect(playerCardTargetOf(session(true, true), { ...PEER, wid: '' }).worldPeerId).toBeNull();
        expect(playerCardTargetOf(session(false, true), PEER).worldPeerId).toBe('p1');
        expect(playerCardTargetOf(session(false, false), PEER).worldPeerId).toBeNull();
    });

    it('marks a party-room peer as a party-mate, and a stranger as not (#6461: no Invite or Mute & hide on a party-mate)', () => {
        expect(playerCardTargetOf(session(true, true), { ...PEER, wid: 'w-9' }).partyMate).toBe(true);
        expect(playerCardTargetOf(session(true, false), PEER).partyMate).toBe(true);
        expect(playerCardTargetOf(session(false, true), PEER).partyMate).toBe(false);
    });
});

describe('the player\'s own card (#4561)', () => {
    const OWN: PlayerCardTarget = { ...TARGET, peerId: 'self', worldPeerId: null, own: { rosterId: 'r1', origin: null }, presence: { ...TARGET.presence, accessories: [] } };
    const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
    const HAT_NUDGE = { x: 2, y: -1, rotation: 15, layer: 'behind' } as const;
    const FACE_NUDGE = { x: 1, y: 1, rotation: 0, layer: 'auto' } as const;

    /** A figure source whose draws the test settles by hand, in any order. */
    function deferredSource() {
        const draws: { ids: readonly string[]; resolve: (figure: string | null) => void }[] = [];
        const source = vi.fn((ids: readonly string[]) => new Promise<string | null>(resolve => draws.push({ ids, resolve })));
        return { source, draws };
    }

    it('reads the own presence row, with the leader\'s species and coat, and no world id', () => {
        const target = ownCardTargetOf(
            { ...PEER, peerId: 'self', accessories: 'straw-hat,nope', rankTier: 4, level: 20 },
            { rosterId: 'r1', species: 'Eevee', shiny: true },
        );
        expect(target).toEqual({
            peerId: 'self',
            worldPeerId: null,
            partyMate: false,
            presence: { name: 'Team Ember', species: 'Eevee', shiny: true, accessories: ['straw-hat'], fit: {}, badge: '⭐', rankTier: 4, level: 20, helper: false },
            figure: null,
            own: { rosterId: 'r1', origin: null },
        });
    });

    it("carries the own leader's arrived form and look", () => {
        const looks = { arrivedAs: { name: 'Unown-B' } };
        expect(ownCardTargetOf({ ...PEER, peerId: 'self' }, { rosterId: 'r1', species: 'Unown', shiny: false, looks }).presence.looks).toEqual(looks);
    });

    it('reads the own nudges off the own presence row (parent #7316)', () => {
        const target = ownCardTargetOf(
            { ...PEER, peerId: 'self', accessories: 'straw-hat,gold-pendant,neck_0_3' },
            { rosterId: 'r1', species: 'Eevee', shiny: false },
        );
        expect(target.presence.accessories).toEqual(['straw-hat', 'gold-pendant']);
        expect(target.presence.fit).toEqual({ neck: { x: 0, y: 3, rotation: 0, layer: 'auto' } });
    });

    it('carries the own leader\'s roster origin, so the own card can mark one caught in Cobblemon', () => {
        const target = ownCardTargetOf({ ...PEER, peerId: 'self' }, { rosterId: 'r1', species: 'Pikachu', shiny: false, origin: 'minecraft' });
        expect(target.own).toEqual({ rosterId: 'r1', origin: 'minecraft' });
    });

    it('draws the first figure through the source it was opened with', async () => {
        const card = new PlayerCardService();
        const source = vi.fn(async (ids: readonly string[]) => `fig:${ids.join(',')}`);
        card.open({ ...OWN, presence: { ...OWN.presence, accessories: ['straw-hat'] } }, 'key', source);
        expect(source).toHaveBeenCalledWith(['straw-hat'], {});
        await flush();
        expect(card.target()?.figure).toBe('fig:straw-hat');
    });

    it('draws the figure with the look\'s nudges, and holds its own copy of them (parent #7316)', async () => {
        const card = new PlayerCardService();
        const source = vi.fn(async (_ids: readonly string[], _fit: AccessoryFit) => 'fig');
        const fit: AccessoryFit = { hat: HAT_NUDGE };
        card.open({ ...OWN, presence: { ...OWN.presence, accessories: ['straw-hat'], fit } }, 'key', source);
        expect(source).toHaveBeenCalledExactlyOnceWith(['straw-hat'], { hat: HAT_NUDGE });
        fit.face = FACE_NUDGE;
        expect(card.target()?.presence.fit).toEqual({ hat: HAT_NUDGE });
        await flush();
    });

    it('a preview keeps the saved nudge of each slot still worn and drops an emptied slot\'s, as a save does (parent #7316)', async () => {
        const card = new PlayerCardService();
        const source = vi.fn(async (_ids: readonly string[], _fit: AccessoryFit) => 'fig');
        const opening = card.open(
            { ...OWN, presence: { ...OWN.presence, accessories: ['straw-hat', 'monocle'], fit: { hat: HAT_NUDGE, face: FACE_NUDGE } } },
            'key',
            source,
        );
        // The hat swapped for another keeps its nudge; the monocle taken off loses its own.
        card.previewLook(opening, ['top-hat']);
        expect(card.target()?.presence.fit).toEqual({ hat: HAT_NUDGE });
        expect(source).toHaveBeenLastCalledWith(['top-hat'], { hat: HAT_NUDGE });
        // Putting a face piece back on does not bring the dropped nudge back.
        card.previewLook(opening, ['top-hat', 'sunglasses']);
        expect(card.target()?.presence.fit).toEqual({ hat: HAT_NUDGE });
        // A look given with its nudges (a failed save putting the saved one back) wears them.
        card.previewLook(opening, ['straw-hat', 'monocle'], { hat: HAT_NUDGE, face: FACE_NUDGE });
        expect(card.target()?.presence.fit).toEqual({ hat: HAT_NUDGE, face: FACE_NUDGE });
        expect(source).toHaveBeenLastCalledWith(['straw-hat', 'monocle'], { hat: HAT_NUDGE, face: FACE_NUDGE });
        await flush();
    });

    it('a preview says what is worn at once, keeps the last figure until the new one is drawn, and the newest draw wins', async () => {
        const card = new PlayerCardService();
        const { source, draws } = deferredSource();
        const opening = card.open(OWN, 'key', source);
        draws[0].resolve('fig:bare');
        await flush();
        card.previewLook(opening, ['straw-hat']);
        card.previewLook(opening, ['top-hat']);
        expect(card.target()?.presence.accessories).toEqual(['top-hat']);
        expect(card.target()?.figure).toBe('fig:bare');
        // The newer draw lands first; the older one, landing late, is dropped.
        draws[2].resolve('fig:top-hat');
        await flush();
        draws[1].resolve('fig:straw-hat');
        await flush();
        expect(card.target()?.figure).toBe('fig:top-hat');
    });

    it('a draw that fails, or throws, is no figure (the card shows the portrait)', async () => {
        const card = new PlayerCardService();
        const opening = card.open(OWN, 'key', async () => 'fig:bare');
        await flush();
        expect(card.target()?.figure).toBe('fig:bare');
        const failing = card.open(OWN, 'key', async () => {
            throw new Error('no renderer');
        });
        await flush();
        expect(card.target()?.figure).toBeNull();
        card.previewLook(opening, ['straw-hat']);
        expect(card.target()?.presence.accessories).toEqual([]);
        card.close(failing);
    });

    it('a peer\'s card cannot be previewed, and a closed card drops a draw still in flight', async () => {
        const card = new PlayerCardService();
        const peer = card.open(TARGET, 'key');
        card.previewLook(peer, []);
        expect(card.target()?.presence.accessories).toEqual(['straw-hat']);

        const { source, draws } = deferredSource();
        const own = card.open(OWN, 'key', source);
        card.close(own);
        draws[0].resolve('fig:late');
        await flush();
        expect(card.target()).toBeNull();
    });

    it('an opening may ask for Edit look (Smeargle\'s studio): own cards only, that opening only', () => {
        const card = new PlayerCardService();
        card.open(OWN, 'key', undefined, { editLook: true });
        expect(card.opensInLook()).toBe(true);
        card.open(OWN, 'key');
        expect(card.opensInLook()).toBe(false);
        card.open(TARGET, 'key', undefined, { editLook: true });
        expect(card.opensInLook()).toBe(false);
        card.open(OWN, 'key', undefined, { editLook: true });
        card.close();
        expect(card.opensInLook()).toBe(false);
    });

    it('copies the own field, so a caller\'s object never moves the card', () => {
        const card = new PlayerCardService();
        const mine = { ...OWN, own: { rosterId: 'r1', origin: null } };
        card.open(mine);
        mine.own.rosterId = 'r2';
        expect(card.target()?.own).toEqual({ rosterId: 'r1', origin: null });
    });
});
