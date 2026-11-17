import { Injectable, inject } from '@angular/core';
import { ZONE_ACCESS } from '../../../shared/config/town/zone-access.config';
import type { ZoneSlug } from '../../../shared/config/zones/zone-registry';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { buildGateSnapshot } from '../../story/services/gate-snapshot';
import { SaveService } from '../../../core/services/save/save.service';

/** Local, read-only visit/display access. Recruiting never asks this service. */
@Injectable({ providedIn: 'root' })
export class ZoneAccessService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);

    /** Missing rows and unreadable saves keep a zone closed. */
    async canVisit(slug: string): Promise<boolean> {
        if (!Object.prototype.hasOwnProperty.call(ZONE_ACCESS, slug)) return false;
        const gate = ZONE_ACCESS[slug as ZoneSlug];
        if (!gate) return false;
        try {
            await this.progress.whenLoaded();
            const profile = await this.save.getProfile();
            return evaluateGate(gate, buildGateSnapshot({
                profile,
                clearedIds: this.progress.clearedIds(),
                arrivedRegionIds: this.progress.arrivedRegionIds(),
            }));
        } catch {
            return false;
        }
    }
}
