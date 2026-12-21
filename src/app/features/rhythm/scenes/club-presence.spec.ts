import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    PRESENCE_LOCATIONS,
    SCENE_REGISTRY,
    WORLD_SCENES,
    locationKeyFor,
    presenceForScene,
} from '../../../shared/config/scene-registry';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { CLUB_WALK } from '../config/rhythm.config';
import { parseAccessoryIds, parseAccessoryLook } from '../../../shared/config/accessories.config';
import { accessoryDepth } from '../../../shared/lib/pokemon-sprite/pokemon-accessory-rig';
import { sortClubActor, wardrobePresence } from './club-stage';
import { PeerGhostLayer } from '../../town/scenes/district/peer-ghosts';
import { SHADOW_DEPTH_GAP } from '../../../core/scenes/district-kit/district-plumbing';
import type { GhostSprite, PeerGhostOptions } from '../../town/scenes/district/peer-ghosts';
import type { GhostLabelView } from '../../town/scenes/district/town-peers';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';

/**
 * The Stadium's multiplayer (doc 26 §10.6) — owner 2026-09-21: "when in the
 * stadium (dance room), it doesn't support multiplayer (players aren't able to
 * see each other in there, they get a different instance it seems and their
 * body remains in the hub world while they are in the dance floor)".
 *
 * Two symptoms, ONE omission: the club never broadcast a `location`, so every
 * other client went on drawing the walker's last OUTDOOR position (a body left
 * standing in the Guild Grounds) and no client could list who was on the dance
 * floor. Both turn on the scene registry's `presence: 'club'` tag, which is
 * why most of this file is about that tag and the reconcile it feeds.
 *
 * ## Doubles, and no mocking at all
 *
 * `PeerGhostLayer` is deliberately `import type Phaser` only (see its header),
 * so the whole spawn/step/despawn cycle steps here without the bundle. The
 * REAL `PMDAnimationDriver` runs against the scene double below — nothing is
 * stubbed, because `vi.mock` is unavailable for relative imports under
 * `@angular/build:unit-test` and because the driver needs no help: every one
 * of its animation calls is guarded by `spritesAlive()`, which reads
 * `sprite.scene`, and a fake sprite has none. So it no-ops exactly where a
 * spec about presence wants it to, and the reconcile around it is the shipped
 * code rather than a re-description of it.
 */

/** The real locale files — these specs read the labels that actually ship. */
const LOCALES = ['en', 'es', 'ja'].map(lang => {
    const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
        .map(p => join(process.cwd(), p))
        .find(existsSync);
    return { lang, bundle: JSON.parse(readFileSync(path!, 'utf-8')) as Record<string, unknown> };
});

/** `ClubScene.GHOST_LABEL_DY` — the districts' 26px at the club's own scale. */
const GHOST_LABEL_DY = 26 * CLUB_WALK.scale;

// ───────────────────────────────────────────────────────────────── the doubles

interface FakeSprite extends GhostSprite {
    alpha: number;
    scale: number;
    destroyed: boolean;
    /** Deliberately absent: see this file's header — it is what silences the
     *  driver's animation calls. Declared so the intent is not a typo. */
    scene?: undefined;
}

function fakeSprite(x: number, y: number): FakeSprite {
    const sprite: FakeSprite = {
        x,
        y,
        depth: 10,
        alpha: 1,
        scale: 1,
        destroyed: false,
        setPosition(nx, ny) {
            sprite.x = nx;
            sprite.y = ny;
            return sprite;
        },
        setAlpha(a: number) {
            sprite.alpha = a;
            return sprite;
        },
        setScale(s: number) {
            sprite.scale = s;
            return sprite;
        },
        setDepth(d: number) {
            sprite.depth = d;
            return sprite;
        },
        destroy() {
            sprite.destroyed = true;
            return sprite;
        },
    };
    return sprite;
}

