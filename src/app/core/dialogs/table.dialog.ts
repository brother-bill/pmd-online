import { dialogKey } from '../services/dialog/dialog-key';

export interface TableDialogData {
    /** Open straight into a game (a yard prop / a `table:` home object). */
    gameId?: string;
    /** Share a specific table id; defaults to the yard's shared table. */
    tableId?: string;
}

/** The Play Yard table (`features/town`, `TableDialogComponent`). No data: the table picker. */
export const TABLE_DIALOG = dialogKey<TableDialogData | undefined>('table');
