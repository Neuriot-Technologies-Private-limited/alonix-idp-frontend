export type EmailProviderKind = 'gmail' | 'outlook' | 'custom' | string;

/** True when an EMAIL connector uses Microsoft Graph (Outlook) rather than IMAP. */
export function isOutlookEmailConnector(connector: {
  type?: string;
  config?: { provider?: string } | null;
} | null | undefined): boolean {
  if (!connector || connector.type !== 'EMAIL') return false;
  return String(connector.config?.provider || '').toLowerCase() === 'outlook';
}

/** True when an EMAIL connector uses Gmail API OAuth rather than IMAP. */
export function isGmailEmailConnector(connector: {
  type?: string;
  config?: { provider?: string } | null;
} | null | undefined): boolean {
  if (!connector || connector.type !== 'EMAIL') return false;
  return String(connector.config?.provider || '').toLowerCase() === 'gmail';
}

/** OAuth-connected mailbox (Outlook Graph or Gmail API). */
export function isOauthMailbox(mailbox: { authType?: string } | null | undefined): boolean {
  return String(mailbox?.authType || '').toLowerCase() === 'oauth';
}

/** @deprecated Prefer isOauthMailbox — kept for Outlook-era call sites. */
export function isOutlookMailbox(mailbox: { authType?: string } | null | undefined): boolean {
  return isOauthMailbox(mailbox);
}

/** Build EMAIL connector create/update config for the selected provider. */
export function buildEmailConnectorConfig(
  provider: EmailProviderKind,
  form: { imapHost?: string; imapPort?: string | number }
): Record<string, unknown> {
  const normalized = String(provider || 'custom').toLowerCase();
  if (normalized === 'outlook') {
    return { provider: 'outlook' };
  }
  if (normalized === 'gmail') {
    return { provider: 'gmail' };
  }
  const imapHost = String(form.imapHost || '').trim();
  const imapPortRaw = String(form.imapPort ?? '993').trim();
  return {
    provider: normalized,
    imapHost,
    ...(imapPortRaw ? { imapPort: parseInt(imapPortRaw, 10) } : {}),
  };
}
