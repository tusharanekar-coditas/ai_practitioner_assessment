// Public surface of the `people` feature. Importing it fills the `people` slot of the incident page, so the incidents
// components never import this feature (incidents plan P9).
import { registerIncidentSlot } from '@/features/incidents/slots';
import { PeoplePanel } from './PeoplePanel';

registerIncidentSlot('people', PeoplePanel);

export { PeoplePanel } from './PeoplePanel';
