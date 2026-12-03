import type { TimelineQuery } from '@im/shared';
import type { RequestHandler } from 'express';
import type { IncidentService } from '../incidents/incidents.service';
import type { TimelineService } from './timeline.service';

export interface TimelineController {
  list: RequestHandler;
}

/**
 * Parses input, checks the incident exists (`404`), calls the timeline service, shapes the response
 * (CONTEXT.md section 3.1). Every logged-in user can read every timeline (TP-R10, contract C2).
 */
export function createTimelineController(
  timelineService: TimelineService,
  incidentService: Pick<IncidentService, 'getIncidentOrThrow'>,
): TimelineController {
  return {
    async list(req, res) {
      const { id } = req.validated?.params as { id: string };
      await incidentService.getIncidentOrThrow(id);
      res.json(await timelineService.list(id, req.validated?.query as TimelineQuery));
    },
  };
}
