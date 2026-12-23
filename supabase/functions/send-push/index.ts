import { createClient } from 'npm:@supabase/supabase-js@2';
import { JWT } from 'npm:google-auth-library@9';

// Sends every unsent row of `notifications`. The request body is ignored.
Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const sa = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT')!);
  const { token } = await new JWT({ email: sa.client_email, key: sa.private_key, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] }).getAccessToken();
  const since = new Date(Date.now() - 86400000).toISOString();
  const { data: rows, error } = await db.from('notifications').update({ sent_at: new Date().toISOString() }).is('sent_at', null).gte('created_at', since).select();
  if (error) return new Response(error.message, { status: 500 });
  for (const n of rows ?? []) {
    const { data: tokens } = await db.from('push_tokens').select('token').eq('user_id', n.user_id);
    for (const t of tokens ?? []) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token: t.token, notification: { title: n.title, body: n.body }, android: { priority: 'high' } } }),
      });
      if (res.status === 404) await db.from('push_tokens').delete().eq('token', t.token);
      else if (!res.ok) console.error(await res.text());
    }
  }
  return new Response('ok');
});
