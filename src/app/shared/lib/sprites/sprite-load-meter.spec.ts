import { beforeEach, describe, expect, it } from 'vitest';
import { fakePhaserScene } from '../../../../testing/phaser-scene.fake';
import type { FakePhaserScene } from '../../../../testing/phaser-scene.fake';
import type { PokemonManifest } from '../../types/sprite-manifest';
import { PokemonSpriteManager } from '../../../features/dungeon/lib/dungeon-player/pokemon-sprite-manager';
import { spriteLoadMeter } from './sprite-load-meter';
import {
    CUTSCENE_WALK_ANIMATIONS,
    DUNGEON_ACTOR_ANIMATIONS,
    HUB_NPC_ANIMATIONS,
    HUB_PLAYER_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../../config/sprite-animation-sets';
import MANIFEST_0025 from '../../../../testing/fixtures/sprite-0025.manifest.json';
import FILE_SIZES from '../../../../testing/fixtures/sprite-0025-sizes.json';

/**
 * The measurement harness, asserted against REAL numbers and no network.
 *
 * Both fixtures come off the live CDN via
 * `node --experimental-strip-types scripts/measure-sprite-load.ts --emit-fixture`:
 * the trimmed Pikachu manifest (which files each animation set queues) and
 * every one of those files' size ON THE WIRE, brotli included. So the KB
 * figures below are measured, not modelled — the only thing standing in
 * for the network is the lookup table.
 *
 * This drives the real `PokemonSpriteManager`, not a re-implementation of
 * its queueing rules: if narrowing ever stops narrowing, the numbers here
 * move and the spec goes red.
 */

const CDN = 'https://assets.tahatime.com';
const SIZES = FILE_SIZES as Record<string, number>;
const MANIFEST = MANIFEST_0025 as unknown as PokemonManifest;

/** Wire bytes for a URL, by the relative path the fixture is keyed on. */
function sizeOf(url: string): number | undefined {
    return SIZES[url.slice(`${CDN}/`.length)];
}

const KB = 1024;

/** Build and fully load one Pikachu manager against a fresh fake scene. */
async function loadManager(
    fake: FakePhaserScene,
    animations: readonly string[] | undefined,
): Promise<PokemonSpriteManager> {
    const manager = new PokemonSpriteManager(fake.scene, '0025', {
        resolveUrl: rel => `${CDN}/${rel}`,
        animations,
    });
    fake.coldManifest();
    manager.preloadManifest();
    fake.flush();
    await manager.initialize();
    return manager;
}

/**
 * Load one Pikachu under `animations` and report what it cost.
 *
 * The manager is destroyed on the way out, which matters beyond tidiness:
 * texture holds are refcounted across every live manager in the process,
 * so a measurement left holding its atlases would pin them for the
 * eviction specs below.
 */
async function measure(
    animations: readonly string[] | undefined,
): Promise<{ requests: number; bytes: number }> {
    const fake = fakePhaserScene(MANIFEST);
    spriteLoadMeter.beginScope('MeasureScene');
    const manager = await loadManager(fake, animations);
    const report = spriteLoadMeter.report();
    manager.destroy();
    return { requests: report?.requests ?? 0, bytes: report?.bytes ?? 0 };
}

describe('sprite load meter', () => {
    beforeEach(() => {
        spriteLoadMeter.reset();
        spriteLoadMeter.install(true);
        // Every file the manager queues is "fetched" and has a known size:
        // the fixture stands in for the network, nothing else does.
        spriteLoadMeter.setByteSource(url => sizeOf(url));
    });

    it('counts the full-manifest load — the baseline every narrowing is measured against', async () => {
        const { requests, bytes } = await measure(undefined);

        // 35 animations × (Anim png+json, Shadow png+json, Offsets-Data
        // json) + AnimData.xml + manifest.json.
        expect(requests).toBe(177);
        expect(bytes / KB).toBeCloseTo(318.0, 0);
    });

    it('a standing keeper loads ONE animation, not two and not thirty-five', async () => {
        const { requests, bytes } = await measure(HUB_STATION_ANIMATIONS);

        // manifest.json + AnimData.xml + Idle's Anim/Shadow atlases (png +
        // json each) + Offsets-Data.json. No Walk: nothing plays it.
        expect(requests).toBe(7);
        expect(bytes / KB).toBeCloseTo(14.7, 0);
    });

    it('a hub body that WALKS loads two animations, not thirty-five', async () => {
        const { requests, bytes } = await measure(HUB_NPC_ANIMATIONS);

        expect(requests).toBe(12);
        expect(bytes / KB).toBeCloseTo(22.9, 0);
    });

    /**
     * The saving this ticket is: every counter keeper, townsfolk and dummy
     * in the four outdoor rooms used to fetch the Walk group below on the
     * chance that its species had no Idle.
     */
    it('standing costs strictly less than walking, per species', async () => {
        const standing = await measure(HUB_STATION_ANIMATIONS);
        const walking = await measure(HUB_NPC_ANIMATIONS);

        expect(walking.requests - standing.requests).toBe(5);
        expect(standing.bytes).toBeLessThan(walking.bytes);
    });

    it('a species with no Idle pays for Walk instead — one group, never both', async () => {
        const idleless = structuredClone(MANIFEST) as PokemonManifest;
        delete idleless.variants[idleless.default_variant].animations['Idle'];

        const fake = fakePhaserScene(idleless);
        spriteLoadMeter.beginScope('MeasureScene');
        const manager = new PokemonSpriteManager(fake.scene, '0025', {
            resolveUrl: rel => `${CDN}/${rel}`,
            animations: HUB_STATION_ANIMATIONS,
        });
        fake.coldManifest();
    manager.preloadManifest();
        fake.flush();
        await manager.initialize();

        expect(manager.getAnimationNames()).toEqual(['Walk']);
        expect(spriteLoadMeter.report()?.requests).toBe(7);
        manager.destroy();
    });

    it('a cutscene walk-on costs the same two animations', async () => {
        const { requests } = await measure(CUTSCENE_WALK_ANIMATIONS);
        expect(requests).toBe(12);
    });

    it('a hub walker loads its flourishes and stops there', async () => {
        const { requests, bytes } = await measure(HUB_PLAYER_ANIMATIONS);

        expect(requests).toBe(27);
        expect(bytes / KB).toBeCloseTo(73.7, 0);
    });

    it('a dungeon combatant loads traversal, flourishes and reactions', async () => {
        const { requests, bytes } = await measure(DUNGEON_ACTOR_ANIMATIONS);

        // 37 requests / 106.6 KB until 2026-10-07, when the sleep pose joined
        // the floor: Sleep's five files are 1.4 KB of it.
        expect(requests).toBe(42);
        expect(bytes / KB).toBeCloseTo(108.0, 0);
    });

    it('every narrowed set is a real saving against the full load', async () => {
        const full = await measure(undefined);
        for (const set of [
            HUB_STATION_ANIMATIONS,
            HUB_NPC_ANIMATIONS,
            CUTSCENE_WALK_ANIMATIONS,
            HUB_PLAYER_ANIMATIONS,
            DUNGEON_ACTOR_ANIMATIONS,
        ]) {
            const narrowed = await measure(set);
            expect(narrowed.requests).toBeLessThan(full.requests);
            expect(narrowed.bytes).toBeLessThan(full.bytes);
        }
    });

    it('a move pool only widens the load for a move the species has art for', async () => {
        // Pikachu's manifest has no Growl/Thunder/Quick attack animation,
        // so the move-derived set costs exactly the base set…
        const base = await measure(DUNGEON_ACTOR_ANIMATIONS);
        const pikachu = await measure(
            animationsForMoves(['Thunder Shock', 'Growl', 'Tail Whip', 'Quick Attack']),
        );
        expect(pikachu.requests).toBe(base.requests);

        // …while a move that IS an animation name pulls its five files.
        const withRotate = await measure(animationsForMoves(['Rotate']));
        expect(withRotate.requests).toBe(base.requests + 5);
    });

    it('attributes requests to the species that asked for them', async () => {
        await measure(HUB_NPC_ANIMATIONS);
        const report = spriteLoadMeter.report()!;

        expect(report.scope).toBe('MeasureScene');
        expect(report.bySpecies['0025'].requests).toBe(12);
    });

    it('counts one scene entry at a time', async () => {
        await measure(DUNGEON_ACTOR_ANIMATIONS);
        const first = spriteLoadMeter.report()!.requests;

        spriteLoadMeter.beginScope('SecondScene');
        expect(spriteLoadMeter.report()!.requests).toBe(0);
        expect(spriteLoadMeter.report('MeasureScene')!.requests).toBe(first);
    });

    it('is inert when it was never installed', async () => {
        spriteLoadMeter.reset();
        spriteLoadMeter.install(false);

        const { requests } = await measure(HUB_NPC_ANIMATIONS);
        expect(requests).toBe(0);
        expect(spriteLoadMeter.report()).toBeUndefined();
    });
});

describe('sprite manager eviction', () => {
    beforeEach(() => {
        spriteLoadMeter.reset();
        spriteLoadMeter.install(false);
    });

    it('hands every texture, animation and cache entry back on destroy', async () => {
        const fake = fakePhaserScene(MANIFEST);
        const manager = await loadManager(fake, HUB_NPC_ANIMATIONS);

        expect(fake.liveTextureKeys().length).toBeGreaterThan(0);
        expect(fake.liveAnimKeys().length).toBeGreaterThan(0);

        manager.destroy();

        expect(fake.liveTextureKeys()).toEqual([]);
        expect(fake.liveAnimKeys()).toEqual([]);
        expect(fake.liveCacheKeys()).toEqual([]);
    });

    /**
     * Holders are counted per REGISTRY, not per process.
     *
     * Two scenes that do not share a Phaser game use the same cache keys for
     * different registries: a live manager in one must not veto eviction in
     * the other. This is not hypothetical — it is how the two specs around
     * it failed in CI (run 34655562938). The manager's holder count is a
     * `static`, the test bundle hands every spec in a chunk the same one,
     * and sibling spec files build Pikachus on their own fake scenes and
     * never destroy them. With a process-wide count those foreign holders
     * pinned `Walk_Anim_0025_0000` here, so `destroy()` decremented to 1
     * and freed nothing — visible only when file order put a sibling first.
     *
     * The foreign holder below is deliberately never destroyed, because
     * that is what the sibling specs do.
     */
    it('counts holders per registry, so another scene cannot pin this one', async () => {
        const foreign = fakePhaserScene(MANIFEST);
        const undestroyed = await loadManager(foreign, HUB_NPC_ANIMATIONS);

        const fake = fakePhaserScene(MANIFEST);
        const manager = await loadManager(fake, HUB_NPC_ANIMATIONS);
        manager.destroy();

        expect(fake.liveTextureKeys()).toEqual([]);
        expect(fake.liveAnimKeys()).toEqual([]);
        expect(fake.liveCacheKeys()).toEqual([]);

        // …and the other scene kept every one of its own, unharmed.
        expect(undestroyed.getAnimationNames().sort()).toEqual(['Idle', 'Walk']);
        expect(foreign.liveTextureKeys().length).toBeGreaterThan(0);
    });

    it('leaves shared art alone while another manager of the species is live', async () => {
        const fake = fakePhaserScene(MANIFEST);

        // The narrowed combatant and the Idle/Walk cutscene stand-in of the
        // same species: separate managers, shared texture keys.
        const combatant = await loadManager(fake, DUNGEON_ACTOR_ANIMATIONS);
        const standIn = await loadManager(fake, CUTSCENE_WALK_ANIMATIONS);
        const walkTexture = '0025'; // any Walk atlas key contains the dex id
        const walkKeys = fake.liveTextureKeys().filter(k => k.startsWith('Walk_'));
        expect(walkKeys.length).toBeGreaterThan(0);
        expect(walkKeys[0]).toContain(walkTexture);

        // The stand-in leaving must not blank the combatant still on screen.
        standIn.destroy();
        expect(fake.liveTextureKeys()).toEqual(expect.arrayContaining(walkKeys));

        // The last holder leaving does free them.
        combatant.destroy();
        expect(fake.liveTextureKeys()).toEqual([]);
    });
});
