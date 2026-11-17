import type { LogLine } from '../../../shared/lib/log-line/log-line';
import type { PeerSelfEffect, ReplicatedHit } from './protocol';

/** What using an item did, as the floor host resolved it. */
export interface ItemResolution {
    hits: ReplicatedHit[];
    self: PeerSelfEffect;
    log: LogLine[];
}
