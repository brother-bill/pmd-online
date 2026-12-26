import type { RosterOrigin } from '../../../core/services/database/database.service';
import { BALANCE } from '../../config/balance.config';

/**
 * The roster origin a hatchling is saved under (doc 91 §4): `egg` while
 * `BALANCE.eggs.saveOriginEgg` says the deployed api-time accepts it in a
 * pushed save, `unfiled` otherwise (the register's own row says `egg`
 * either way). The hatch writes it, and so does a register `egg` row coming
 * back to a device that did not send it away.
 */
export function hatchlingRosterOrigin(): RosterOrigin {
    return BALANCE.eggs.saveOriginEgg ? 'egg' : 'unfiled';
}
