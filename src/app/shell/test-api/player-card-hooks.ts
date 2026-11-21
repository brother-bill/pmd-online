import type { PlayerCardOpenedBy } from '../../features/town/services/player-card/player-card.service';
import type { PlayerCardTarget } from '../../features/town/services/player-card/player-card-target';
import {
    gameToClientPoint,
    worldToGamePoint,
    type GameSize,
    type Point,
    type PointerCamera,
} from './dungeon-pointer-hooks';

/**
 * The two hooks behind the player card's e2e (parent #4541,
 * `zosma-party.spec.ts`): where a peer's ghost is on the PAGE, so a real
 * `page.mouse` click can land on it (`peerScreenPoint`), and what the card
 * that click opened says (`playerCard`).
 *
 * The projection is the dungeon hook's (`dungeon-pointer-hooks.ts`): world px
 * through the town map's main camera, then game px through the canvas's CSS
 * box, the inverse of what `DistrictScene.pointerWorld` does with a press.
 */

/** A drawn ghost's box in world px (`peer-ghosts.ts`'s `GhostBox`). */
export interface GhostBoxLike {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * What the hook reads off a live town map. `peerGhostBox` and `peerGhostAt`
 * are `DistrictScene`'s (protected there, read here as the test API reads
 * every scene), so a map that draws its ghosts its own way (the square's
 * `hubGhosts`) answers from its own.
 */
export interface PeerCardScene {
    readonly cameras: { readonly main: PointerCamera };
    readonly game: {
        readonly canvas: HTMLCanvasElement;
        readonly scale: GameSize;
    };
    peerGhostBox(peerId: string): GhostBoxLike | null;
    peerGhostAt(at: Point): string | null;
}

/** What `__pmdTestApi.peerScreenPoint(peerId)` answers. */
export interface PeerScreenPoint {
    /** Client px of the middle of the ghost's drawn body: what `page.mouse.click` takes. */
    readonly x: number;
    readonly y: number;
    /** The canvas is the topmost element there, so the press is the canvas's (`isWalkPress`), not a HUD panel's. */
    readonly onCanvas: boolean;
    /** The map's own hit test (`peerGhostAt`) names this peer at that point: a click there opens their card. */
    readonly onGhost: boolean;
}

/** Duck-typed: the current scene is a town map with ghosts to hit. */
export function isPeerCardScene(scene: unknown): scene is PeerCardScene {
    const candidate = scene as Partial<PeerCardScene> | null;
    return !!candidate && typeof candidate.peerGhostBox === 'function' && typeof candidate.peerGhostAt === 'function' &&
        !!candidate.cameras?.main && !!candidate.game?.canvas;
}

/**
 * The client px of `peerId`'s ghost, or null when there is none to click:
 * not drawn here, outside the main camera's view, or no canvas size to
 * scale through.
 */
export function readPeerScreenPoint(scene: PeerCardScene, peerId: string): PeerScreenPoint | null {
    const box = scene.peerGhostBox(peerId);
    if (!box) return null;
    const cam = scene.cameras.main;
    const canvas = scene.game.canvas;
    const client = canvas.getBoundingClientRect();
    const size = scene.game.scale;
    if (!(size.width > 0 && size.height > 0 && client.width > 0 && client.height > 0 && cam.zoom > 0)) return null;
    const world = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const game = worldToGamePoint(world, cam);
    if (game.x < cam.x || game.x >= cam.x + cam.width || game.y < cam.y || game.y >= cam.y + cam.height) return null;
    const point = gameToClientPoint(game, client, size);
    const top = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(point.x, point.y) : null;
    return { x: point.x, y: point.y, onCanvas: top === canvas, onGhost: scene.peerGhostAt(world) === peerId };
}

/** What `__pmdTestApi.playerCard()` answers. */
export interface PlayerCardReadout {
    /** A card is up (`PlayerCardService.target`). */
    readonly open: boolean;
    /** Whose card: their id here, their world id, and the name over their ghost. Null with no card. */
    readonly target: { peerId: string; worldPeerId: string | null; name: string } | null;
    /** A click or tap (`pointer`), or the walk-up press (`key`). */
    readonly openedBy: PlayerCardOpenedBy;
    /** Focus is inside the card, so its Escape and its buttons' keys reach it. */
    readonly focused: boolean;
    /** The card's popover is rendered with a box on the page. */
    readonly visible: boolean;
    /**
     * Its visible lines in order, each as one string: the heading, the team
     * line, rank and level, each record as "label: value", the friend
     * action's button or status, and Close.
     */
    readonly rows: readonly string[];
}

/** The card's own parts, in the order the template draws them. */
const ROW_SELECTOR = [
    '.name',
    '.team',
    '.rank-name',
    '.level',
    '.stat',
    'app-friend-action .action',
    'app-friend-action .status',
    'app-friend-action .reason',
    '.close',
].join(', ');

/** Shown on the page: it has a layout box. */
export function hasLayoutBox(element: Element): boolean {
    return element.getClientRects().length > 0;
}

function flat(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim();
}

function rowText(element: Element): string {
    const term = element.querySelector('dt');
    const value = element.querySelector('dd');
    if (term && value) return `${flat(term.textContent)}: ${flat(value.textContent)}`;
    return flat(element.textContent);
}

/**
 * The card as the player sees it. The popover is looked for in the whole
 * document, since on a portrait phone it renders into the band sheet's
 * overlay pane rather than under `app-player-card`.
 */
export function readPlayerCard(
    card: { target(): PlayerCardTarget | null; openedBy(): PlayerCardOpenedBy },
    doc: Document,
    shown: (element: Element) => boolean = hasLayoutBox,
): PlayerCardReadout {
    const target = card.target();
    const popovers = doc.querySelectorAll('lib-game-popover.player-card');
    const root = popovers.item(popovers.length - 1) as Element | null;
    const active = doc.activeElement;
    return {
        open: target !== null,
        target: target ? { peerId: target.peerId, worldPeerId: target.worldPeerId, name: target.presence.name } : null,
        openedBy: card.openedBy(),
        focused: !!root && !!active && root.contains(active),
        visible: !!root && shown(root),
        rows: root
            ? [...root.querySelectorAll(ROW_SELECTOR)].filter(shown).map(rowText).filter(text => text !== '')
            : [],
    };
}
