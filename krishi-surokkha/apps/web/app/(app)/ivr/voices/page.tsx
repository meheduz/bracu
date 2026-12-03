'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { api, ApiError, upload, type Voice } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

/** Officer-recorded Bengali messages: record in the browser or upload a file. */
export default function Voices() {
  const { t, locale } = useI18n();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['voices'], queryFn: () => api<Voice[]>('/ivr/voices') });
  const [title, setTitle] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const file = useRef<HTMLInputElement>(null);

  const start = async () => {
    setMicError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => { stream.getTracks().forEach((x) => x.stop()); setBlob(new Blob(chunks, { type: r.mimeType.split(';')[0] })); setSeconds(Math.round((Date.now() - started.current) / 1000)); };
      started.current = Date.now();
      r.start();
      rec.current = r;
      setRecording(true);
    } catch { setMicError(true); }
  };
  const stop = () => { rec.current?.stop(); setRecording(false); };
  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('file', blob!, `voice.${blob!.type.split('/')[1] ?? 'webm'}`);
      fd.append('title', title.trim());
      if (seconds) fd.append('duration_s', String(seconds));
      return upload<Voice>('/ivr/voices', fd);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['voices'] }); setBlob(null); setTitle(''); setSeconds(0); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const write = !!me && can(me, 'ivr:write');

  return (
    <>
      <PageHeader title={t('voice.title')} sub={t('voice.sub')} />
      {write && (
        <Card className="mb-4 flex flex-col gap-4">
          {err && <Alert>{err.field('file', locale) ?? err.message_for(locale)}</Alert>}
          {micError && <Alert>{t('voice.micError')}</Alert>}
          <Field label={t('voice.name')}><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2">
            {recording ? <Button onClick={stop} className="bg-red-600 hover:bg-red-700">{t('voice.stop')}</Button> : <Button variant="secondary" onClick={start}>{t('voice.record')}</Button>}
            <input ref={file} type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setBlob(f); setSeconds(0); } e.target.value = ''; }} />
            <Button variant="secondary" onClick={() => file.current?.click()} disabled={recording}>{t('voice.upload')}</Button>
          </div>
          {blob && <audio controls src={URL.createObjectURL(blob)} className="w-full" />}
          <Button disabled={!blob || title.trim().length < 2 || save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </Card>
      )}
      {list.data?.length === 0 && <p className="text-sm text-muted">{t('voice.none')}</p>}
      <div className="flex flex-col gap-3">
        {list.data?.map((v) => (
          <Card key={v.id} className="p-4">
            <p className="font-semibold">{v.title}</p>
            <p className="mb-2 text-xs text-muted">{v.uploaded_by} · {dateTime(v.created_at, locale)}{v.duration_s ? ` · ${digits(v.duration_s, locale)} ${t('voice.sec')}` : ''}</p>
            <audio controls preload="none" src={v.url} className="w-full" />
          </Card>
        ))}
      </div>
    </>
  );
}
