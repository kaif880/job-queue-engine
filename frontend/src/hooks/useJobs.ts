'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, api, Job, JobEvent } from '@/lib/api';
import { session } from '@/lib/session';

export function useJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [dlq, setDlq] = useState<Job[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const jobsRef = useRef<Job[]>([]);
  jobsRef.current = jobs;

  const refreshDlq = useCallback(async () => setDlq(await api.listJobs('FAILED')), []);

  const refresh = useCallback(async () => {
    try {
      const [all, failed] = await Promise.all([api.listJobs(), api.listJobs('FAILED')]);
      setJobs(all);
      setDlq(failed);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load jobs');
    }
  }, []);

  useEffect(() => {
    refresh();

    // Live updates. EventSource auto-reconnects; on every (re)connect we re-sync from the API
    // so nothing missed while disconnected is lost.
    const es = new EventSource(`${API_URL}/api/events?token=${encodeURIComponent(session.getToken() ?? '')}`);
    es.onopen = () => {
      setConnected(true);
      refresh();
    };
    es.onerror = () => setConnected(false);
    es.addEventListener('job', (e) => {
      const evt = JSON.parse((e as MessageEvent).data) as JobEvent;
      if (!jobsRef.current.some((j) => j.id === evt.jobId)) {
        refresh(); // job from another tab/device we haven't seen yet
        return;
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.id === evt.jobId
            ? {
                ...j,
                status: evt.status,
                progress: evt.progress,
                attempts: evt.attempts,
                error: evt.error,
                summary: evt.summary ?? j.summary,
                downloadable: evt.downloadable ?? j.downloadable,
              }
            : j,
        ),
      );
      if (evt.status === 'FAILED' || evt.status === 'QUEUED') refreshDlq().catch(() => undefined);
    });

    return () => es.close();
  }, [refresh, refreshDlq]);

  const retry = useCallback(
    async (id: string) => {
      await api.retryJob(id);
      await refresh();
    },
    [refresh],
  );

  return { jobs, dlq, connected, error, refresh, retry };
}
