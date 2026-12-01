'use client';

import { FormEvent, useRef, useState } from 'react';
import { api } from '@/lib/api';

export default function UploadForm({ onUploaded }: { onUploaded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // One key per selected file: a double click or a network retry reuses it, so the API creates only one job.
  const idempotencyKey = useRef<string>(crypto.randomUUID());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.uploadCsv(file, idempotencyKey.current);
      setMessage({ ok: true, text: `Accepted. Job ${res.jobId.slice(0, 8)} is ${res.status.toLowerCase()}.` });
      setFile(null);
      if (inputRef.current) inputRef.current.value = '';
      idempotencyKey.current = crypto.randomUUID();
      onUploaded();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 shadow">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          idempotencyKey.current = crypto.randomUUID();
        }}
        className="text-sm file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-slate-700 hover:file:bg-slate-200"
      />
      <button
        type="submit"
        disabled={!file || busy}
        className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {busy ? 'Uploading…' : 'Upload CSV'}
      </button>
      {message && <span className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</span>}
    </form>
  );
}
