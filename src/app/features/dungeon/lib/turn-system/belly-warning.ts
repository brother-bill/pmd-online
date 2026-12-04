/**
 * The belly's warning lines (the log's "getting empty" and "very hungry"),
 * shared by the turn engine, which prints them, and the click walk, which
 * stops when the belly crosses one (owner 2026-12-04: an auto-walk stops on
 * the hunger warning like it does for an enemy or an item).
 */
export const BELLY_WARNING_THRESHOLD_HIGH = 20;
export const BELLY_WARNING_THRESHOLD_LOW = 10;

/**
 * How far into the warnings a belly is: 0 above the first line, 1 at or
 * under 20 ("getting empty"), 2 at or under 10 ("very hungry"), 3 empty
 * (starving). It only rises as the belly drains, so a rise is a new warning.
 */
export function bellyWarningLevel(belly: number): 0 | 1 | 2 | 3 {
    if (belly <= 0) return 3;
    if (belly <= BELLY_WARNING_THRESHOLD_LOW) return 2;
    if (belly <= BELLY_WARNING_THRESHOLD_HIGH) return 1;
    return 0;
}
