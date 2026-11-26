/** Types for `records-dir.cjs`: see that file for the rule. */
export declare const APP_ROOT: string;
export declare const WORKSPACE_RECORDS: string;
export declare const LOCAL_RECORDS: string;
export declare function recordsRoot(
    env?: Readonly<Record<string, string | undefined>>,
    exists?: (path: string) => boolean,
): string;
export declare function recordsDir(...segments: string[]): string;
