import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface Props { onCapture: (file: File | null) => void; facing?: 'user' | 'environment' }

/** Live front-camera selfie (no gallery upload, so the photo is always taken on the spot). */
const SelfieCapture: React.FC<Props> = ({ onCapture, facing = 'user' }) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setReady(false); };

  const start = async () => {
    setErr(null); setPhoto(null); onCapture(null); setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is not supported on this browser');
      stop();
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
      setReady(true);
    } catch (e: any) {
      setErr(e?.name === 'NotAllowedError' ? t('Camera permission denied. Allow camera access for this site and try again.') : (e?.message || 'Could not open the camera'));
    } finally {
      setStarting(false);
    }
  };

  // Attach the live stream whenever the <video> is on screen (it is re-created after Retake).
  useEffect(() => {
    const v = videoRef.current;
    if (ready && !photo && v && streamRef.current) { v.srcObject = streamRef.current; v.play().catch(() => {}); }
  }, [ready, photo]);

  // Mounted only after the user taps the Selfie button, so open the camera right away.
  useEffect(() => { start(); return stop; /* eslint-disable-next-line */ }, []);

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    c.toBlob(b => {
      if (!b) return;
      const file = new File([b], `${facing === 'user' ? 'selfie' : 'photo'}-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setPhoto(URL.createObjectURL(b)); onCapture(file); stop();
    }, 'image/jpeg', 0.85);
  };

  return (
    <div className="space-y-3">
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">{err}</div>}
      {photo ? (
        <div className="space-y-2">
          <img src={photo} alt="selfie" className="w-full max-w-xs rounded-2xl border mx-auto" />
          <button type="button" onClick={start} className="w-full h-11 rounded-xl border border-slate-300 font-semibold flex items-center justify-center gap-2"><RefreshCw size={16} /> {t('Retake')}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <video ref={videoRef} playsInline muted className={`w-full max-w-xs mx-auto rounded-2xl bg-black aspect-[3/4] object-cover ${facing === 'user' ? '[transform:scaleX(-1)]' : ''} ${ready ? '' : 'hidden'}`} />
          {ready
            ? <button type="button" onClick={snap} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {t('Capture')}</button>
            : <button type="button" onClick={start} disabled={starting} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60"><Camera size={18} /> {starting ? t('Opening camera…') : t('Open camera')}</button>}
        </div>
      )}
    </div>
  );
};

export default SelfieCapture;
