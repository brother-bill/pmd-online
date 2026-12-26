import { dialogKey } from '../services/dialog/dialog-key';

/** What the dialog opens on: a guild's card, or with none the roll. */
export interface GuildRollDialogData {
    readonly guildId?: number;
}

/** The Guild Roll (`features/town`, `GuildRollDialogComponent`). */
export const GUILD_ROLL_DIALOG = dialogKey<GuildRollDialogData | undefined>('guild-roll');
