import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { Direction8 } from '../../../../shared/types/grid';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { HubWorldScene } from './hub-world.scene';

/**
 * Zosma's Square draws only the ghosts near the camera's view (#5460 step 2,
 * doc 50 §5.3). Everyone in the room is still held and moved; a ghost out of
 * view is hidden and inactive (Phaser does not step its animation), and the
 * frame loop neither animates, y-sorts nor re-labels it. Coming back, it shows
 * its current walk or idle and label on that frame.
 */

class FakeObject {
    x = 0;
    y = 0;
    depth = 0;
    visible = true;
    active = true;
    text = '';
    setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
    setDepth(depth: number) { this.depth = depth; return this; }
    setVisible(visible: boolean) { this.visible = visible; return this; }
    setActive(active: boolean) { this.active = active; return this; }
    setText(text: string) { this.text = text; return this; }
    setColor() { return this; }
    getBounds() { return { x: this.x - 8, y: this.y - 24, width: 16, height: 24 }; }
    destroy() {}
}

interface Sample { x: number; y: number; moving: boolean; dir: Direction8 | undefined; dx: number; dy: number }

interface CullDouble {
    syncPresence(): void;
    debugGhosts(): { peerId: string; inView: boolean }[];
    peerGhostAt(at: { x: number; y: number }): string | null;
    peerGhostsStanding(): { peerId: string }[];
}

function square() {
    // The camera's view: x 0..320, y 0..180 (zoom 3 over a third of the map).
    const view = { x: 0, y: 0, width: 320, height: 180 };
    let sample: Sample = { x: 100, y: 100, moving: false, dir: 'down', dx: 0, dy: 0 };
    const sprite = new FakeObject();
    const shadow = new FakeObject();
    const label = new FakeObject();
    label.text = 'Friend';
    const hat = new FakeObject();
    const driver = {
        playWalk: vi.fn(), setIdle: vi.fn(), playAttack: vi.fn(), playNamed: vi.fn(),
        resolveAttackAnim: vi.fn(() => 'Attack'),
        accessoryImages: () => [hat],
        getAccessories: () => ['straw-hat'],
    };
    const ghost = {
        species: 'Pikachu', identity: 'Pikachu', sprite, shadow, label, labelView: { text: 'Friend', colour: '#ffffff' }, driver,
        track: { sample: () => sample },
        lastSeen: 1, accessories: 'straw-hat', labelAt: 0,
        walking: false, flourishUntil: 0, direction: 'down' as Direction8, fs: 0,
        inView: true, shadowShown: false,
    };
    const peer = { peerId: 'peer', name: 'Friend' } as PeerPresence;
    const labelFor = { text: 'Friend' };
    const double = Object.assign(Object.create(HubWorldScene.prototype) as CullDouble, {
        session: { hasCompany: () => true, updateLocalStatus: vi.fn() },
        reconcileHubGhosts: () => undefined,
        cameras: { main: { worldView: view } },
        hubGhosts: new Map([['peer', ghost]]),
        hubGhostsWanted: new Map([['peer', peer]]),
        hubGhostLabel: () => ({ text: labelFor.text, colour: '#ffffff' }),
        // Nothing is sent: the walker is not built.
        lastHubPresenceSync: Number.MAX_SAFE_INTEGER,
        player: undefined,
    });
    const at = (next: Partial<Sample>) => { sample = { ...sample, ...next }; };
    return { double, ghost, sprite, shadow, label, hat, driver, at, labelFor };
}

const farOff = 320 + BALANCE.townGhostCullMarginPx + BALANCE.townGhostCullHysteresisPx + 50;

