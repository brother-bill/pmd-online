import { describe, expect, it, vi } from 'vitest';

import { GhostStepQueue } from '../lib/ghost-step-queue';
import type { StatusBadgeRig } from '../lib/badges/status-badge-rig';
import { getPMDMove, userMoveEffect } from '../../../shared/lib/pokemon-data';
import { speciesFormVariant } from '../../../shared/lib/sprites/sprite-variant';
import { DungeonScene } from './dungeon.scene';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import {
    PRESENCE_TICK_MS,
    PartyPresence,
    dungeonPresenceStatus,
    ghostLook,
    isKnownSpecies,
    type GhostPresence,
    type PartyGhost,
    type PartyPresenceHost,
} from './party-presence';

/**
 * Party presence, pulled out of `DungeonScene` (audit PMD-05): a teammate's
 * ghost, the round-wait '…' and the badge row over each ghost, and the
 * status we broadcast. These pin what the scene did before the move, with a
 * hand-built host and hand-built sprites — no Phaser game.
 */

type Host = { -readonly [K in keyof PartyPresenceHost]: PartyPresenceHost[K] };

function makeHost(overrides: Partial<Host> = {}) {
    const loadPokemon = vi.fn(async (): Promise<unknown> => undefined);
    const preloadMoves = vi.fn(async () => undefined);
    const host: Host = {
        stage: { time: { now: 0 } } as unknown as PartyPresenceHost['stage'],
        pokemonLoader: { loadPokemon } as unknown as PartyPresenceHost['pokemonLoader'],
        particleLoader: { preloadMoves },
        session: { selfId: 'self', peers: () => [] } as unknown as PartyPresenceHost['session'],
        floorSync: { isSyncing: () => false, roundPeers: () => [] } as unknown as PartyPresenceHost['floorSync'],
        selfSprite: undefined,
        dungeonActive: true,
        bossIntroActive: false,
        peerSampledAt: vi.fn(),
        ...overrides,
    };
    return { host, loadPokemon, preloadMoves };
}

function fakeSprite(x = 0, y = 0) {
    const sprite = {
        x,
        y,
        visible: true,
        displayHeight: 40,
        alpha: 1,
        setPosition: vi.fn((nx: number, ny: number) => Object.assign(sprite, { x: nx, y: ny })),
        setVisible: vi.fn((v: boolean) => Object.assign(sprite, { visible: v })),
        setAlpha: vi.fn((a: number) => Object.assign(sprite, { alpha: a })),
        destroy: vi.fn(),
    };
    return sprite;
}

/** A standing ghost at `at`, its step queue on a clock the test owns. */
function fakeGhost(clock: { now: number }, at = { x: 3, y: 4 }, identity = 'Eevee') {
    const sprite = fakeSprite();
    const shadow = fakeSprite();
    const driver = { setIdle: vi.fn(), playWalk: vi.fn(), setAccessories: vi.fn(), setAsleep: vi.fn() };
    const ghost = {
        sprite,
        shadow,
        species: 'Eevee',
        identity,
        driver,
        direction: 'down',
        walking: false,
        steps: new GhostStepQueue({ now: () => clock.now }, at),
    };
    return { ghost: ghost as unknown as PartyGhost, sprite, shadow, driver };
}

/** A badge row that is already glued to `sprite`, so the frame reuses it. */
function fakeRig(sprite: object) {
    return {
        anchor: sprite,
        setStatuses: vi.fn(),
        setStatStages: vi.fn(),
        setVisible: vi.fn(),
        destroy: vi.fn(),
    } as unknown as StatusBadgeRig & { destroy: ReturnType<typeof vi.fn> };
}

function peer(overrides: Partial<GhostPresence> = {}): GhostPresence {
    return { peerId: 'peer-a', species: 'Eevee', x: 3, y: 4, hp: 20, ...overrides };
}

