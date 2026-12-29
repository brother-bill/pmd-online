// pokemon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { speciesFormVariant, spriteVariantKey } from '../sprites/sprite-variant';
import type { SpriteVariant } from '../sprites/sprite-variant';
import { spriteDirectoryOf } from '../../config/substitute-art';
import { AssetService } from '../../../core/services/asset.service';
import { texturesOnScreen } from '../rendering/district-texture-budget';

/**
 * The padded dex id a cache key belongs to. Keys are
 * `<id>[:shiny][:mega:<forme>][:anims:<names>]`, so the species is always
 * the part before the first colon.
 */
function baseSpeciesOf(cacheKey: string): string {
    const colon = cacheKey.indexOf(':');
    return colon === -1 ? cacheKey : cacheKey.slice(0, colon);
}

/**
 * Whether `scene` still draws what it loaded: running, whether it is
 * staying or on its way out. A scene no longer running (stopped, asleep,
 * gone) does not; a leaving one does until it stops, and its own shutdown
 * frees its loads then (`loadPokemon` ties every entry to it).
 *
 * The holder rule (R73): no other scene frees the sprite sheets of a scene
 * that still draws them. A swept sheet leaves its sprites active and
 * visible with no frame data, so the scene's next read of one threw (the
 * square's click cursor, "Cannot read properties of null (reading
 * 'sourceSize')" in `getBounds`). A scene with no Phaser systems (a spec's
 * double) does not count as one that still draws.
 */
function sceneStillDraws(scene: Phaser.Scene): boolean {
    const sys = (scene as { sys?: Partial<Phaser.Scenes.Systems> }).sys;
    // A scene that is LEAVING still draws: Phaser steps it (its
    // `postupdate` listeners included) until the transition's own step stops
    // it, and its shutdown frees every load it holds a moment later (each
    // entry is tied to it). It used to be swept here, by the next scene's
    // entry, and that left its live bodies on freed sheets: removing an
    // atlas and then its animation makes Phaser re-apply frame 0 of a
    // destroyed texture (`AnimationState.globalRemove`), which sets the
    // body's `texture` to null. A party member's dressed ghost in the
    // dungeon the player was leaving then threw in its accessory rig on every
    // `postupdate`, before Phaser's transition step for that scene could
    // run, so the dungeon never stopped and the square never finished
    // loading (co-op return, Sentry PMD-ONLINE-J, 2026-12-01).
    return typeof sys?.isActive === 'function' && sys.isActive();
}

interface LoadedPokemon {
    id: string;
    name: string;
    manager?: PokemonSpriteManager;
    loadState: 'not-loaded' | 'loading' | 'loaded' | 'error';
    error?: string;
}

interface PokemonLoad extends LoadedPokemon {
    scene: Phaser.Scene;
    pending: Promise<PokemonSpriteManager | undefined>;
    cancel: () => void;
    phase: string;
    visit?: number;
    /** The stretch that last asked for it (`beginStretch`). */
    stretch: number;
    /** How many callers have asked for it and not given it back (`giveBack`). */
    asks: number;
}

@Injectable({
    providedIn: 'root',
})
export class PokemonLoaderService {
    private assetService = inject(AssetService);

    private loadedPokemon = new Map<string, PokemonLoad>();
    private stretch = 0;

    /** Scene-filtered copies; observing does not populate the cache or start work. */
    debugLoadSnapshots(scene: object) {
        return [...this.loadedPokemon.values()].filter(entry => entry.scene === scene).map(entry => ({
            consumer: 'service cache entry', cacheKey: entry.id, visit: entry.visit,
            phase: entry.phase, state: entry.loadState,
            manager: entry.manager?.debugLoadSnapshot(),
        }));
    }

