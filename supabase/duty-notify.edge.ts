import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('no', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const api = `https://api.telegram.org/bot${Deno.env.get('TELEGRAM_BOT_TOKEN')}`;
  const send = async (chat_id: number, text: string) =>
    (await fetch(`${api}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id, text }) })).ok;
  // link people who pressed Start
  const up = await (await fetch(`${api}/getUpdates`)).json();
  let last = 0;
  for (const u of up.result ?? []) {
    last = u.update_id;
    const code = u.message?.text?.match(/^\/start (\w+)$/)?.[1];
    if (!code) continue;
    const { data } = await db.from('telegram_links').update({ chat_id: u.message.chat.id }).eq('code', code).select();
    if (data?.length) await send(u.message.chat.id, 'You will now receive serving reminders. የአገልግሎት ማስታወሻ ይደርስዎታል።');
  }
  if (last) await fetch(`${api}/getUpdates?offset=${last + 1}`);
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const { data: duties, error } = await db.from('duties').select('*').gte('duty_date', today).in('status', ['assigned', 'confirmed']).order('duty_date').limit(500);
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0;
  for (const d of duties) {
    if (!d.person_id) continue;
    const { data: l } = await db.from('telegram_links').select('chat_id').eq('person_id', d.person_id).maybeSingle();
    if (!l?.chat_id) continue;
    const sig = [d.duty_date, d.service_name, d.role_name, d.person_id].join('|');
    const { data: old } = await db.from('duty_notices').select('kind,signature').eq('duty_id', d.id);
    const has = (k: string) => old?.some((n) => n.kind === k && n.signature === sig);
    const days = Math.round((Date.parse(d.duty_date) - Date.parse(today)) / 864e5);
    const due = days <= 3 ? '3d' : days <= 7 ? '7d' : null;
    let head = '', kinds: string[] = [];
    if (!has('new')) { head = old?.length ? 'Schedule changed / ለውጥ ተደርጓል' : 'New service assignment / አዲስ አገልግሎት'; kinds = due ? ['new', due] : ['new']; }
    else if (due && !has(due)) { head = `Reminder / ማስታወሻ: ${days} day(s)`; kinds = [due]; }
    else continue;
    if (await send(l.chat_id, `${head}\n${d.duty_date} — ${d.service_name}\n${d.role_name}: ${d.person_name}`)) {
      sent++;
      await db.from('duty_notices').upsert(kinds.map((kind) => ({ duty_id: d.id, kind, signature: sig })));
    }
  }
  return new Response(JSON.stringify({ sent }));
});
