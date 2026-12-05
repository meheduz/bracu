'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

/** Reads Bengali text with the device's own voice. Hidden when the device has no Bengali voice. */
export function SpeakButton({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n();
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const find = () => setVoice(speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('bn')) ?? null);
    find();
    speechSynthesis.addEventListener('voiceschanged', find);
    return () => { speechSynthesis.removeEventListener('voiceschanged', find); speechSynthesis.cancel(); };
  }, []);
  if (!voice) return null;
  const toggle = () => {
    speechSynthesis.cancel();
    if (speaking) { setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.onend = u.onerror = () => setSpeaking(false);
    speechSynthesis.speak(u);
    setSpeaking(true);
  };
  return <Button type="button" variant="secondary" className={className} onClick={toggle}>{speaking ? t('rx.stopReading') : t('rx.readAloud')}</Button>;
}
