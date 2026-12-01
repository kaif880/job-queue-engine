import { session } from './session';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export type JobStatus = 'QUEUED' | 'ACTIVE' | 'COMPLETED' | 'FAILED';

export interface JobSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  columns: { name: string; nulls: number; numeric?: { count: number; min: number; max: number; mean: number } }[];
}

export interface Job {
  id: string;
  originalName: string;
  status: JobStatus;
  progress: number;
  attempts: number;
  error: string | null;
  summary: JobSummary | null;
  downloadable: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Shape pushed over SSE. */
export interface JobEvent {
  jobId: string;
  status: JobStatus;
  progress: number;
  attempts: number;
  error: string | null;
  summary?: JobSummary | null;
  downloadable?: boolean;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = session.getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 401 && token) {
    session.clear();
    window.location.href = '/login';
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

interface AuthResponse {
  token: string;
  user: { id: string; email: string };
}

export const api = {
  register: (email: string, password: string) => request<AuthResponse>('/api/auth/register', json({ email, password })),
  login: (email: string, password: string) => request<AuthResponse>('/api/auth/login', json({ email, password })),
  listJobs: (status?: JobStatus) => request<Job[]>(`/api/jobs${status ? `?status=${status}` : ''}`),
  retryJob: (id: string) => request<{ jobId: string }>(`/api/jobs/${id}/retry`, { method: 'POST' }),

  uploadCsv(file: File, idempotencyKey: string) {
    const form = new FormData();
    form.append('file', file);
    return request<{ jobId: string; status: JobStatus }>('/api/jobs/upload', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: form,
    });
  },

  async download(job: Job) {
    const res = await fetch(`${API_URL}/api/jobs/${job.id}/download`, {
      headers: { Authorization: `Bearer ${session.getToken()}` },
    });
    if (!res.ok) throw new Error('Download failed');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `cleaned-${job.originalName}`;
    a.click();
    URL.revokeObjectURL(url);
  },
};
