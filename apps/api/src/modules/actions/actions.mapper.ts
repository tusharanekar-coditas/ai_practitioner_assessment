import type { ActionItemView } from '@im/shared';
import { formatIncidentNumber, fromDbDate } from '@im/shared';
import type { ActionViewRow } from './actions.repository';

/** Row, refs and the viewer's permissions to the public `ActionItemView` (spec section 4.4). */
export function toActionItemView(
  row: ActionViewRow,
  permissions: ActionItemView['permissions'],
): ActionItemView {
  return {
    id: row.id,
    postmortemId: row.postmortemId,
    type: row.type,
    title: row.title,
    description: row.description,
    status: row.status,
    dueDate: row.dueDate ? fromDbDate(row.dueDate) : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    owner: { id: row.owner.id, name: row.owner.name, isActive: row.owner.isActive },
    createdBy: { id: row.createdBy.id, name: row.createdBy.name },
    incident: {
      id: row.incident.id,
      number: formatIncidentNumber(row.incident.seq),
      title: row.incident.title,
      status: row.incident.status,
    },
    permissions,
  };
}
