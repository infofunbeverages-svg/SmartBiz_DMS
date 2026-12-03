import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface Props { onCapture: (file: File | null) => void }

/** Live front-camera selfie (no gallery upload, so the photo is always taken on the spot). */
const SelfieCapture: React.FC<Props> = ({ onCapture }) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setReady(false); };

  const start = async () => {
    setErr(null); setPhoto(null); onCapture(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is not supported on this browser');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setReady(true);
    } catch (e: any) {
      setErr(e?.name === 'NotAllowedError' ? t('Camera permission denied. Allow camera access for this site and try again.') : (e?.message || 'Could not open the camera'));
    }
  };

  // Camera starts ONLY when the user presses the button; just make sure it is released on unmount.
  useEffect(() => stop, []);

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    c.toBlob(b => {
      if (!b) return;
      const file = new File([b], `selfie-${Date.now()}.jpg`, { type: 'image/jpeg' });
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
          <video ref={videoRef} playsInline muted className="w-full max-w-xs mx-auto rounded-2xl bg-black aspect-[3/4] object-cover [transform:scaleX(-1)]" />
          {ready
            ? <button type="button" onClick={snap} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {t('Take selfie')}</button>
            : <button type="button" onClick={start} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {t('Open camera')}</button>}
        </div>
      )}
    </div>
  );
};

export default SelfieCapture;
