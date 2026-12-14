/**
 * What the sign-in dialog is told when a redirect flow or Switch account
 * opens it (`AuthFlowHostService`). Every other door opens it with none.
 */
export interface SignInDialogData {
    /**
     * The flow result came back from Twitch sign-in (the tab was marked as it
     * left, `markTwitchRedirect`). `?auth=not_configured` alone does not say
     * which provider refused, since Google's redirect returns it too.
     */
    readonly fromTwitch?: boolean;
    /**
     * Opened by Switch account, after the old session was signed out
     * (`AuthFlowHostService.openSwitchAccount`): the dialog says to choose
     * the account to sign in with.
     */
    readonly switchAccount?: boolean;
    /**
     * The flow result came back from Discord, signing in or linking
     * (`markDiscordRedirect`). `email_unverified` and `identity_in_use` then
     * get Discord's own words: a Discord account with no verified email is
     * told to sign in another way and link Discord in Settings.
     */
    readonly fromDiscord?: boolean;
}
