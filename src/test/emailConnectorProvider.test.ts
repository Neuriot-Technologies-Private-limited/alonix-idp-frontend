import { describe, expect, it } from 'vitest';
import {
  buildEmailConnectorConfig,
  isGmailEmailConnector,
  isOauthMailbox,
  isOutlookEmailConnector,
  isOutlookMailbox,
} from '../utils/emailConnectorProvider';

describe('emailConnectorProvider', () => {
  it('detects outlook email connectors', () => {
    expect(isOutlookEmailConnector({ type: 'EMAIL', config: { provider: 'outlook' } })).toBe(true);
    expect(isOutlookEmailConnector({ type: 'EMAIL', config: { provider: 'gmail' } })).toBe(false);
    expect(isOutlookEmailConnector({ type: 'SFTP', config: { provider: 'outlook' } })).toBe(false);
  });

  it('detects gmail email connectors', () => {
    expect(isGmailEmailConnector({ type: 'EMAIL', config: { provider: 'gmail' } })).toBe(true);
    expect(isGmailEmailConnector({ type: 'EMAIL', config: { provider: 'outlook' } })).toBe(false);
  });

  it('detects oauth mailboxes', () => {
    expect(isOauthMailbox({ authType: 'oauth' })).toBe(true);
    expect(isOutlookMailbox({ authType: 'oauth' })).toBe(true);
    expect(isOauthMailbox({ authType: 'password' })).toBe(false);
  });

  it('builds outlook config without imapHost', () => {
    expect(buildEmailConnectorConfig('outlook', { imapHost: 'outlook.office365.com', imapPort: 993 })).toEqual({
      provider: 'outlook',
    });
  });

  it('builds gmail config without imapHost (OAuth)', () => {
    expect(buildEmailConnectorConfig('gmail', { imapHost: 'imap.gmail.com', imapPort: '993' })).toEqual({
      provider: 'gmail',
    });
  });

  it('builds custom config with imap host', () => {
    expect(buildEmailConnectorConfig('custom', { imapHost: 'mail.example.com', imapPort: '993' })).toEqual({
      provider: 'custom',
      imapHost: 'mail.example.com',
      imapPort: 993,
    });
  });
});
