import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  const hook = req.headers.get('x-telegram-bot-api-secret-token');
  if (!secret || (hook !== secret && req.headers.get('x-cron-secret') !== secret)) return new Response('no', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const api = `https://api.telegram.org/bot${Deno.env.get('TELEGRAM_BOT_TOKEN')}`;
  const send = async (chat_id: number, text: string, reply_markup?: unknown) =>
    (await fetch(`${api}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id, text, reply_markup }) })).ok;
  if (hook) { // a message to the bot
    const m = (await req.json()).message;
    if (!m || m.chat.type !== 'private') return new Response('ok');
    if (m.contact) {
      // only the sender's own number is accepted
      const tail = m.contact.user_id === m.from.id ? String(m.contact.phone_number).replace(/\D/g, '').slice(-9) : '';
      const found: string[] = [];
      for (let i = 0; tail.length === 9; i += 1000) {
        const { data } = await db.from('people').select('id,phone').not('phone', 'is', null).order('id').range(i, i + 999);
        for (const p of data ?? []) if (String(p.phone).replace(/\D/g, '').slice(-9) === tail) found.push(p.id);
        if ((data?.length ?? 0) < 1000) break;
      }
      let ok = false;
      if (found.length === 1) {
        const { error } = await db.from('telegram_links').upsert({ person_id: found[0], chat_id: m.chat.id }, { onConflict: 'person_id' });
        ok = !error;
      }
      await send(m.chat.id, ok ? 'Connected. You will receive serving reminders. ተገናኝተዋል።' : 'We could not connect this number. Please contact the church office. እባክዎ የቤተ ክርስቲያን ቢሮን ያነጋግሩ።', { remove_keyboard: true });
    } else if (m.text?.startsWith('/start')) {
      await send(m.chat.id, 'Tap the button to share your phone number. ስልክ ቁጥርዎን ለማጋራት ይጫኑ።',
        { keyboard: [[{ text: '📱 Share my phone number', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true });
    }
    return new Response('ok');
  }
  // hourly run: make sure Telegram knows where to send messages
  const name = new URL(req.url).pathname.split('/').filter(Boolean).pop();
  const set = await fetch(`${api}/setWebhook`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/${name}`, secret_token: secret, allowed_updates: ['message'] }) });
  if (!set.ok) return new Response(await set.text(), { status: 500 });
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
