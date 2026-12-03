/**
 * What the sign-in dialog is told when a redirect flow opens it
 * (`AuthFlowHostService`). Every other door opens it with none.
 */
export interface SignInDialogData {
    /**
     * The flow result came back from Twitch sign-in (the tab was marked as it
     * left, `markTwitchRedirect`). `?auth=not_configured` alone does not say
     * which provider refused, since Google's redirect returns it too.
     */
    readonly fromTwitch?: boolean;
}
