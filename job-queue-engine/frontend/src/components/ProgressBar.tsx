import { JobStatus } from '@/lib/api';

export default function ProgressBar({ value, status }: { value: number; status: JobStatus }) {
  const color = status === 'FAILED' ? 'bg-red-500' : status === 'COMPLETED' ? 'bg-green-500' : 'bg-blue-500';
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-32 overflow-hidden rounded bg-slate-200">
        <div className={`h-full ${color} transition-all duration-300`} style={{ width: `${value}%` }} />
      </div>
      <span className="w-10 text-xs tabular-nums text-slate-600">{value}%</span>
    </div>
  );
}
