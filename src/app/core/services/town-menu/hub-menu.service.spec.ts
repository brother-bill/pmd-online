import { describe, expect, it, vi } from 'vitest';
import { HubMenuService } from './hub-menu.service';

/**
 * The Tab menu's own-card hook (#4561): a town map registers how to put up
 * the player's own card, and Friends → Your card calls it. Released by
 * identity, because a Phaser handoff creates the next map before it shuts
 * the last one down.
 */
describe('HubMenuService — the own-card opener', () => {
    it('opens nothing, and says so, with no map registered', () => {
        const menu = new HubMenuService();
        expect(menu.canOpenOwnCard()).toBe(false);
        expect(menu.openOwnCard()).toBe(false);
    });

    it('calls the registered map, until it lets go', () => {
        const menu = new HubMenuService();
        const open = vi.fn(() => true);
        const release = menu.setOwnCardOpener(open);
        expect(menu.canOpenOwnCard()).toBe(true);
        expect(menu.openOwnCard()).toBe(true);
        expect(open).toHaveBeenCalledOnce();
        release();
        expect(menu.canOpenOwnCard()).toBe(false);
        expect(menu.openOwnCard()).toBe(false);
    });

    it('the outgoing map letting go never drops the incoming one', () => {
        const menu = new HubMenuService();
        const releaseOld = menu.setOwnCardOpener(() => true);
        const incoming = vi.fn(() => true);
        menu.setOwnCardOpener(incoming);
        releaseOld();
        expect(menu.canOpenOwnCard()).toBe(true);
        menu.openOwnCard();
        expect(incoming).toHaveBeenCalledOnce();
    });
});

describe('HubMenuService — a peer card from outside the map (the chat line menu, owner 2026-12-10)', () => {
    it('opens nothing until a map registers, and asks the map who is standing there', () => {
        const menu = new HubMenuService();
        expect(menu.canOpenPeerCard('w-a')).toBe(false);
        expect(menu.openPeerCard('w-a')).toBe(false);
        const open = vi.fn((peerId: string) => peerId === 'w-a');
        const release = menu.setPeerCardOpener({ has: peerId => peerId === 'w-a', open });
        expect(menu.canOpenPeerCard('w-a')).toBe(true);
        expect(menu.canOpenPeerCard('w-gone')).toBe(false);
        expect(menu.openPeerCard('w-a')).toBe(true);
        expect(open).toHaveBeenCalledWith('w-a');
        release();
        expect(menu.canOpenPeerCard('w-a')).toBe(false);
    });

    it('the outgoing map letting go never drops the incoming one', () => {
        const menu = new HubMenuService();
        const releaseOld = menu.setPeerCardOpener({ has: () => false, open: () => false });
        menu.setPeerCardOpener({ has: () => true, open: () => true });
        releaseOld();
        expect(menu.canOpenPeerCard('w-a')).toBe(true);
    });
});