    /**
     * Load Pokemon on demand. Requests for the same key share a promise only
     * within one scene: managers retain that scene's loader. A new scene
     * replaces the old entry; eviction and scene teardown resolve cancelled
     * requests with undefined and prevent late work from publishing state.
     *
     * `opts.shiny` / `opts.mega` (a `SpriteVariant` — for anything the
     * player owns, `spriteVariantFor(entry)`, never an ad-hoc flag) return a
     * SEPARATE manager instance on that coat (cache key
     * `<id>[:shiny][:mega:<forme>]`). Managers carry a mutable
     * currentVariant that every sprite of that species resolves animations
     * through, so a shiny and a normal of the same species must never share
     * one — switching the shared instance repaints them all. A coat the CDN
     * lacks loads the base one (`pickSpriteVariant`).
     *
     * `opts.animations` (see shared/config/sprite-animation-sets.ts) narrows
     * the load to that set and is part of the cache key: a manager that
     * loaded only `Idle`/`Walk` must never be handed to a caller that needs
     * the full set. Shared atlases across the resulting managers are deduped
     * by Phaser's loader on texture key, so the overlap isn't re-downloaded.
     *
     * To WIDEN a manager you already hold — a scene that turns out to need
     * one more animation — call `PokemonSpriteManager.loadAnimations()` on
     * it rather than asking here for a bigger set, which would hand back a
     * second manager and leave the sprites bound to the first.
     */
    loadPokemon(
        scene: Phaser.Scene,
        pokemonId: string,
        pokemonName: string,
        opts?: SpriteVariant & { animations?: readonly string[] },
    ): Promise<PokemonSpriteManager | undefined> {
        // `form` too: it is part of the coat (`spriteVariantKey`), and a manager
        // built without it drew the base form for every caller that asked for one.
        // A caller that names none gets the species' own forme's
        // (`speciesFormVariant`): a wild Deoxys-Attack or Wormadam-Sandy
        // passes only its shiny flag, and drew the base form.
        const form = opts?.form ?? speciesFormVariant(pokemonName) ?? undefined;
        // A form with no sprite of its own is the Substitute doll, though the
        // caller asked for its dex number.
        const paddedId = spriteDirectoryOf(pokemonId.padStart(4, '0'), form);
        // `look` too (an altcolor, `spriteVariantFor`): a coat of its own, so a
        // Pokémon in its alt colors never shares a manager with one in its usual ones.
        // And `spots` (a Spinda's seed, doc 94 §7): each Spinda's pattern is its own.
        const variant: SpriteVariant = {
            shiny: opts?.shiny,
            mega: opts?.mega,
            variantId: opts?.variantId,
            form,
            ...(opts?.look ? { look: opts.look } : {}),
            ...(opts?.spots ? { spots: opts.spots } : {}),
            // And `female`: a female may draw from sheets of her own.
            ...(opts?.female ? { female: true } : {}),
        };
        const variantKey = `${paddedId}${spriteVariantKey(variant)}`;
        const cacheKey = opts?.animations
            ? `${variantKey}:anims:${[...opts.animations].sort().join(',')}`
            : variantKey;

        const existing = this.loadedPokemon.get(cacheKey);
        if (existing?.scene === scene && existing.loadState !== 'error') {
            existing.stretch = this.stretch;
            existing.asks++;
            return existing.pending;
        }
        // Another scene's entry that it still draws with is left to that
        // scene (`sceneStillDraws`): it drops out of the cache and is freed
        // at that scene's shutdown, which it is already tied to. The holder
        // counts keep the sheets both managers share until the last goes.
        if (existing && (existing.scene === scene || !sceneStillDraws(existing.scene))) existing.cancel();

        const manager = new PokemonSpriteManager(scene, paddedId, {
            resolveUrl: rel => this.assetService.getAssetUrl(rel),
            animations: opts?.animations,
        });
        // The cache owns it: callers in this scene share it, so none of them
        // may free it (`lockToOwner`). Only this entry's cancel and failure do.
        const release = manager.lockToOwner();
        const cancellation = new AbortController();
        let settle!: (manager: PokemonSpriteManager | undefined) => void;
        const pending = new Promise<PokemonSpriteManager | undefined>(resolve => { settle = resolve; });
        const entry: PokemonLoad = {
            id: cacheKey,
            name: pokemonName,
            scene,
            manager,
            loadState: 'loading',
            phase: 'manifest wait',
            visit: (scene as Phaser.Scene & { debugLifecycleVisit?: number }).debugLifecycleVisit,
            stretch: this.stretch,
            asks: 1,
            pending,
            cancel: () => {
                if (cancellation.signal.aborted) return;
                entry.phase = 'cancelled';
                cancellation.abort();
                scene.events?.off('shutdown', entry.cancel);
                scene.events?.off('destroy', entry.cancel);
                release();
                if (this.loadedPokemon.get(cacheKey) === entry) this.loadedPokemon.delete(cacheKey);
                settle(undefined);
            },
        };
        this.loadedPokemon.set(cacheKey, entry);
        scene.events?.once('shutdown', entry.cancel);
        scene.events?.once('destroy', entry.cancel);

        // Install the entry before starting work: concurrent callers must join
        // the same request, including its cancellation.
        void (async () => {
            try {
                if (cancellation.signal.aborted) return;
                await manager.loadManifest();
                if (cancellation.signal.aborted) return;
                entry.phase = 'variant wait';
                await manager.initialize(variant);
                if (cancellation.signal.aborted || this.loadedPokemon.get(cacheKey) !== entry) return;
                entry.phase = 'settled';
                entry.loadState = 'loaded';
                scene.events?.emit?.('debug-sprite-ownership');
                settle(manager);
            } catch (error) {
                if (cancellation.signal.aborted || this.loadedPokemon.get(cacheKey) !== entry) return;
                console.error(`Failed to load Pokemon ${cacheKey}:`, error);
                release();
                scene.events?.off('shutdown', entry.cancel);
                scene.events?.off('destroy', entry.cancel);
                entry.phase = 'error';
                entry.loadState = 'error';
                entry.error = String(error);
                scene.events?.emit?.('debug-sprite-ownership');
                settle(undefined);
            }
        })();
        return pending;
    }