describe('dungeonPresenceStatus — what we tell the party about ourselves', () => {
    const adapter = {
        stats: {
            hp: 17,
            maxHp: 30,
            level: 12,
            atk: 21,
            def: 18,
            spAtk: 25,
            spDef: 19,
            statStages: { atk: 11, def: 10, spAtk: 8, spDef: 10, speed: 10, accuracy: 10, evasion: 10 },
        },
        position: { x: 5, y: 6 },
        direction: 'left',
        statuses: [{ type: 'burn' }, { type: 'confusion' }],
        megaForme: undefined,
        moves: ['Ember', 'Scratch'],
    } as unknown as Parameters<typeof dungeonPresenceStatus>[0];

    it('carries position, vitals, real stats, statuses and the non-neutral stages', () => {
        expect(
            dungeonPresenceStatus(adapter, { dungeonId: 'tiny-woods', floor: 3, midStep: false }),
        ).toEqual({
            location: 'dungeon',
            dungeonId: 'tiny-woods',
            floor: 3,
            hp: 17,
            maxHp: 30,
            x: 5,
            y: 6,
            dir: 'left',
            mv: 0,
            level: 12,
            st: 'burn,confusion',
            stg: 'atk:11,spAtk:8',
            atk: 21,
            def: 18,
            spa: 25,
            spd: 19,
            mega: '',
            fm: '',
            il: '',
            ab: '',
            ty: '',
            hi: '',
            mvs: 'Ember,Scratch',
        });
    });

    it("names Illusion's guise, '' without one (#6486, part 19)", () => {
        const status = dungeonPresenceStatus(
            { ...adapter, stats: { ...adapter.stats, illusion: { species: 'Eevee', name: 'Eevee' } } } as unknown as typeof adapter,
            { dungeonId: '', floor: 1, midStep: false },
        );
        expect(status).toMatchObject({ il: 'Eevee' });
    });

    it("names a move's forme (Relic Song's Pirouette) beside the mega, '' for the base", () => {
        const status = dungeonPresenceStatus(
            { ...adapter, formeSpecies: 'Meloetta-Pirouette' } as unknown as typeof adapter,
            { dungeonId: '', floor: 1, midStep: false },
        );
        expect(status).toMatchObject({ mega: '', fm: 'Meloetta-Pirouette' });
    });

    it("names an ability swap's ability for the floor (#6486, part 17), '' for its own", () => {
        const status = dungeonPresenceStatus(
            { ...adapter, stats: { ...adapter.stats, abilityOverride: 'Mummy' } } as unknown as typeof adapter,
            { dungeonId: '', floor: 1, midStep: false },
        );
        expect(status).toMatchObject({ ab: 'Mummy' });
    });

    it("names the held item's id (doc 06 §3.12), '' for none", () => {
        const status = dungeonPresenceStatus(
            { ...adapter, heldItem: 'gaggle_specs' } as unknown as typeof adapter,
            { dungeonId: '', floor: 1, midStep: false },
        );
        expect(status).toMatchObject({ hi: 'gaggle_specs' });
        expect(
            dungeonPresenceStatus({ ...adapter, heldItem: null } as unknown as typeof adapter, {
                dungeonId: '',
                floor: 1,
                midStep: false,
            }),
        ).toMatchObject({ hi: '' });
    });

    it('flags a step in flight, names the mega forme, and sends no statuses as empty', () => {
        const status = dungeonPresenceStatus(
            { ...adapter, statuses: undefined, megaForme: 'Mega-X' } as unknown as typeof adapter,
            { dungeonId: '', floor: 1, midStep: true },
        );
        expect(status).toMatchObject({ mv: 1, mega: 'Mega-X', st: '' });
    });
});

describe('the presence throttle', () => {
    it('ticks once per PRESENCE_TICK_MS, and publishSoon makes the next frame a tick', () => {
        const presence = new PartyPresence(makeHost().host);
        expect(presence.tickDue(1_000)).toBe(true);
        expect(presence.tickDue(1_000 + PRESENCE_TICK_MS - 1)).toBe(false);
        expect(presence.tickDue(1_000 + PRESENCE_TICK_MS)).toBe(true);
        presence.publishSoon();
        expect(presence.tickDue(1_000 + PRESENCE_TICK_MS + 1)).toBe(true);
    });
});

describe("Illusion's guise on a teammate's ghost (#6486, part 19)", () => {
    it('draws the ghost as the guise, in its plain form, and as itself without one', () => {
        expect(ghostLook(peer({ species: 'Zoroark', il: 'Eevee', fm: '', mega: '' })).species).toBe('Eevee');
        expect(ghostLook(peer({ species: 'Zoroark', il: '' })).species).toBe('Zoroark');
        expect(ghostLook(peer({ species: 'Zoroark', il: 'Unknown' })).species).toBe('Zoroark');
        // The leader's own look, spots and gender say nothing about the guise.
        expect(ghostLook(peer({ species: 'Zoroark', il: 'Bulbasaur', lk: 1, gd: 2 }))).toMatchObject({ lk: 0, sp: 0, gd: 0 });
    });

    it("loads the guise's sprite for the ghost", () => {
        const { host, loadPokemon } = makeHost();
        const presence = new PartyPresence(host);
        presence.reconcile([peer({ species: 'Zoroark', il: 'Eevee' })]);
        expect((loadPokemon.mock.calls.at(-1) as unknown[] | undefined)?.[2]).toBe('Eevee');
    });
});