interface FakeLabel {
    x: number;
    y: number;
    text: string;
    colour: string;
    /** Every re-raster a label paid for: `setText` and `setColor` calls. */
    rewrites: number;
    destroyed: boolean;
    setPosition(x: number, y: number): FakeLabel;
    setText(text: string): FakeLabel;
    setColor(colour: string): FakeLabel;
    destroy(): void;
}

function fakeLabel(x: number, y: number, view?: GhostLabelView): FakeLabel {
    const label: FakeLabel = {
        x,
        y,
        text: view?.text ?? '',
        colour: view?.colour ?? '',
        rewrites: 0,
        destroyed: false,
        setPosition(nx, ny) {
            label.x = nx;
            label.y = ny;
            return label;
        },
        setText(text) {
            label.text = text;
            label.rewrites += 1;
            return label;
        },
        setColor(colour) {
            label.colour = colour;
            label.rewrites += 1;
            return label;
        },
        destroy() {
            label.destroyed = true;
        },
    };
    return label;
}

/** All `PMDAnimationDriver.initSprites` asks of a scene. */
const fakeScene = {
    add: { sprite: (x: number, y: number) => fakeSprite(x, y) },
} as never;

/** A loader that always answers, so the layer's `await` resolves. */
const loader = {
    loadPokemon: async () => ({}) as never,
} as unknown as PokemonLoaderService;

/** One peer's presence record, in the shape the wire carries. */
function peer(over: Partial<PeerPresence> = {}): PeerPresence {
    return {
        peerId: 'peer-a',
        name: 'Ember',
        species: 'Charmander',
        badge: '',
        location: 'club',
        floor: 0,
        hp: 20,
        maxHp: 20,
        x: 700,
        y: 880,
        dir: 'down',
        mv: 0,
        lastSeen: 0,
        ...over,
    };
}

/** What `ClubScene.ghosts()` passes, so the spec drives the shipped options. */
function clubLayer(
    over: Partial<PeerGhostOptions> = {},
    pokemonLoader: PokemonLoaderService = loader,
): PeerGhostLayer {
    return new PeerGhostLayer(fakeScene, pokemonLoader, {
        scale: CLUB_WALK.scale,
        labelDy: GHOST_LABEL_DY,
        addLabel: (x, y) => fakeLabel(x, y),
        sort: (sprite, shadow) => void sortClubActor(sprite, shadow, CLUB_WALK.scale),
        isActive: () => true,
        ...over,
    });
}

/**
 * Spawning a body is a CDN await, so one `render` can never produce one. Step
 * the layer, drain the queue, then step it again — which is what the scene's
 * per-frame `syncPresence` does over two frames.
 */
async function settle(layer: PeerGhostLayer, peers: readonly PeerPresence[]): Promise<void> {
    layer.render(peers);
    await new Promise(resolve => setTimeout(resolve, 0));
    layer.render(peers);
}

// ───────────────────────────────────────────────────────────────── the registry

describe('the club in the scene registry', () => {
    it('is a world scene that broadcasts its own presence tag', () => {
        // The whole fix hangs off this row. Without a tag the club cannot say
        // it has left the map outside, and cannot list who is inside.
        expect(presenceForScene(Scenes.Club)).toBe('club');
        expect(WORLD_SCENES).toContain(Scenes.Club);
        expect(PRESENCE_LOCATIONS).toContain('club');
    });

    it('names itself in the party sidebar, in every shipped locale', () => {
        expect(locationKeyFor('club')).toBe('story.party.location.club');
        for (const { lang, bundle } of LOCALES) {
            const labels = (
                bundle as unknown as { story: { party: { location: Record<string, string> } } }
            ).story.party.location;
            expect(labels['club'], `${lang}: a teammate in the club must have a name`).toBeTruthy();
        }
    });

    it('gives every world scene a presence tag — an untagged one IS this bug', () => {
        // The club shipped as the one `world: false` place you could stand in,
        // and that is precisely how it came to leave a body behind. A new
        // scene that repeats the omission fails here, not in a playtest.
        for (const entry of SCENE_REGISTRY) {
            if (!entry.world) continue;
            expect(
                entry.presence,
                `${entry.key} is a world scene with no presence tag`,
            ).toBeTruthy();
        }
    });
});