    /**
     * Get loaded Pokemon
     */
    getLoadedPokemon(pokemonId: string): LoadedPokemon | undefined {
        const paddedId = pokemonId.padStart(4, '0');
        return this.loadedPokemon.get(paddedId);
    }

    /**
     * Drop every cached manager for a species — all of them, not just the
     * default-variant one. A species can hold several entries at once (a
     * shiny, a mega, one per animation set), and they all key off the same
     * base id, so unloading "Pikachu" has to mean all the Pikachus.
     */
    unloadPokemon(pokemonId: string): void {
        const paddedId = pokemonId.padStart(4, '0');
        for (const [key, pokemon] of this.loadedPokemon.entries()) {
            if (baseSpeciesOf(key) !== paddedId) continue;
            pokemon.cancel();
        }
    }

    /**
     * Evict every cached manager whose species is not in `keepIds` — the
     * scene-boundary sweep (hub ↔ dungeon).
     *
     * Managers are cached per species AND per variant AND per animation
     * set, so without this a session that walks hub → dungeon → hub keeps
     * the hub's twelve counter NPCs alive behind the dungeon's cast and
     * accumulates a new narrowed manager for every set it ever asks for.
     * `PokemonSpriteManager.destroy()` is what makes the eviction real:
     * it hands the atlases and animations back to Phaser.
     *
     * Pass the species the NEXT scene will certainly want (the party) —
     * everything else is cheaper to re-request than to hold.
     *
     * Only the loads of a scene that no longer draws them go
     * (`sceneStillDraws`): a stopped one. One still running keeps every
     * sheet it holds, the caller's own included, so a live map's keepers are
     * never left standing with no frames (R73). That includes the outgoing
     * scene of a handoff, which Phaser steps until its transition stops it:
     * its sheets go with its shutdown a step later, never from under the
     * bodies it still updates (a party member's dressed ghost, PMD-ONLINE-J).
     */
    unloadAllExcept(keepIds: string[]): void {
        const keepSet = new Set(keepIds.map(id => id.padStart(4, '0')));

        for (const [key, pokemon] of this.loadedPokemon.entries()) {
            // ':shiny', ':mega:…' and ':anims:…' entries survive with their
            // base species, and are evicted with it.
            if (keepSet.has(baseSpeciesOf(key))) continue;
            if (sceneStillDraws(pokemon.scene)) continue;
            pokemon.cancel();
        }
    }

    /**
     * The other half of ONE `loadPokemon` call: its caller is done with the
     * manager and has destroyed what it drew with it. Once everybody who
     * asked has given it back, its sheets go. A caller that never gives back
     * (a keeper, the leader, the player card) keeps them until the scene
     * ends, as before, so nothing somebody still holds is freed.
     *
     * For bodies that come and go while a scene stays up. The town kept the
     * sheets of every player who had stood in it: 76 MiB counted on arrival,
     * 1,381 after eighty had passed through (Sentry PMD-ONLINE-HA, Safari
     * ending the tab; `e2e/perf/town-home-memory.spec.ts`).
     *
     * It frees a microtask later, so it may be called from a sprite's own
     * DESTROY event, and a body rebuilt on the same sheet in the same step
     * keeps it.
     */
    giveBack(manager: PokemonSpriteManager): void {
        const entry = [...this.loadedPokemon.values()].find(held => held.manager === manager);
        if (!entry) return;
        entry.asks--;
        queueMicrotask(() => {
            if (entry.asks <= 0) entry.cancel();
        });
    }

    /**
     * Start a new stretch of a scene that stays up: a dungeon floor. What is
     * asked for from here on is this stretch's (`sweepStretch`).
     */
    beginStretch(): void {
        this.stretch++;
    }

    /**
     * Free what `scene` loaded for an earlier stretch and has not asked for
     * since `beginStretch`. `unloadAllExcept` never touches a running scene,
     * so a dungeon run kept every species of every floor until it ended: 62
     * MiB of sheets on floor 1 of Temporal Tower and 372 on floor 16, and a
     * decoded image beside each (Sentry PMD-ONLINE-HA, Safari ending the tab
     * in dungeons; `e2e/perf/dungeon-floors-memory.spec.ts`).
     *
     * Call it once the new stretch's cast stands. Kept whatever their age: a
     * manager in `keep` (one the scene holds and does not ask for again), one
     * with a sheet a live scene draws, and one still loading, whose caller is
     * waiting for it. Returns how many went.
     */
    sweepStretch(scene: Phaser.Scene, keep: ReadonlySet<PokemonSpriteManager>): number {
        const old = [...this.loadedPokemon.values()].filter(entry =>
            entry.scene === scene && entry.stretch < this.stretch && entry.loadState === 'loaded' &&
            entry.manager !== undefined && !keep.has(entry.manager));
        if (old.length === 0) return 0;
        const drawn = texturesOnScreen([scene as unknown as Parameters<typeof texturesOnScreen>[0][number]]);
        const unused = old.filter(entry => !entry.manager!.holdsAnyTexture(drawn));
        for (const entry of unused) entry.cancel();
        return unused.length;
    }
}
