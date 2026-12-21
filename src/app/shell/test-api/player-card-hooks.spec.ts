import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PointerCamera } from './dungeon-pointer-hooks';
import {
    isPeerCardScene,
    readPeerScreenPoint,
    readPlayerCard,
    type GhostBoxLike,
    type PeerCardScene,
} from './player-card-hooks';
import type { PlayerCardTarget } from '../../features/town/services/player-card/player-card-target';

/**
 * `__pmdTestApi.peerScreenPoint(peerId)` and `__pmdTestApi.playerCard()`
 * (parent #4541), for `zosma-party.spec.ts`'s click on a peer's ghost. The
 * check that matters for the first is the round trip: the point it answers,
 * put back through what Phaser does with a press (canvas box → game px →
 * `getWorldPoint`), lands inside the ghost's box.
 */

function camera(over: Partial<PointerCamera> = {}): PointerCamera {
    return { x: 0, y: 0, width: 960, height: 540, scrollX: 0, scrollY: 0, zoom: 1, originX: 0.5, originY: 0.5, ...over };
}

function townScene(box: GhostBoxLike | null, cam = camera(), clientBox = new DOMRect(0, 0, 960, 540)) {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(clientBox);
    const peerGhostAt = vi.fn((at: { x: number; y: number }) =>
        box && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom ? 'peer-b' : null);
    const scene: PeerCardScene = {
        cameras: { main: cam },
        game: { canvas, scale: { width: 960, height: 540 } },
        peerGhostBox: (peerId: string) => (peerId === 'peer-b' ? box : null),
        peerGhostAt,
    };
    return { scene, canvas, peerGhostAt };
}

/** Phaser's way in: `ScaleManager.transformX/Y`, then `Camera.getWorldPoint`. */
function worldUnderClient(client: { x: number; y: number }, cam: PointerCamera, box: DOMRect, size: { width: number; height: number }) {
    const gx = (client.x - box.left) * (size.width / box.width);
    const gy = (client.y - box.top) * (size.height / box.height);
    const ox = cam.width * cam.originX;
    const oy = cam.height * cam.originY;
    return { x: (gx - cam.x - ox) / cam.zoom + ox + cam.scrollX, y: (gy - cam.y - oy) / cam.zoom + oy + cam.scrollY };
}

describe('peerScreenPoint', () => {
    afterEach(() => {
        delete (document as { elementFromPoint?: unknown }).elementFromPoint;
        vi.restoreAllMocks();
    });

    it('answers the middle of the ghost, which a press there maps back inside', () => {
        const box = { left: 600, top: 380, right: 632, bottom: 420 };
        const cam = camera({ zoom: 2.5, scrollX: 100, scrollY: 120 });
        const clientBox = new DOMRect(40, 20, 1280, 720);
        const { scene, canvas, peerGhostAt } = townScene(box, cam, clientBox);
        Object.defineProperty(document, 'elementFromPoint', { value: () => canvas, configurable: true });

        const point = readPeerScreenPoint(scene, 'peer-b');
        expect(point).toMatchObject({ onCanvas: true, onGhost: true });
        expect(peerGhostAt).toHaveBeenCalledWith({ x: 616, y: 400 });
        const back = worldUnderClient(point!, cam, clientBox, scene.game.scale);
        expect(back.x).toBeCloseTo(616, 6);
        expect(back.y).toBeCloseTo(400, 6);
    });

    it('says when a HUD panel is topmost at the point', () => {
        const { scene } = townScene({ left: 400, top: 200, right: 440, bottom: 240 });
        Object.defineProperty(document, 'elementFromPoint', { value: () => document.body, configurable: true });
        expect(readPeerScreenPoint(scene, 'peer-b')).toEqual({ x: 420, y: 220, onCanvas: false, onGhost: true });
    });

    it('is null with no ghost drawn, off camera, or with no canvas size', () => {
        expect(readPeerScreenPoint(townScene(null).scene, 'peer-b')).toBeNull();
        expect(readPeerScreenPoint(townScene({ left: 0, top: 0, right: 10, bottom: 10 }).scene, 'someone-else')).toBeNull();
        expect(readPeerScreenPoint(townScene({ left: 2000, top: 10, right: 2040, bottom: 50 }).scene, 'peer-b')).toBeNull();
        const flat = townScene({ left: 10, top: 10, right: 50, bottom: 50 }, camera(), new DOMRect(0, 0, 0, 540));
        expect(readPeerScreenPoint(flat.scene, 'peer-b')).toBeNull();
    });

    it('knows a town map from any other scene', () => {
        expect(isPeerCardScene(townScene(null).scene)).toBe(true);
        expect(isPeerCardScene({ cameras: { main: camera() }, game: { canvas: document.createElement('canvas') } })).toBe(false);
        expect(isPeerCardScene(null)).toBe(false);
    });
});