// ───────────────────────────────────── the club broadcasts its OWN wardrobe

describe('what the club says you are wearing', () => {
    /**
     * Owner 2026-09-22: "Wardrobe items aren't reflected in the Stadium dance
     * floor. Is it replicated to other players for them to see too?"
     *
     * Every client already DRESSES its ghosts off presence (the block below),
     * and the local avatar has been wardrobe-bound since it shipped. The
     * missing half was in between: the club never wrote the field, so a hat
     * reached the party only because the Guild Grounds wrote it on the way
     * through and presence merges. `ClubScene.bindWardrobe` writes it now, and
     * this is the value it writes.
     */
    it('is the wire form of the ids, so the other client parses back what we sent', () => {
        const ids = ['straw-hat', 'gold-pendant'];
        expect(wardrobePresence(ids)).toEqual({ accessories: 'straw-hat,gold-pendant' });
        // The round trip is the contract: `PeerGhostLayer.step` parses this
        // string, and a peer wearing something else is the bug.
        expect(parseAccessoryIds(wardrobePresence(ids).accessories)).toEqual(ids);
    });

    it('says the empty string for a leader with nothing on — never nothing at all', () => {
        // Presence is a MERGE. "Send no field" keeps whatever the last map
        // said, so a bare-headed leader has to be stated to be heard.
        expect(wardrobePresence([])).toEqual({ accessories: '' });
        expect(parseAccessoryIds(wardrobePresence([]).accessories)).toEqual([]);
    });

    it('refuses an id the catalogue does not have, and a second hat', () => {
        // The same normalisation the receiving end applies, applied before it
        // leaves: whatever this room broadcasts is what every other client
        // will draw, and there is no second chance to disagree.
        expect(wardrobePresence(['not-a-hat']).accessories).toBe('');
        expect(wardrobePresence(['straw-hat', 'ribbon-hat']).accessories).toBe('straw-hat');
    });

    it('sends no nudge tokens without a fit, or with an empty one: the legacy string', () => {
        expect(wardrobePresence(['straw-hat'])).toEqual({ accessories: 'straw-hat' });
        expect(wardrobePresence(['straw-hat'], {})).toEqual({ accessories: 'straw-hat' });
    });

    it('puts a worn slot\'s nudge after the ids, and the other client reads it back (parent #7316)', () => {
        const fit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' as const } };
        const sent = wardrobePresence(['straw-hat', 'gold-pendant'], fit);
        expect(sent).toEqual({ accessories: 'straw-hat,gold-pendant,hat_2_-1_b_r15' });
        // `PeerGhostLayer.step` parses this string whole: the ids as before,
        // and the nudge the ghost is dressed with.
        expect(parseAccessoryIds(sent.accessories)).toEqual(['straw-hat', 'gold-pendant']);
        expect(parseAccessoryLook(sent.accessories)).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit });
    });

    it('drops the nudge of a slot nothing is worn in', () => {
        const fit = { hat: { x: 2, y: -1, rotation: 0, layer: 'auto' as const }, face: { x: 1, y: 1, rotation: 0, layer: 'auto' as const } };
        expect(wardrobePresence(['straw-hat'], fit).accessories).toBe('straw-hat,hat_2_-1');
        expect(wardrobePresence([], fit).accessories).toBe('');
    });
});

// ─────────────────────────────── a hat belongs to ONE body, in a y-sorted room

describe('where an accessory sorts on this floor', () => {
    it('stays between its own shadow and the next dancer', () => {
        // The club y-sorts every body into ~25.3–25.7 (`sortClubActor`), a
        // hundredth of a depth per 16px row: a hat must never sort over a
        // dancer between its wearer and the camera (owner 2026-09-22).
        const floor = { y: 700, depth: 0, setDepth(d: number) { floor.depth = d; return floor; } };
        const front = { y: 701, depth: 0, setDepth(d: number) { front.depth = d; return front; } };
        sortClubActor(floor, undefined, CLUB_WALK.scale);
        sortClubActor(front, undefined, CLUB_WALK.scale);

        expect(accessoryDepth(floor.depth, 'front')).toBeLessThan(front.depth);
        // A `behind` hat still draws over its own body's shadow.
        expect(accessoryDepth(floor.depth, 'behind')).toBeGreaterThan(floor.depth - SHADOW_DEPTH_GAP);
    });
});

