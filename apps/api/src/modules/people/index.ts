// Public surface of the `people` module. Other modules import from here, never from the files behind it.
export type { ParticipantService, ParticipantServiceDeps } from './participants.service';
export { createParticipantService } from './participants.service';
