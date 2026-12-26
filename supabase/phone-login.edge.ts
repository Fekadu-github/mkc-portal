// Edge Function "phone-login" (turn "Verify JWT" OFF). Signs in with phone number + password, no SMS.
import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers:{...cors,'Content-Type':'application/json'}});
const tries = new Map<string, number[]>(); // basic throttle: 5 attempts per number per 15 minutes
const last9 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-9);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors});
  const fail = () => reply({error: 'Phone number or password is incorrect.'}, 401);
  const input = await req.json().catch(() => null);
  const phone = last9(input?.phone), password = String(input?.password ?? '');
  if (phone.length !== 9 || !password) return fail();
  const recent = (tries.get(phone) ?? []).filter((t) => Date.now() - t < 900000);
  if (recent.length >= 5) return reply({error: 'Too many attempts. Wait 15 minutes.'}, 429);
  tries.set(phone, [...recent, Date.now()]);

  const url = Deno.env.get('SUPABASE_URL')!;
  const opts = {auth: {persistSession: false, autoRefreshToken: false}};
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, opts);
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, opts);
  const own = `251${phone}@phone.example.com`; // stand-in address for people with no email; no mail is sent

  if (input?.action === 'signup') {
    const name = String(input?.full_name ?? '').trim().slice(0, 80);
    if (!name || password.length < 8) return reply({error: 'Enter your full name and a password of at least 8 characters.'}, 400);
    const {count} = await admin.from('profiles').select('id', {count: 'exact', head: true}).eq('active', false);
    if ((count ?? 0) >= 50) return reply({error: 'Too many requests are waiting. Please contact the church office.'}, 429);
    // the number is added to the name so the approver can call and check it
    const {error} = await admin.auth.admin.createUser({email: own, password, email_confirm: true, user_metadata: {full_name: `${name} (0${phone})`}});
    if (error) { console.error(error.message); return reply({error: 'Could not create the account. Please contact the church office.'}, 400); }
    return reply({ok: true}, 201);
  }

  let {data, error: bad} = await client.auth.signInWithPassword({email: own, password});
  if (bad || !data.session) {
    const {data: rows, error} = await admin.from('profiles').select('id, people(phone)').eq('active', true).not('person_id', 'is', null);
    if (error) { console.error(error.message); return reply({error: 'Phone sign-in is not available right now.'}, 500); }
    const match = (rows ?? []).filter((r: any) => last9(r.people?.phone) === phone);
    if (match.length !== 1) return fail();
    const {data: u} = await admin.auth.admin.getUserById(match[0].id);
    if (!u?.user?.email) return fail();
    ({data, error: bad} = await client.auth.signInWithPassword({email: u.user.email, password}));
  }
  if (bad || !data.session) return fail();
  tries.delete(phone);
  return reply({access_token: data.session.access_token, refresh_token: data.session.refresh_token});
});
