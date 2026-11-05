import type { ArrivedFormName } from '../../lib/pokemon-data';

/**
 * "Shown as Unown, arrived as Unown-B" (`speciesArt.arrivedAs`): what a
 * Pokémon PMD shows as its species really came as from another game
 * (`arrivedAs` on a traveller or a roster entry), or '' when it is shown as
 * itself. Words, so it can sit in a row's accessible name and its info
 * line: the portrait beside it is the only other sign, and art alone says
 * nothing to a screen reader (1.1.1, 1.4.1).
 */
export function arrivedAsLine(
    translate: (key: string, params: Record<string, string>) => string,
    shown: string,
    arrivedAs: ArrivedFormName | null | undefined,
): string {
    if (!arrivedAs || arrivedAs.name === shown) return '';
    return translate('speciesArt.arrivedAs', { shown, arrived: arrivedAs.name });
}
