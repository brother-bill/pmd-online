import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ACCESSORY_FIT_FACINGS } from '@singularity/pmd-contracts';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { withDestroyEvents } from '../../../../../testing/sprite-destroy-events.fake';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { formatAccessoryLook } from '../../../../shared/config/accessories.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { plotFrame } from '../../../home/scenes/plot-frame';
import { PeerGhostLayer, drawnGhostBox, ghostAtPoint, ghostFootprint, placeGhostFootprint } from './peer-ghosts';
import type { GhostSprite, PeerGhostOptions } from './peer-ghosts';

const peer: PeerPresence = {
    peerId: 'peer', name: 'Friend', species: 'Pikachu', badge: '',
    floor: 0, hp: 10, maxHp: 10, x: 10, y: 20, lastSeen: 0,
};

async function setup(policy?: PeerGhostOptions['readinessPolicy']) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ['Idle', 'Walk'] });
    await manager.loadStandalone();
    let complete!: (manager: PokemonSpriteManager) => void;
    const pending = new Promise<PokemonSpriteManager>(resolve => { complete = resolve; });
    const loadPokemon = vi.fn(() => pending);
    const onSpawn = vi.fn();
    const opts: PeerGhostOptions = {
        labelDy: 20, readinessPolicy: policy, isActive: () => true,
        addLabel: () => ({ setPosition() {}, setText() {}, setColor() {}, destroy() {} }),
        sort() {}, onSpawn,
    };
    const giveBack = vi.fn();
    const layer = new PeerGhostLayer(fake.scene, { loadPokemon, giveBack } as unknown as PokemonLoaderService, opts);
    return { fake, manager, layer, onSpawn, complete, pending, opts, loadPokemon, giveBack };
}

describe('peer ghost readiness and pending lifetime', () => {
    it.each([undefined, 'intended-only'] as const)('forwards policy %s without assuming playback assigned a frame', async policy => {
        const f = await setup(policy);
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        expect(f.layer.size).toBe(1);
        const [, sprite, driver] = f.onSpawn.mock.calls[0];
        expect(driver.hasIntendedFrame()).toBe(false); // stock fake records play, no frame assignment
        expect(sprite.visible).toBe(policy === undefined);
        f.layer.reset();
    });

    // The manager is the loader's, shared with every caller of the key in the
    // scene (a station keeper, another player's ghost): destroying it freed
    // their sheets under them (Sentry PMD-ONLINE-BG). The cache frees it.
    it.each(['leave', 'reset', 'close'] as const)('retires a pending spawn on %s, leaving the shared manager to the cache', async action => {
        const f = await setup('intended-only');
        const destroy = vi.spyOn(f.manager, 'destroy');
        f.layer.render([peer]);
        if (action === 'leave') f.layer.render([]);
        if (action === 'reset') f.layer.reset();
        if (action === 'close') f.opts.isActive = () => false;
        f.complete(f.manager);
        await f.pending;
        expect(destroy).not.toHaveBeenCalled();
        expect(f.manager.fault()).toBeUndefined();
        expect(f.giveBack).toHaveBeenCalledExactlyOnceWith(f.manager);
        expect(f.layer.size).toBe(0);
        expect(f.onSpawn).not.toHaveBeenCalled();
        expect(f.fake.sprites).toHaveLength(0);
    });

    // The room kept the sheets of everybody who had ever stood in it (Sentry PMD-ONLINE-HA).
    it('gives a body\'s sheets back when the player leaves, once', async () => {
        const f = await setup();
        withDestroyEvents(f.fake.scene);
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        expect(f.giveBack).not.toHaveBeenCalled();
        f.layer.render([]);
        f.layer.reset();
        expect(f.giveBack).toHaveBeenCalledExactlyOnceWith(f.manager);
    });
});


it('drops a previous visit load even after the same peer re-enters the room', async () => {
    const f = await setup('intended-only');
    f.layer.render([peer]);
    f.layer.reset();
    let finishNext!: (manager: PokemonSpriteManager) => void;
    const next = new Promise<PokemonSpriteManager>(resolve => { finishNext = resolve; });
    f.loadPokemon.mockReturnValue(next);
    f.layer.render([peer]);
    const destroy = vi.spyOn(f.manager, 'destroy');
    f.complete(f.manager);
    await f.pending;
    expect(destroy).not.toHaveBeenCalled();
    expect(f.onSpawn).not.toHaveBeenCalled();
    expect(f.layer.size).toBe(0);
    const manager = new PokemonSpriteManager(f.fake.scene, '0025', { animations: ['Idle'] });
    await manager.loadStandalone();
    finishNext(manager);
    await next;
    expect(f.layer.size).toBe(1);
    f.layer.reset();
});

