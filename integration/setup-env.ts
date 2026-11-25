// Runs in each integration test worker before its test file (see vitest.config.mts). Copies the
// integration connection details into the runtime variable names the default admin client
// (utils/supabase/admin.ts) reads, so code can send Notifications without being handed a client.
// VAPID stays unset: no real Web Push is attempted unless a test binds a sender with a stub
// transport.
import { inject } from "vitest";

const { url, secretKey } = inject("supabase");
process.env.NEXT_PUBLIC_SUPABASE_URL = url;
process.env.SUPABASE_URL = url;
process.env.SUPABASE_SECRET_KEY = secretKey;
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;
delete process.env.VAPID_SUBJECT;
