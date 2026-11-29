import type { StoredGraph } from '@ankhorage/graph/persistence';
import { describe, expect, mock, test } from 'bun:test';

import { createHydraDbGraphPersistence } from './graphHydraDb.js';

const configuration = {
  endpoint: 'http://127.0.0.1:8443',
  allowInsecureLoopbackHttp: true,
  token: 'secret',
  namespace: 'default',
  graphId: 'default',
  cellId: 'cell-0',
};
const snapshotGraph: StoredGraph = {
  nodes: [
    {
      id: 'repository',
      labels: ['Repository'],
      data: { properties: { private: true }, document: { owner: 'ankhorage' } },
    },
  ],
  edges: [],
};

describe('createHydraDbGraphPersistence', () => {
  test('returns canonical unsupported results without transport writes', async () => {
    const session = await createHydraDbGraphPersistence(configuration).openAsync();
    expect(session.capabilities).toEqual(['nodes', 'snapshots']);
    expect(session.executeAsync({ kind: 'mutate', mutations: [] })).resolves.toEqual({
      kind: 'unsupported',
      capability: 'mutate',
    });
    expect(
      session.executeAsync({
        kind: 'traverse',
        startNodeIds: ['a'],
        direction: 'outgoing',
        maxDepth: 1,
        pageSize: 1,
      }),
    ).resolves.toEqual({ kind: 'unsupported', capability: 'traverse' });
  });

  test('stores and restores complete immutable snapshots through one statement each', () => {
    const document = JSON.stringify(snapshotGraph);
    const fetchMock = createSnapshotFetchMock(document);
    const restoreFetch = installFetchMock(fetchMock);
    return createHydraDbGraphPersistence(configuration)
      .openAsync()
      .then((session) => runSnapshotOperationsAsync(session))
      .then((results) => assertSnapshotResults(results, fetchMock, document))
      .finally(restoreFetch);
  });
});

function createSnapshotFetchMock(document: string) {
  const responses = [
    { columns: ['document'], rows: [[{ type: 'string', value: document }]] },
    { columns: ['document'], rows: [[{ type: 'string', value: document }]] },
  ];
  return mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify(responses.shift()), { status: 200 })),
  );
}

function installFetchMock(fetchMock: unknown): () => void {
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: fetchMock,
    writable: true,
  });
  return () => Object.defineProperty(globalThis, 'fetch', originalFetch ?? {});
}

function runSnapshotOperationsAsync(session: {
  executeAsync: (
    operation:
      | { readonly kind: 'storeSnapshot'; readonly revision: string; readonly graph: StoredGraph }
      | { readonly kind: 'loadSnapshot'; readonly revision: string },
  ) => Promise<unknown>;
}) {
  return session
    .executeAsync({ kind: 'storeSnapshot', revision: 'commit-1', graph: snapshotGraph })
    .then((storeResult) =>
      session
        .executeAsync({ kind: 'loadSnapshot', revision: 'commit-1' })
        .then((loadResult) => ({ loadResult, storeResult })),
    );
}

function assertSnapshotResults(
  results: { readonly loadResult: unknown; readonly storeResult: unknown },
  fetchMock: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } },
  document: string,
): void {
  expect(results).toEqual({
    loadResult: { kind: 'snapshot', graph: snapshotGraph },
    storeResult: { kind: 'snapshot', graph: snapshotGraph },
  });
  expect(readRequestBodies(fetchMock.mock.calls)).toEqual([
    {
      cell_id: 'cell-0',
      parameters: { document, revision: 'commit-1' },
      query:
        'MERGE (snapshot:AnkhorageGraphSnapshot {revision: $revision}) ON CREATE SET snapshot.document = $document RETURN snapshot.document AS document',
    },
    {
      cell_id: 'cell-0',
      parameters: { revision: 'commit-1' },
      query:
        'MATCH (snapshot:AnkhorageGraphSnapshot {revision: $revision}) RETURN snapshot.document AS document',
    },
  ]);
}

function readRequestBodies(calls: readonly (readonly unknown[])[]): readonly unknown[] {
  return calls.map((call) => {
    const options = call.at(1);
    if (typeof options !== 'object' || options === null) throw new Error('Missing HTTP options.');
    const body = 'body' in options ? options.body : undefined;
    if (typeof body !== 'string') throw new Error('Missing HTTP request body.');
    return JSON.parse(body) as unknown;
  });
}
