import type { FriendAreaSlug } from '../../shared/lib/camp-housing/camps.config';
import { dialogKey } from '../services/dialog/dialog-key';

export type FriendAreasMode = 'shop' | 'visit';

export interface FriendAreasData {
    mode: FriendAreasMode;
}

/** `visit` closes with the camp to walk to; `shop` closes with nothing. */
export type FriendAreasResult = FriendAreaSlug | undefined;

/** The Friend Areas list (`features/town`, `FriendAreasDialogComponent`). */
export const FRIEND_AREAS_DIALOG = dialogKey<FriendAreasData | undefined, FriendAreasResult>('friend-areas');
