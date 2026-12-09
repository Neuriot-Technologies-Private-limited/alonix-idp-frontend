import type { QueryClient } from '@tanstack/react-query';
import {
  ensureConnectorDocumentsInCache,
  failOptimisticConnectorDocuments,
  isConnectorPendingDocumentId,
  replaceOptimisticConnectorDocuments,
  type ConnectorIngestCreatedRow,
} from './connectorIngestOptimistic';
import {
  pipelineDocumentsQueryKey,
  refreshPipelineDocuments,
} from './pipelineDocumentsCache';

export type ConnectorIngestRefreshOptions = {
  failedFileNames?: string[];
  errorMessage?: string;
};

function pendingIdentity(doc: Record<string, unknown>): string {
  return `${String(doc.connectorId || '')}::${String(doc.fileName || '')}`;
}

/** Refresh vault list after connector ingest so Documents → Connectors updates immediately. */
export async function refreshDocumentsAfterConnectorIngest(
  queryClient: QueryClient,
  orgId?: string | null,
  created?: ConnectorIngestCreatedRow[],
  groupId?: string | null,
  options?: ConnectorIngestRefreshOptions
) {
  const snapshot = created?.length ? [...created] : [];
  const listKey = pipelineDocumentsQueryKey(orgId, 'all', groupId);
  const before = queryClient.getQueryData<Record<string, unknown>[]>(listKey) ?? [];
  const pendingBefore = before.filter((d) => isConnectorPendingDocumentId(d.id));

  if (snapshot.length) {
    replaceOptimisticConnectorDocuments(queryClient, snapshot, orgId, groupId);
  }

  await refreshPipelineDocuments(queryClient, orgId);

  if (snapshot.length) {
    ensureConnectorDocumentsInCache(queryClient, snapshot, orgId, groupId);
  }

  // Keep optimistic "processing" rows until the real connector docs land.
  if (pendingBefore.length) {
    const after = queryClient.getQueryData<Record<string, unknown>[]>(listKey) ?? [];
    const settled = new Set(
      after
        .filter((d) => !isConnectorPendingDocumentId(d.id))
        .map((d) => pendingIdentity(d))
    );
    const stillPending = pendingBefore.filter((d) => !settled.has(pendingIdentity(d)));
    if (stillPending.length) {
      const existingIds = new Set(after.map((d) => String(d.id)));
      const toRestore = stillPending.filter((d) => !existingIds.has(String(d.id)));
      if (toRestore.length) {
        queryClient.setQueryData(listKey, [...toRestore, ...after]);
      }
    }
  }

  if (options?.failedFileNames?.length) {
    failOptimisticConnectorDocuments(
      queryClient,
      options.failedFileNames,
      orgId,
      groupId,
      options.errorMessage
    );
  }
}