describe('playerCard', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    const target: PlayerCardTarget = {
        peerId: 'peer-b',
        worldPeerId: 'peer-b',
        partyMate: false,
        presence: { name: 'Calm Bulbasaur #9002', species: 'Bulbasaur', shiny: false, accessories: [], fit: {}, badge: '', rankTier: 2, level: 5, helper: false },
        figure: null,
    };

    function mountCard(): HTMLElement {
        const host = document.createElement('app-player-card');
        host.innerHTML = `
            <lib-game-popover class="player-card" tabindex="-1">
                <figure><figcaption class="species">Bulbasaur</figcaption></figure>
                <h2 class="name">Calm Bulbasaur #9002</h2>
                <p class="team">Rescue team: Team Leafage</p>
                <p class="rank"><span class="rank-name">Normal Rank</span><span class="level">Lv. 5</span></p>
                <dl class="stats">
                    <div class="stat"><dt>Dungeons cleared</dt><dd>3</dd></div>
                    <div class="stat hidden-row"><dt>Joined</dt><dd>October 2026</dd></div>
                </dl>
                <div class="actions">
                    <app-friend-action><button class="action">Add friend</button></app-friend-action>
                    <button class="close">Close</button>
                </div>
                <p class="notice" role="status"></p>
            </lib-game-popover>`;
        document.body.append(host);
        return host;
    }

    const service = (open: PlayerCardTarget | null) => ({ target: () => open, openedBy: () => 'pointer' as const });

    it('reads whose card it is and its visible lines, in order', () => {
        mountCard();
        const shown = (element: Element) => !element.classList.contains('hidden-row');
        expect(readPlayerCard(service(target), document, shown)).toEqual({
            open: true,
            target: { peerId: 'peer-b', worldPeerId: 'peer-b', name: 'Calm Bulbasaur #9002' },
            openedBy: 'pointer',
            focused: false,
            visible: true,
            rows: [
                'Calm Bulbasaur #9002',
                'Rescue team: Team Leafage',
                'Normal Rank',
                'Lv. 5',
                'Dungeons cleared: 3',
                'Add friend',
                'Close',
            ],
        });
    });

    it('is focused while focus is anywhere inside the card', () => {
        const host = mountCard();
        const popover = host.querySelector<HTMLElement>('lib-game-popover')!;
        popover.focus();
        expect(readPlayerCard(service(target), document, () => true).focused).toBe(true);
        host.querySelector<HTMLElement>('.close')!.focus();
        expect(readPlayerCard(service(target), document, () => true).focused).toBe(true);
        host.querySelector<HTMLElement>('.close')!.blur();
        expect(readPlayerCard(service(target), document, () => true).focused).toBe(false);
    });

    it('is closed and empty with no card up', () => {
        expect(readPlayerCard(service(null), document)).toEqual({
            open: false, target: null, openedBy: 'pointer', focused: false, visible: false, rows: [],
        });
    });
});
