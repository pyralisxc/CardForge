"use client";

import { useRef, useState } from 'react';
import type React from 'react';
import { Send } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { readMutationResponse } from '@/infrastructure/http/clientResponses';

const emptyForm = {
  name: '',
  email: '',
  subject: '',
  message: '',
  companyWebsite: '',
};

export function ContactRequestForm({
  kind = 'support',
  defaultEmail = '',
  defaultName = '',
  defaultSubject = '',
}: {
  kind?: 'support' | 'contributor' | 'business';
  defaultEmail?: string | null;
  defaultName?: string | null;
  defaultSubject?: string;
}) {
  const [form, setForm] = useState({
    ...emptyForm,
    name: defaultName ?? '',
    email: defaultEmail ?? '',
    subject: defaultSubject,
  });
  const [status, setStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  // One deliberate submission keeps one identity across retries, so a retry
  // after a lost response cannot create a second request or email.
  const submissionId = useRef<string | null>(null);
  const editForm = (patch: Partial<typeof form>) => {
    submissionId.current = null;
    setForm((current) => ({ ...current, ...patch }));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus('submitting');
    setMessage(null);
    submissionId.current ??= crypto.randomUUID();

    try {
      const response = await fetch('/api/contact/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          ...form,
          submissionId: submissionId.current,
          pageUrl: window.location.href,
        }),
      });
      const { receipt, error } = await readMutationResponse(response, 'Unable to send the request.');
      if (receipt?.outcome === 'uncertain') {
        setStatus('error');
        setMessage('CardForge could not confirm your request was received. Press Send again: it will not create a duplicate.');
        return;
      }
      if (error) throw error;

      submissionId.current = null;
      setStatus('sent');
      setMessage(receipt?.warnings.some((warning) => warning.startsWith('notification_'))
        ? 'Request received. CardForge will follow up through the email you provided.'
        : 'Request sent. CardForge will follow up through the email you provided.');
      setForm({ ...emptyForm, name: defaultName ?? '', email: defaultEmail ?? '', subject: defaultSubject });
    } catch (error) {
      setStatus('error');
      setMessage(error instanceof Error ? error.message : 'Unable to send the request. Check your connection and try again.');
    }
  };

  const inputClassName = 'border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-[var(--cf-accent-text)] outline-none focus:border-[var(--cf-accent)]';

  return (
    <form onSubmit={submit} className="mt-8 border border-[var(--cf-border-strong)] bg-[var(--cf-surface)] p-5 md:p-6">
      <label className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
        Company website
        <input
          tabIndex={-1}
          autoComplete="off"
          value={form.companyWebsite}
          onChange={(event) => editForm({ companyWebsite: event.target.value })}
        />
      </label>
      <div className="flex items-center gap-3 text-[var(--cf-accent-strong)]">
        <Send className="h-5 w-5" />
        <h2 className="font-serif text-2xl text-[var(--cf-text-strong)]">
          {kind === 'contributor' ? 'Request contributor access' : kind === 'business' ? 'Discuss a business solution' : 'Send a support request'}
        </h2>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <label className="grid gap-2 text-sm text-[var(--cf-text-muted)]">
          Name
          <input
            required
            className={inputClassName}
            value={form.name}
            onChange={(event) => editForm({ name: event.target.value })}
          />
        </label>
        <label className="grid gap-2 text-sm text-[var(--cf-text-muted)]">
          Email
          <input
            required
            type="email"
            className={inputClassName}
            value={form.email}
            onChange={(event) => editForm({ email: event.target.value })}
          />
        </label>
      </div>
      <label className="mt-3 grid gap-2 text-sm text-[var(--cf-text-muted)]">
        Subject
        <input
          required
          className={inputClassName}
          value={form.subject}
          onChange={(event) => editForm({ subject: event.target.value })}
        />
      </label>
      <label className="mt-3 grid gap-2 text-sm text-[var(--cf-text-muted)]">
        Message
        <textarea
          required
          rows={6}
          className={`resize-y ${inputClassName}`}
          value={form.message}
          onChange={(event) => editForm({ message: event.target.value })}
        />
      </label>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button type="submit" disabled={status === 'submitting'} className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:brightness-110">
          <Send className="mr-2 h-4 w-4" />
          {status === 'submitting' ? 'Sending...' : kind === 'business' ? 'Send business inquiry' : 'Send request'}
        </Button>
        {message ? (
          <p className={`text-sm ${status === 'error' ? 'text-[var(--cf-warning)]' : 'text-[var(--cf-success)]'}`}>
            {message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
