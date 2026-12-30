import type { Provider } from '@angular/core';
import { MpEventLogService } from '../app/features/multiplayer/services/mp-event-log.service';

/**
 * The multiplayer log, for a spec that builds `FloorSyncService` on a bare
 * `Injector.create` (no root providers): floor sync reports its host, desync
 * and recovering state, and a state-hash mismatch, to the log, and such a
 * spec is not about the log.
 */
export const SILENT_MP_EVENT_LOG: Provider = { provide: MpEventLogService, useValue: { noteFloor: () => undefined, noteFloorDesync: () => undefined, noteFloorResync: () => undefined } };