// ────────────────────────── entering the club clears the outdoor presence ghost

describe('entering the club clears the outdoor presence ghost', () => {
    /** The Guild Grounds' view of the party, and the dance floor's. */
    let lawn: PeerGhostLayer;
    let floor: PeerGhostLayer;
    let despawned: string[];
    let labels: FakeLabel[];
    let record: PeerPresence;

    /** What each room asks the session for: the peers reporting THAT place. */
    const peersIn = (location: PresenceLocation): PeerPresence[] =>
        record.location === location ? [record] : [];

    beforeEach(() => {
        despawned = [];
        labels = [];
        const track = (): Partial<PeerGhostOptions> => ({
            addLabel: (x, y) => {
                const label = fakeLabel(x, y);
                labels.push(label);
                return label;
            },
            onDespawn: peerId => despawned.push(peerId),
        });
        lawn = clubLayer(track());
        floor = clubLayer(track());
        record = peer({ location: 'north', x: 400, y: 500 });
    });

    it('takes the body off the lawn and puts it on the dance floor', async () => {
        // Outside: one ghost standing in the Guild Grounds.
        await settle(lawn, peersIn('north'));
        await settle(floor, peersIn('club'));
        expect(lawn.size).toBe(1);
        expect(floor.size).toBe(0);

        // …and the peer walks into the Stadium. This one line on the wire is
        // what the club never used to send (`ClubScene.announceArrival`).
        record = { ...record, location: 'club', x: CLUB_WALK.spawnX, y: CLUB_WALK.spawnY };

        await settle(lawn, peersIn('north'));
        await settle(floor, peersIn('club'));
        expect(lawn.size, 'a dancer must not be left standing outside').toBe(0);
        expect(floor.size, 'and must be visible to whoever is in there too').toBe(1);
    });

    it('destroys the outdoor body and its label rather than merely hiding them', async () => {
        await settle(lawn, peersIn('north'));
        const label = labels[0]!;
        record = { ...record, location: 'club' };

        lawn.render(peersIn('north'));
        expect(label.destroyed).toBe(true);
        expect(despawned).toContain(record.peerId);
    });

    it('puts the body BACK outside when the dancer leaves the club', async () => {
        record = { ...record, location: 'club' };
        await settle(floor, peersIn('club'));
        expect(floor.size).toBe(1);

        record = { ...record, location: 'north', x: 400, y: 500 };
        await settle(floor, peersIn('club'));
        await settle(lawn, peersIn('north'));
        expect(floor.size).toBe(0);
        expect(lawn.size).toBe(1);
    });

    it('cleans up when a peer vanishes mid-dance — a disconnect, not a walk', async () => {
        record = { ...record, location: 'club' };
        await settle(floor, peersIn('club'));
        expect(floor.size).toBe(1);

        // A dropped peer simply stops being listed; there is no goodbye.
        floor.render([]);
        expect(floor.size).toBe(0);
        expect(despawned).toContain(record.peerId);
    });

    it('takes every body with the room when the party session ends', async () => {
        record = { ...record, location: 'club' };
        await settle(floor, peersIn('club'));
        expect(floor.size).toBe(1);

        // `ClubScene.onShutdown` / the `!session.isActive()` branch.
        floor.reset();
        expect(floor.size).toBe(0);
        expect(despawned).toContain(record.peerId);

        // …and a re-entered room still spawns: the in-flight set was cleared
        // too, so a fetch that never resolved cannot veto the next visit.
        await settle(floor, peersIn('club'));
        expect(floor.size).toBe(1);
    });
});

