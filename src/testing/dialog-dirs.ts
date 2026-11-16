import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const SHARED_DIALOGS = 'src/app/shared/components/dialog';
const FEATURES = 'src/app/features';

/**
 * Every folder that holds dialogs: the shared one, then each feature's
 * `ui/dialog`. The dialog audits (accessible name, focus ring, scroll
 * ownership, chrome budget) sweep these, so a dialog that lives with its
 * feature is audited like one that lives in the shared folder. A feature
 * dialog anywhere else is one no audit reads.
 */
export function dialogDirs(appRoot: string): string[] {
    const features = join(appRoot, FEATURES);
    const perFeature = readdirSync(features)
        .sort()
        .map(feature => join(features, feature, 'ui', 'dialog'))
        .filter(dir => existsSync(dir));
    return [join(appRoot, SHARED_DIALOGS), ...perFeature];
}

/**
 * A dialog file's name in a test title: its path under the shared dialog
 * folder, or under `src/app` when it lives in a feature.
 */
export function dialogLabel(appRoot: string, file: string): string {
    const shared = join(appRoot, SHARED_DIALOGS);
    return file.startsWith(shared) ? relative(shared, file) : relative(join(appRoot, 'src/app'), file);
}
