import { dialogKey } from '../services/dialog/dialog-key';

/**
 * The friends list (owner 2026-12-02: Escape menu → Friends). The road
 * sign's Visit dialog, opened on its Friends face (`features/home`,
 * `HomeVisitDialogComponent` with `HOME_VISIT_FACE` 'friends'): requests
 * waiting on me with Accept / Decline, friends with Visit and Remove, and
 * requests I sent. A Visit it picks is begun by the dialog itself
 * (`HomeVisitRequestService`), so it closes with nothing.
 */
export const FRIENDS_DIALOG = dialogKey<undefined, void>('friends');
