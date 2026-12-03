import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeIncidentDetail } from '@/test/incident-fixtures';
import { Duration } from '../components/Duration';
import { ServicePicker } from '../components/ServicePicker';
import { SeverityBadge } from '../components/SeverityBadge';
import { StatusBadge } from '../components/StatusBadge';
import { IncidentSlot, registerIncidentSlot, resetIncidentSlots } from '../slots';

afterEach(() => {
  vi.useRealTimers();
  resetIncidentSlots();
});

describe('slots', () => {
  it('TC-4.1-04 an empty slot renders nothing; a registered one gets the incident', () => {
    const incident = makeIncidentDetail();
    const { container, rerender } = render(<IncidentSlot name="actions" incident={incident} />);
    expect(container).toBeEmptyDOMElement();
    registerIncidentSlot('actions', ({ incident: i }) => <p>Actions for {i.number}</p>);
    rerender(<IncidentSlot name="actions" incident={incident} />);
    expect(screen.getByText('Actions for INC-0001')).toBeInTheDocument();
  });

  it('renders the fallback when nothing is registered', () => {
    render(<IncidentSlot name="timeline" incident={makeIncidentDetail()} fallback={<p>default</p>} />);
    expect(screen.getByText('default')).toBeInTheDocument();
  });
});

describe('Duration', () => {
  it('TC-4.1-06 ticks while unresolved', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T10:10:00.000Z'));
    render(<Duration createdAt="2026-12-03T10:00:00.000Z" resolvedAt={null} />);
    expect(screen.getByText('10m')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('11m')).toBeInTheDocument();
  });

  it('is fixed once resolved', () => {
    render(<Duration createdAt="2026-12-03T10:00:00.000Z" resolvedAt="2026-12-03T12:05:00.000Z" />);
    expect(screen.getByText('2h 5m')).toBeInTheDocument();
  });
});

describe('badges', () => {
  it('TC-4.1-07 each severity and status has its own text label', () => {
    const sev = (['SEV1', 'SEV2', 'SEV3', 'SEV4'] as const).map((s) => {
      const { container, unmount } = render(<SeverityBadge severity={s} />);
      const text = container.textContent;
      unmount();
      return text;
    });
    expect(new Set(sev).size).toBe(4);
    const st = (['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED'] as const).map((s) => {
      const { container, unmount } = render(<StatusBadge status={s} />);
      const text = container.textContent;
      unmount();
      return text;
    });
    expect(new Set(st).size).toBe(5);
    expect(st).toContain('Investigating');
  });
});

const OPTIONS = [
  { id: 'a', name: 'Payments Gateway', isActive: true },
  { id: 'b', name: 'Checkout API', isActive: true },
  { id: 'c', name: 'Search', isActive: true },
];

function Harness({ options = OPTIONS, max }: { options?: typeof OPTIONS; max?: number }) {
  const [value, setValue] = useState<string[]>([]);
  return <ServicePicker options={options} value={value} onChange={setValue} max={max} />;
}

describe('ServicePicker', () => {
  it('TC-4.1-08 typing narrows the list to matching services', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole('searchbox', { name: 'Search services' }), 'pay');
    expect(screen.getByRole('checkbox', { name: 'Payments Gateway' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Search' })).not.toBeInTheDocument();
  });

  it('allows at most max selections', async () => {
    const user = userEvent.setup();
    render(<Harness max={2} />);
    await user.click(screen.getByRole('checkbox', { name: 'Payments Gateway' }));
    await user.click(screen.getByRole('checkbox', { name: 'Checkout API' }));
    expect(screen.getByRole('checkbox', { name: 'Search' })).toBeDisabled();
    expect(screen.getByText('2 of 2 selected')).toBeInTheDocument();
  });

  it('shows archived extras as selected with a tag and lets them be removed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <ServicePicker
        options={OPTIONS}
        value={['old']}
        onChange={onChange}
        extra={[{ id: 'old', name: 'Legacy Reports', isActive: false }]}
      />,
    );
    expect(screen.getByText('(archived)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Legacy Reports' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
