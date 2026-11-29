import type { InfraAdapterDescriptor } from '@ankhorage/contracts/infra';

/*** Describe the HydraDB service adapter registered by this package. */
export const hydraDbInfraAdapterDescriptor: InfraAdapterDescriptor<'hydradb'> = {
  id: 'hydradb',
  package: '@ankhorage/graph-hydradb',
  kind: 'service',
  configVersion: 1,
  capabilities: ['graphDatabase'],
  targets: [],
  dependencies: ['workloads'],
};
