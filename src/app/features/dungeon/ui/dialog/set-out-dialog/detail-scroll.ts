import { BALANCE } from '../../../../../shared/config/balance.config';

/** Up the detail (-1) or down it (+1). */
export type DetailScrollDirection = 1 | -1;

/** What a step reads and writes: a scroll box's geometry. */
export type DetailScrollBox = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>;

/**
 * One right-stick step of the Set Out gate's detail (Discord dec7: a pad
 * player could not reach a quest's enemy levels and drops under the fold).
 * A line of the box's visible height (`BALANCE.dialogScrollLineFraction`,
 * the same step `DialogService` takes on a scrollbar), at least one px,
 * clamped to the ends. True when the box moved.
 *
 * The triggers stay the place list's page turn (`DialogPageInputService`:
 * the list is a page owner, so `DialogService` never scrolls this pane on
 * them); the right stick is the one input that scrolls the detail without
 * moving the cursor off the row being read.
 */
export function detailScrollStep(box: DetailScrollBox, direction: DetailScrollDirection): boolean {
    const max = box.scrollHeight - box.clientHeight;
    if (max <= 1) return false;
    const step = Math.max(1, Math.round(box.clientHeight * BALANCE.dialogScrollLineFraction));
    const from = box.scrollTop;
    const to = Math.min(max, Math.max(0, from + direction * step));
    if (to === from) return false;
    box.scrollTop = to;
    return true;
}
