'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { upload } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

const MAX_SECONDS = 180;

/** Record a spoken description of the problem, for people who would rather talk than type. */
export function VoiceRecorder({ value, onChange }: { value: Blob | null; onChange: (b: Blob | null) => void }) {
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState(false);
  const [url, setUrl] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    if (!value) { setUrl(''); return; }
    const u = URL.createObjectURL(value);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [value]);
  useEffect(() => () => { if (rec.current?.state === 'recording') rec.current.stop(); }, []);
  const start = async () => {
    setMicError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      const limit = setTimeout(() => { if (r.state === 'recording') r.stop(); }, MAX_SECONDS * 1000);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => { clearTimeout(limit); stream.getTracks().forEach((x) => x.stop()); setRecording(false); onChange(new Blob(chunks, { type: r.mimeType.split(';')[0] })); };
      r.start();
      rec.current = r;
      setRecording(true);
    } catch { setMicError(true); }
  };
  return (
    <div className="flex flex-col gap-2">
      {micError && <Alert>{t('voice.micError')}</Alert>}
      {recording
        ? <Button type="button" onClick={() => rec.current?.stop()} className="min-h-12 bg-red-600 hover:bg-red-700">{t('voice.stop')}</Button>
        : <Button type="button" variant="secondary" className="min-h-12" onClick={start}>{value ? t('case.recordAgain') : t('case.recordVoice')}</Button>}
      {url && !recording && (
        <div className="flex items-center gap-2">
          <audio controls src={url} className="min-w-0 flex-1" />
          <Button type="button" variant="ghost" onClick={() => onChange(null)}>{t('offline.discard')}</Button>
        </div>
      )}
    </div>
  );
}

export function uploadRecording(caseId: number, blob: Blob) {
  const fd = new FormData();
  fd.append('file', blob, `voice.${blob.type.split('/')[1] || 'webm'}`);
  return upload(`/cases/${caseId}/audio`, fd);
}
