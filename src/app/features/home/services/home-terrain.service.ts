import { Injectable, computed, inject, signal } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { HomeService, heroStarterTheme } from './home.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import {
    CAMPS,
    DEFAULT_TERRAIN,
    isStaleBaseTerrain,
    sanitizeBaseTerrain,
    terrainFor,
} from '../../../shared/config/terrain-registry';
import type { BaseTerrainId, TerrainDef, TerrainId } from '../../../shared/config/terrain-registry';
import { homeStructureFor, sanitizeHouseId } from '../../../shared/config/home/house-registry';
import type { HouseDef, HouseId, StarterTentId } from '../../../shared/config/home/house-registry';
import type { StarterHomeTheme } from '../../../shared/config/home/starter-home.config';
import { EXTERIOR_ID, savedSize, yardShape } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { isRecord } from '../../../shared/lib/util/is-record';

/** The story flag that says this save has picked its camp. */
export const CAMP_PICKED_FLAG = 'home-camp-picked';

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
 *
 * ## Only the four camps (owner 2026-11-05)
 *
 * A base stands on a camp: the 3D camp view is the base's default, and only
 * the camps have one. Until then a base could also stand on any of the
 * home-zone maps, and the plot grant put new saves on the partner's friend
 * area, so saves out there still say a zone. Those are not rewritten on
 * read: `load()` stands them on the nearest camp (`sanitizeBaseTerrain`) and
 * raises `stale`, and the camp window says why the base moved. Picking a camp
 * writes it in the zone's place. No schema bump: the stored value that is
 * not a camp IS the record that the pick is owed.
 *
 * ## Every save picks once (owner 2026-12-25)
 *
 * The first time a player, new or old, stands in their own camp, the plot
 * asks which of the four they want to live in, free
 * (`PlotScene.maybeAskForCamp`, `pickOwed`). Any pick, there, at the deed or
 * at Wares, answers it (`CAMP_PICKED_FLAG`).
 */
