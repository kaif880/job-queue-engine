'use client';

import { useState } from 'react';
import { Job } from '@/lib/api';

export default function DlqTable({ jobs, onRetry }: { jobs: Job[]; onRetry: (id: string) => Promise<void> }) {
  const [retrying, setRetrying] = useState<string | null>(null);

  async function retry(id: string) {
    setRetrying(id);
    try {
      await onRetry(id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRetrying(null);
    }
  }

  if (jobs.length === 0) {
    return <p className="rounded-xl bg-white p-8 text-center text-slate-500 shadow">The dead letter queue is empty.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3">File</th>
            <th className="px-4 py-3">Attempts</th>
            <th className="px-4 py-3">Last error</th>
            <th className="px-4 py-3">Failed at</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {jobs.map((job) => (
            <tr key={job.id}>
              <td className="px-4 py-3 font-medium">{job.originalName}</td>
              <td className="px-4 py-3">{job.attempts}</td>
              <td className="max-w-md px-4 py-3 text-xs text-red-700">{job.error}</td>
              <td className="px-4 py-3 text-xs text-slate-500">{new Date(job.updatedAt).toLocaleString()}</td>
              <td className="px-4 py-3 text-right">
                <button
                  onClick={() => retry(job.id)}
                  disabled={retrying === job.id}
                  className="rounded bg-amber-500 px-3 py-1 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50"
                >
                  {retrying === job.id ? 'Retrying…' : 'Retry'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
