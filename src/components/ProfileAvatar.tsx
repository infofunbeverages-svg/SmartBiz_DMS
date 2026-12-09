import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../lib/auth';

/** Signed URL of the signed-in user's profile photo ('' when none). Refreshes after the profile page saves. */
export const useMyPhoto = () => {
  const { user } = useAuthStore();
  const [url, setUrl] = useState('');
  const load = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.from('profiles').select('photo_path').eq('id', user.id).maybeSingle();
    const p = !error ? (data as any)?.photo_path : null;
    if (!p) { setUrl(''); return; }
    const { data: s } = await supabase.storage.from('profile-photos').createSignedUrl(p, 3600);
    setUrl(s?.signedUrl || '');
  }, [user?.id]);
  useEffect(() => {
    load();
    window.addEventListener('sb-profile-updated', load);
    return () => window.removeEventListener('sb-profile-updated', load);
  }, [load]);
  return url;
};

/** Round header avatar that opens "My profile". */
const ProfileAvatar: React.FC = () => {
  const url = useMyPhoto();
  return (
    <Link to="/profile" aria-label="My profile" className="h-9 w-9 rounded-full bg-gray-200 flex items-center justify-center text-gray-700 overflow-hidden shrink-0">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <User size={18} />}
    </Link>
  );
};

export default ProfileAvatar;
