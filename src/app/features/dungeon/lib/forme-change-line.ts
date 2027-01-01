import { battleFormeDisplayName, heldFormeRowOf, HELD_FORMES } from '../../../shared/lib/pokemon-data';
import { logLine, type LogLine, type LogParamValue } from '../../../shared/lib/log-line/log-line';

/**
 * The log's line when a Pokémon changed forme in the middle of a floor: the
 * one its own player reads (`TurnEngine.changeForme`) and the one a teammate
 * reads off its cue. `formeSpecies` is the forme it is in now, its own species
 * when it changed back; one this build does not know reads as sent.
 *
 * Ogerpon's formes are masks (doc 109 §11), so she puts one on or takes it
 * off. The mask goes by its item's name, which the log translates (`item`).
 */
export function formeChangeLine(name: LogParamValue, formeSpecies: string): LogLine {
    const row = heldFormeRowOf(formeSpecies);
    if (row?.mask) return logLine('dungeon.log.combat.mask-on', { name, item: row.itemName });
    if (HELD_FORMES.some(held => held.mask && held.species === formeSpecies)) return logLine('dungeon.log.combat.mask-off', { name });
    return logLine('dungeon.log.combat.forme-changed', {
        name,
        forme: battleFormeDisplayName(formeSpecies) ?? formeSpecies,
    });
}
