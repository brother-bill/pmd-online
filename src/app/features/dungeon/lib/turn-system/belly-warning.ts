import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The belly's warning lines (the log's "getting empty" and "very hungry"),
 * shared by the turn engine, which prints them, the click walk and the held
 * walk, which stop when the belly crosses one (owner 2026-12-04: an
 * auto-walk stops on the hunger warning like it does for an enemy or an
 * item), and the HUD's belly meter, which shows them. The numbers are
 * `BALANCE.bellyWarningBelow` (Explorers of Sky's, cited there).
 */

/**
 * How far into the warnings a belly is: 0 at or above the first line, 1
 * below it ("getting empty"), 2 below the second ("very hungry"), 3 empty
 * (starving). It only rises as the belly drains, so a rise is a new warning.
 */
export type BellyWarningLevel = 0 | 1 | 2 | 3;

/** The level a belly of `belly` points is at (`BellyWarningLevel`). */
export function bellyWarningLevel(belly: number): BellyWarningLevel {
    if (belly <= 0) return 3;
    if (belly < BALANCE.bellyWarningBelow.second) return 2;
    if (belly < BALANCE.bellyWarningBelow.first) return 1;
    return 0;
}