describe('reconciling ghosts with the teammates on this floor', () => {
    it('never spawns off a placeholder species', () => {
        const { host, loadPokemon } = makeHost();
        const presence = new PartyPresence(host);
        presence.reconcile([peer({ species: 'Unknown' })]);
        presence.reconcile([peer({ species: '' })]);
        expect(loadPokemon).not.toHaveBeenCalled();
        expect(isKnownSpecies('Unknown')).toBe(false);
        expect(isKnownSpecies(undefined)).toBe(false);
        expect(isKnownSpecies('Eevee')).toBe(true);
    });

    it('asks for one load per identity while it is in flight, and a new one for a new coat', () => {
        const { host, loadPokemon } = makeHost();
        loadPokemon.mockReturnValue(new Promise(() => undefined));
        const presence = new PartyPresence(host);
        presence.reconcile([peer()]);
        presence.reconcile([peer()]);
        expect(loadPokemon).toHaveBeenCalledOnce();
        presence.reconcile([peer({ shiny: 1 })]);
        expect(loadPokemon).toHaveBeenCalledTimes(2);
    });

    // The manager is the loader's, shared with every caller of the key on
    // the floor: destroying it freed their sheets under them. The cache
    // frees it at the scene's shutdown.
    it('drops a load that comes back for an identity presence has since moved past, leaving the shared manager be', async () => {
        const { host, loadPokemon } = makeHost();
        const manager = { destroy: vi.fn() };
        let land!: (value: unknown) => void;
        loadPokemon.mockReturnValueOnce(new Promise(resolve => (land = resolve)));
        loadPokemon.mockReturnValue(new Promise(() => undefined));
        const presence = new PartyPresence(host);
        presence.reconcile([peer()]);
        // They mega-evolved while the base art loaded
        presence.reconcile([peer({ mega: 'Mega' })]);
        land(manager);
        // The spawn's continuation runs on the microtasks after the load lands.
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(manager.destroy).not.toHaveBeenCalled();
        expect(presence.ghosts.size).toBe(0);
    });

    // Team shadows (owner 2026-12-19): a co-op teammate is on our side, so
    // their ghost stands on the team's yellow shadow, still at the ghost's 0.3.
    it("stands a teammate's ghost on the team shadow, set before its sprites mount", async () => {
        const { host, loadPokemon } = makeHost();
        loadPokemon.mockResolvedValue({});
        const sprite = fakeSprite();
        const shadow = fakeSprite();
        const tone = vi.spyOn(PMDAnimationDriver.prototype, 'setShadowTone').mockImplementation(() => undefined);
        const init = vi.spyOn(PMDAnimationDriver.prototype, 'initSprites')
            .mockReturnValue({ sprite, shadow } as unknown as ReturnType<PMDAnimationDriver['initSprites']>);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        try {
            const presence = new PartyPresence(host);
            presence.reconcile([peer()]);
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(presence.ghosts.size).toBe(1);
            expect(tone).toHaveBeenCalledExactlyOnceWith('team');
            expect(tone.mock.invocationCallOrder[0]).toBeLessThan(init.mock.invocationCallOrder[0]);
            expect(shadow.alpha).toBe(0.3);
        } finally {
            vi.restoreAllMocks();
        }
    });

    /** Ghosts standing after `presences` arrive and their loads land. */
    async function landedGhosts(presences: readonly GhostPresence[]) {
        const { host, loadPokemon } = makeHost();
        loadPokemon.mockResolvedValue({});
        vi.spyOn(PMDAnimationDriver.prototype, 'setShadowTone').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(
            () => ({ sprite: fakeSprite(), shadow: fakeSprite() }) as unknown as ReturnType<PMDAnimationDriver['initSprites']>,
        );
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation(() => []);
        try {
            const presence = new PartyPresence(host);
            // Two ticks, as a scene runs them: the second must find the ghost
            // standing, not ask for its sprite again.
            for (let tick = 0; tick < 2; tick++) {
                presence.reconcile(presences);
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            return { ghosts: presence.ghosts, loadPokemon };
        } finally {
            vi.restoreAllMocks();
        }
    }

    // Player report 2026-12-25 ("I can't see my friend"): the coat a load was
    // started in was compared with one rebuilt without the look and the
    // spots, so these loads were always thrown away, once a tick, in silence.
    it.each([
        ['in its usual colors', peer({ species: 'Bulbasaur' }), {}],
        ['in a look', peer({ species: 'Bulbasaur', lk: 1 }), { look: '0001' }],
        ["with a Spinda's own spots", peer({ species: 'Spinda', sp: 123 }), { spots: 123 }],
        ['shiny', peer({ species: 'Bulbasaur', shiny: 1 }), { shiny: true }],
        ['as a female', peer({ species: 'Pikachu', gd: 2 }), { female: true }],
        ['as a Mega', peer({ species: 'Lucario', mega: 'Mega' }), { mega: 'Mega' }],
    ] as const)('draws a teammate %s, from one load', async (_name, teammate, coat) => {
        const { ghosts, loadPokemon } = await landedGhosts([teammate]);
        expect(ghosts.has('peer-a')).toBe(true);
        expect(loadPokemon).toHaveBeenCalledOnce();
        expect((loadPokemon.mock.calls as unknown[][])[0]?.[3]).toMatchObject(coat);
    });

    it("rebuilds a ghost in its forme's art when a move changes its forme, and back", () => {
        const { host, loadPokemon } = makeHost();
        loadPokemon.mockReturnValue(new Promise(() => undefined));
        const presence = new PartyPresence(host);
        const meloetta = (fm?: string) => peer({ species: 'Meloetta', ...(fm !== undefined ? { fm } : {}) });
        presence.reconcile([meloetta('')]);
        presence.reconcile([meloetta('Meloetta-Pirouette')]);
        presence.reconcile([meloetta('Meloetta-Pirouette')]);
        expect(loadPokemon).toHaveBeenCalledTimes(2);
        const calls = loadPokemon.mock.calls as unknown[][];
        expect(calls[1]?.[3]).toMatchObject({ form: speciesFormVariant('Meloetta-Pirouette') });
        expect(calls[0]?.[3]).not.toHaveProperty('form');
        presence.reconcile([meloetta('')]);
        expect(loadPokemon).toHaveBeenCalledTimes(3);
    });

    it('fetches a moveset’s particles once, and never more than a leader’s moves', () => {
        const { host, preloadMoves } = makeHost();
        const presence = new PartyPresence(host);
        const mvs = 'Ember,Scratch,Growl,Leer,Tackle';
        presence.reconcile([peer({ species: 'Unknown', mvs })]);
        presence.reconcile([peer({ species: 'Unknown', mvs })]);
        expect(preloadMoves).toHaveBeenCalledExactlyOnceWith(
            host.stage,
            ['Ember', 'Scratch', 'Growl', 'Leer'].map(name => getPMDMove(name)),
        );
        presence.reconcile([peer({ species: 'Unknown', mvs: 'Tackle' })]);
        expect(preloadMoves).toHaveBeenCalledTimes(2);
    });

    it('fetches the effect a teammate’s forme gives a move, again when the forme changes', () => {
        const { host, preloadMoves } = makeHost();
        const presence = new PartyPresence(host);
        const wheel = getPMDMove('Aura Wheel');
        presence.reconcile([peer({ species: 'Morpeko', fm: '', mvs: 'Aura Wheel' })]);
        presence.reconcile([peer({ species: 'Morpeko', fm: 'Morpeko-Hangry', mvs: 'Aura Wheel' })]);
        presence.reconcile([peer({ species: 'Morpeko', fm: 'Morpeko-Hangry', mvs: 'Aura Wheel' })]);
        expect(preloadMoves.mock.calls).toEqual([
            [host.stage, [wheel]],
            [host.stage, [userMoveEffect(wheel, { species: 'Morpeko', formeSpecies: 'Morpeko-Hangry' })]],
        ]);
    });

    it('destroys the ghost of a teammate who left the floor', () => {
        const clock = { now: 0 };
        const presence = new PartyPresence(makeHost().host);
        const { ghost, sprite, shadow } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        presence.reconcile([]);
        expect(sprite.destroy).toHaveBeenCalledOnce();
        expect(shadow.destroy).toHaveBeenCalledOnce();
        expect(presence.ghosts.size).toBe(0);
    });

    it('dims a downed teammate and a stairs-waiter, and leaves a blinking ghost alone', () => {
        const clock = { now: 0 };
        const presence = new PartyPresence(makeHost().host);
        const { ghost, sprite } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);

        presence.reconcile([peer()]);
        expect(sprite.alpha).toBe(0.55);
        presence.reconcile([peer({ atStairs: 1 })]);
        expect(sprite.alpha).toBe(0.4);
        presence.reconcile([peer({ hp: 0, atStairs: 1 })]);
        expect(sprite.alpha).toBe(0.25);

        ghost.blinking = true;
        presence.reconcile([peer()]);
        expect(sprite.alpha).toBe(0.25);
    });

    it('hides a ghost behind our boss intro or their own cutscene', () => {
        const clock = { now: 0 };
        const { host } = makeHost();
        const presence = new PartyPresence(host);
        const { ghost, sprite, shadow } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);

        presence.reconcile([peer({ inCutscene: 1 })]);
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        presence.reconcile([peer()]);
        expect(sprite.visible).toBe(true);
        host.bossIntroActive = true;
        presence.reconcile([peer()]);
        expect(sprite.visible).toBe(false);
    });

    it('hands every sampled tile to the monster-house back-stop and settles the idle facing', () => {
        const clock = { now: 0 };
        const { host } = makeHost();
        const presence = new PartyPresence(host);
        const { ghost, driver } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);

        presence.reconcile([peer({ dir: 'left', accessories: '' })]);

        expect(host.peerSampledAt).toHaveBeenCalledExactlyOnceWith(3, 4);
        expect(driver.setIdle).toHaveBeenCalledExactlyOnceWith('left');
        expect(ghost.direction).toBe('left');
        expect(driver.setAccessories).toHaveBeenCalledOnce();
    });

    it('dresses a ghost in the peer\'s look, nudges and all (parent #7316)', () => {
        const clock = { now: 0 };
        const { host } = makeHost();
        const presence = new PartyPresence(host);
        const { ghost, driver } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);

        presence.reconcile([peer({ accessories: 'straw-hat,sunglasses,hat_2_-1_b_r15,neck_1_1' })]);

        // The neck token has no piece worn: dropped, as the session drops it.
        expect(driver.setAccessories).toHaveBeenCalledExactlyOnceWith(
            ['straw-hat', 'sunglasses'],
            { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } },
        );
    });
});

