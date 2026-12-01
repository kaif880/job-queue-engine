import { JobStatus } from '@/lib/api';

const STYLES: Record<JobStatus, string> = {
  QUEUED: 'bg-slate-100 text-slate-700',
  ACTIVE: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-green-100 text-green-700',
  FAILED: 'bg-red-100 text-red-700',
};

export default function StatusBadge({ status }: { status: JobStatus }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLES[status]}`}>{status}</span>;
}