describe('a peer whose sheet does not arrive', () => {
    // `render` runs every presence tick. A retry there was a fresh CDN
    // request per tick while the sheet kept failing, and the Stadium's
    // loader never went idle (stadium-sprite-loading e2e, case 2).
    it('is not asked for again on the next ticks', async () => {
        const f = await setup('intended-only');
        f.loadPokemon.mockResolvedValue(undefined as never);
        for (let tick = 0; tick < 5; tick++) {
            f.layer.render([peer]);
            await Promise.resolve();
        }
        expect(f.loadPokemon).toHaveBeenCalledOnce();
        expect(f.layer.size).toBe(0);
    });

    it('is asked for again as a new identity, after leaving, and after a reset', async () => {
        const f = await setup('intended-only');
        f.loadPokemon.mockResolvedValue(undefined as never);
        const settle = async (peers: PeerPresence[]) => { f.layer.render(peers); await Promise.resolve(); };
        await settle([peer]);
        await settle([{ ...peer, species: 'Raichu' }]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(2);
        await settle([]);
        await settle([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(3);
        f.layer.reset();
        await settle([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(4);
    });

    it('is not marked failed when the load arrives after the room stopped wanting it', async () => {
        const f = await setup('intended-only');
        f.opts.isActive = () => false;
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        await Promise.resolve();
        f.opts.isActive = () => true;
        f.loadPokemon.mockReturnValue(Promise.resolve(f.manager));
        f.layer.render([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(2);
        f.layer.reset();
    });
});

describe('what a click on a ghost hits (the player card, parent #4541)', () => {
    const body = (x: number, y: number, depth = 1, extra: Partial<{ visible: boolean; active: boolean }> = {}) => ({
        x, y, depth, visible: true, active: true, ...extra,
        getBounds: () => ({ x: x - 10, y: y - 20, width: 20, height: 24 }),
    });

    it('hits a drawn body on its box, the front one where two overlap', () => {
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100)]])).toBe('a');
        expect(ghostAtPoint({ x: 111, y: 90 }, [['a', body(100, 100)]])).toBeNull();
        expect(ghostAtPoint({ x: 104, y: 95 }, [['back', body(100, 100, 1)], ['front', body(106, 100, 2)]])).toBe('front');
        expect(ghostAtPoint({ x: 104, y: 95 }, [['front', body(106, 100, 2)], ['back', body(100, 100, 1)]])).toBe('front');
    });

    it('never hits a hidden, inactive or boxless body', () => {
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100, 1, { visible: false })]])).toBeNull();
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100, 1, { active: false })]])).toBeNull();
        expect(drawnGhostBox({ visible: true })).toBeNull();
        expect(drawnGhostBox(body(100, 100))).toEqual({ left: 90, top: 80, right: 110, bottom: 104 });
    });

    // Sentry PMD-ONLINE 7879826284: the click-walk cursor hit-tests every
    // ghost on each pointer move, and Phaser's size reads throw on a body
    // whose frame was destroyed (`this.data is null`, `sourceSize`).
    it('a pointer over a destroyed body hits nothing, and reads none of its size', () => {
        const dead = (extra: Partial<{ active: boolean; frame: unknown }>) => ({
            ...body(100, 100), ...extra,
            getBounds: () => { throw new TypeError('can\'t access property "sourceSize", this.data is null'); },
        });
        expect(() => ghostAtPoint({ x: 100, y: 90 }, [['a', dead({ active: false })]])).not.toThrow();
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', dead({ active: false })]])).toBeNull();
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', dead({ frame: { data: null } })]])).toBeNull();
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', dead({ frame: null })]])).toBeNull();
        expect(drawnGhostBox(dead({ frame: { data: null } }))).toBeNull();
        // …while a live one beside it is still hit.
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', dead({ active: false })], ['b', body(100, 100)]])).toBe('b');
        expect(ghostAtPoint({ x: 100, y: 90 }, [['b', { ...body(100, 100), frame: { data: {} } }]])).toBe('b');
    });

    it('the layer drops a body destroyed under it, and tells the room', async () => {
        const f = await setup();
        withDestroyEvents(f.fake.scene);
        const onDespawn = vi.fn();
        f.opts.onDespawn = onDespawn;
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        const [, sprite] = f.onSpawn.mock.calls[0] as [string, GhostSprite];
        sprite.getBounds = () => ({ x: 0, y: 0, width: 20, height: 30 });
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBe('peer');
        sprite.destroy();
        expect(f.layer.size).toBe(0);
        expect(onDespawn).toHaveBeenCalledOnce();
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBeNull();
        expect(f.layer.standing()).toEqual([]);
        // The layer's own retirements say so once, not twice.
        f.layer.render([peer]);
        f.layer.reset();
        expect(onDespawn).toHaveBeenCalledOnce();
    });

    it('the layer answers for the bodies it drew, and forgets one that left', async () => {
        const f = await setup();
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        const [, sprite] = f.onSpawn.mock.calls[0] as [string, GhostSprite];
        sprite.getBounds = () => ({ x: 0, y: 0, width: 20, height: 30 });
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBe('peer');
        expect(f.layer.boxOf('peer')).toEqual({ left: 0, top: 0, right: 20, bottom: 30 });
        expect(f.layer.standing()).toEqual([{ peerId: 'peer', x: 10, y: 20 }]);
        f.layer.render([]);
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBeNull();
        expect(f.layer.boxOf('peer')).toBeNull();
        expect(f.layer.standing()).toEqual([]);
        f.layer.reset();
    });
});