@Injectable({ providedIn: 'root' })
export class HomeTerrainService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(HomeService);
    private readonly story = inject(StoryStateService);
    private readonly mapPreview = inject(MapPreviewStateService);

    /**
     * The picked terrain, or the default until the save has been read.
     *
     * Never null: a base is always standing somewhere, and "we have not
     * looked yet" and "the player has not chosen yet" want the same picture.
     * `chosen` below is the one that can tell those apart.
     */
    private readonly _terrain = signal<BaseTerrainId>(DEFAULT_TERRAIN);
    readonly terrain = this._terrain.asReadonly();

    private readonly _house = signal<HouseId>('house');
    readonly house = this._house.asReadonly();

    /**
     * The original hero's starter line (ticket #1583, part 4; #2474), or
     * undefined for a hero on no starter line — and until the save has been
     * read, so a cold first frame is the plain tent or house, not a guess.
     */
    private readonly _heroTheme = signal<StarterHomeTheme | undefined>(undefined);
    readonly heroTheme = this._heroTheme.asReadonly();

    /** The hero's starter tent, the line's tier-0 structure (its own model in 3D, the plain tent in 2D). */
    readonly heroTent = computed<StarterTentId | undefined>(() => {
        const theme = this._heroTheme();
        return theme ? `tent_${theme}` : undefined;
    });

    /** Has the player actually been asked yet? Drives the deed's question. */
    private readonly _chosen = signal(false);
    readonly chosen = this._chosen.asReadonly();

    /**
     * Does the save still name a ground that is not a camp? Then the base is
     * standing on the nearest camp in its place, and a free pick is owed
     * (see the class comment).
     */
    private readonly _stale = signal(false);
    readonly stale = this._stale.asReadonly();

    /**
     * Re-read `pmdHome`, and the hero's line with it (`heroStarterTheme`),
     * so a cast that becomes readable shows the next time the plot opens.
     * Cheap, and every caller may await it.
     */
    async load(): Promise<BaseTerrainId> {
        const [home, heroTheme] = await Promise.all([this.save.getHome(), heroStarterTheme(this.story)]);
        this._terrain.set(sanitizeBaseTerrain(home.terrain));
        this._stale.set(isStaleBaseTerrain(home.terrain));
        this._house.set(sanitizeHouseId(home.house));
        this._heroTheme.set(heroTheme);
        this._chosen.set(typeof home.terrain === 'string' && !!home.terrain);
        return this._terrain();
    }

    /**
     * The descriptor-carrying row, resolved with the default. A developer
     * map preview of a camp (Dev tools → Maps → Map browser) stands the
     * plot on THAT ground for the preview's length without touching the
     * save, which still says the player's own pick (`terrain()`).
     */
    def(): TerrainDef {
        return terrainFor(this.mapPreview.terrain() ?? this._terrain());
    }

    /**
     * Every ground a base may stand on: the four camps, in the registry's
     * own picker order. The first pick and Change of Ground both read this.
     */
    options(): readonly TerrainDef[] {
        return CAMPS;
    }

    /**
     * Move the base onto another camp.
     *
     * The layout does NOT move with it, and that is deliberate: the yard is a
     * grid of cells around the door, so it is the same grid on every terrain
     * — what changes is which of those cells the new ground allows, and the
     * editor says so cell by cell (`not-your-ground`). Nothing is deleted.
     * A yard bigger than the new camp holds keeps its size too (#6142): the
     * cells past the camp's limit are refused, and the pieces standing there
     * stay saved but out of sight until the base moves to a camp that holds
     * them (`camp-yard-limit.ts`; the picker says so before the move).
     *
     * Publishing is marked dirty rather than done here: a visitor has to
     * arrive at the camp the owner is standing in (doc 22 §6.2's throttle
     * still applies, this is just one more thing the snapshot carries).
     */
    async choose(id: BaseTerrainId): Promise<BaseTerrainId> {
        const terrain = sanitizeBaseTerrain(id);
        await this.save.updateHome({ terrain });
        // Before the signals: moving the base restages the plot, and the new
        // stage reads this. Unwritten, the player is asked once more.
        await this.save.setStoryFlag(CAMP_PICKED_FLAG).catch(() => undefined);
        this._terrain.set(terrain);
        this._chosen.set(true);
        this._stale.set(false);
        this.sync.markDirty();
        this.homes.markDirty();
        return terrain;
    }

    /**
     * The yard as saved, for the picker's "this camp holds less" line
     * (#6142): its size as it stands (`yardShape`, the tier's own yard at
     * least) and its pieces. A row without a furniture id or a position is
     * left out; nothing here writes.
     */
    async savedYard(): Promise<Pick<RoomLayout, 'w' | 'h' | 'placed'>> {
        const home = await this.save.getHome();
        const raw = (home.rooms ?? []).find(room => room['id'] === EXTERIOR_ID);
        const size = yardShape(home.tier ?? 0, savedSize(raw));
        const rows: unknown[] = Array.isArray(raw?.['placed']) ? (raw['placed'] as unknown[]) : [];
        const placed = rows.filter(
            (row): row is PlacedItem =>
                isRecord(row) && typeof row['furnitureId'] === 'string' &&
                typeof row['x'] === 'number' && typeof row['y'] === 'number',
        );
        return { w: size.w, h: size.h, placed };
    }

    /**
     * Has this save never been asked where it wants to live? Every save is,
     * once, on arriving at its own camp (owner 2026-12-25). A save standing on
     * a ground no longer offered is asked again.
     */
    async pickOwed(): Promise<boolean> {
        return this._stale() || !(await this.save.getStoryFlag(CAMP_PICKED_FLAG));
    }

    /**
     * What actually stands on the plot at this tier: at tier 0 the hero's
     * starter tent (or the plain one), the picked structure from the deed
     * on, and the hero's house wherever that pick is the house. The same
     * resolver `HomeService.buildMine` publishes (`homeStructureFor`).
     */
    structureFor(tier: number): HouseDef {
        return homeStructureFor(this._house(), tier, this._heroTheme());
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
