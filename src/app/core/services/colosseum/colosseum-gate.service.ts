import { Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { DebugToolsService } from '../debug-tools/debug-tools.service';

/**
 * Who may see Marowak's Colosseum yet (doc 64 §10).
 *
 * The arena ships dark until the owner signs off on how it looks: with
 * `BALANCE.colosseum.playerOpen` off, a player meets neither the dojo's
 * Colosseum tab nor Hitmonchan's arena gate. An admin under `?dev`
 * (`DebugToolsService.canUseDevSettings`) sees both, and the e2e suite
 * opens it through `__pmdTestApi.colosseumGate`. Flipping the switch is the
 * launch: nothing else gates it.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumGateService {
    private readonly tools = inject(DebugToolsService);
    private readonly testOpen = signal(false);

    /** May this session see the Colosseum's ways in? */
    open(): boolean {
        return BALANCE.colosseum.playerOpen || this.testOpen() || this.tools.canUseDevSettings();
    }

    /** Test hook (`__pmdTestApi.colosseumGate`): open or close it for this session. */
    useTestGate(open: boolean): void {
        this.testOpen.set(open);
    }
}
