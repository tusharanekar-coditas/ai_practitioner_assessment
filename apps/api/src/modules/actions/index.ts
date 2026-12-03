// Public surface of the `actions` module (contract C3). Other modules import from here, never from the files behind it.
export { createActionsController } from './actions.controller';
export type { ActionsController } from './actions.controller';
export { createActionsRouter } from './actions.routes';
export type {
  ActionService,
  ActionServiceDeps,
  ActionWriteContext,
  ActionWriteRunner,
  ActionWriteRunnerDeps,
  FollowUpInput,
} from './actions.service';
export { createActionService, createActionWriteRunner } from './actions.service';
