import { LibGamepadButton } from '@singularity/ngx-ui';

/**
 * The page the connection banner and the boot notice link to: what "slow"
 * and "can't reach" mean, what still works, and where to check whether it
 * is the network. A static file in `public/`, precached by the service
 * worker, so it opens even while the link that raised the banner is crawling.
 */
export const CONNECTION_STATUS_URL = '/status.html';

/**
 * The pad button that opens it, where the pad is not playing: Y, which the
 * square's walker and the front door leave free (A talks, B runs; the party
 * rejoin banner takes Y only while it is up, and then it wins).
 */
export const CONNECTION_STATUS_PAD_BUTTON = LibGamepadButton.Y;
