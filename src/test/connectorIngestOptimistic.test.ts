import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  failOptimisticConnectorDocuments,
  isConnectorPendingDocumentId,
  optimisticAppendConnectorDocuments,
  parseConnectorPendingDocumentId,
  resolveSelectedIngestFileNames,
} from '../utils/connectorIngestOptimistic';
import type { EmailDetail } from '../services/connectorBrowserApi';
import { mergePipeline } from '../services/adminService';
import { pipelineDocumentsQueryKey } from '../utils/pipelineDocumentsCache';

describe('connectorIngestOptimistic', () => {
  it('detects pending connector placeholder ids', () => {
    expect(isConnectorPendingDocumentId('connector-pending-c1::file.pdf')).toBe(true);
    expect(isConnectorPendingDocumentId('507f1f77bcf86cd799439011')).toBe(false);
  });

  it('resolves selected archive entry file names', () => {
    const emailDetail = {
      attachments: [
        {
          id: 'att-0',
          fileName: 'Archive.zip',
          ingestable: true,
          archiveEntries: [
            { fileName: 'deck.pptx', sourceKey: 'Archive.zip::deck.pptx', ingestable: true, size: 100 },
            { fileName: '._deck.pptx', sourceKey: 'Archive.zip::._deck.pptx', ingestable: false, size: 10 },
          ],
        },
      ],
    } as EmailDetail;

    const names = resolveSelectedIngestFileNames(emailDetail, {
      archivePaths: ['Archive.zip::deck.pptx'],
    });
    expect(names).toEqual(['deck.pptx']);
  });

  it('ignores the virtual body selector when resolving attachment file names', () => {
    const emailDetail = {
      attachments: [
        {
          id: 'att-1',
          fileName: 'invoice.pdf',
          ingestable: true,
          archiveEntries: null,
        },
      ],
    } as EmailDetail;

    const names = resolveSelectedIngestFileNames(emailDetail, {
      attachmentIds: ['body', 'att-1'],
    });

    expect(names).toEqual(['invoice.pdf']);
  });

  it('includes a body-only optimistic filename when requested', () => {
    const emailDetail: EmailDetail = {
      uid: '1',
      messageId: '<msg-1@example.com>',
      from: 'sender@example.com',
      to: ['inbox@example.com'],
      subject: 'Body only',
      date: '2026-12-03T00:00:00.000Z',
      seen: false,
      body: { text: 'Hello', html: null },
      attachments: [],
      ingestion: {
        items: [
          {
            sourceKey: 'body',
            fileName: 'message-body.txt',
            status: 'not_ingested',
            documentId: null,
            ingestionStatus: null,
          },
        ],
        ingestedCount: 0,
        failedCount: 0,
      },
    };

    const names = resolveSelectedIngestFileNames(emailDetail, {
      includeBody: true,
    });

    expect(names).toEqual(['message-body.txt']);
  });

  it('marks optimistic connector rows as failed instead of removing them', () => {
    const queryClient = new QueryClient();
    const orgId = 'org-1';
    optimisticAppendConnectorDocuments(
      queryClient,
      [{ fileName: 'invoice.pdf', connectorId: 'c1', connectorType: 'EMAIL' }],
      orgId,
      'group-1'
    );

    failOptimisticConnectorDocuments(
      queryClient,
      ['invoice.pdf'],
      orgId,
      'group-1',
      'archive read failed'
    );

    const rows = queryClient.getQueryData<Record<string, unknown>[]>(
      pipelineDocumentsQueryKey(orgId, 'all', 'group-1')
    );
    expect(rows).toHaveLength(1);
    expect(isConnectorPendingDocumentId(rows?.[0]?.id)).toBe(true);
    const pipeline = mergePipeline(rows?.[0]?.pipeline);
    expect(pipeline.ingestion.status).toBe('error');
    expect(pipeline.ingestion.errorMessage).toBe('archive read failed');
  });

  it('parses connector pending document ids', () => {
    expect(parseConnectorPendingDocumentId('connector-pending-c1::invoice.pdf')).toEqual({
      connectorId: 'c1',
      fileName: 'invoice.pdf',
    });
    expect(parseConnectorPendingDocumentId('507f1f77bcf86cd799439011')).toBeNull();
  });
});
