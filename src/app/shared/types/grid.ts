export type Direction8 =
    | 'down'
    | 'down-right'
    | 'right'
    | 'up-right'
    | 'up'
    | 'up-left'
    | 'left'
    | 'down-left';

export interface GridPosition {
    x: number;
    y: number;
}
