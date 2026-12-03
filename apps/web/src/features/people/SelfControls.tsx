import type { IncidentRole } from '@im/shared';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { peopleErrorMessage } from './errorMessages';
import { useChangeRole, useJoin, useLeave } from './hooks/useParticipantMutations';

/**
 * What the logged-in user can do with their own place on an open incident (UC-1, UC-4, UC-5):
 * join as Responder or Observer, switch between them, step down from Comms Lead, or leave. The IC cannot leave
 * (PE-R8): Leave is disabled with a hint. `myRole` is the viewer's row in the participants list, or `null`.
 * Buttons only hide what the server would refuse; the server decides.
 */
export function SelfControls({
  incidentId,
  userId,
  myRole,
}: {
  incidentId: string;
  userId: string;
  myRole: IncidentRole | null;
}) {
  const join = useJoin(incidentId);
  const leave = useLeave(incidentId);
  const changeRole = useChangeRole(incidentId);
  const [joinRole, setJoinRole] = useState<'RESPONDER' | 'OBSERVER'>('RESPONDER');
  const [stepDownRole, setStepDownRole] = useState<'RESPONDER' | 'OBSERVER'>('RESPONDER');
  const joinId = useId();
  const stepId = useId();

  const failed = join.error ?? leave.error ?? changeRole.error;
  const busy = join.isPending || leave.isPending || changeRole.isPending;
  const switchTo = (role: 'RESPONDER' | 'OBSERVER') => changeRole.mutate({ userId, role });

  return (
    <div className="flex flex-wrap items-center gap-3" aria-label="Your role">
      {myRole === null && (
        <>
          <Label htmlFor={joinId}>Join as</Label>
          <Select
            id={joinId}
            className="w-40"
            value={joinRole}
            onChange={(e) => setJoinRole(e.target.value as 'RESPONDER' | 'OBSERVER')}
          >
            <option value="RESPONDER">Responder</option>
            <option value="OBSERVER">Observer</option>
          </Select>
          <Button type="button" disabled={busy} onClick={() => join.mutate(joinRole)}>
            Join
          </Button>
        </>
      )}

      {myRole === 'RESPONDER' && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => switchTo('OBSERVER')}>
          Switch to Observer
        </Button>
      )}
      {myRole === 'OBSERVER' && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => switchTo('RESPONDER')}>
          Switch to Responder
        </Button>
      )}
      {myRole === 'COMMS_LEAD' && (
        <>
          <Label htmlFor={stepId}>Step down to</Label>
          <Select
            id={stepId}
            className="w-40"
            value={stepDownRole}
            onChange={(e) => setStepDownRole(e.target.value as 'RESPONDER' | 'OBSERVER')}
          >
            <option value="RESPONDER">Responder</option>
            <option value="OBSERVER">Observer</option>
          </Select>
          <Button type="button" variant="outline" disabled={busy} onClick={() => switchTo(stepDownRole)}>
            Step down
          </Button>
        </>
      )}

      {myRole !== null && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy || myRole === 'COMMANDER'}
            aria-describedby={myRole === 'COMMANDER' ? `${joinId}-hint` : undefined}
            onClick={() => leave.mutate()}
          >
            Leave
          </Button>
          {myRole === 'COMMANDER' && (
            <span id={`${joinId}-hint`} className="text-sm text-muted-foreground">
              Hand off command first
            </span>
          )}
        </>
      )}

      {failed && (
        <p role="alert" className="w-full text-sm text-destructive">
          {peopleErrorMessage(failed)}
        </p>
      )}
    </div>
  );
}
