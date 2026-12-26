# Deploy checklist

## 1. Secure the accounts (first)
- Keep "Allow new users to sign up" OFF until the SQL below, including v40, has run.
- SQL Editor: run any of these not yet run, in order: schema files up to v30, then v31, v32, v33, v34, v35, v36, v37, v38, v39, v40.
- Check the viewer accounts listed by v38 and deactivate unknown or shared ones.

- Then turn "Allow new users to sign up" ON, keep "Confirm email" ON, and add your live portal.html address under Authentication > URL Configuration.
- Set up custom SMTP: the built-in Supabase email sender has a very low sending limit.
- To approve someone: sign in as Super Admin > Users & Permissions > Approve, and link their member record.

## 2. Edge Functions (Supabase CLI, from the project folder)
    supabase login
    supabase link --project-ref zwpabjotbviwwmayoofu
    mkdir -p supabase/functions/admin-create-user supabase/functions/duty-notify
    cp supabase/admin-create-user.edge.ts supabase/functions/admin-create-user/index.ts
    cp supabase/duty-notify.edge.ts supabase/functions/duty-notify/index.ts
    supabase functions deploy admin-create-user
    supabase functions deploy duty-notify --no-verify-jwt

## 3. Telegram reminders
1. In Telegram, message @BotFather, send /newbot, and copy the token and username.
2. Make a long random secret (letters, numbers, _ or - only), then:

       supabase secrets set TELEGRAM_BOT_TOKEN=your-token CRON_SECRET=your-secret

3. Put the username (no @) in `telegramBot` in `supabase-config.js`.
4. SQL Editor (replace YOUR_SECRET here only; never save it in the project):

       create extension if not exists pg_cron;
       create extension if not exists pg_net;
       select cron.schedule('duty-notify','0 * * * *', $$
         select net.http_post(
           url := 'https://zwpabjotbviwwmayoofu.supabase.co/functions/v1/duty-notify',
           headers := jsonb_build_object('x-cron-secret','YOUR_SECRET'))
       $$);

5. After the next full hour, open the bot, press Start and share your phone number.
   It must match exactly one person in People.

## 4. Publish
    git rebase --quit
    git add -A
    git commit -m "Security fix, fonts, logo, app files"
    git push

## 5. Test
- Sign in with one account of each role and check each sees only what it should.
- Install the app on a phone.
- Add events, sermons, leaders, service times and giving accounts in the portal.