describe('the per-frame drive', () => {
    it('walks a ghost along its queued step and settles it on the tile', () => {
        const clock = { now: 0 };
        const { host } = makeHost();
        const presence = new PartyPresence(host);
        const { ghost, sprite, driver } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        presence.statusRigs.set('peer-a', fakeRig(sprite));

        presence.frame();
        const restingX = sprite.x;
        ghost.steps.push({ x: 4, y: 4 });
        clock.now = 100;
        presence.frame();
        expect(driver.playWalk).toHaveBeenCalledExactlyOnceWith('right');
        expect(ghost.walking).toBe(true);
        expect(sprite.x).toBeGreaterThan(restingX);

        clock.now = 10_000;
        presence.frame();
        expect(ghost.walking).toBe(false);
        expect(driver.setIdle).toHaveBeenLastCalledWith('right');
    });

    it('holds the walk cycle while presence still reports the peer mid-step', () => {
        const clock = { now: 0 };
        const presence = new PartyPresence(makeHost().host);
        const { ghost, sprite, driver } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        presence.statusRigs.set('peer-a', fakeRig(sprite));
        ghost.walking = true;
        ghost.lastMv = 1;

        presence.frame();

        expect(ghost.walking).toBe(true);
        expect(driver.setIdle).not.toHaveBeenCalled();
    });

    it('leaves a swinging ghost’s animation to its swing', () => {
        const clock = { now: 0 };
        const presence = new PartyPresence(makeHost().host);
        const { ghost, sprite, driver } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        presence.statusRigs.set('peer-a', fakeRig(sprite));
        ghost.swinging = true;
        ghost.steps.push({ x: 4, y: 4 });
        clock.now = 100;

        presence.frame();

        expect(driver.playWalk).not.toHaveBeenCalled();
        expect(sprite.setPosition).toHaveBeenCalled();
    });

    it('drops the badge row of a ghost that is gone', () => {
        const presence = new PartyPresence(makeHost().host);
        const rig = fakeRig({});
        presence.statusRigs.set('peer-gone', rig);
        presence.frame();
        expect(rig.destroy).toHaveBeenCalledOnce();
        expect(presence.statusRigs.size).toBe(0);
    });
});

