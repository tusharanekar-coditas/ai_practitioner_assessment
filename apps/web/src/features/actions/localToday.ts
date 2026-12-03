/** The viewer's local calendar date as `YYYY-MM-DD` (NFR-6, spec OQ-4): overdue is judged against it, never against UTC. */
export function localToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** A `YYYY-MM-DD` due date as text for the viewer, without any timezone shift (3 Dec 2026). */
export function formatDueDate(dueDate: string): string {
  const [year, month, day] = dueDate.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
