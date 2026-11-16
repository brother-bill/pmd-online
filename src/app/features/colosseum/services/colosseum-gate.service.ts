import { Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { DebugToolsService } from '../../../core/services/debug-tools/debug-tools.service';

/**
 * Who may see Marowak's Colosseum yet (doc 64 §10).
 *
 * `BALANCE.colosseum.playerOpen` is the launch switch, on since the owner
 * opened the arena to players (2026-11-04). With it off, a player meets
 * neither Hitmonchan's arena gate nor the building behind him. An admin
 * under `?dev` (`DebugToolsService.canUseDevTools`) sees both either way,
 * and the e2e suite opens it through `__pmdTestApi.colosseumGate`. Past this
 * gate, the dojo's own Gate (the `dojo` town feature) decides who may enter.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumGateService {
    private readonly tools = inject(DebugToolsService);
    private readonly testOpen = signal(false);

    /** May this session see the Colosseum's ways in? */
    open(): boolean {
        return BALANCE.colosseum.playerOpen || this.testOpen() || this.tools.canUseDevTools();
    }

    /** Test hook (`__pmdTestApi.colosseumGate`): open or close it for this session. */
    useTestGate(open: boolean): void {
        this.testOpen.set(open);
    }
}
