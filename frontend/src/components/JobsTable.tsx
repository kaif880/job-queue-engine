'use client';

import { api, Job } from '@/lib/api';
import ProgressBar from './ProgressBar';
import StatusBadge from './StatusBadge';

export default function JobsTable({ jobs }: { jobs: Job[] }) {
  if (jobs.length === 0) {
    return <p className="rounded-xl bg-white p-8 text-center text-slate-500 shadow">No jobs yet. Upload a CSV to get started.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3">File</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Progress</th>
            <th className="px-4 py-3">Result</th>
            <th className="px-4 py-3">Created</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {jobs.map((job) => (
            <tr key={job.id}>
              <td className="px-4 py-3 font-medium">{job.originalName}</td>
              <td className="px-4 py-3"><StatusBadge status={job.status} /></td>
              <td className="px-4 py-3"><ProgressBar value={job.progress} status={job.status} /></td>
              <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                {job.summary ? (
                  <>
                    {job.summary.validRows}/{job.summary.totalRows} rows kept · {job.summary.invalidRows} invalid ·{' '}
                    {job.summary.duplicateRows} duplicates
                  </>
                ) : job.error ? (
                  <span className="text-amber-700">{job.error}</span>
                ) : (
                  '—'
                )}
              </td>
              <td className="px-4 py-3 text-xs text-slate-500">{new Date(job.createdAt).toLocaleString()}</td>
              <td className="px-4 py-3 text-right">
                {job.downloadable && (
                  <button
                    onClick={() => api.download(job).catch((e) => alert(e.message))}
                    className="rounded border border-indigo-200 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                  >
                    Download
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
