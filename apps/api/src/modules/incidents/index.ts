// Public surface of the `incidents` module (contract C3). Other modules import from here, never from the files behind it.
export type { IncidentCore, StatusViewIncident } from './incidents.mapper';
export type { IncidentService, IncidentServiceDeps, StatusViewQuery } from './incidents.service';
export { createIncidentService, incidentClosed } from './incidents.service';
export type { ServicesService } from './services.service';
export { createServicesService } from './services.service';
