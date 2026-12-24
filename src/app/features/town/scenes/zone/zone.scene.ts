import { DistrictScene } from '../district/district.scene';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictMapData } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictPoi } from '../district/district-poi';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { LiveZoneAnimation } from '../../../../shared/lib/zone-ambience/live-zone-animation';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { ZoneRegistryEntry } from '../../../../shared/config/zones/zone-registry';
import type { DistrictAnimLayer } from '../../../../core/scenes/district-kit/district-map';
import type { LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';
import { liveZoneAnimation } from '../../../../shared/lib/zone-ambience/live-zone-animation';
import { mountPagedZoneAnimation } from '../../../../shared/lib/zone-ambience/zone-paged-animation';
import { animLayerTextureKey, mountAnimLayer } from '../../../../core/scenes/district-kit/district-anim-layer';
import { districtCacheKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { friendAreaDescriptor, zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';
import { zoneContent } from './zone-content';
import { peersInZone } from './zone-presence';
import type { DistrictExit } from '../../../../core/scenes/district-kit/district-descriptor';
import { Scenes } from '../../../../shared/enums/scenes';
import { CAMP_TALK_LINES, isFriendAreaSlug, type FriendAreaSlug } from '../../../../shared/lib/camp-housing/camps.config';
import { campGroundOf } from '../../../home/lib/camps/camp-layout';
import { campSwims } from '../../../../shared/lib/camp-housing/camp-housing';
import { CampsService } from '../../../home/services/camps.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { inject } from '@angular/core';
import { gameCivilMinutes, hashString } from '@singularity/pmd-contracts';
import { CampResidents, type CampResidentReport } from './camp-residents';
import type { ZoneSceneData } from '../../../../core/scenes/district-kit/zone-scene-data';
import type { DistrictAmbience } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { Rgb } from '../../../../shared/lib/lighting/light-map';
import type { ZoneAmbienceDiagnostics, ZoneAmbienceLamp, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodAmbientAt, zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { ZoneNight, type ZoneNightReport } from './zone-night';
import { ZoneLamps } from './zone-lamps';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { portraitCoatKey, portraitCoatOf } from '../../../../shared/lib/portraits/portrait-face';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';

/** The walk-up key of a camp resident; not an interactable (no `npc:` kind). */
const RESIDENT_KEY = 'camp-resident:';

/** One district scene for every registry painting; content stays in data files. */
export class ZoneScene extends DistrictScene {
    protected override readonly resolvesDescriptorLate = true;
    private row: ZoneRegistryEntry = ZONE_REGISTRY[0];
    private frames?: LiveZoneAnimation;
    private visitId = 0;
    private readonly campsService = inject(CampsService);
    private readonly campSync = inject(SyncService);
    /** The objects sheets a sidecar's lamps are drawn from (`ZoneLamps`). */
    private readonly lampSheets = inject(SheetLoaderService);
    /** The Friend Area this visit is, or null for a plain zone visit. */
    private camp: FriendAreaSlug | null = null;
    private residents?: CampResidents;
    private residentTalk = false;
    /** This visit's ambience: its `spec()` names the mood and carries the night's lights and lava. */
    private ambience?: DistrictAmbience;
    /** This visit's night (`ZoneNight`): a light map graded by the area's mood. */
    private night?: ZoneNight;

    constructor() {
        super(zoneDescriptor(ZONE_REGISTRY[0]));
    }

    protected override onInit(data?: object): void {
        const input = data as Partial<ZoneSceneData> | undefined;
        const slug = input?.slug;
        const row = ZONE_REGISTRY.find(entry => entry.slug === slug);
        if (!row) throw new Error(`Unknown zone: ${slug ?? '(missing)'}`);
        this.camp = input?.camp === true && isFriendAreaSlug(row.slug) ? row.slug : null;
        // A camp swimmer's walk-up label goes over the player, who may stand at
        // the painting's very top (Waterfall Lake's shore): keep it on.
        this.clampLabelsToMap = this.camp !== null;
        this.residents?.destroy();
        this.residents = undefined;
        this.residentTalk = false;
        this.visitId++;
        this.clearZoneNight();
        this.clearDistrictAmbience();
        this.ambience = undefined;
        this.frames?.destroy();
        this.frames = undefined;
        this.row = row;
    }

    protected override resolveDescriptor(): Promise<DistrictDescriptor> {
        // A Friend Area's road leads back to the plot's sign it was walked to from.
        // Its night is a light map graded by the area's mood (`ZoneNight`,
        // parent #4613), not the town tint over a darkened copy of the
        // painting. Story and plot descriptors keep their own lighting.
        return Promise.resolve({ ...friendAreaDescriptor(this.row, this.camp !== null), lighting: { lightMap: true } });
    }

    protected override onDistrictPreload(): void {
        this.preloadAmbienceSheets();
        // A sidecar's lamps name their art in the objects manifest.
        this.lampSheets.preloadManifests(this, ['objects']);
    }

    protected override onMapRead(map: DistrictMapData): void {
        // Every authored exit goes home unless the descriptor explicitly routes it.
        for (const name of map.exits.keys()) {
            if (!this.descriptor.exits[name]) {
                this.descriptor.exits[name] = this.descriptor.exits['square'];
            }
            this.exitRects.set(name, map.exits.get(name)!);
        }
    }

    protected override async onDistrictCreate(): Promise<void> {
        // E / Space / pad X reach the sign and the residents; a map only
        // hears them once it installs them (owner 2026-11-04).
        this.installStationInput();
        // Camera bounds centre a narrow painting; the uncovered side bands are a dim matte.
        this.cameras.main.setBackgroundColor('#0a0c14');
        const row = this.row;
        const visit = this.visitId;
        await this.createStations();
        if (!this.scene.isActive() || this.visitId !== visit) return;
        const frames = this.mountNativeFrames(row, visit);
        // Own before awaiting: shutdown can release pending sheet/page loads.
        this.frames = frames;
        try { await frames?.ready; }
        catch {
            // Decoration/lighting allocation failure leaves the base painting playable.
            frames?.destroy();
            if (this.frames === frames) this.frames = undefined;
        }
        if (!this.scene.isActive() || this.visitId !== visit) {
            frames?.destroy();
            return;
        }
        this.mountZoneAmbience();
        this.mountZoneNight();
        if (this.camp) await this.mountResidents(this.camp, visit);
    }

    // ─── Friend Area residents (doc 65 §5) ───

    private async mountResidents(slug: FriendAreaSlug, visit: number): Promise<void> {
        const entries = await this.campsService.residentsOf(slug);
        if (!this.scene.isActive() || this.visitId !== visit) return;
        const current = () => this.scene.isActive() && this.visitId === visit;
        // The camera's window on the painting: swimmers stand where it shows them.
        const cam = this.cameras.main;
        const view = cam?.zoom > 0 ? { width: cam.width / cam.zoom, height: cam.height / cam.zoom } : undefined;
        const residents = await CampResidents.mount(this, campGroundOf(this.map, this.spawnPoint, view), entries, {
            load: (spriteId, species, opts) => this.pokemonLoader.loadPokemon(this, spriteId, species, opts),
            current,
            reducedMotion: () => prefersReducedMotion(),
            zoom: () => this.cameras.main?.zoom ?? this.descriptor.zoom,
            translate: key => String(this.trans.instant(key)),
            talking: () => this.residentTalk || this.dialogBusy,
            swims: entry => campSwims(entry.species, slug),
        }, `${slug}:${this.interactableClockDay()}`);
        if (!residents) return;
        if (!current()) {
            residents.destroy();
            return;
        }
        this.residents = residents;
    }

    /** Today's key, so a camp stands the same all day. */
    private interactableClockDay(): string {
        return new Date().toISOString().slice(0, 10);
    }

    /** What a probe reads (`__pmdTestApi.campResidents`). Null off a camp. */
    campReport(): { slug: FriendAreaSlug; width: number; height: number; residents: CampResidentReport[] } | null {
        if (!this.camp) return null;
        return { slug: this.camp, width: this.map.widthPx, height: this.map.heightPx, residents: this.residents?.report() ?? [] };
    }

    protected override promptTargets() {
        const residents = this.residents?.targets() ?? [];
        return [
            ...super.promptTargets(),
            ...residents.map(r => ({ key: `${RESIDENT_KEY}${r.id}`, x: r.x, y: r.y, ...(r.onPlayer ? { onPlayer: true } : {}) })),
        ];
    }

    protected override promptLabel(key: string): string {
        if (key.startsWith(RESIDENT_KEY)) {
            const entry = this.residents?.entry(key.slice(RESIDENT_KEY.length));
            return entry ? this.storyText('story.camp.resident.label', { name: pokemonName(entry) }) : '';
        }
        return super.promptLabel(key);
    }

    protected override async openStation(key: string): Promise<void> {
        if (key.startsWith(RESIDENT_KEY)) {
            await this.talkToResident(key.slice(RESIDENT_KEY.length));
            return;
        }
        await super.openStation(key);
    }

    /**
     * Talk to a resident: a greeting with its portrait, then the offer — join
     * the team (an open slot) or swap in for the ally — or stay home. A swap
     * sends the ally to rest; it lives wherever its own camp is.
     */
    private async talkToResident(id: string): Promise<void> {
        const residents = this.residents;
        const entry = residents?.entry(id);
        if (!residents || !entry || this.residentTalk || this.dialogBusy) return;
        this.residentTalk = true;
        this.dialogBusy = true;
        const leader = this.player?.sprite;
        const release = residents.attend(id, leader ? { x: leader.x, y: leader.y } : { x: 0, y: 0 });
        let joined = false;
        try {
            // One conversation: the box stays up from the offer to its
            // outcome. Unheld, the save writes between them let the box
            // close (`StorySayService.scheduleClose`) and reopen a beat
            // later: a flicker on screen, and a gap the camp e2e read as
            // the end of the talk (base-camps, run 41164509719).
            await this.storySay.hold(async () => {
                // The player's own Pokémon, so its nickname when it has one,
                // and its own face: its coat, and its form's portrait.
                const residentName = this.storyState.memberName(entry);
                const coat = portraitCoatOf(spriteVariantFor(entry));
                const speaker = {
                    dexNo: entry.dexNo,
                    name: residentName,
                    emotion: 'Happy',
                    ...(portraitCoatKey(coat) ? { variant: coat } : {}),
                };
                const party = await this.save.getParty();
                const ally = party.find(member => member.partySlot > 0);
                const greeting = 1 + (hashString(`${entry.id}:${this.interactableClockDay()}`) % CAMP_TALK_LINES);
                const options = [
                    ally
                        ? { key: 'swap', label: this.storyText('story.camp.resident.swap', { ally: pokemonName(ally) }) }
                        : { key: 'join', label: this.storyText('story.camp.resident.join') },
                    { key: 'stay', label: this.storyText('story.camp.resident.stay') },
                ];
                const answer = await this.sayStory([
                    { text: this.storyText(`story.camp.talk.${greeting}`, { name: residentName }), speaker },
                    { text: this.storyText('story.camp.resident.offer', { name: residentName }), speaker, choice: { id: 'camp-resident', options } },
                ]);
                if (!this.scene.isActive() || this.residents !== residents) return;
                const pick = answer['camp-resident'];
                if (pick !== 'join' && pick !== 'swap') {
                    await this.sayStory([{ text: this.storyText('story.camp.resident.stayed', { name: residentName }), speaker }]);
                    return;
                }
                if (pick === 'swap' && ally) await this.save.moveToStorage(ally.id);
                joined = await this.save.moveToParty(entry.id);
                if (!joined) {
                    // Raced by another tab, or the camp was lost: put the ally back.
                    if (pick === 'swap' && ally) await this.save.moveToParty(ally.id);
                    await this.sayStory([this.storyText('story.camp.resident.full')]);
                    return;
                }
                this.campSync.markDirty();
                residents.remove(entry.id);
                await this.sayStory([{ text: this.storyText('story.camp.resident.joined', { name: residentName }), speaker: { ...speaker, emotion: 'Joyous' } }]);
            });
        } finally {
            if (!joined) release();
            this.residentTalk = false;
            this.dialogBusy = false;
        }
    }

    /** Back to the plot's sign — constructing it first if this visit never came through it. */
    protected override departTo(exit: DistrictExit): Promise<void> | void {
        if (!this.camp) return super.departTo(exit);
        return this.transitionToLazy(Scenes.Plot, { from: 'camp' });
    }

    /** Native sheet/page adapters expose their sprite to the lighting bridge. */
    private mountNativeFrames(row: ZoneRegistryEntry, visit: number): LiveZoneAnimation | undefined {
        const frames = row.frames;
        if (!frames) return undefined;
        let registration: LightingRegistration | undefined;
        return liveZoneAnimation(this, {
            reducedMotion: this.effectiveReducedMotion,
            isCurrent: () => this.scene.isActive() && this.visitId === visit,
            load: async (signal, current) => {
                if ('pages' in frames) return mountPagedZoneAnimation(this, frames,
                    key => this.assetService.getAssetUrl(key), {
                        reducedMotion: false, depth: DISTRICT_DEPTHS.below, signal, isCurrent: current,
                    });
                const key = districtCacheKey(this.descriptor);
                const declaration: DistrictAnimLayer = {
                    name: 'painting', image: frames.sheet,
                    region: { x: 0, y: 0, w: frames.frameW, h: frames.frameH },
                    texOffset: { dx: 0, dy: 0 }, sheetSize: [frames.frameW, frames.frameH * frames.count],
                    sheet: frames.sheet, frames: frames.count, frameLength: 1 / frames.fps,
                };
                const textureKey = animLayerTextureKey(key, declaration);
                if (!this.textures.exists(textureKey)) {
                    this.load.spritesheet(textureKey, this.assetService.getAssetUrl(frames.sheet), {
                        frameWidth: frames.frameW, frameHeight: frames.frameH,
                    });
                    const loaded = await new Promise<boolean>(resolve => {
                        const cleanup = () => {
                            this.load.off('complete', complete); this.load.off('loaderror', error);
                            signal.removeEventListener('abort', abort);
                        };
                        const finish = (loaded: boolean) => { cleanup(); resolve(loaded); };
                        const complete = () => finish(true);
                        const error = (file: { key?: string }) => { if (file.key === textureKey) finish(false); };
                        const abort = () => finish(false);
                        this.load.once('complete', complete); this.load.on('loaderror', error);
                        signal.addEventListener('abort', abort, { once: true });
                        if (signal.aborted) abort();
                        else { try { this.load.start(); } catch { finish(false); } }
                    });
                    if (!loaded || !current() || !this.textures.exists(textureKey)) return null;
                }
                const layer = await mountAnimLayer(this, this.assetService, key, declaration,
                    { fps: frames.fps, reducedMotion: false, depth: DISTRICT_DEPTHS.below, isCurrent: current });
                if (!layer) return null;
                let held = false;
                return { ...layer, setReducedMotion: (reduced: boolean) => {
                    if (reduced) layer.sprite.stop().setFrame(0);
                    else if (held) layer.sprite.play(`district:${key}:painting@${frames.fps}`);
                    held = reduced;
                } };
            },
            onLayer: layer => {
                registration?.destroy(); registration = undefined;
                if (this.visitId !== visit) return;
                if (layer) registration = this.registerLightingArt({
                    sprite: layer.sprite, kind: 'surface',
                });
                this.worldArt.below?.setVisible(!layer);
            },
        });
    }

    protected mountZoneAmbience(): void {
        this.ambience = this.mountDistrictAmbience({
            slug: this.row.slug, sidecarUrl: `zone-ambience/${this.row.slug}.json`, biome: this.row,
        });
    }

    // ─── The night (parent #4613) ───

    /** The area's mood: the sidecar's (once parsed), else the row's habitat tags. */
    zoneMood(): ZoneMood {
        return zoneMoodFor(this.row, this.ambience?.spec());
    }

    /**
     * The zone's light now: the town's frame (its dusk, its night, its
     * shadows: what lamps, fireflies and the evening read) with the mood's
     * ambient for the hour as its tint, so the ambience renderers see the
     * zone's grade rather than the square's. Only on a light-map visit.
     */
    protected override outdoorLightingFrame(): LightingFrame {
        const frame = super.outdoorLightingFrame();
        const lighting = this.descriptor.lighting;
        if (!lighting?.lightMap) return frame;
        const profile = this.lightingClock.profile(lighting);
        return { ...frame, tint: zoneMoodAmbientAt(this.zoneMood(), gameCivilMinutes(this.lightingClock.now()), profile) };
    }

    /** Stand the night over the painting (a light-map visit only). Its lights and lava join when the sidecar is parsed. */
    protected mountZoneNight(): void {
        this.clearZoneNight();
        const lighting = this.descriptor.lighting;
        if (!lighting?.lightMap) return;
        const painting = this.worldArt.below;
        const ambience = this.ambience;
        const visit = this.visitId;
        this.night = new ZoneNight(this, {
            painting: painting
                ? { width: painting.frame.realWidth, height: painting.frame.realHeight }
                : { width: this.map.widthPx, height: this.map.heightPx },
            spec: () => ambience?.spec() ?? null,
            mood: () => this.zoneMood(),
            frame: () => this.outdoorLightingFrame(),
            alwaysDaytime: () => this.lightingClock.profile(lighting).alwaysDaytime === true,
            reducedMotion: () => this.effectiveReducedMotion(),
            mountLamps: lamps => this.mountZoneLamps(lamps, visit),
        });
    }

    /** The sidecar's lamps on this visit's painting: their props, their footprints and their schedule (`ZoneLamps`). */
    private mountZoneLamps(lamps: readonly ZoneAmbienceLamp[], visit: number): ZoneLamps {
        if (!this.lampSheets.isReady('objects')) this.lampSheets.initFromCache(this, ['objects']);
        return new ZoneLamps(this, lamps, {
            loader: this.lampSheets,
            colliders: () => this.map.colliders,
            addSolid: rect => this.addSolidRect(rect),
            alive: () => this.scene.isActive() && this.visitId === visit,
        });
    }

    /** The ambience's own diagnostics, with what went wrong standing the lamps up. */
    override ambienceDiagnostics(): ZoneAmbienceDiagnostics | undefined {
        const base = super.ambienceDiagnostics();
        const lamps = this.night?.lampIssues() ?? [];
        return base && lamps.length > 0 ? { ...base, issues: [...base.issues, ...lamps] } : base;
    }

    private clearZoneNight(): void {
        this.night?.destroy();
        this.night = undefined;
    }

    /** What the proof's test hook reads: the mood, the ambient, each light's level and the map's report. Null off a night. */
    nightReport(): ZoneNightReport | null {
        return this.night?.report() ?? null;
    }

    /** What the night's light map holds at painting `x, y` now (white is the art as painted); null off a night. */
    nightSample(x: number, y: number): Rgb | null {
        return this.night?.sample(x, y) ?? null;
    }

    protected override districtPois(): readonly DistrictPoi[] {
        return zoneContent(this.row.slug).pois ?? [];
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return zoneContent(this.row.slug).stations ?? [];
    }

    protected override presenceExtras(): Record<string, string | number> {
        return { zoneId: this.row.slug };
    }

    protected override peersHere(): PeerPresence[] {
        return peersInZone(super.peersHere(), this.row.slug);
    }

    protected override onShutdown(): void {
        this.residents?.destroy();
        this.residents = undefined;
        this.residentTalk = false;
        this.visitId++;
        this.clearZoneNight();
        this.clearDistrictAmbience();
        this.ambience = undefined;
        this.frames?.destroy();
        this.frames = undefined;
        super.onShutdown();
    }
}

