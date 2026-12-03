import { STATUS_LABELS, type IncidentStatus } from '@im/shared';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STYLES: Record<IncidentStatus, string> = {
  INVESTIGATING: 'border-transparent bg-red-100 text-red-900',
  IDENTIFIED: 'border-transparent bg-orange-100 text-orange-900',
  MONITORING: 'border-transparent bg-blue-100 text-blue-900',
  RESOLVED: 'border-transparent bg-green-100 text-green-900',
  CLOSED: 'border-transparent bg-slate-200 text-slate-800',
};

/** Status as text plus colour (spec section 9). */
export function StatusBadge({ status, className }: { status: IncidentStatus; className?: string }) {
  return <Badge className={cn(STYLES[status], className)}>{STATUS_LABELS[status]}</Badge>;
}