// ──────────────────────────────────────────── the club's own ghost, on the floor

describe('a ghost on the dance floor', () => {
    it('lets the evolved body supersede an old atlas that arrives late', async () => {
        const releases = new Map<string, (manager: unknown) => void>();
        const destroyed = { Squirtle: vi.fn(), Wartortle: vi.fn() };
        const loadPokemon = vi.fn(
            (_scene: unknown, _id: string, species: string) =>
                new Promise(resolve => releases.set(species, resolve)),
        );
        const layer = clubLayer(
            {},
            { loadPokemon } as unknown as PokemonLoaderService,
        );

        layer.render([peer({ species: 'Squirtle' })]);
        layer.render([peer({ species: 'Wartortle' })]);
        expect(loadPokemon).toHaveBeenCalledTimes(2);
        expect(loadPokemon).toHaveBeenLastCalledWith(
            fakeScene,
            '0008',
            'Wartortle',
            { animations: ['Idle', 'Walk'] },
        );

        releases.get('Wartortle')!({ destroy: destroyed.Wartortle });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(layer.snapshot()).toHaveLength(1);
        expect(layer.snapshot()[0]?.species).toBe('Wartortle');

        // The pre-evolution request is allowed to finish (a browser cannot
        // cancel Phaser's shared loader), but it owns no body anymore. Its
        // manager is the loader's, shared with any other Squirtle in the
        // room, so the layer leaves it to the cache (Sentry PMD-ONLINE-BG).
        releases.get('Squirtle')!({ destroy: destroyed.Squirtle });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(layer.snapshot()).toHaveLength(1);
        expect(layer.snapshot()[0]?.species).toBe('Wartortle');
        expect(destroyed.Squirtle).not.toHaveBeenCalled();
        expect(destroyed.Wartortle).not.toHaveBeenCalled();
    });

    it("is drawn at the room's scale, not a district's", async () => {
        const seen: FakeSprite[] = [];
        const layer = clubLayer({ sort: sprite => void seen.push(sprite as FakeSprite) });

        await settle(layer, [peer()]);
        expect(seen.length).toBeGreaterThan(0);
        // Scale 3 at zoom 1, matching the crowd it stands among — a body left
        // at a district's scale 1 would be a third of everyone else's height.
        expect(seen[0]!.scale).toBe(CLUB_WALK.scale);
        // Translucent, like every other ghost in the game.
        expect(seen[0]!.alpha).toBeLessThan(1);
    });

    it("hangs its name clear of a body three times a district's height", async () => {
        const labels: FakeLabel[] = [];
        const layer = clubLayer({
            addLabel: (x, y) => {
                const label = fakeLabel(x, y);
                labels.push(label);
                return label;
            },
        });

        await settle(layer, [peer({ x: 700, y: 880 })]);
        // At the outdoor offset this name would sit on the ghost's chest.
        expect(880 - labels[0]!.y).toBe(GHOST_LABEL_DY);
    });

    it('glides after the peer and re-sorts in front of what it walks past', async () => {
        const labels: FakeLabel[] = [];
        const sorted: FakeSprite[] = [];
        const layer = clubLayer({
            addLabel: (x, y) => {
                const label = fakeLabel(x, y);
                labels.push(label);
                return label;
            },
            sort: (sprite, shadow) => {
                sortClubActor(sprite, shadow, CLUB_WALK.scale);
                sorted.push(sprite as FakeSprite);
            },
        });

        await settle(layer, [peer({ x: 700, y: 800 })]);
        const behind = sorted.at(-1)!.depth;

        // A peer walking DOWN the floor is nearer the camera, so their row —
        // and so their depth — must rise: the districts' feet-sort (W8),
        // through `sortClubActor`. Many ticks because the glide is a lerp.
        for (let tick = 0; tick < 40; tick++) layer.render([peer({ x: 700, y: 900 })]);
        expect(sorted.at(-1)!.depth).toBeGreaterThan(behind);
        // …and the label rode along instead of staying where it was built.
        expect(labels[0]!.y).toBeGreaterThan(800);
    });

    it('arrives DRESSED — the hat is on the first frame, not the second', async () => {
        const layer = clubLayer();
        // One render and one tick of the microtask queue: the sheet resolves
        // and `spawn` builds the body. Deliberately NO second render, so the
        // only thing that can have dressed this ghost is the spawn itself —
        // a body that waits for the next `step` is drawn bare-headed for a
        // frame, in a room whose whole point is being looked at.
        layer.render([peer({ accessories: 'straw-hat,gold-pendant' })]);
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(layer.snapshot()[0]?.accessories).toEqual(['straw-hat', 'gold-pendant']);
    });

    it('arrives FACING where the peer says, because a facing can hide a hat', async () => {
        // Both hats render `behind` the head for an up-facing and the pendant
        // is hidden outright (`accessories.config`), so a ghost pinned to
        // 'down' at spawn is a body wearing something nobody can see.
        const layer = clubLayer();
        layer.render([peer({ dir: 'left', accessories: 'straw-hat' })]);
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(layer.snapshot()[0]?.direction).toBe('left');
    });

    it('keeps a peer wearing what they changed into, and takes a hat off', async () => {
        const layer = clubLayer();
        await settle(layer, [peer({ accessories: 'straw-hat' })]);
        expect(layer.snapshot()[0]?.accessories).toEqual(['straw-hat']);

        layer.render([peer({ accessories: 'ribbon-hat' })]);
        expect(layer.snapshot()[0]?.accessories).toEqual(['ribbon-hat']);

        // …and the empty string is a real instruction, not a missing field.
        layer.render([peer({ accessories: '' })]);
        expect(layer.snapshot()[0]?.accessories).toEqual([]);
    });

    it('snaps rather than skates when a peer warps across the room', async () => {
        const seen: FakeSprite[] = [];
        const layer = clubLayer({ sort: sprite => void seen.push(sprite as FakeSprite) });
        await settle(layer, [peer({ x: 300, y: 800 })]);

        // A scene change moves a peer further in one tick than any walk can.
        // One render, and the body must already BE there — a lerp would leave
        // it a quarter of the way, sliding across the floor for a second.
        const far = peer({ x: 1400, y: 950 });
        layer.render([far]);
        expect(seen.at(-1)!.x).toBe(far.x);
        expect(seen.at(-1)!.y).toBe(far.y);
    });

    it('rewrites the label when presence changes what it says, and only then', async () => {
        // Doc 50 §7a.3: a stranger's party tag lands, or a peer joins our
        // party, AFTER their body spawned. The label used to be built once
        // and could never change; a re-raster per frame would be the
        // opposite bug, so it is rewritten on a change and not otherwise.
        const labels: FakeLabel[] = [];
        const layer = clubLayer({
            addLabel: (x, y, view) => {
                const label = fakeLabel(x, y, view);
                labels.push(label);
                return label;
            },
            labelFor: p => ({ text: p.pt ? `◆K ${p.name}` : p.name, colour: p.pt ? '#82b1ff' : '#fff' }),
        });

        await settle(layer, [peer()]);
        expect(labels[0]).toMatchObject({ text: 'Ember', colour: '#fff', rewrites: 0 });

        layer.render([peer({ pt: '3a7' })]);
        expect(labels[0]).toMatchObject({ text: '◆K Ember', colour: '#82b1ff' });
        const rewrites = labels[0]!.rewrites;
        for (let tick = 0; tick < 10; tick++) layer.render([peer({ pt: '3a7' })]);
        expect(labels[0]!.rewrites).toBe(rewrites);
        expect(layer.snapshot()[0]?.label).toBe('◆K Ember');

        layer.render([peer({ name: 'Blaze', pt: '3a7' })]);
        expect(labels[0]!.text).toBe('◆K Blaze');
        // One body throughout: a new label is a rewrite, never a respawn.
        expect(labels).toHaveLength(1);
    });
});
