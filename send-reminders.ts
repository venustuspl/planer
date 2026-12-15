// Supabase Edge Function: send-reminders
// Wysyła SMS-y z przypomnieniem o wizycie przez SerwerSMS (API v2, token Bearer).
//
// Sekrety (Supabase → Edge Functions → Secrets), NIGDY w index.html ani na GitHubie:
//   SERWERSMS_TOKEN  – token API z panelu SerwerSMS
//   CRON_SECRET      – długi losowy ciąg; harmonogram wysyła go w nagłówku x-cron-secret
//   SMS_MODE         – "off" | "test" | "live"   (domyślnie "test")
//                      test = zapytanie do API z test:true (nic nie wysyła, baza bez zmian)
//                      live = prawdziwa wysyłka i zapis reminder_sent_at
//
// UWAGA: adres SEND_PATH i nazwy pól sprawdź w konsoli API SerwerSMS (apiconsole.serwersms.pl)
// przed pierwszym uruchomieniem. Nie potwierdziłem ich w aktualnej dokumentacji.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const API = "https://api2.serwersms.pl";
const SEND_PATH = "/messages/send_sms.json"; // <- SPRAWDŹ
const TZ = "Europe/Warsaw";

const dateFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, day: "2-digit", month: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const sent = req.headers.get("x-cron-secret");
  const expected = Deno.env.get("CRON_SECRET");
  if (!expected) return new Response("funkcja nie widzi sekretu CRON_SECRET", { status: 500 });
  if (!sent) return new Response("brak naglowka x-cron-secret", { status: 403 });
  if (!sent) return new Response("brak naglowka x-cron-secret", { status: 403 });
  if (sent.trim() !== expected.trim()) {
    return new Response(`zly x-cron-secret (naglowek: ${sent.length} znakow, sekret: ${expected.length} znakow)`, { status: 403 });
  }
  
  const mode = Deno.env.get("SMS_MODE") ?? "test";
  if (mode === "off") return json({ mode, note: "SMS_MODE=off, nic nie robię" });
  const live = mode === "live";

  const token = Deno.env.get("SERWERSMS_TOKEN");
  if (!token) return json({ error: "brak sekretu SERWERSMS_TOKEN" }, 500);

  // Klucz serwerowy omija reguły RLS. Sprawdź w dokumentacji Edge Functions, jak go odczytać,
  // jeśli zmienna ma inną nazwę.
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: workplaces, error: wpErr } = await db
    .from("workplaces").select("id,name,sms_sender").eq("sms_enabled", true);
  if (wpErr) return json({ error: wpErr.message }, 500);

  const results: Array<Record<string, unknown>> = [];

  for (const wp of workplaces ?? []) {
    if (!wp.sms_sender) {
      results.push({ workplace: wp.id, status: "pominięto: brak sms_sender" });
      continue;
    }
    const from = new Date(Date.now() + 3600e3).toISOString();        // za co najmniej 1 godzinę
    const to = new Date(Date.now() + 24 * 3600e3).toISOString();     // najpóźniej za 24 godziny

    const { data: list, error } = await db
      .from("appointments")
      .select("id,starts_at,client_phone")
      .eq("workplace_id", wp.id)
      .eq("sms_consent", true)
      .is("reminder_sent_at", null)
      .not("client_phone", "is", null)
      .gte("starts_at", from)
      .lte("starts_at", to)
      .limit(200);
    if (error) { results.push({ workplace: wp.id, error: error.message }); continue; }

    for (const a of list ?? []) {
      const masked = "***" + String(a.client_phone).slice(-3);
      if (!/^48\d{9}$/.test(String(a.client_phone))) {
        results.push({ id: a.id, phone: masked, status: "pominięto: zły numer" });
        continue;
      }
      const d = new Date(a.starts_at);
      // Bez polskich znaków i bez nazwy zabiegu: krótszy SMS i mniej danych o zdrowiu.
      const text = `Przypominamy o wizycie ${dateFmt.format(d)} o ${timeFmt.format(d)}. ${wp.name}.`;

      // W trybie live najpierw "rezerwujemy" wizytę, żeby dwa równoległe uruchomienia nie wysłały SMS-a podwójnie.
      if (live) {
        const { data: claimed } = await db
          .from("appointments")
          .update({ reminder_sent_at: new Date().toISOString() })
          .eq("id", a.id).is("reminder_sent_at", null).select("id");
        if (!claimed?.length) { results.push({ id: a.id, phone: masked, status: "pominięto: już obsłużona" }); continue; }
      }

      try {
        const body: Record<string, unknown> = {
          phone: "+" + a.client_phone,
          text,
          test: !live,
          details: true,
        };
        if (wp.sms_sender) body.sender = wp.sms_sender;

        const res = await fetch(API + SEND_PATH, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.items?.length) throw new Error(out?.error?.message ?? `HTTP ${res.status}`);
        results.push({ id: a.id, phone: masked, status: live ? "wysłano" : "test OK (nic nie wysłano)" });
      } catch (e) {
        if (live) await db.from("appointments").update({ reminder_sent_at: null }).eq("id", a.id);
        results.push({ id: a.id, phone: masked, status: "błąd: " + (e as Error).message });
      }
    }
  }
  return json({ mode, count: results.length, results });
});
