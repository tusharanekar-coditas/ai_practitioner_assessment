// Public surface of the `people` module. Other modules import from here, never from the files behind it.
export type { ParticipantService, ParticipantServiceDeps } from './people.service';
export { createParticipantService } from './people.service';
export type { ParticipantWriteRunner, WriteContext } from './people.service';
export { createParticipantWriteRunner, userRef } from './people.service';
