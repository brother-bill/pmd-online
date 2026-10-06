import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { HomeService } from './home.service';
import { StoryStateService } from '../story/story-state.service';
import {
    DEFAULT_TERRAIN,
    TERRAINS,
    sanitizeTerrainId,
    terrainFor,
} from '../../../shared/config/terrain-registry';
import type { TerrainDef, TerrainId } from '../../../shared/config/terrain-registry';
import {
    houseForTier,
    sanitizeHouseId,
    starterTentFor,
} from '../../../shared/config/house-registry';
import type { HouseDef, HouseId, StarterTentId } from '../../../shared/config/house-registry';

/**
 * Which ground the base stands on (design doc 33 §3, W5a).
 *
 * Two fields on `pmdHome`, one reader, one writer. It exists as a service
 * rather than as two more `SaveService` calls for one reason: the PLOT SCENE
 * has to know the terrain before Phaser's `preload` runs, and `preload` is
 * synchronous while RxDB is not. So the choice is mirrored into a signal that
 * is hydrated once at startup and written through on every change, and the
 * scene reads `terrain()` synchronously — with `load()` still available for
 * the paths that can afford to await (the scene's own `resolveDescriptor`
 * does await it, so a cold boot straight onto the plot is correct too, and
 * the signal is what makes the warm case free).
 *
 * The first pick is FREE and it is the deed's (tier 1) to ask. Re-picking is
 * a Wares row at `BALANCE.terrainRepickPrice`; neither price lives here,
 * because this service only knows where the player's base is, not what
 * moving it costs.
 */
@Injectable({ providedIn: 'root' })
export class HomeTerrainService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(HomeService);
    private readonly story = inject(StoryStateService);

    /**
     * The picked terrain, or the default until the save has been read.
     *
     * Never null: a base is always standing somewhere, and "we have not
     * looked yet" and "the player has not chosen yet" want the same picture.
     * `chosen` below is the one that can tell those apart.
     */
    private readonly _terrain = signal<TerrainId>(DEFAULT_TERRAIN);
    readonly terrain = this._terrain.asReadonly();

    private readonly _house = signal<HouseId>('house');
    readonly house = this._house.asReadonly();

    /**
     * The hero's starter tent (ticket #1583, part 4), or undefined for a hero
     * on no starter line — and until the save has been read, so a cold first
     * frame is the plain tent rather than a guess.
     */
    private readonly _heroTent = signal<StarterTentId | undefined>(undefined);
    readonly heroTent = this._heroTent.asReadonly();

    /** Has the player actually been asked yet? Drives the deed's question. */
    private readonly _chosen = signal(false);
    readonly chosen = this._chosen.asReadonly();

    /** Re-read `pmdHome`. Cheap, and every caller may await it. */
    async load(): Promise<TerrainId> {
        const [home, heroTent] = await Promise.all([this.save.getHome(), this.readHeroTent()]);
        this._terrain.set(sanitizeTerrainId(home.terrain));
        this._house.set(sanitizeHouseId(home.house));
        this._heroTent.set(heroTent);
        this._chosen.set(typeof home.terrain === 'string' && !!home.terrain);
        return this._terrain();
    }

    /**
     * The ORIGINAL hero — the quiz starter's roster entry, followed through
     * evolution — not whoever leads the party today: the tent is the body the
     * player woke up in, and a leader swap does not move house. Re-read on
     * every `load()`, so an evolution shows the next time the plot opens.
     *
     * A cast that cannot be read yet (pre-quiz, a solo roster) or at all is
     * the plain tent, never a failed load: the camp still has to stand.
     */
    private async readHeroTent(): Promise<StarterTentId | undefined> {
        try {
            return starterTentFor((await this.story.cast())?.original.hero.species);
        } catch {
            return undefined;
        }
    }

    /** The descriptor-carrying row, resolved with the default. */
    def(): TerrainDef {
        return terrainFor(this._terrain());
    }

    /** Every camp a player may pick, in the registry's own picker order. */
    options(): readonly TerrainDef[] {
        return TERRAINS;
    }

    /**
     * Move the base onto another camp.
     *
     * The layout does NOT move with it, and that is deliberate: the yard is a
     * grid of cells around the door, so it is the same grid on every terrain
     * — what changes is which of those cells the new ground allows, and the
     * editor says so cell by cell (`not-your-ground`). Nothing is deleted.
     *
     * Publishing is marked dirty rather than done here: a visitor has to
     * arrive at the camp the owner is standing in (doc 22 §6.2's throttle
     * still applies, this is just one more thing the snapshot carries).
     */
    async choose(id: TerrainId): Promise<TerrainId> {
        const terrain = sanitizeTerrainId(id);
        await this.save.updateHome({ terrain });
        this._terrain.set(terrain);
        this._chosen.set(true);
        this.sync.markDirty();
        this.homes.markDirty();
        return terrain;
    }

    /** Swap the structure on the plot (the operator's two crops, once cut). */
    async setHouse(id: HouseId): Promise<HouseId> {
        const house = sanitizeHouseId(id);
        await this.save.updateHome({ house });
        this._house.set(house);
        this.sync.markDirty();
        this.homes.markDirty();
        return house;
    }

    /**
     * What actually stands on the plot at this tier: at tier 0 the hero's
     * starter tent (or the plain one), the picked structure from the deed on.
     */
    structureFor(tier: number): HouseDef {
        return houseForTier(this._house(), tier, this._heroTent());
    }

    // ─── the camp's own flower beds (doc 33 §2) ───

    /** Have this camp's built-in beds already been handed to the owner? */
    async seeded(id: TerrainId): Promise<boolean> {
        const home = await this.save.getHome();
        return (home.seededTerrains ?? []).includes(id);
    }

    /**
     * Stamp a camp as handed over. Idempotent, and it stamps even when the
     * seed produced nothing: "we looked and there was nothing in the yard" is
     * an answer, and re-asking every visit would plant a bed the moment the
     * owner cleared a cell.
     */
    async markSeeded(id: TerrainId): Promise<void> {
        const home = await this.save.getHome();
        const seeded = home.seededTerrains ?? [];
        if (seeded.includes(id)) return;
        await this.save.updateHome({ seededTerrains: [...seeded, id] });
        this.sync.markDirty();
    }
}
