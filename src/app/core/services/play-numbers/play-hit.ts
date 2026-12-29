import { PLAY_HIT_CAUSES, PLAY_NAME_OTHER, PLAY_TRAPS } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import type { LogLine } from '../../../shared/lib/log-line/log-line-model';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';
import type { RunBlow } from './run-notes';

const HIT_WORDS: ReadonlySet<string> = new Set([...PLAY_TRAPS, ...PLAY_HIT_CAUSES]);

const WEATHER_KEY = 'dungeon.hud.weather.';

/**
 * What dealt the last hit, as the message names it (`PlayRunMessage.hit`):
 * the attacker and its move, or a trap or a cause.
 *
 * Only a name out of the game's own registries leaves this function, and
 * always as the registry spells it. Anything else is `other`, so no
 * nickname can be in a message whatever a blow was recorded under.
 */
export function playHit({ source, move }: RunBlow): string[] {
    const by = wordOf(source, attackerName);
    return move === undefined ? [by] : [by, wordOf(move, moveName)];
}

function wordOf(value: string | LogLine, registryName: (name: string) => string | undefined): string {
    if (typeof value === 'string') return (HIT_WORDS.has(value) ? value : registryName(value)) ?? PLAY_NAME_OTHER;
    const word = value.key.slice(value.key.lastIndexOf('.') + 1);
    if (HIT_WORDS.has(word)) return word;
    return value.key.startsWith(WEATHER_KEY) ? 'weather' : PLAY_NAME_OTHER;
}

function attackerName(name: string): string | undefined {
    return pmdGenerations.get(9).species.get(name)?.name;
}

/** A move, or what the engine records in its place: an ability, or the item that was thrown. */
function moveName(name: string): string | undefined {
    const dex = pmdGenerations.get(9);
    return dex.moves.get(name)?.name
        ?? dex.abilities.get(name)?.name
        ?? Object.values(ITEM_REGISTRY).find(item => item.name === name)?.name;
}
