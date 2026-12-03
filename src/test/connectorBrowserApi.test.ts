import { describe, expect, it } from 'vitest';
import { buildEmailIngestSelection } from '../services/connectorBrowserApi';

describe('connectorBrowserApi', () => {
  it('maps the virtual body selector to includeBody without sending it as an attachment id', () => {
    expect(
      buildEmailIngestSelection({
        selectedAttachmentIds: new Set(['body', 'att-1']),
        selectedArchivePaths: new Set(['archive.zip::invoice.pdf']),
      })
    ).toEqual({
      attachmentIds: ['att-1'],
      archivePaths: ['archive.zip::invoice.pdf'],
      includeBody: true,
    });
  });

  it('includes body for ingest-all requests', () => {
    expect(buildEmailIngestSelection({ ingestAllIngestable: true })).toEqual({
      ingestAllIngestable: true,
      includeBody: true,
    });
  });
});
