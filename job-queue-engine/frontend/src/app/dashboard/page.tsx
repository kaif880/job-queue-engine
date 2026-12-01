'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import DlqTable from '@/components/DlqTable';
import JobsTable from '@/components/JobsTable';
import UploadForm from '@/components/UploadForm';
import { useJobs } from '@/hooks/useJobs';
import { session } from '@/lib/session';

function DashboardContent({ email, onLogout }: { email: string; onLogout: () => void }) {
  const { jobs, dlq, connected, error, refresh, retry } = useJobs();
  const [tab, setTab] = useState<'jobs' | 'dlq'>('jobs');

  const tabClass = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-medium ${active ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 shadow hover:bg-slate-100'}`;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">CSV Processing Dashboard</h1>
          <p className="flex items-center gap-2 text-sm text-slate-500">
            {email}
            <span className={`inline-block h-2 w-2 rounded-full ${connected ? 'bg-green-500' : 'bg-slate-300'}`} />
            {connected ? 'live' : 'reconnecting…'}
          </p>
        </div>
        <button onClick={onLogout} className="text-sm text-slate-600 hover:underline">Sign out</button>
      </header>

      <UploadForm onUploaded={refresh} />
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button className={tabClass(tab === 'jobs')} onClick={() => setTab('jobs')}>Jobs ({jobs.length})</button>
        <button className={tabClass(tab === 'dlq')} onClick={() => setTab('dlq')}>Dead Letter Queue ({dlq.length})</button>
      </div>

      {tab === 'jobs' ? <JobsTable jobs={jobs} /> : <DlqTable jobs={dlq} onRetry={retry} />}
    </main>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!session.getToken()) router.replace('/login');
    else setEmail(session.getEmail() ?? 'you');
  }, [router]);

  if (!email) return null;
  return (
    <DashboardContent
      email={email}
      onLogout={() => {
        session.clear();
        router.replace('/login');
      }}
    />
  );
}