describe('round-wait markers', () => {
    function marker() {
        const m = {
            visible: true,
            setVisible: vi.fn((v: boolean) => Object.assign(m, { visible: v })),
            setPosition: vi.fn(() => m),
            destroy: vi.fn(),
        };
        return m;
    }

    it('are torn down while the floor is not syncing', () => {
        const presence = new PartyPresence(makeHost().host);
        const self = marker();
        presence.waitMarkers.set('self', self as never);
        presence.frame();
        expect(self.destroy).toHaveBeenCalledOnce();
        expect(presence.waitMarkers.size).toBe(0);
    });

    it('show over whoever spent their allowance, and follow a ghost off the floor', () => {
        const clock = { now: 0 };
        const selfSprite = fakeSprite(10, 20);
        const { host } = makeHost({
            selfSprite: selfSprite as never,
            floorSync: {
                isSyncing: () => true,
                roundPeers: () => [
                    { peerId: 'self', spent: 1, allowance: 1 },
                    { peerId: 'peer-a', spent: 0, allowance: 1 },
                ],
            } as unknown as PartyPresenceHost['floorSync'],
        });
        const presence = new PartyPresence(host);
        const { ghost, sprite } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        presence.statusRigs.set('peer-a', fakeRig(sprite));
        const self = marker();
        const theirs = marker();
        presence.waitMarkers.set('self', self as never);
        presence.waitMarkers.set('peer-a', theirs as never);

        presence.frame();
        expect(self.visible).toBe(true);
        expect(self.setPosition).toHaveBeenCalledWith(10, 20 - 40 * 0.45);
        expect(theirs.visible).toBe(false);

        // The run is over: our own marker goes, even with the round spent
        host.dungeonActive = false;
        presence.frame();
        expect(self.visible).toBe(false);

        presence.reconcile([]);
        presence.frame();
        expect(theirs.destroy).toHaveBeenCalledOnce();
        expect(presence.waitMarkers.has('peer-a')).toBe(false);
        expect(presence.waitMarkers.has('self')).toBe(true);
    });
});

