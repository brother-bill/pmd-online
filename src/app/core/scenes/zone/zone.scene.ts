import { DistrictScene } from '../district/district.scene';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { DistrictMapData } from '../district/district-map';
import type { DistrictPoi } from '../district/district-poi';
import type { DistrictStationDef } from '../district/district-stations';
import type { LiveZoneAnimation } from '../../../shared/lib/zones/live-zone-animation';
import type { PeerPresence } from '../../services/party/party-session.service';
import { ZONE_REGISTRY } from '../../../shared/config/zone-registry';
import type { ZoneRegistryEntry } from '../../../shared/config/zone-registry';
import type { DistrictAnimLayer } from '../district/district-map';
import type { LightingRegistration } from '../../../shared/lib/lighting/lighting.types';
import { liveZoneAnimation } from '../../../shared/lib/zones/live-zone-animation';
import { mountPagedZoneAnimation } from '../../../shared/lib/zones/zone-paged-animation';
import { animLayerTextureKey, mountAnimLayer } from '../district/district-anim-layer';
import { districtCacheKey } from '../district/district-descriptor';
import { DISTRICT_DEPTHS } from '../district/district-plumbing';
import { zoneDescriptor } from './zone-descriptor';
import { zoneContent } from './zone-content';
import { peersInZone } from './zone-presence';

export interface ZoneSceneData { slug: string; from?: string }

/** One district scene for every registry painting; content stays in data files. */
export class ZoneScene extends DistrictScene {
    protected override readonly resolvesDescriptorLate = true;
    private row: ZoneRegistryEntry = ZONE_REGISTRY[0];
    private frames?: LiveZoneAnimation;
    private visitId = 0;

    constructor() {
        super(zoneDescriptor(ZONE_REGISTRY[0]));
    }

    protected override onInit(data?: object): void {
        const slug = (data as Partial<ZoneSceneData> | undefined)?.slug;
        const row = ZONE_REGISTRY.find(entry => entry.slug === slug);
        if (!row) throw new Error(`Unknown zone: ${slug ?? '(missing)'}`);
        this.visitId++;
        this.clearDistrictAmbience();
        this.frames?.destroy();
        this.frames = undefined;
        this.row = row;
    }

    protected override resolveDescriptor(): Promise<DistrictDescriptor> {
        return Promise.resolve(zoneDescriptor(this.row));
    }

    protected override onDistrictPreload(): void { this.preloadAmbienceSheets(); }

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
        this.mountDistrictAmbience({
            slug: this.row.slug, sidecarUrl: `zone-ambience/${this.row.slug}.json`, biome: this.row,
        });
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
        this.visitId++;
        this.clearDistrictAmbience();
        this.frames?.destroy();
        this.frames = undefined;
        super.onShutdown();
    }
}
