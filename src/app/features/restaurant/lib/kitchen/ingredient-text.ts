import { ingredientNameText } from '../../../../shared/lib/items/item-name';

/**
 * An ingredient as a line's param, before translation: its id, and how many.
 * The café's pure models (the HUD, the day card, the announcer) carry this
 * rather than a name, so whatever prints the line names it in the player's
 * language and a language switch re-translates it.
 */
export interface IngredientParam {
    readonly ingredient: string;
    /** "2× Oran Berry"; absent for one. */
    readonly count?: number;
}

export function isIngredientParam(value: unknown): value is IngredientParam {
    return typeof value === 'object' && value !== null && 'ingredient' in value;
}

/** The param as the words it prints. */
export function ingredientParamText(param: IngredientParam, t: (key: string) => string): string {
    const name = ingredientNameText(param.ingredient, t);
    return param.count === undefined ? name : `${param.count}× ${name}`;
}

/** A line's params with every ingredient named; the rest as they were. */
export function resolveIngredientParams<T>(
    params: Readonly<Record<string, T | IngredientParam>> | undefined,
    t: (key: string) => string,
): Record<string, T | string> {
    const out: Record<string, T | string> = {};
    for (const [name, value] of Object.entries(params ?? {})) {
        out[name] = isIngredientParam(value) ? ingredientParamText(value, t) : value;
    }
    return out;
}