describe('a ghost glides between presence reports (owner 2026-12-01, the 3D camp; 2026-12-03, 30+ players)', () => {
    const frameMs = BALANCE.townGhostFrameMs;

    it('the 2D body glides and the 3D camp frame draws that same body, mid-glide and snapped', async () => {
        const f = await setup();
        const onPlot = { ...peer, location: 'plot', homeOwner: 'owner', homeRoom: '', x: 100, y: 100, dir: 'right', mv: 1 } satisfies PeerPresence;
        f.layer.render([onPlot], frameMs);
        f.complete(f.manager);
        await f.pending;
        const camp = (peers: PeerPresence[]) => plotFrame({
            plotKey: 'owner', selfId: 'me', roomKey: '', terrainId: 'forest',
            leader: { species: 'Pikachu', variant: {}, x: 0, y: 0, dir: 'down', moving: false, running: false, sitting: false },
            peers, residents: [], prompt: null, camera: { x: 0, y: 0, following: true },
            ghostDrawn: id => {
                const body = f.layer.drawn(id);
                return body ? { x: body.x, y: body.y, dir: body.direction, moving: body.walking } : undefined;
            },
        }).ghosts[0];

        // A walker reporting every 200 ms (the party's P2P pacer), 12 px a
        // report, twelve 60 fps frames a report: two seconds of walking.
        const drawnXs: number[] = [];
        let report = onPlot;
        for (let n = 1; n <= 10; n++) {
            report = { ...onPlot, x: 100 + 12 * n, lastSeen: n };
            for (let frame = 0; frame < 12; frame++) {
                f.layer.render([report], frameMs);
                const ghost = camp([report]);
                expect(ghost.x).toBe(f.layer.drawn('peer')!.x);
                drawnXs.push(ghost.x);
            }
        }
        // Never past the newest report, and never backwards.
        for (let i = 1; i < drawnXs.length; i++) expect(drawnXs[i]).toBeGreaterThanOrEqual(drawnXs[i - 1]);
        expect(Math.max(...drawnXs)).toBeLessThan(report.x);
        // Once the delay has learned the 200 ms rhythm (the second half), the
        // body moves on EVERY frame — no standing between reports — and no
        // frame moves it more than 1.5× the walker's own pace.
        const pace = 12 / 12;
        const settled = drawnXs.slice(60);
        for (let i = 1; i < settled.length; i++) {
            const step = settled[i] - settled[i - 1];
            expect(step).toBeGreaterThan(0);
            expect(step).toBeLessThanOrEqual(pace * 1.5);
        }
        expect(camp([report])).toMatchObject({ dir: 'right', moving: true });

        // A warp (a room change, a visit swap) snaps both views at once.
        const warped = { ...report, x: report.x + BALANCE.townGhostWarpPx + 40, y: 300, lastSeen: 99 };
        f.layer.render([warped], frameMs);
        expect(camp([warped])).toMatchObject({ x: warped.x, y: 300 });
        f.layer.reset();
    });

    it('a sprinter whose reports stop for 850 ms on a slow box glides on, in 2D and in the 3D camp (#7826)', async () => {
        const f = await setup();
        const onPlot = { ...peer, location: 'plot', homeOwner: 'owner', homeRoom: '', x: 0, y: 100, dir: 'right', mv: 1 } satisfies PeerPresence;
        f.layer.render([onPlot], frameMs);
        f.complete(f.manager);
        await f.pending;
        const drawnIn3d = (report: PeerPresence) => plotFrame({
            plotKey: 'owner', selfId: 'me', roomKey: '', terrainId: 'forest',
            leader: { species: 'Pikachu', variant: {}, x: 0, y: 0, dir: 'down', moving: false, running: false, sitting: false },
            peers: [report], residents: [], prompt: null, camera: { x: 0, y: 0, following: true },
            ghostDrawn: id => {
                const body = f.layer.drawn(id);
                return body ? { x: body.x, y: body.y, dir: body.direction, moving: body.walking } : undefined;
            },
        }).ghosts[0].x;
        const xAt = (seenMs: number) => (BALANCE.walkerRunPxPerSecond * seenMs) / 1000;
        // Five sprinting reports 200 ms apart, twelve frames each.
        let report: PeerPresence = onPlot;
        for (let n = 1; n <= 5; n++) {
            report = { ...onPlot, x: xAt(200 * n), lastSeen: 200 * n };
            for (let frame = 0; frame < 12; frame++) f.layer.render([report], frameMs);
        }
        const stood = report.x;
        // 850 ms of silence that Phaser's capped delta counted as 400.
        for (let frame = 0; frame < 4; frame++) f.layer.render([report], 100);
        expect(drawnIn3d(report)).toBeCloseTo(stood, 6);
        const late = { ...report, x: xAt(1_850), lastSeen: 1_850 };
        expect(late.x - stood).toBeGreaterThan(BALANCE.townGhostWarpPx);
        const xs = [stood];
        for (let frame = 0; frame < 30; frame++) {
            f.layer.render([late], frameMs);
            xs.push(drawnIn3d(late));
            expect(xs.at(-1)).toBe(f.layer.drawn('peer')!.x);
        }
        // No frame takes it further than the e2e allows (`home-visit-glide`: 2.5 sprints).
        for (let i = 1; i < xs.length; i++) {
            expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
            expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(xAt(frameMs) * 2.5);
        }
        expect(xs.at(-1)).toBeCloseTo(late.x, 6);
        f.layer.reset();
    });

    it('a walker whose late report lands a frame before the next one is not thrown forward', async () => {
        const f = await setup();
        const dt = 1000 / 30;
        const xAt = (sentMs: number) => (BALANCE.walkerWalkPxPerSecond * sentMs) / 1000;
        const walker = { ...peer, x: 0, y: 100, dir: 'right', mv: 1 } satisfies PeerPresence;
        f.layer.render([walker], dt);
        f.complete(f.manager);
        await f.pending;
        // A report every 200 ms (six frames); the tenth is held up five of them.
        const landsOn = (n: number) => 6 * n + (n === 10 ? 5 : 0);
        const xs: number[] = [];
        let n = 0;
        for (let frame = 0; frame <= 120; frame++) {
            while (landsOn(n + 1) <= frame) n++;
            f.layer.render([{ ...walker, x: xAt(200 * n), lastSeen: landsOn(n) }], dt);
            xs.push(f.layer.drawn('peer')!.x);
        }
        // What `home-visit-glide` allows a 33 ms frame: 2.5 sprints, 20.5 px with its rounding.
        const allowed = (BALANCE.walkerRunPxPerSecond * 2.5 * dt) / 1000;
        for (let i = 1; i < xs.length; i++) {
            expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
            expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(allowed);
        }
        f.layer.reset();
    });

    it('re-dresses and re-labels only when the record changes', async () => {
        const labelFor = vi.fn((p: PeerPresence) => ({ text: p.name, colour: '#fff' }));
        const setAccessories = vi
            .spyOn(PMDAnimationDriver.prototype, 'setAccessories')
            .mockImplementation((ids: readonly string[]) => [...ids]);
        onTestFinished(() => setAccessories.mockRestore());
        const f = await setup();
        f.opts.labelFor = labelFor;
        const dressed = { ...peer, accessories: 'straw-hat' };
        f.layer.render([dressed], frameMs);
        f.complete(f.manager);
        await f.pending;
        expect(f.layer.size).toBe(1);
        setAccessories.mockClear();
        labelFor.mockClear();
        // Ten frames of the same record: nothing to redo.
        for (let frame = 0; frame < 10; frame++) f.layer.render([dressed], frameMs);
        expect(setAccessories).not.toHaveBeenCalled();
        expect(labelFor).not.toHaveBeenCalled();
        // A new hat and a new report: both, once.
        const changed = { ...dressed, accessories: 'gold-pendant', lastSeen: 1 };
        f.layer.render([changed], frameMs);
        f.layer.render([changed], frameMs);
        expect(setAccessories).toHaveBeenCalledOnce();
        expect(labelFor).toHaveBeenCalledOnce();
        // What the record does not carry (joining their party) still lands, within the refresh.
        const frames = Math.ceil(BALANCE.townGhostLabelRefreshMs / frameMs) + 1;
        for (let frame = 0; frame < frames; frame++) f.layer.render([changed], frameMs);
        expect(labelFor).toHaveBeenCalledTimes(2);
        f.layer.reset();
    });

    it('wears a peer\'s nudges, and leaves the rig alone for a new string with the same look (parent #7316)', async () => {
        const setAccessories = vi
            .spyOn(PMDAnimationDriver.prototype, 'setAccessories')
            .mockImplementation((ids: readonly string[]) => [...ids]);
        onTestFinished(() => setAccessories.mockRestore());
        const f = await setup();
        const nudged = { ...peer, accessories: 'straw-hat,hat_2_-1_b_r15' };
        f.layer.render([nudged], frameMs);
        f.complete(f.manager);
        await f.pending;
        expect(f.layer.size).toBe(1);
        const hatFit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };
        // Dressed at spawn with the nudge.
        expect(setAccessories).toHaveBeenLastCalledWith(['straw-hat'], hatFit);
        setAccessories.mockClear();
        // Another spelling of the same look (a junk entry, a token for an
        // unworn slot): the same normalized string, so the rig is reused.
        f.layer.render([{ ...nudged, accessories: 'straw-hat,wat,face_1_1,hat_2_-1_b_r15', lastSeen: 1 }], frameMs);
        expect(setAccessories).not.toHaveBeenCalled();
        // A new nudge on the same hat is a new look.
        f.layer.render([{ ...nudged, accessories: 'straw-hat,hat_0_4', lastSeen: 2 }], frameMs);
        expect(setAccessories).toHaveBeenCalledExactlyOnceWith(
            ['straw-hat'], { hat: { x: 0, y: 4, rotation: 0, layer: 'auto' } },
        );
        f.layer.reset();
    });

    it('wears a peer\'s own nudge for each of the 8 facings, and re-dresses when one of them changes', async () => {
        const setAccessories = vi
            .spyOn(PMDAnimationDriver.prototype, 'setAccessories')
            .mockImplementation((ids: readonly string[]) => [...ids]);
        onTestFinished(() => setAccessories.mockRestore());
        const facings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map((facing, i) => [
            facing, { x: i - 3, y: 1 - i, rotation: 5 * (i - 3), layer: 'auto' as const },
        ]));
        const fit: AccessoryFit = { hat: { x: 1, y: 2, rotation: 0, layer: 'auto', facings } };
        const faced = { ...peer, accessories: formatAccessoryLook(['straw-hat'], fit) };
        const f = await setup();
        f.layer.render([faced], frameMs);
        f.complete(f.manager);
        await f.pending;
        expect(setAccessories).toHaveBeenLastCalledWith(['straw-hat'], fit);
        setAccessories.mockClear();
        const edited: AccessoryFit = {
            hat: { ...fit.hat!, facings: { ...facings, left: { x: 5, y: -8, rotation: 0, layer: 'behind' } } },
        };
        f.layer.render([{ ...faced, accessories: formatAccessoryLook(['straw-hat'], edited), lastSeen: 1 }], frameMs);
        expect(setAccessories).toHaveBeenCalledExactlyOnceWith(['straw-hat'], edited);
        f.layer.reset();
    });
});

