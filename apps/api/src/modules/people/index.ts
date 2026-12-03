// Public surface of the `people` module. Other modules import from here, never from the files behind it.
export { createPeopleController } from './people.controller';
export type { PeopleController } from './people.controller';
export { createPeopleRouter } from './people.routes';
export type {
  ParticipantService,
  ParticipantServiceDeps,
  PeopleService,
  PeopleServiceDeps,
} from './people.service';
export { createParticipantService, createPeopleService } from './people.service';
export type { ParticipantWriteRunner, WriteContext } from './people.service';
export { createParticipantWriteRunner, userRef } from './people.service';