describe('HubWorldScene: ghosts out of the camera view are held, not drawn', () => {
    it('a ghost in view is drawn, animated and y-sorted as before', () => {
        const { double, sprite, driver, at } = square();
        at({ moving: true, dir: 'right' });
        double.syncPresence();
        expect(sprite.visible && sprite.active).toBe(true);
        expect(driver.playWalk).toHaveBeenCalledWith('right');
        expect(sprite.depth).not.toBe(0);
        expect(double.debugGhosts()[0].inView).toBe(true);
    });

    it('leaving the view: hidden, inactive, and neither animated nor sorted while it walks out there', () => {
        const { double, ghost, sprite, shadow, label, hat, driver, at } = square();
        double.syncPresence();
        driver.setIdle.mockClear();
        at({ x: farOff, moving: true, dir: 'right' });
        double.syncPresence();
        expect([sprite.visible, shadow.visible, label.visible, hat.visible]).toEqual([false, false, false, false]);
        expect([sprite.active, shadow.active]).toEqual([false, false]);
        const depth = sprite.depth;
        at({ x: farOff + 40, y: 120, moving: true, dir: 'down-right' });
        double.syncPresence();
        // Still moved: where it is decides when it comes back.
        expect(sprite.x).toBe(farOff + 40);
        expect(label.x).toBe(farOff + 40);
        expect(driver.playWalk).not.toHaveBeenCalled();
        expect(driver.setIdle).not.toHaveBeenCalled();
        expect(sprite.depth).toBe(depth);
        // Held: the roster still has them; only the drawing stopped.
        expect(double.debugGhosts()).toEqual([expect.objectContaining({ peerId: 'peer', inView: false })]);
        expect(ghost.walking).toBe(false);
    });

    it('a ghost out of view drops out of the player card hit test and the walk-up list', () => {
        const { double, at } = square();
        at({ x: farOff });
        double.syncPresence();
        expect(double.peerGhostAt({ x: farOff, y: 90 })).toBeNull();
        expect(double.peerGhostsStanding()).toEqual([]);
        at({ x: 100 });
        double.syncPresence();
        expect(double.peerGhostAt({ x: 100, y: 90 })).toBe('peer');
        expect(double.peerGhostsStanding()).toEqual([expect.objectContaining({ peerId: 'peer' })]);
    });

    it('coming back: drawn at once in its current walk and facing, with a fresh label', () => {
        const { double, ghost, sprite, shadow, label, driver, at, labelFor } = square();
        double.syncPresence();
        at({ x: farOff });
        double.syncPresence();
        // Out there it turned and stopped, joined our party: nothing was redrawn.
        labelFor.text = '★ Friend';
        driver.playWalk.mockClear();
        driver.setIdle.mockClear();
        at({ x: 200, moving: true, dir: 'left' });
        double.syncPresence();
        expect([sprite.visible, sprite.active, shadow.active, label.visible]).toEqual([true, true, true, true]);
        expect(driver.playWalk).toHaveBeenCalledExactlyOnceWith('left');
        expect(label.text).toBe('★ Friend');
        expect(sprite.depth).not.toBe(0);
        expect(ghost.inView).toBe(true);
    });

    it('coming back in the facing and pose it was hidden in still replays it, never the stale frame', () => {
        const { double, driver, at } = square();
        double.syncPresence();
        at({ x: farOff });
        double.syncPresence();
        driver.setIdle.mockClear();
        at({ x: 100 });
        double.syncPresence();
        // updateHubGhostAnimation alone would see no change and play nothing.
        expect(driver.setIdle).toHaveBeenCalledExactlyOnceWith('down');
    });

    it("puts the shadow back as the driver left it: a shadow the driver had not shown stays hidden", () => {
        const { double, shadow, at } = square();
        shadow.visible = false;
        double.syncPresence();
        at({ x: farOff });
        double.syncPresence();
        at({ x: 100 });
        double.syncPresence();
        expect(shadow.visible).toBe(false);
    });

    it('a shadow the driver shows while the ghost is out of view stays hidden until it is back', () => {
        const { double, shadow, at } = square();
        shadow.visible = false;
        double.syncPresence();
        at({ x: farOff });
        double.syncPresence();
        shadow.visible = true;
        double.syncPresence();
        expect(shadow.visible).toBe(false);
        at({ x: 100 });
        double.syncPresence();
        expect(shadow.visible).toBe(true);
    });

    it('on the edge, the hysteresis band keeps it drawn', () => {
        const { double, sprite, at } = square();
        double.syncPresence();
        at({ x: 320 + BALANCE.townGhostCullMarginPx + BALANCE.townGhostCullHysteresisPx / 2 });
        double.syncPresence();
        expect(sprite.visible).toBe(true);
    });

    it('a move flourish out of view is not played', () => {
        const { double, driver, at } = square();
        at({ x: farOff });
        double.syncPresence();
        (double as unknown as { playGhostEmote(peerId: string, move: string): void }).playGhostEmote('peer', 'Tackle');
        expect(driver.playAttack).not.toHaveBeenCalled();
    });
});
