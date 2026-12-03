import { SEVERITY_META, type Severity } from '@im/shared';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STYLES: Record<Severity, string> = {
  SEV1: 'border-transparent bg-red-600 text-white',
  SEV2: 'border-transparent bg-orange-500 text-white',
  SEV3: 'border-transparent bg-yellow-400 text-yellow-950',
  SEV4: 'border-transparent bg-slate-200 text-slate-900',
};

/** Severity as text plus colour, so it is readable without colour (spec section 9). The hover text is the meaning. */
export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  return (
    <Badge className={cn(STYLES[severity], className)} title={SEVERITY_META[severity].meaning}>
      {severity}
    </Badge>
  );
}
