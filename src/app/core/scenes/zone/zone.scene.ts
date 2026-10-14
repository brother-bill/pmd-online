import { DistrictScene } from '../district/district.scene';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { DistrictMapData } from '../district/district-map';
import type { DistrictPoi } from '../district/district-poi';
import type { DistrictStationDef } from '../district/district-stations';
import type { LiveZoneAnimation } from '../../../shared/lib/zones/live-zone-animation';
import type { PeerPresence } from '../../services/party/party-session.service';
import { ZONE_REGISTRY } from '../../../shared/config/zone-registry';
import type { ZoneRegistryEntry } from '../../../shared/config/zone-registry';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { zoneDescriptor } from './zone-descriptor';
import { zoneContent } from './zone-content';
import { mountZoneFrames } from './zone-frames';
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
        this.row = row;
        this.visitId++;
    }

    protected override resolveDescriptor(): Promise<DistrictDescriptor> {
        return Promise.resolve(zoneDescriptor(this.row));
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
        // Camera bounds centre a narrow painting; the uncovered side bands are a dim matte.
        this.cameras.main.setBackgroundColor('#0a0c14');
        const row = this.row;
        const visit = this.visitId;
        await this.createStations();
        if (!this.scene.isActive() || this.visitId !== visit) return;
        const frames = await mountZoneFrames(this, this.assetService, row, prefersReducedMotion,
            () => this.scene.isActive() && this.visitId === visit,
            visible => { if (this.visitId === visit) this.worldArt.below?.setVisible(!visible); });
        if (!this.scene.isActive() || this.visitId !== visit) {
            frames?.destroy();
            return;
        }
        this.frames = frames ?? undefined;
        this.mountZoneAmbience();
    }

    /** Single integration point for the epic's pending water/particle ambience layer. */
    protected mountZoneAmbience(): void {}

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
        this.frames?.destroy();
        this.frames = undefined;
        super.onShutdown();
    }
}