describe('tearing the floor down', () => {
    it('destroys every ghost, marker and badge row, and forgets pending loads', () => {
        const clock = { now: 0 };
        const { host, loadPokemon } = makeHost();
        loadPokemon.mockReturnValue(new Promise(() => undefined));
        const presence = new PartyPresence(host);
        const { ghost, sprite, shadow } = fakeGhost(clock);
        presence.ghosts.set('peer-a', ghost);
        const rig = fakeRig(sprite);
        presence.statusRigs.set('peer-a', rig);
        const marker = { destroy: vi.fn() };
        presence.waitMarkers.set('self', marker as never);
        presence.reconcile([peer({ peerId: 'peer-b', species: 'Pikachu' })]);
        expect(loadPokemon).toHaveBeenCalledOnce();

        presence.destroy();

        expect(sprite.destroy).toHaveBeenCalled();
        expect(shadow.destroy).toHaveBeenCalled();
        expect(rig.destroy).toHaveBeenCalledOnce();
        expect(marker.destroy).toHaveBeenCalledOnce();
        expect(presence.ghosts.size + presence.statusRigs.size + presence.waitMarkers.size).toBe(0);
        // The pending load was forgotten, so the next floor asks again
        presence.reconcile([peer({ peerId: 'peer-b', species: 'Pikachu' })]);
        expect(loadPokemon).toHaveBeenCalledTimes(2);
    });
});

