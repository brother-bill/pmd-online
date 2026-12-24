import { test } from '@playwright/test';
import { INFRA_DIR_ENV } from './render';

/**
 * The coturn rows need the relay's chart, which is in the maintainers'
 * infrastructure repository. Without a checkout of it a contributor's run
 * skips them, saying so. Under CI they never skip: they fail, as every row
 * whose runner lacks something does.
 */
export function coturnRowsRunHere(): void {
    test.skip(!process.env[INFRA_DIR_ENV] && !process.env['CI'], `${INFRA_DIR_ENV} is not set: no relay chart to run coturn from`);
}
