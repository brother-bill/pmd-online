import { NEVER } from 'rxjs';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { ACCESSORY_FIT_FACINGS } from '@singularity/pmd-contracts';
import type { AccessoryFit } from '@singularity/pmd-contracts';

import { formatAccessoryLook } from '../../../../shared/config/accessories.config';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { ClickWalk } from '../../../../core/scenes/district-kit/click-walk';
import { PROMPT_LIFT_PX } from '../../../../core/scenes/district-kit/district-map';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { RestaurantScene } from '../../../restaurant/scenes/restaurant.scene';
import { spriteVariantFor, spriteVariantKey } from '../../../../shared/lib/sprites/sprite-variant';
import { PlayerCardService } from '../../services/player-card/player-card.service';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { SQUARE_STATIONS } from '../hub-world/square-stations';
import { LandingScene } from './landing.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { GuildHallScene } from './guild-hall.scene';
import { GUILD_BANNER_POI, cornerGuildmateKey } from './guild-corner-layer';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import { setVirtualButton, setVirtualPadEnabled } from '../../../../shared/lib/input/virtual-pad';
import { ghostAtPoint, drawnGhostBox } from './peer-ghosts';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { GhostSprite } from './peer-ghosts';

/**
 * The player card, the town map's half (parent #4541): a click, a tap or
 * `[E]` on another player's ghost opens their card and never walks; a click
 * beside them still walks; the card closes when they leave, are muted, or
 * the map shuts down. Driven through the real `DistrictScene` methods on a
 * prototype stand-in, as `district-click-walk.spec.ts` is.
 */

const START = { x: 450, y: 200 };
/** A peer standing on the lawn, their body drawn 32×40 round their feet. */
const FRIEND: PeerPresence = {
    peerId: 'friend', name: 'Team Ember', species: 'Charmander', badge: '⭐', rankTier: 3, level: 12,
    shiny: 1, accessories: 'nope-not-a-hat', wid: 'w-friend',
    floor: 0, hp: 10, maxHp: 10, x: 450, y: 450, lastSeen: 0,
};

interface FakeGhost extends GhostSprite {
    visible: boolean;
    active: boolean;
    getBounds(): { x: number; y: number; width: number; height: number };
}

function ghostSprite(at: { x: number; y: number }, depth = 1): FakeGhost {
    const sprite: FakeGhost = {
        x: at.x, y: at.y, depth, visible: true, active: true,
        setPosition: (x: number, y: number) => Object.assign(sprite, { x, y }),
        setAlpha: () => sprite, setScale: () => sprite, setDepth: () => sprite, destroy: () => sprite,
        getBounds: () => ({ x: sprite.x - 16, y: sprite.y - 32, width: 32, height: 40 }),
    };
    return sprite;
}

function standIn(options: { proto?: object; peers?: PeerPresence[]; stations?: { key: string; x: number; y: number }[] } = {}) {
    const proto = options.proto ?? GuildGroundsScene.prototype;
    const sprite = { ...START };
    const peers = [...(options.peers ?? [FRIEND])];
    const ghosts = new Map<string, FakeGhost>(peers.map(peer => [peer.peerId, ghostSprite(peer)]));
    const labels = new Map<string, { y: number; displayHeight: number }>(
        peers.map(peer => [peer.peerId, { y: peer.y - 26, displayHeight: 10 }]),
    );
    const card = new PlayerCardService();
    const company = { on: true };
    const muted = new Set<string>();
    const loadPokemon = vi.fn(async () => undefined);
    const scene = Object.assign(Object.create(proto), {
        scene: { isActive: () => true },
        ambienceSettings: { mouseWalk: () => true },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
        add: { graphics: () => ({ setDepth() { return this; }, setPosition() { return this; }, fillStyle() { return this; }, fillEllipse() { return this; }, lineStyle() { return this; }, strokeEllipse() { return this; }, destroy: vi.fn() }) },
        descriptor: NORTH_DESCRIPTOR,
        stationNpcs: new Map(),
        exitSignsHere: [],
        map: { widthPx: 912, heightPx: 696 },
        obstacles: {},
        player: { sprite, inputLocked: false, face: vi.fn() },
        stageGround: () => stageGround({ width: 912, height: 696, colliders: [], home: { x: sprite.x, y: sprite.y } }),
        effectiveReducedMotion: () => true,
        dialogService: { hasOpenDialogs: () => false },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        chatCapture: { inputCaptured: () => false, isMuted: (name: string) => muted.has(name) },
        chat: { inputCaptured: () => false },
        gallery: { open: () => false },
        layout: { gateTrigger: null },
        selectOpen: false,
        departing: false,
        dialogBusy: false,
        cutsceneFlag: false,
        playerCard: card,
        // A class field, so the prototype stand-in states it.
        ownCardAsk: 0,
        pokemonLoader: { loadPokemon },
        session: { hasCompany: () => company.on, isPartyPeer: (id: string) => id === 'friend', inWorld: () => true },
        peersHere: () => peers,
        districtStations: () => [],
        interactables: {
            bodyOf: () => undefined,
            get: () => undefined,
            targets: () => (options.stations ?? []).map(station => ({ ...station })),
        },
        // The district's ghost layer, as `PeerGhostLayer` answers: the same hit rule.
        ghostLayer: {
            bodyAt: (at: { x: number; y: number }) => ghostAtPoint(at, ghosts),
            boxOf: (peerId: string) => {
                const ghost = ghosts.get(peerId);
                return ghost ? drawnGhostBox(ghost) : null;
            },
            standing: () => [...ghosts].map(([peerId, ghost]) => ({ peerId, x: ghost.x, y: ghost.y })),
            labelTop: (peerId: string) => {
                const label = labels.get(peerId);
                return label ? label.y - label.displayHeight : null;
            },
            reset: vi.fn(),
        },
        openStation: vi.fn(async () => undefined),
        cameras: { main: { worldView: { x: 0, y: 0, width: 912, height: 696 }, x: 0, y: 0, width: 912, height: 696 } },
        game: { canvas: { getBoundingClientRect: () => ({ left: 100, top: 50, width: 1824, height: 1392 }) } },
        scale: { width: 912, height: 696 },
        inputDevice: { worldPrompt: (text: string) => `[E] ${text}` },
        trans: { instant: (key: string) => key },
        interactPrompt: {
            text: '',
            visible: false,
            setText(text: string) { this.text = text; return this; },
            setVisible(visible: boolean) { this.visible = visible; return this; },
        },
        followPrompt: () => undefined,
        announceExitPrompt: () => undefined,
        nearestExitTarget: () => null,
        nearestTarget: null,
        promptAnchor: null,
    });
    const call = <T = unknown>(method: string, ...args: unknown[]) =>
        (Reflect.get(proto, method) as (...a: unknown[]) => T).call(scene, ...args);
    return { scene, sprite, peers, ghosts, card, company, muted, loadPokemon, call };
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * What each figure the map draws is dressed in (`snapshotFigure`'s
 * `driver.setAccessories`), on a sheet that loads: the driver is stood in
 * for up to the dressing, which records and then fails the draw (no figure,
 * the card shows the portrait), so nothing past it needs a renderer.
 */
function recordFigureLooks(h: { loadPokemon: ReturnType<typeof vi.fn> }) {
    const looks: { ids: readonly string[]; fit: AccessoryFit | undefined }[] = [];
    h.loadPokemon.mockResolvedValue({});
    const part = () => ({ setPosition() { return this; }, displayOriginX: 0, displayOriginY: 0, destroy: vi.fn() });
    const spies = [
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => ({ sprite: part(), shadow: part() }) as never),
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined),
        vi.spyOn(PMDAnimationDriver.prototype, 'hasIntendedFrame').mockReturnValue(true),
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation((ids, fit) => {
            looks.push({ ids: [...ids], fit });
            throw new Error('dressed: the draw stops here');
        }),
    ];
    onTestFinished(() => spies.forEach(spy => spy.mockRestore()));
    return looks;
}

