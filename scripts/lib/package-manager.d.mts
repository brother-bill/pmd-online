/** Types for `package-manager.mjs`: see that file for the rule. */
export interface PackageManagerOptions {
    env?: Readonly<Record<string, string | undefined>>;
    execPath?: string;
    hasOnPath?: (name: string) => boolean;
}
export interface PackageManagerCommand {
    command: string;
    args: string[];
}
export declare function onPath(name: string, env?: Readonly<Record<string, string | undefined>>): boolean;
export declare function packageManagerCommand(args: readonly string[], options?: PackageManagerOptions): PackageManagerCommand;
export declare function runScriptCommand(script: string, options?: PackageManagerOptions): PackageManagerCommand;
