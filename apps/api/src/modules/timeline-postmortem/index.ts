// Public surface of the `timeline-postmortem` module. Other modules import from here, never from the files behind it.
export type { CloseGateResult, PostmortemGate } from './postmortem-gate';
export { postmortemGate } from './postmortem-gate';
export type {
  RecordTimelineInput,
  TimelineListQuery,
  TimelineService,
  TimelineServiceDeps,
} from './timeline.service';
export { createTimelineService } from './timeline.service';