describe('ghostFootprint: the card keeps the box it opened on, carried with the body', () => {
    it('measures the box from the body and puts it back down wherever the body stands', () => {
        const box = { left: 434, top: 158, right: 466, bottom: 198 };
        const footprint = ghostFootprint(box, { x: 450, y: 190 });
        expect(footprint).toEqual({ left: -16, top: -32, right: 16, bottom: 8 });
        expect(placeGhostFootprint(footprint, { x: 450, y: 190 })).toEqual(box);
        expect(placeGhostFootprint(footprint, { x: 460, y: 185 })).toEqual({ left: 444, top: 153, right: 476, bottom: 193 });
    });
});

/**
 * Zosma's districts draw only the ghosts near the camera's view, as the
 * square does (#5460 step 2): everyone in the room is held and moved, and a
 * ghost off the view is hidden and inactive and neither re-labeled, sorted
 * nor animated until it comes back, current. A room that hands in no view
 * (the club, the Stadium, the plot) draws every ghost as before.
 */
describe('a ghost off the camera view is held but not drawn (#5460 step 2)', () => {
    const frameMs = BALANCE.townGhostFrameMs;
    // The camera's view: x 0..320, y 0..180 (zoom 3 over a third of the map).
    const view = { x: 0, y: 0, width: 320, height: 180 };
    const farX = view.width + BALANCE.townGhostCullMarginPx + BALANCE.townGhostCullHysteresisPx + 50;

    interface Toggle { visible: boolean; active: boolean; setVisible(v: boolean): Toggle; setActive(a: boolean): Toggle }

    async function room(withView: boolean) {
        const f = await setup();
        const label = {
            visible: true, text: '',
            setPosition() {}, setColor() {}, destroy() {},
            setText(text: string) { label.text = text; },
            setVisible(visible: boolean) { label.visible = visible; },
        };
        f.opts.addLabel = (_x, _y, view) => { label.text = view.text; return label; };
        const labelFor = vi.fn((p: PeerPresence) => ({ text: p.name, colour: '#fff' }));
        f.opts.labelFor = labelFor;
        const sort = vi.fn();
        f.opts.sort = sort;
        if (withView) f.opts.viewRect = () => view;
        const hat = { visible: true, setVisible(visible: boolean) { hat.visible = visible; return hat; } };
        const images = vi.spyOn(PMDAnimationDriver.prototype, 'accessoryImages').mockReturnValue([hat] as never);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        const setIdle = vi.spyOn(PMDAnimationDriver.prototype, 'setIdle');
        onTestFinished(() => { images.mockRestore(); playWalk.mockRestore(); setIdle.mockRestore(); });
        f.layer.render([peer], frameMs);
        f.complete(f.manager);
        await f.pending;
        expect(f.layer.size).toBe(1);
        // Phaser's `active`, which the stock fake sprite does not carry.
        for (const s of f.fake.sprites) {
            Object.assign(s, { active: true, setActive(active: boolean) { (s as unknown as Toggle).active = active; return s; } });
        }
        const [, sprite] = f.onSpawn.mock.calls[0] as [string, GhostSprite];
        const body = sprite as unknown as Toggle;
        const shadow = f.fake.sprites.find(s => (s as unknown) !== sprite) as unknown as Toggle;
        sprite.getBounds = () => ({ x: sprite.x - 10, y: sprite.y - 20, width: 20, height: 24 });
        for (const spy of [labelFor, sort, playWalk, setIdle]) spy.mockClear();
        return { f, label, labelFor, sort, hat, playWalk, setIdle, body, shadow };
    }

    it('hides a ghost off the view and sets it inactive, still following presence', async () => {
        const r = await room(true);
        r.f.layer.render([peer], frameMs);
        expect(r.f.layer.snapshot()[0].inView).toBe(true);
        const shadowWas = r.shadow.visible;
        r.sort.mockClear();

        const away = { ...peer, name: 'Renamed', x: farX, y: 20, lastSeen: 1 };
        r.f.layer.render([away], frameMs);
        expect(r.body).toMatchObject({ visible: false, active: false });
        expect(r.shadow).toMatchObject({ visible: false, active: false });
        expect(r.label.visible).toBe(false);
        expect(r.hat.visible).toBe(false);
        expect(r.f.layer.snapshot()[0]).toMatchObject({ inView: false, x: farX, y: 20 });
        // Not drawn: no walk-up, no card hit, no 3D body.
        expect(r.f.layer.standing()).toEqual([]);
        expect(r.f.layer.bodyAt({ x: farX, y: 10 })).toBeNull();
        expect(r.f.layer.drawn('peer')).toBeUndefined();

        // Walking on out there, past a label refresh: moved, but not
        // re-labeled, sorted or animated.
        const frames = Math.ceil(BALANCE.townGhostLabelRefreshMs / frameMs) + 1;
        for (let n = 1; n <= frames; n++) {
            r.f.layer.render([{ ...away, x: farX + n, mv: 1, dir: 'left', lastSeen: 1 + n }], frameMs);
        }
        expect(r.f.layer.snapshot()[0].x).toBeGreaterThan(farX);
        expect(r.labelFor).not.toHaveBeenCalled();
        expect(r.label.text).toBe('Friend');
        expect(r.sort).not.toHaveBeenCalled();
        expect(r.playWalk).not.toHaveBeenCalled();
        expect(r.setIdle).not.toHaveBeenCalled();
        expect(r.body.visible).toBe(false);

        // Back in view: drawn this frame as it is now.
        const back = { ...away, x: 100, y: 50, mv: 0, dir: 'up' as const, lastSeen: 99 };
        r.f.layer.render([back], frameMs);
        expect(r.body).toMatchObject({ visible: true, active: true });
        expect(r.shadow).toMatchObject({ visible: shadowWas, active: true });
        expect(r.label.visible).toBe(true);
        expect(r.label.text).toBe('Renamed');
        expect(r.sort).toHaveBeenCalledOnce();
        expect(r.setIdle).toHaveBeenLastCalledWith('up');
        expect(r.f.layer.snapshot()[0]).toMatchObject({ inView: true, x: 100, y: 50, direction: 'up', walking: false });
        expect(r.f.layer.standing()).toEqual([{ peerId: 'peer', x: 100, y: 50 }]);
        r.f.layer.reset();
    });

    it('comes back walking when it walks back in', async () => {
        const r = await room(true);
        r.f.layer.render([{ ...peer, x: farX, lastSeen: 1 }], frameMs);
        expect(r.body.visible).toBe(false);
        // A walk in from just past the margin: the track says moving.
        const edge = view.width + BALANCE.townGhostCullMarginPx;
        let report: PeerPresence = { ...peer, x: edge + 10, lastSeen: 2, mv: 1, dir: 'left' };
        r.f.layer.render([report], frameMs);
        for (let n = 0; n < 30 && r.body.visible === false; n++) {
            report = { ...report, x: report.x - 2, lastSeen: report.lastSeen + 1 };
            r.f.layer.render([report], frameMs);
        }
        expect(r.body).toMatchObject({ visible: true, active: true });
        expect(r.playWalk).toHaveBeenCalledWith('left');
        expect(r.f.layer.snapshot()[0]).toMatchObject({ inView: true, walking: true, direction: 'left' });
        r.f.layer.reset();
    });

    it('a room with no view draws every ghost, as before', async () => {
        const r = await room(false);
        const away = { ...peer, name: 'Renamed', x: farX * 4, y: 20, lastSeen: 1 };
        r.f.layer.render([away], frameMs);
        expect(r.body).toMatchObject({ visible: true, active: true });
        expect(r.label.visible).toBe(true);
        expect(r.label.text).toBe('Renamed');
        expect(r.sort).toHaveBeenCalled();
        expect(r.f.layer.snapshot()[0]).toMatchObject({ inView: true, x: farX * 4 });
        expect(r.f.layer.standing()).toEqual([{ peerId: 'peer', x: farX * 4, y: 20 }]);
        r.f.layer.reset();
    });
});