describe('a click on a peer opens their card, and never walks', () => {
    it('opens the card on a click on their body, with the walker left standing', async () => {
        const h = standIn();
        expect(h.call('clickWalkTo', { x: 455, y: 430 })).toBe(true);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        expect(h.sprite).toEqual(START);
        // A click is a pointer opening: the card does not take focus.
        expect(h.card.openedBy()).toBe('pointer');
        expect(h.card.target()).toEqual({
            peerId: 'friend',
            worldPeerId: 'w-friend',
            partyMate: true,
            presence: {
                name: 'Team Ember', species: 'Charmander', shiny: true, accessories: [], fit: {},
                badge: '⭐', rankTier: 3, level: 12, helper: false,
            },
            figure: null,
        });
        // The snapshot was asked for in the peer's own coat; a headless sheet is no figure.
        await settle();
        expect(h.loadPokemon).toHaveBeenCalledOnce();
        expect(h.card.target()?.figure).toBeNull();
    });

    it('draws their figure in their look\'s nudges, read through the card\'s parser (parent #7316)', async () => {
        const h = standIn({ peers: [{ ...FRIEND, accessories: 'straw-hat,hat_2_-1_b_r15,face_1_1' }] });
        const looks = recordFigureLooks(h);
        h.call('clickWalkTo', { x: 455, y: 430 });
        const hat = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };
        expect(h.card.target()?.presence).toMatchObject({ accessories: ['straw-hat'], fit: hat });
        await settle();
        expect(looks).toEqual([{ ids: ['straw-hat'], fit: hat }]);
        expect(h.card.target()?.figure).toBeNull();
    });

    it('draws their figure with the nudge each of the 8 facings has of its own', async () => {
        const facings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map((facing, i) => [
            facing, { x: i - 3, y: 1 - i, rotation: 5 * (i - 3), layer: 'auto' as const },
        ]));
        const fit: AccessoryFit = { hat: { x: 1, y: 2, rotation: 0, layer: 'auto', facings } };
        const h = standIn({ peers: [{ ...FRIEND, accessories: formatAccessoryLook(['straw-hat'], fit) }] });
        const looks = recordFigureLooks(h);
        h.call('clickWalkTo', { x: 455, y: 430 });
        expect(h.card.target()?.presence.fit).toEqual(fit);
        await settle();
        expect(looks).toEqual([{ ids: ['straw-hat'], fit }]);
    });

    it('anchors the card on their ghost in client px, and follows them as they move', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        // Body 434..466 × 418..458 world px; the canvas is drawn at 2× from (100, 50).
        expect(h.card.anchor()).toEqual({ left: 968, top: 886, right: 1032, bottom: 966 });
        h.ghosts.get('friend')!.setPosition(460, 450);
        h.call('syncPeerCard');
        expect(h.card.anchor()?.left).toBe(988);
    });

    it('stops a click walk already under way', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 100, y: 600 });
        expect((h.scene.clickWalk as ClickWalk).active).toBe(true);
        h.call('clickWalkTo', { x: 450, y: 440 });
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        expect(h.card.isOpen()).toBe(true);
    });

    it('a click beside them still walks, and opens nothing', () => {
        const h = standIn();
        // 10 px right of the body's right edge: inside a walk-up's hit radius, outside the body.
        h.call('clickWalkTo', { x: 476, y: 440 });
        expect(h.card.isOpen()).toBe(false);
        const walk = h.scene.clickWalk as ClickWalk;
        expect(walk.active).toBe(true);
        expect(walk.targetKey).toBeNull();
    });

    it('a ghost that is not drawn is not hit', () => {
        const h = standIn();
        h.ghosts.get('friend')!.visible = false;
        h.call('clickWalkTo', { x: 450, y: 440 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(true);
    });

    it('shows the pointing hand over a ghost, the plain cursor beside it', () => {
        const h = standIn();
        const setDefaultCursor = vi.fn();
        Object.assign(h.scene, {
            input: { setDefaultCursor },
            cameras: { main: { ...h.scene.cameras.main, getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        });
        h.call('updateClickCursor', { x: 450, y: 440 });
        h.call('updateClickCursor', { x: 476, y: 440 });
        expect(setDefaultCursor.mock.calls).toEqual([['pointer'], ['']]);
    });

    it('while the card is up, the map takes no click walk and no walk-up press', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        expect(h.call('isUiCaptured')).toBe(true);
        expect(h.call('clickWalkTo', { x: 100, y: 600 })).toBe(false);
        h.card.close();
        expect(h.call('isUiCaptured')).toBe(false);
    });
});

/**
 * The card is modal for the map (owner 2026-12-06): in the square, a click
 * on your own walker put the card up, and then a click on the ground or
 * WASD still walked, with the card jumping after the walker every step.
 * The walker reads the same gate for keys and the stick
 * (`HubWorldPlayer.isUiCaptured`, its own spec), and a click walk the same
 * through `clickWalkAllowed`.
 */
describe('a card up holds the map: no walking until it closes (owner 2026-12-06)', () => {
    const LEADER = { id: 'leader-1', species: 'Eevee', dexNo: 133, shiny: true };

    function withWalker(options: Parameters<typeof standIn>[0] = {}) {
        const h = standIn({ peers: [], ...options });
        let height = 40;
        Object.assign(h.sprite, {
            visible: true,
            active: true,
            // The walker's frame: `height` px tall, standing on its feet.
            getBounds: () => ({ x: h.sprite.x - 16, y: h.sprite.y + 8 - height, width: 32, height }),
        });
        Object.assign(h.scene, {
            leader: { ...LEADER },
            session: {
                ...h.scene.session,
                localPresence: () => ({ ...FRIEND, peerId: 'self', name: 'Team Me', x: START.x, y: START.y }),
            },
        });
        return { ...h, setFrameHeight: (px: number) => { height = px; } };
    }

    for (const openedBy of ['pointer', 'key'] as const) {
        it(`holds every movement input for a ${openedBy} opening, focus in the card or not`, () => {
            const h = withWalker({ peers: [FRIEND] });
            if (openedBy === 'pointer') h.call('pressCanvas', { x: START.x, y: START.y - 10 });
            else h.call('interactWithNearestStation');
            expect(h.card.target()?.own).toEqual({ rosterId: 'leader-1', origin: null });
            expect(h.card.openedBy()).toBe(openedBy);
            // The walker's keys and stick, and a click walk, read this one gate.
            expect(h.call('isUiCaptured')).toBe(true);
            expect(h.call('clickWalkAllowed')).toBe(false);
            expect(h.call('clickWalkTo', { x: 100, y: 600 })).toBe(false);
            expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
            // [E] with the card up opens nothing else either.
            h.call('interactWithNearestStation');
            expect(h.card.target()?.own).toEqual({ rosterId: 'leader-1', origin: null });
            expect(h.sprite).toMatchObject(START);
        });
    }

    it('a press on the ground closes the card instead of walking; the next press walks', () => {
        const h = withWalker();
        h.call('pressCanvas', { x: START.x, y: START.y - 10 });
        expect(h.card.isOpen()).toBe(true);
        expect(h.call('pressCanvas', { x: 100, y: 600 })).toBe(true);
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        expect(h.call('isUiCaptured')).toBe(false);
        expect(h.call('pressCanvas', { x: 100, y: 600 })).toBe(true);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(true);
    });

    it("a press on a peer's ghost while your card is up closes it, and opens no other", () => {
        const h = withWalker({ peers: [FRIEND] });
        h.call('pressCanvas', { x: START.x, y: START.y - 10 });
        h.call('pressCanvas', { x: 450, y: 440 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
    });

    it('a press while a dialog is over the card leaves the card to the dialog', () => {
        const h = withWalker();
        h.call('pressCanvas', { x: START.x, y: START.y - 10 });
        Object.assign(h.scene, { dialogService: { hasOpenDialogs: () => true } });
        expect(h.call('pressCanvas', { x: 100, y: 600 })).toBe(false);
        expect(h.card.isOpen()).toBe(true);
    });

    it('the anchor never moves with a frame of another size, only with the body (the jump)', () => {
        const h = withWalker();
        h.call('pressCanvas', { x: START.x, y: START.y - 10 });
        const opened = h.card.anchor();
        expect(opened).toEqual({ left: 968, top: 386, right: 1032, bottom: 466 });
        // A taller idle frame, then a shorter walk frame: the drawn box's top
        // moves 16 px each way, and the card stays put.
        h.setFrameHeight(56);
        h.call('syncPeerCard');
        expect(h.card.anchor()).toEqual(opened);
        h.setFrameHeight(24);
        h.call('syncPeerCard');
        expect(h.card.anchor()).toEqual(opened);
        // The body itself moving (a camera settling, a peer walking) still carries it.
        h.sprite.y += 5;
        h.call('syncPeerCard');
        expect(h.card.anchor()).toEqual({ left: 968, top: 396, right: 1032, bottom: 476 });
    });

    it("a peer's card keeps the box their ghost had when it opened, carried with them", () => {
        const h = standIn();
        h.call('pressCanvas', { x: 450, y: 440 });
        const opened = h.card.anchor();
        const ghost = h.ghosts.get('friend')!;
        ghost.getBounds = () => ({ x: ghost.x - 20, y: ghost.y - 44, width: 40, height: 52 });
        h.call('syncPeerCard');
        expect(h.card.anchor()).toEqual(opened);
        ghost.setPosition(460, 450);
        h.call('syncPeerCard');
        expect(h.card.anchor()?.left).toBe(opened!.left + 20);
    });
});

describe('a peer as a walk-up: [E] and the pad open their card', () => {
    it('is the prompt, in their shown name, when nothing nearer is offered', () => {
        const h = standIn();
        h.sprite.y = 420;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('peer:friend');
        expect(h.scene.interactPrompt.text).toBe('[E] Team Ember');
        h.call('interactWithNearestStation');
        expect(h.card.target()?.peerId).toBe('friend');
        // The walk-up press is a key opening: the card takes focus.
        expect(h.card.openedBy()).toBe('key');
        expect(h.scene.openStation).not.toHaveBeenCalled();
    });

    it('a nearer station keeps the prompt, and [E] uses the station', () => {
        const keeper = { key: 'npc:keeper', x: 450, y: 410 };
        const h = standIn({ stations: [keeper] });
        h.sprite.y = 400;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('npc:keeper');
        expect(h.card.isOpen()).toBe(false);
    });

    it('hangs the prompt just over their name label, not on it', () => {
        const h = standIn();
        h.scene.promptAnchor = { x: 450, y: 450 };
        h.scene.nearestTarget = 'peer:friend';
        // Their label hangs from 26 px over their feet and is 10 px tall: its top is at 414.
        expect(Reflect.get(GuildGroundsScene.prototype, 'peerPromptAnchor').call(h.scene, 'friend'))
            .toEqual({ x: 450, y: 414 - 2 + PROMPT_LIFT_PX.target });
    });

    it('offers no peer walk-up where cards are off', () => {
        const grounds = standIn();
        expect(grounds.call('peerPromptTargets')).toEqual([{ key: 'peer:friend', x: 450, y: 450 }]);
        const plot = standIn({ proto: PlotScene.prototype });
        expect(plot.call('peerPromptTargets')).toEqual([]);
        // …and a click on a ghost there is not a card.
        expect(plot.call('peerCardAt', { x: 450, y: 440 })).toBeNull();
    });
});

describe('a player standing on a walk-up never blocks it (owner 2026-12-02)', () => {
    /**
     * The square's bulletin board: painted on the map, so it has no body and
     * a click means it near its point; offered only 24 px out, as the
     * square's is (`squarePromptReachPx.board`). FRIEND stands right on it.
     */
    const BOARD = { key: 'board', x: FRIEND.x, y: FRIEND.y, reachPx: 24 };

    it('[E] at the board opens the board, with a peer standing on its point', () => {
        const h = standIn({ stations: [BOARD] });
        h.sprite.y = BOARD.y - 20;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('board');
        h.call('interactWithNearestStation');
        expect(h.scene.openStation).toHaveBeenCalledWith('board');
        expect(h.card.isOpen()).toBe(false);
    });

    it('…even with the peer nearer the walker than the board is', () => {
        const h = standIn({ stations: [BOARD], peers: [{ ...FRIEND, y: BOARD.y - 10 }] });
        h.sprite.y = BOARD.y - 20;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('board');
    });

    it('a road in reach keeps the prompt over a nearer peer', () => {
        const h = standIn();
        h.sprite.y = FRIEND.y - 5;
        Object.assign(h.scene, { nearestExitTarget: () => ({ key: 'exit:west', x: FRIEND.x, y: FRIEND.y + 40 }) });
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('exit:west');
    });

    it('a peer on the board never has the key while the board is inside the map\'s radius (owner 2026-12-03)', () => {
        // 30 px off: past the board's own 24, inside the map's 56, and FRIEND
        // in reach too. Before, the peer had the prompt here (the live report).
        const h = standIn({ stations: [BOARD] });
        h.sprite.y = BOARD.y - 30;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('board');
        expect(h.scene.interactPrompt.visible).toBe(true);
        expect(h.scene.interactPrompt.text).not.toContain('Team Ember');
        h.call('interactWithNearestStation');
        expect(h.scene.openStation).toHaveBeenCalledWith('board');
        expect(h.card.isOpen()).toBe(false);
    });

    it('a peer between the walker and a keeper sized to their counter does not take the keeper', () => {
        // A keeper offered 38 px out (the square's guild and visitor): the
        // walker 50 px off, the peer between them, 15 px from the walker.
        const keeper = { key: 'npc:keeper', x: 450, y: 500, reachPx: 38 };
        const h = standIn({ stations: [keeper], peers: [{ ...FRIEND, y: 465 }] });
        h.sprite.y = 450;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('npc:keeper');
    });

    it('with nobody near, the board still offers itself only inside its own reach', () => {
        // The owner's sizing (playtest 2026-11-22) holds on an empty square.
        const h = standIn({ stations: [BOARD], peers: [] });
        h.sprite.y = BOARD.y - 30;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBeNull();
    });

    it('the peer has the prompt again once no world walk-up is inside the map\'s radius', () => {
        // The board 60 px off, past the map's 56; FRIEND 10 px off.
        const h = standIn({ stations: [{ ...BOARD, y: FRIEND.y + 50 }] });
        h.sprite.y = FRIEND.y - 10;
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('peer:friend');
        h.call('interactWithNearestStation');
        expect(h.card.target()?.peerId).toBe('friend');
        expect(h.scene.openStation).not.toHaveBeenCalled();
    });

    describe('every press reads the same choice: E, Space, the pad\'s X and the touch deck\'s X', () => {
        afterEach(() => {
            setVirtualButton(LibGamepadButton.X, false);
            setVirtualPadEnabled(false);
        });

        /** The board 30 px off with FRIEND on it, and the scene's real interact input installed. */
        function installed() {
            const h = standIn({ stations: [BOARD] });
            h.sprite.y = BOARD.y - 30;
            const listeners = new Map<string, ((event: { repeat: boolean }) => void)[]>();
            const keyboard = {
                on: (event: string, fn: (event: { repeat: boolean }) => void) => listeners.set(event, [...(listeners.get(event) ?? []), fn]),
                emit: (event: string, payload: { repeat: boolean }) => listeners.get(event)?.forEach(fn => fn(payload)),
            };
            const frames: (() => void)[] = [];
            Object.assign(h.scene, {
                input: { keyboard },
                onFrame: (_event: string, fn: () => void) => frames.push(fn),
            });
            h.call('installStationInput');
            h.call('updatePrompt');
            const frame = () => frames.forEach(fn => fn());
            return { h, keyboard, frame };
        }

        it('E and Space use the board', () => {
            const { h, keyboard } = installed();
            keyboard.emit('keydown-E', { repeat: false });
            keyboard.emit('keydown-SPACE', { repeat: false });
            expect(h.scene.openStation).toHaveBeenCalledTimes(2);
            expect(h.scene.openStation).toHaveBeenCalledWith('board');
            expect(h.card.isOpen()).toBe(false);
        });

        it('the touch deck\'s X (the virtual pad, as a pad\'s X) uses the board', () => {
            const { h, frame } = installed();
            setVirtualPadEnabled(true);
            // Released first: a press held from the scene before is no press here.
            frame();
            setVirtualButton(LibGamepadButton.X, true);
            frame();
            expect(h.scene.openStation).toHaveBeenCalledWith('board');
            expect(h.card.isOpen()).toBe(false);
        });
    });

    it('a click on the board walks up to it, never the card of whoever stands there', () => {
        const h = standIn({ stations: [BOARD] });
        // Inside FRIEND's body and 4 px off the board's point.
        expect(h.call('clickWalkTo', { x: BOARD.x + 2, y: BOARD.y - 4 })).toBe(true);
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('board');
        // Arrived in reach, it is used as [E] would use it.
        h.scene.clickWalk.cancel();
        Object.assign(h.sprite, { x: BOARD.x, y: BOARD.y - 20 });
        h.call('onClickWalkEnd', { key: 'board', point: { x: BOARD.x, y: BOARD.y } }, 'reached');
        expect(h.scene.openStation).toHaveBeenCalledWith('board');
    });

    it('a tap on the board walks up to it as a click does', () => {
        const h = standIn({ stations: [BOARD] });
        const handlers = new Map<string, (pointer: unknown) => void>();
        const canvas = document.createElement('canvas');
        Object.assign(h.scene, {
            game: { ...h.scene.game, canvas },
            input: { on: (event: string, handler: (pointer: unknown) => void) => handlers.set(event, handler), setDefaultCursor: vi.fn() },
            cameras: { main: { ...h.scene.cameras.main, getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        });
        h.call('installClickWalk');
        handlers.get('pointerdown')!({ wasTouch: true, button: 0, x: BOARD.x, y: BOARD.y - 4, downElement: canvas });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('board');
    });

    it('a click on the board\'s art, under the body of whoever stands there, is the board', () => {
        // Their body, 21 px off the board's point: past the default 16 px hit,
        // inside the 24 px the board's painted art is sized to.
        const h = standIn({ stations: [BOARD] });
        h.call('clickWalkTo', { x: BOARD.x + 8, y: BOARD.y - 20 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('board');
    });

    it('a click on the peer clear of the board still opens their card', () => {
        // FRIEND 30 px south of the board's point, clicked on their middle:
        // past the board's 24, so nothing of the board is under the click.
        const h = standIn({ stations: [BOARD], peers: [{ ...FRIEND, y: BOARD.y + 30 }] });
        h.call('clickWalkTo', { x: BOARD.x, y: BOARD.y + 30 });
        expect(h.card.target()?.peerId).toBe('friend');
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
    });

    it('a click on a keeper\'s body under a ghost drawn in front of it is the keeper', () => {
        // A keeper drawn 32x40 round their feet at (450, 455), FRIEND's ghost
        // over them at a higher depth: the keeper's body still has the click.
        const keeper = { key: 'npc:keeper', x: 450, y: 455 };
        const body = { sprite: ghostSprite(keeper, 0) };
        const h = standIn({ stations: [keeper] });
        Object.assign(h.scene.interactables, { bodyOf: (key: string) => (key === keeper.key ? body : undefined) });
        h.call('clickWalkTo', { x: 452, y: 432 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('npc:keeper');
    });

    it('your own walker on the board does not block it either', () => {
        const h = standIn({ stations: [BOARD], peers: [] });
        Object.assign(h.sprite, {
            x: BOARD.x, y: BOARD.y, visible: true, active: true,
            getBounds: () => ({ x: h.sprite.x - 16, y: h.sprite.y - 32, width: 32, height: 40 }),
        });
        Object.assign(h.scene, { leader: { id: 'leader-1', species: 'Eevee', dexNo: 133 } });
        h.call('clickWalkTo', { x: BOARD.x, y: BOARD.y - 4 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('board');
    });

    it('a peer is hit on their body, not the empty margin of their frame', () => {
        const h = standIn();
        // FRIEND's frame is 434..466 wide; 2 px inside its left edge is margin.
        h.call('clickWalkTo', { x: 436, y: 440 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(true);
    });
});

describe('the square (HubWorldScene): its keepers and its board beat a peer on them (owner 2026-12-03)', () => {
    /** The square's real rows: the board (24 px) and Ampharos at the guild (38 px). */
    const board = SQUARE_STATIONS.find(station => station.key === 'board')!;
    const guild = SQUARE_STATIONS.find(station => station.key === 'guild')!;

    /** The square stand-in: its own stations and its own interpolated ghosts, one peer standing at `peerAt`. */
    function square(peerAt: { x: number; y: number }) {
        const peer = { ...FRIEND, ...peerAt };
        const h = standIn({ proto: HubWorldScene.prototype, peers: [peer] });
        // The square's own `districtStations` (its `stations` list), not the stand-in's empty one.
        Reflect.deleteProperty(h.scene, 'districtStations');
        const sprite = ghostSprite(peer, 5);
        Object.assign(h.scene, {
            stations: [board, guild],
            stationPoints: new Map(),
            hubGhosts: new Map([[peer.peerId, { sprite, label: { y: peer.y - 26, displayHeight: 10 } }]]),
            layout: { gateTrigger: null },
            storyText: (key: string) => key,
        });
        return h;
    }

    it('[E] beside a peer standing on the board opens the board', () => {
        const h = square({ x: board.x, y: board.y + 4 });
        // 30 px south of the board's point: past its own 24, the peer 26 px off.
        Object.assign(h.sprite, { x: board.x, y: board.y + 30 });
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('board');
        expect(h.scene.interactPrompt.text).toBe('[E] story.square.station.board');
        h.call('interactWithNearestStation');
        expect(h.scene.openStation).toHaveBeenCalledWith('board');
        expect(h.card.isOpen()).toBe(false);
    });

    it('[E] behind a peer at Ampharos\'s counter talks to Ampharos', () => {
        const h = square({ x: guild.x, y: guild.y + 20 });
        // 45 px off the counter's point (past its 38), the peer 25 px off.
        Object.assign(h.sprite, { x: guild.x, y: guild.y + 45 });
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('guild');
        h.call('interactWithNearestStation');
        expect(h.scene.openStation).toHaveBeenCalledWith('guild');
        expect(h.card.isOpen()).toBe(false);
    });

    it('a click on the board\'s art across the peer\'s body is the board', () => {
        const h = square({ x: board.x, y: board.y + 4 });
        expect(h.call('peerGhostAt', { x: board.x, y: board.y - 10 })).toBe('friend');
        h.call('clickWalkTo', { x: board.x, y: board.y - 10 });
        expect(h.card.isOpen()).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('board');
    });

    it('a peer clear of every walk-up still has [E] and the click: their card opens', () => {
        // The middle of the stand-in's lawn, far from both rows.
        const at = { x: board.x - 300, y: board.y + 200 };
        const h = square(at);
        Object.assign(h.sprite, { x: at.x, y: at.y - 20 });
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBe('peer:friend');
        h.call('interactWithNearestStation');
        expect(h.card.target()?.peerId).toBe('friend');
        expect(h.card.openedBy()).toBe('key');
        h.card.close();
        h.call('clickWalkTo', { x: at.x, y: at.y - 10 });
        expect(h.card.target()?.peerId).toBe('friend');
        expect(h.card.openedBy()).toBe('pointer');
    });
});

describe('the card closes', () => {
    it('when their ghost despawns (they left the room, or were muted and hidden)', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(true);
        h.peers.length = 0;
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('when we mute them, a party-mate (whom muting never hides) included', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        h.muted.add('Team Ember');
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('when the party and the world both end', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        h.company.on = false;
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('when the map shuts down', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        h.call('closePeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('never a card another map opened since', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 440 });
        const next = h.card.open({ ...h.card.target()!, peerId: 'someone-else' });
        h.call('closePeerCard');
        expect(h.card.target()?.peerId).toBe('someone-else');
        h.card.close(next);
    });
});

describe('your own card (#4561): a click, a tap or [E] on your own walker', () => {
    const LEADER = { id: 'leader-1', species: 'Eevee', dexNo: 133, shiny: true };
    const SELF: PeerPresence = {
        peerId: 'self', name: 'Team Me', species: 'Eevee', badge: '⭐', rankTier: 2, level: 7,
        accessories: 'straw-hat', floor: 0, hp: 10, maxHp: 10, x: START.x, y: START.y, lastSeen: 0,
    };

    /** The stand-in, with the walker drawn 32×40 round its feet and a leader to dress. */
    function withWalker(options: Parameters<typeof standIn>[0] = {}) {
        const h = standIn({ peers: [], ...options });
        Object.assign(h.sprite, {
            visible: true,
            active: true,
            getBounds: () => ({ x: h.sprite.x - 16, y: h.sprite.y - 32, width: 32, height: 40 }),
        });
        Object.assign(h.scene, {
            leader: { ...LEADER },
            session: { ...h.scene.session, localPresence: () => ({ ...SELF }) },
        });
        return h;
    }

    it('a click on the walker opens your card, from your own presence, and never walks', async () => {
        const h = withWalker();
        expect(h.call('clickWalkTo', { x: START.x, y: START.y - 10 })).toBe(true);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        expect(h.card.openedBy()).toBe('pointer');
        expect(h.card.target()).toEqual({
            peerId: 'self',
            worldPeerId: null,
            partyMate: false,
            presence: { name: 'Team Me', species: 'Eevee', shiny: true, accessories: ['straw-hat'], fit: {}, badge: '⭐', rankTier: 2, level: 7, helper: false },
            figure: null,
            own: { rosterId: 'leader-1', origin: null },
        });
        // The figure is drawn on this scene, in the leader's coat; a headless sheet is no figure.
        await settle();
        expect(h.loadPokemon).toHaveBeenCalledOnce();
        expect(h.card.target()?.figure).toBeNull();
    });

    it('Edit look redraws the figure on this scene, for each look', async () => {
        const h = withWalker();
        h.call('clickWalkTo', { x: START.x, y: START.y - 10 });
        await settle();
        h.card.previewLook(h.card.opening(), ['top-hat']);
        await settle();
        expect(h.loadPokemon).toHaveBeenCalledTimes(2);
        expect(h.card.target()?.presence.accessories).toEqual(['top-hat']);
    });

    it('draws your figure in your saved nudges, and Edit look keeps the nudge of a slot still worn (parent #7316)', async () => {
        const h = withWalker();
        h.scene.session = { ...h.scene.session, localPresence: () => ({ ...SELF, accessories: 'straw-hat,hat_0_4' }) };
        const looks = recordFigureLooks(h);
        h.call('clickWalkTo', { x: START.x, y: START.y - 10 });
        await settle();
        const hat = { hat: { x: 0, y: 4, rotation: 0, layer: 'auto' } };
        expect(looks).toEqual([{ ids: ['straw-hat'], fit: hat }]);
        // A hat swapped for another keeps the hat's nudge, as the save does.
        h.card.previewLook(h.card.opening(), ['top-hat']);
        await settle();
        expect(looks[1]).toEqual({ ids: ['top-hat'], fit: hat });
        // No hat: the nudge goes with it.
        h.card.previewLook(h.card.opening(), []);
        await settle();
        expect(looks[2]).toEqual({ ids: [], fit: {} });
    });

    it('anchors on the walker, and follows it', () => {
        const h = withWalker();
        h.call('clickWalkTo', { x: START.x, y: START.y - 10 });
        // Body 434..466 × 168..208 world px; the canvas is drawn at 2× from (100, 50).
        expect(h.card.anchor()).toEqual({ left: 968, top: 386, right: 1032, bottom: 466 });
        h.sprite.x += 10;
        h.call('syncPeerCard');
        expect(h.card.anchor()?.left).toBe(988);
    });

    it('closes when the leader it was opened for is no longer the one walking', () => {
        const h = withWalker();
        h.call('clickWalkTo', { x: START.x, y: START.y - 10 });
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(true);
        h.scene.leader = { ...LEADER, id: 'leader-2' };
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('a peer\'s ghost never closes your card, whoever comes and goes', () => {
        const h = withWalker({ peers: [FRIEND] });
        h.call('clickWalkTo', { x: START.x, y: START.y - 10 });
        h.peers.length = 0;
        h.company.on = false;
        h.call('syncPeerCard');
        expect(h.card.target()?.own).toEqual({ rosterId: 'leader-1', origin: null });
    });

    it('[E] with nothing in reach, standing still, opens it; walking, it does nothing', () => {
        const h = withWalker();
        h.call('updatePrompt');
        expect(h.scene.nearestTarget).toBeNull();
        // No prompt over your own head: the walk-up prompt stays for things in reach.
        expect(h.scene.interactPrompt.visible).toBe(false);
        Object.assign(h.scene.player, { isMoving: true });
        h.call('interactWithNearestStation');
        expect(h.card.isOpen()).toBe(false);
        Object.assign(h.scene.player, { isMoving: false });
        h.call('interactWithNearestStation');
        expect(h.card.target()?.own).toEqual({ rosterId: 'leader-1', origin: null });
        expect(h.card.openedBy()).toBe('key');
    });

    /**
     * The walker with the save behind it: `refreshLeaderSprite` reads
     * `saved` (the slot-0 row), and applying it is the real method's one
     * effect on the card, `this.leader`. The walker already wears the
     * leader's species and coat, so a read changes no sprite.
     */
    function withSave(saved: { id: string }) {
        const h = withWalker();
        let release!: () => void;
        const gate = { held: false, opened: new Promise<void>(resolve => { release = resolve; }) };
        const getLeader = vi.fn(async () => {
            if (gate.held) await gate.opened;
            const leader = { ...LEADER, ...saved };
            return { leader, look: leader };
        });
        Object.assign(h.scene.player, {
            currentPokemonId: '0133',
            currentCoat: spriteVariantKey(spriteVariantFor(LEADER as never)),
            switchPokemon: vi.fn(async () => undefined),
        });
        Object.assign(h.scene, {
            save: { getTownLook: getLeader },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            applyLeaderAppearance: async (leader: unknown) => { h.scene.leader = leader; },
        });
        return { ...h, getLeader, hold: () => { gate.held = true; }, release };
    }

    it('Friends → Your card in the Tab menu moves focus in, whatever clicked the row', async () => {
        const h = withSave({ id: 'leader-1' });
        expect(h.call('openOwnCardFromMenu')).toBe(true);
        await settle();
        expect(h.card.target()?.own).toEqual({ rosterId: 'leader-1', origin: null });
        // A key opening: the menu that had focus just closed, so the card takes it.
        expect(h.card.openedBy()).toBe('key');
    });

    it('from the Tab menu, opens for the leader the save holds, and stays up (own-card-edit-look, 2026-11-21)', async () => {
        // The map still holds the row it arrived with; the save has a new one
        // (the e2e reset re-stamps the starter, a swap, a restored save).
        const h = withSave({ id: 'leader-2' });
        h.hold();
        expect(h.call('openOwnCardFromMenu')).toBe(true);
        // Nothing for the old row while the read is out: that card would be
        // closed by the answer, and the press would have done nothing.
        expect(h.card.isOpen()).toBe(false);
        // The menu closing asks for the same read a frame later (`onUiClosed`).
        void h.call('refreshLeaderSprite');
        h.release();
        await settle();
        await settle();
        expect(h.card.target()?.own).toEqual({ rosterId: 'leader-2', origin: null });
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(true);
        expect(h.card.openedBy()).toBe('key');
    });

    it('a waiting card is dropped when something else takes over before the leader read lands', async () => {
        const dialog = withSave({ id: 'leader-2' });
        dialog.hold();
        dialog.call('openOwnCardFromMenu');
        Object.assign(dialog.scene, { dialogService: { hasOpenDialogs: () => true } });
        dialog.release();
        await settle();
        await settle();
        expect(dialog.card.isOpen()).toBe(false);

        const shut = withSave({ id: 'leader-2' });
        shut.hold();
        shut.call('openOwnCardFromMenu');
        shut.scene.ownCardAsk++; // onShutdown's bump
        shut.release();
        await settle();
        await settle();
        expect(shut.card.isOpen()).toBe(false);

        const peer = withSave({ id: 'leader-2' });
        peer.hold();
        peer.call('openOwnCardFromMenu');
        peer.card.open({ ...peer.card.target(), peerId: 'friend', worldPeerId: null, presence: { name: 'x', species: 'Pikachu', shiny: false, accessories: [], badge: '', rankTier: 0, level: 1 }, figure: null } as never, 'pointer');
        peer.release();
        await settle();
        await settle();
        expect(peer.card.target()?.peerId).toBe('friend');
    });

    it('a click on the walker while a leader read is out waits for it too', async () => {
        const h = withSave({ id: 'leader-2' });
        h.hold();
        void h.call('refreshLeaderSprite');
        expect(h.call('clickWalkTo', { x: START.x, y: START.y - 10 })).toBe(true);
        expect(h.card.isOpen()).toBe(false);
        h.release();
        await settle();
        await settle();
        expect(h.card.target()?.own).toEqual({ rosterId: 'leader-2', origin: null });
        expect(h.card.openedBy()).toBe('pointer');
    });

    it('an open card hides the walk-up prompt, which comes back when it closes', async () => {
        const h = withWalker({ stations: [{ key: 'npc:keeper', x: START.x, y: START.y + 10 }] });
        Object.assign(h.scene, { refreshLeaderSprite: () => Promise.resolve() });
        h.call('updatePrompt');
        expect(h.scene.interactPrompt.visible).toBe(true);
        h.call('openOwnCardFromMenu');
        h.call('updatePrompt');
        expect(h.scene.interactPrompt.visible).toBe(false);
        expect(h.scene.nearestTarget).toBe('npc:keeper');
        h.card.close();
        h.call('updatePrompt');
        expect(h.scene.interactPrompt.visible).toBe(true);
    });

    it('[E] in reach of something uses that, never your card', () => {
        const h = withWalker({ stations: [{ key: 'npc:keeper', x: START.x, y: START.y + 10 }] });
        h.call('updatePrompt');
        h.call('interactWithNearestStation');
        expect(h.card.isOpen()).toBe(false);
    });

    it('nothing opens it while the UI holds input, or with no leader yet', () => {
        const h = withWalker();
        h.scene.dialogBusy = true;
        h.call('interactWithNearestStation');
        expect(h.card.isOpen()).toBe(false);
        h.scene.dialogBusy = false;
        h.scene.leader = undefined;
        expect(h.call('openOwnCard', 'key')).toBe(false);
        expect(h.card.isOpen()).toBe(false);
    });

    it('is off wherever peers\' cards are off (the plot, the café)', () => {
        const h = withWalker({ proto: PlotScene.prototype });
        expect(h.call('ownCardAt', { x: START.x, y: START.y - 10 })).toBe(false);
        expect(h.call('openOwnCard', 'key')).toBe(false);
        const enabled = (proto: object) =>
            Reflect.get(proto, 'ownCardEnabled').call(Object.create(proto)) as boolean;
        expect(enabled(HubWorldScene.prototype)).toBe(true);
        expect(enabled(GuildGroundsScene.prototype)).toBe(true);
        expect(enabled(LandingScene.prototype)).toBe(true);
        expect(enabled(PlotScene.prototype)).toBe(false);
        expect(enabled(RestaurantScene.prototype)).toBe(false);
    });
});

describe('which maps open cards', () => {
    it('the square and the town districts do; the plot and the café do not', () => {
        const enabled = (proto: object) => Reflect.get(proto, 'peerCardsEnabled').call({}) as boolean;
        expect(enabled(HubWorldScene.prototype)).toBe(true);
        expect(enabled(GuildGroundsScene.prototype)).toBe(true);
        expect(enabled(LandingScene.prototype)).toBe(true);
        expect(enabled(PlotScene.prototype)).toBe(false);
        expect(enabled(RestaurantScene.prototype)).toBe(false);
    });

    it('the square answers the hit tests from its own interpolated ghosts', () => {
        const near = ghostSprite({ x: 300, y: 300 }, 1);
        const front = ghostSprite({ x: 305, y: 310 }, 2);
        const hidden = ghostSprite({ x: 600, y: 600 });
        hidden.visible = false;
        const hubGhosts = new Map([
            ['near', { sprite: near, label: { y: 274, displayHeight: 12 } }],
            ['front', { sprite: front, label: { y: 284, displayHeight: 12 } }],
            ['hidden', { sprite: hidden, label: { y: 574, displayHeight: 12 } }],
        ]);
        const scene = { hubGhosts };
        const call = (method: string, ...args: unknown[]) =>
            (Reflect.get(HubWorldScene.prototype, method) as (...a: unknown[]) => unknown).call(scene, ...args);
        // Overlapping bodies: the one drawn in front wins.
        expect(call('peerGhostAt', { x: 302, y: 290 })).toBe('front');
        expect(call('peerGhostAt', { x: 600, y: 590 })).toBeNull();
        expect(call('peerGhostBox', 'near')).toEqual({ left: 284, top: 268, right: 316, bottom: 308 });
        expect(call('peerGhostBox', 'hidden')).toBeNull();
        expect(call('peerGhostsStanding')).toEqual([
            { peerId: 'near', x: 300, y: 300 },
            { peerId: 'front', x: 305, y: 310 },
        ]);
        expect(call('peerGhostLabelTop', 'near')).toBe(262);
    });
});

describe("a guildmate's card, over the Pokémon standing in for them in the hall (doc 102 §4)", () => {
    const MATE = { userId: 12, teamName: 'Team Tide', alias: 'Calm Totodile #0031', aliasAvatar: 'Totodile', leaderSpecies: 'Totodile', rankTier: 3 };
    const KEY = cornerGuildmateKey(12);

    function hall() {
        const h = standIn({ proto: GuildHallScene.prototype, peers: [] });
        const body = ghostSprite({ x: 408, y: 238 });
        const bodies = new Map<string, { sprite: FakeGhost }>([[KEY, { sprite: body }]]);
        Object.assign(h.scene, {
            corner: { guildmateAt: (key: string) => (key === KEY && bodies.has(KEY) ? MATE : null) },
            interactables: { bodyOf: (key: string) => bodies.get(key), get: () => undefined, targets: () => [] },
        });
        return { ...h, body, bodies };
    }

    it('opens on their roster card, anchored on the body, with no party or world needed', async () => {
        const h = hall();
        h.company.on = false;
        expect(h.call('openInteractableCard', KEY)).toBe(true);
        expect(h.card.target()).toMatchObject({
            worldPeerId: null, partyMate: false, guildmate: MATE, presence: { name: 'Calm Totodile #0031', species: 'Totodile', rankTier: 3, level: null },
        });
        // Body 392..424 × 206..246 world px, drawn at 2× from (100, 50).
        expect(h.card.anchor()).toEqual({ left: 884, top: 462, right: 948, bottom: 542 });
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(true);
        await settle();
        expect(h.loadPokemon).toHaveBeenCalledOnce();
    });

    it('goes when the body does (they were muted or blocked, or walked in)', () => {
        const h = hall();
        h.call('openInteractableCard', KEY);
        h.bodies.delete(KEY);
        h.call('syncPeerCard');
        expect(h.card.isOpen()).toBe(false);
    });

    it('opens nothing for a key nobody stands in for', () => {
        const h = hall();
        expect(h.call('openInteractableCard', cornerGuildmateKey(99))).toBe(false);
        expect(h.card.isOpen()).toBe(false);
    });

    it('opens the Guild Roll on the player\'s own Guild from the banner, one dialog at a time', () => {
        const h = hall();
        const open = vi.fn((_dialog: unknown, _config: unknown) => ({ closed: NEVER }));
        Object.assign(h.scene, {
            dialogBusy: false,
            dialogService: { open },
            cornerClock: { gameDay: () => '2026-12-24' },
            guildCorner: { view: () => ({ guild: { id: 7 } }) },
            openGuildRoll: Reflect.get(GuildHallScene.prototype, 'openGuildRoll'),
        });
        expect(h.call('openInteractableCard', GUILD_BANNER_POI)).toBe(true);
        expect(open.mock.calls[0]![1]).toEqual({ data: { guildId: 7 } });
        h.call('openInteractableCard', GUILD_BANNER_POI);
        expect(open).toHaveBeenCalledOnce();
        expect(h.card.isOpen()).toBe(false);
    });
});
