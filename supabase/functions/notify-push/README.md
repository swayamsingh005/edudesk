# notify-push

Sends push notifications to parents (and in future, teachers) when
something relevant happens — attendance is marked, exam results are
published, or a notice is published. Reused by three different
Database Webhooks (see below), not called directly by the app.

## 1. Deploy the function

```bash
supabase functions deploy notify-push
```

No extra secrets to set — `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
are provided automatically to every Edge Function.

## 2. Create three Database Webhooks

In the Supabase dashboard: **Database → Webhooks → Create a new hook**.
Create one for each row below, all pointing at this same function.

| Name | Table | Events | Type |
|---|---|---|---|
| notify-attendance | `attendance_records` | Insert | Edge Function → `notify-push` |
| notify-results | `examinations` | Update | Edge Function → `notify-push` |
| notify-announcements | `announcements` | Insert, Update | Edge Function → `notify-push` |

Each one is a few clicks: pick the table, tick the event(s), choose
"Supabase Edge Function" as the target, and select `notify-push`. No
SQL to write — the dashboard generates the trigger for you.

## 3. (Optional) Enhanced push security

If you later turn on "Additional push security" in the Expo dashboard
(expo.dev → your account → Access Tokens), generate a token there and
add it as a secret:

```bash
supabase secrets set EXPO_ACCESS_TOKEN=your-expo-access-token
```

Without it, pushes still send normally — this is an optional extra
layer, not required to get notifications working.

## What each webhook triggers

- **attendance_records insert** — the one parent whose child was just
  marked gets a push ("Your child was marked present today.").
- **examinations update** — only fires the first time `published_at`
  goes from empty to set (not on every edit); notifies every parent
  with a child in that batch.
- **announcements insert/update** — only fires the first time
  `published_at` goes from empty to set, and only when `parent` is in
  the announcement's audience; notifies every parent in the institute
  (or just the one batch, if the announcement is batch-scoped).
