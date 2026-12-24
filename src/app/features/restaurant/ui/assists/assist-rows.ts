import type { KitchenAssists } from '../../lib/kitchen/kitchen-machine';

/**
 * The shared-simulation assists (doc 45 §6.4) as rows of a card: the chef's
 * table's and the Weekly Shift's. `values[i]` names index `i` of
 * `BALANCE.restaurant.assist[key]`.
 *
 * Literal key tables, never concatenation: `validate:story-keys` can only
 * vouch for a key it can SEE.
 */
export const ASSIST_ROWS: readonly { key: keyof KitchenAssists; label: string; values: readonly string[] }[] = [
    {
        key: 'patience',
        label: 'story.restaurant.lobby.assist.patience',
        values: [
            'story.restaurant.lobby.assist.patience0',
            'story.restaurant.lobby.assist.patience1',
            'story.restaurant.lobby.assist.patience2',
            'story.restaurant.lobby.assist.patience3',
        ],
    },
    {
        key: 'speed',
        label: 'story.restaurant.lobby.assist.speed',
        values: [
            'story.restaurant.lobby.assist.speed0',
            'story.restaurant.lobby.assist.speed1',
            'story.restaurant.lobby.assist.speed2',
        ],
    },
    {
        key: 'burn',
        label: 'story.restaurant.lobby.assist.burn',
        values: [
            'story.restaurant.lobby.assist.burn0',
            'story.restaurant.lobby.assist.burn1',
            'story.restaurant.lobby.assist.burn2',
        ],
    },
];
