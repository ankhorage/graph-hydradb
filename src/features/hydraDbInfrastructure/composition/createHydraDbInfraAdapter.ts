import type {
  InfraDestroyRequest,
  InfraExecutionContext,
  InfraServiceAdapter,
} from '@ankhorage/contracts/infra';

import { hydraDbInfraAdapterDescriptor } from '../../../constants/infra.js';
import { createHydraDbWorkload } from '../application/createHydraDbWorkload.js';

/*** Create the runtime-neutral persistent HydraDB infrastructure service adapter. */
export function createHydraDbInfraAdapter(): InfraServiceAdapter {
  return {
    descriptor: hydraDbInfraAdapterDescriptor,
    validateAsync: (context) => Promise.resolve(validateHydraDb(context)),
    planAsync: (context) => Promise.resolve(planHydraDb(context)),
    desiredWorkloadsAsync: (context) => Promise.resolve(createHydraDbDesiredWorkloads(context)),
    reconcileAsync: (context) => Promise.resolve(reconcileHydraDb(context)),
    statusAsync: (context) => Promise.resolve(getHydraDbStatus(context)),
    destroyAsync: (context, request) => Promise.resolve(destroyHydraDb(context, request)),
  };
}

function validateHydraDb(context: InfraExecutionContext) {
  return context.desired.graphDatabase?.provider === 'hydradb'
    ? { ok: true as const, value: null, diagnostics: [] }
    : {
        ok: false as const,
        diagnostics: [
          {
            severity: 'error' as const,
            code: 'hydradb-selection-invalid',
            message: 'HydraDB requires the canonical HydraDB graph database selection.',
          },
        ],
      };
}

function createHydraDbDesiredWorkloads(context: InfraExecutionContext) {
  const validation = validateHydraDb(context);
  return validation.ok
    ? { ok: true as const, value: [createHydraDbWorkload(context)], diagnostics: [] }
    : validation;
}

function planHydraDb(context: InfraExecutionContext) {
  const validation = validateHydraDb(context);
  if (!validation.ok) return validation;
  const owner = createHydraDbOwner(context);
  const exists = hasPreviousOwner(context);
  return {
    ok: true as const,
    value: [
      {
        owner: owner.identity,
        operation: exists ? ('noop' as const) : ('create' as const),
        impact: 'none' as const,
        detail: `HydraDB graph service: ${exists ? 'noop' : 'create'}.`,
        dependsOn: owner.dependsOn,
      },
    ],
    diagnostics: [],
  };
}

function reconcileHydraDb(context: InfraExecutionContext) {
  const validation = validateHydraDb(context);
  if (!validation.ok) return validation;
  const owner = createHydraDbOwner(context);
  const endpoint =
    context.desired.graphDatabase?.provider === 'hydradb'
      ? context.desired.graphDatabase.endpoint
      : '';
  return {
    ok: true as const,
    value: {
      resources: [owner],
      outputs: [
        {
          owner: owner.identity,
          name: 'endpoint',
          visibility: 'public' as const,
          value: endpoint,
          environmentVariable: 'HYDRADB_ENDPOINT',
        },
      ],
    },
    diagnostics: [],
  };
}

function getHydraDbStatus(context: InfraExecutionContext) {
  const validation = validateHydraDb(context);
  if (!validation.ok) return validation;
  const owner = createHydraDbOwner(context);
  return {
    ok: true as const,
    value: [
      {
        owner: owner.identity,
        state: hasPreviousOwner(context) ? ('ready' as const) : ('absent' as const),
      },
    ],
    diagnostics: [],
  };
}

function destroyHydraDb(context: InfraExecutionContext, request: InfraDestroyRequest) {
  if (!isConfirmed(context, request))
    return {
      ok: false as const,
      diagnostics: [
        {
          severity: 'error' as const,
          code: 'hydradb-destroy-unconfirmed',
          message: 'HydraDB destroy requires exact project and environment confirmation.',
        },
      ],
    };
  return { ok: true as const, value: { resources: [], outputs: [] }, diagnostics: [] };
}

function createHydraDbOwner(context: InfraExecutionContext) {
  return {
    identity: {
      projectId: context.projectId,
      environment: context.environment,
      adapter: 'hydradb' as const,
      resourceId: 'service',
    },
    externalId: `${context.projectId}-${context.environment}-hydradb`,
    persistent: true,
    retention: 'retain' as const,
    dependsOn: [
      {
        projectId: context.projectId,
        environment: context.environment,
        adapter: context.desired.deployment.runtime.provider,
        resourceId: 'workload:hydradb',
      },
    ],
  };
}

function hasPreviousOwner(context: InfraExecutionContext): boolean {
  return (
    context.previous?.resources.some((resource) => resource.identity.adapter === 'hydradb') ?? false
  );
}

function isConfirmed(context: InfraExecutionContext, request: InfraDestroyRequest): boolean {
  return (
    request.projectId === context.projectId &&
    request.environment === context.environment &&
    request.confirmation.projectId === context.projectId &&
    request.confirmation.environment === context.environment
  );
}