describe('DungeonScene drives presence', () => {
    type Call = (...args: unknown[]) => unknown;
    const method = (name: string): Call =>
        (DungeonScene.prototype as unknown as Record<string, Call>)[name];

    /** A stand-in scene whose presence is real and whose grid half is stubbed. */
    function sceneWith(opts: { active?: boolean; catchingUp?: boolean } = {}) {
        const { host } = makeHost();
        const presence = new PartyPresence(host);
        const frame = vi.spyOn(presence, 'frame');
        const reconcile = vi.spyOn(presence, 'reconcile');
        const updateLocalStatus = vi.fn();
        const onFloor = [peer({ species: 'Unknown' })];
        const grid = {
            syncFloorProtocol: vi.fn(),
            tryReviveFallenTeammate: vi.fn(),
            reconcilePeerMirrors: vi.fn(),
            publishTeammates: vi.fn(),
            reconcileReplicatedEnemies: vi.fn(),
            reconcileReplicatedEscorts: vi.fn(async () => undefined),
            reconcileSelfPosition: vi.fn(),
            // A downed player with nobody standing (doc 10 §5): its own
            // spec is `coop-downed-exit.spec.ts`; here, only its cadence.
            checkStrandedDown: vi.fn(),
        };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            partyPresenceController: presence,
            session: {
                isActive: () => opts.active ?? true,
                updateLocalStatus,
                peersOnFloor: vi.fn(() => onFloor),
            },
            floorSync: { isCatchingUp: () => opts.catchingUp ?? false, submitIntent: vi.fn() },
            run: { describeForParty: () => ({ dungeonId: 'tiny-woods' }), dungeon: () => undefined, shortcutWord: () => null, sparring: () => null },
            dungeonTurnStore: { floorNumber: () => 2 },
            player: { isMidStep: false },
            playerAdapter: {
                stats: { hp: 10, maxHp: 10, level: 5, atk: 1, def: 1, spAtk: 1, spDef: 1, statStages: {} },
                position: { x: 1, y: 2 },
                direction: 'down',
                statuses: [],
                moves: ['Tackle'],
            },
            ...grid,
        }) as DungeonScene;
        return { scene, presence, frame, reconcile, updateLocalStatus, onFloor, grid };
    }

    it('draws every frame, but publishes and reconciles once per presence tick', () => {
        vi.useFakeTimers({ now: 50_000 });
        try {
            const s = sceneWith();
            method('syncPartyPresence').call(s.scene);
            method('syncPartyPresence').call(s.scene);
            expect(s.frame).toHaveBeenCalledTimes(2);
            expect(s.updateLocalStatus).toHaveBeenCalledOnce();
            expect(s.updateLocalStatus).toHaveBeenCalledWith(
                expect.objectContaining({ location: 'dungeon', dungeonId: 'tiny-woods', floor: 2, x: 1, y: 2, mv: 0 }),
            );
            expect(s.reconcile).toHaveBeenCalledExactlyOnceWith(s.onFloor);
            expect(s.grid.checkStrandedDown).toHaveBeenCalledOnce();
            expect(s.grid.reconcilePeerMirrors).toHaveBeenCalledExactlyOnceWith(s.onFloor, new Set(['peer-a']));

            // A revive or a restarted spar publishes on the very next frame
            method('restartSparGame').call(Object.assign(s.scene, {
                floorSync: { ...(s.scene as unknown as { floorSync: object }).floorSync, isSpectator: () => true },
                closeSparResult: vi.fn(),
            }));
            method('syncPartyPresence').call(s.scene);
            expect(s.updateLocalStatus).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('draws nothing outside a party, and holds the ghosts while the floor catches up', () => {
        const solo = sceneWith({ active: false });
        method('syncPartyPresence').call(solo.scene);
        expect(solo.frame).not.toHaveBeenCalled();
        expect(solo.updateLocalStatus).not.toHaveBeenCalled();

        const catchingUp = sceneWith({ catchingUp: true });
        method('syncPartyPresence').call(catchingUp.scene);
        expect(catchingUp.frame).toHaveBeenCalledOnce();
        expect(catchingUp.updateLocalStatus).toHaveBeenCalledOnce();
        expect(catchingUp.reconcile).not.toHaveBeenCalled();
    });

    it('tears presence down with the grid mirrors', () => {
        const s = sceneWith();
        const destroy = vi.spyOn(s.presence, 'destroy');
        const remove = vi.fn();
        const mirror = { id: 'peer-a' };
        Object.assign(s.scene, { entityGrid: { remove }, peerMirrors: new Map([['peer-a', mirror]]) });
        method('destroyGhosts').call(s.scene);
        expect(destroy).toHaveBeenCalledOnce();
        expect(remove).toHaveBeenCalledExactlyOnceWith(mirror);
    });
});
