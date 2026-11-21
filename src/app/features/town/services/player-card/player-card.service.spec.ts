import { describe, expect, it } from 'vitest';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { PlayerCardService } from './player-card.service';
import { playerCardTargetOf } from './player-card-target';
import type { PlayerCardTarget } from './player-card-target';

const TARGET: PlayerCardTarget = {
    peerId: 'p1',
    worldPeerId: 'w1',
    presence: { name: 'Team Ember', species: 'Charmander', shiny: false, accessories: ['straw-hat'], badge: '', rankTier: 2, level: 9 },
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

    it('captures input only while a card is up and holds focus', () => {
        const card = new PlayerCardService();
        card.setCapturesInput(true);
        expect(card.capturesInput()).toBe(false);
        card.open(TARGET);
        expect(card.capturesInput()).toBe(false);
        card.setCapturesInput(true);
        expect(card.capturesInput()).toBe(true);
        card.close();
        expect(card.capturesInput()).toBe(false);
        // A new card starts unfocused: the card takes focus on `opening`, then says so.
        card.open(TARGET);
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
            presence: { name: 'Team Ember', species: 'Charmander', shiny: true, accessories: [], badge: '⭐', rankTier: 4, level: 20 },
            figure: null,
        });
    });

    it('an older peer with no tier or level reads as null', () => {
        const target = playerCardTargetOf(session(true, false), PEER);
        expect(target.presence.rankTier).toBeNull();
        expect(target.presence.level).toBeNull();
        expect(target.presence.shiny).toBe(false);
    });

    it('a party-mate\'s world id is their wid; a stranger\'s is their own id, in a world', () => {
        expect(playerCardTargetOf(session(true, true), { ...PEER, wid: 'w-9' }).worldPeerId).toBe('w-9');
        expect(playerCardTargetOf(session(true, true), { ...PEER, wid: '' }).worldPeerId).toBeNull();
        expect(playerCardTargetOf(session(false, true), PEER).worldPeerId).toBe('p1');
        expect(playerCardTargetOf(session(false, false), PEER).worldPeerId).toBeNull();
    });
});
