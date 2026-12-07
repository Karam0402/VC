"use client";
import { formatDateTime, type AlertSettings, type BroadcastAudience } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { broadcastSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pager, Skeleton, Toggle } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { notificationCentre } from "@/lib/people";

const ALERTS: Array<{ key: keyof Omit<AlertSettings, "emailTo" | "pushEnabled">; label: string; who: string }> = [
  { key: "lowStock", label: "Low stock", who: "Stock keepers and buyers, as soon as an item drops to its reorder level" },
  { key: "expiry", label: "Expiring batches", who: "Stock keepers, when a batch is close to or past its expiry" },
  { key: "production", label: "Today's production plan", who: "Production managers and assigned bakers, from 6 AM" },
  { key: "dailySummary", label: "Daily sales summary", who: "Owners and accountants, at 9:30 PM" },
];
const AUDIENCES: Array<{ key: BroadcastAudience; label: string }> = [
  { key: "ALL_CUSTOMERS", label: "All customers" },
  { key: "ORDERED_LAST_30_DAYS", label: "Bought in the last 30 days" },
  { key: "NOT_ORDERED_60_DAYS", label: "Haven't bought in 60 days" },
  { key: "BIRTHDAY_THIS_MONTH", label: "Birthday this month" },
];

export default function NotificationsPage() {
  const { can } = useAuth();
  if (!can(PERMISSIONS.NOTIFICATIONS_MANAGE)) return <NoAccess />;
  return (
    <>
      <PageHeader title="Notifications" sub="Alerts for your team and announcements for customers" />
      <div className="grid gap-4 lg:grid-cols-2">
        <AlertSettingsCard />
        <BroadcastCard />
      </div>
      <History />
    </>
  );
}

function AlertSettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["alert-settings"], queryFn: () => notificationCentre.settings() });
  const [emails, setEmails] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [ran, setRan] = useState<string>("");
  const save = useMutation({
    mutationFn: (patch: Partial<AlertSettings>) => notificationCentre.saveSettings(patch),
    onSuccess: (d) => (qc.setQueryData(["alert-settings"], d), setEmails(null), setErrors({})),
    onError: (e) => setErrors(apiErrors(e)),
  });
  const run = useMutation({
    mutationFn: () => notificationCentre.runAlerts(),
    onSuccess: (r) => {
      const n = r.lowStock + r.expiry + r.production + r.dailySummary;
      setRan(n ? `Sent ${n} new alert${n === 1 ? "" : "s"}.` : "Nothing new to alert about.");
    },
  });
  const s = q.data;
  return (
    <section className="card p-5" aria-labelledby="alerts-h">
      <h2 id="alerts-h" className="font-semibold">
        Staff alerts
      </h2>
      <p className="mb-3 text-sm text-stone-500">Alerts land in each person&apos;s bell in this app. Each alert is sent once; checks run every 5 minutes.</p>
      <ErrorText error={q.error} />
      {!s ? (
        <Skeleton h="h-40" />
      ) : (
        <div className="space-y-3">
          {ALERTS.map((a) => (
            <div key={a.key}>
              <Toggle checked={s[a.key]} onChange={(v) => save.mutate({ [a.key]: v })} label={a.label} disabled={save.isPending} />
              <p className="ml-11 text-xs text-stone-500">{a.who}</p>
            </div>
          ))}
          <form
            className="border-t border-stone-200 pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({ emailTo: (emails ?? "").split(/[,\s]+/).filter(Boolean) });
            }}
          >
            <Field id="al-emails" label="Also email these addresses" placeholder="owner@yourbakery.in, manager@yourbakery.in" value={emails ?? s.emailTo.join(", ")} error={errors["emailTo.0"] ?? errors["emailTo.1"] ?? errors.emailTo ?? errors._} onChange={(e) => setEmails(e.target.value)} hint="Up to 10, separated by commas. Needs an email service set up on the server." />
            <div className="mt-2 flex items-center gap-2">
              <button type="submit" className="btn-outline" disabled={emails === null || save.isPending}>
                Save emails
              </button>
              <button type="button" className="btn-ghost ml-auto" disabled={run.isPending} onClick={() => run.mutate()}>
                Check now
              </button>
            </div>
            {ran ? <p className="mt-1 text-right text-xs text-stone-600" role="status">{ran}</p> : null}
          </form>
        </div>
      )}
    </section>
  );
}

function BroadcastCard() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["alert-settings"], queryFn: () => notificationCentre.settings() });
  const [d, setD] = useState({ title: "", body: "", audience: "ALL_CUSTOMERS" as BroadcastAudience, link: "", push: false });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sent, setSent] = useState("");
  const size = useQuery({ queryKey: ["audience", d.audience], queryFn: () => notificationCentre.audience(d.audience) });
  const pushOn = settings.data?.pushEnabled ?? false;
  const m = useMutation({
    mutationFn: () => {
      const r = validate(broadcastSchema, { title: d.title, body: d.body, audience: d.audience, channels: d.push && pushOn ? ["IN_APP", "PUSH"] : ["IN_APP"], link: d.link || undefined });
      if (!r.ok) throw r.errors;
      return notificationCentre.broadcast(r.data);
    },
    onSuccess: (r) => {
      setSent(`Sent to ${r.recipients.toLocaleString("en-IN")} customer${r.recipients === 1 ? "" : "s"}.`);
      setD({ ...d, title: "", body: "", link: "" });
      void qc.invalidateQueries({ queryKey: ["broadcasts"] });
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (p: Partial<typeof d>) => (setD({ ...d, ...p }), setSent(""));
  return (
    <section className="card p-5" aria-labelledby="bc-h">
      <h2 id="bc-h" className="font-semibold">
        Announce to customers
      </h2>
      <p className="mb-3 text-sm text-stone-500">New cakes, festive menus, offers. Goes to the in-app inbox of customers who allow offers{pushOn ? ", and as a phone notification if you choose" : ""}.</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <div>
          <label className="label" htmlFor="bc-aud">
            Who
          </label>
          <select id="bc-aud" className="input" value={d.audience} onChange={(e) => set({ audience: e.target.value as BroadcastAudience })}>
            {AUDIENCES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-stone-500" data-testid="audience-size">
            {size.data ? `${size.data.customers.toLocaleString("en-IN")} customers${pushOn ? `, ${size.data.withApp.toLocaleString("en-IN")} with the app` : ""}` : "Counting…"}
          </p>
        </div>
        <Field id="bc-title" label="Title" maxLength={65} value={d.title} error={errors.title} onChange={(e) => set({ title: e.target.value })} />
        <div>
          <label className="label" htmlFor="bc-body">
            Message
          </label>
          <textarea id="bc-body" className="input min-h-20" maxLength={240} value={d.body} onChange={(e) => set({ body: e.target.value })} />
          <p className="mt-1 flex justify-between text-xs text-stone-500">
            <span className="text-red-600">{errors.body}</span>
            <span>{d.body.length}/240</span>
          </p>
        </div>
        <Field id="bc-link" label="Open this page when tapped (optional)" placeholder="/products/plum-cake" value={d.link} error={errors.link} onChange={(e) => set({ link: e.target.value })} />
        {pushOn ? <Toggle checked={d.push} onChange={(v) => set({ push: v })} label="Also send as a phone notification" /> : <p className="text-xs text-stone-500">Phone notifications switch on once the Firebase key is added on the server.</p>}
        <div className="flex items-center justify-end gap-2">
          {sent ? (
            <p className="mr-auto text-sm text-green-700" role="status">
              {sent}
            </p>
          ) : null}
          <button type="submit" className="btn-primary" disabled={m.isPending || !size.data?.customers}>
            Send
          </button>
        </div>
      </form>
    </section>
  );
}

function History() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["broadcasts", page], queryFn: () => notificationCentre.history(page) });
  return (
    <section className="card mt-4 overflow-x-auto" aria-labelledby="hist-h">
      <h2 id="hist-h" className="px-4 pt-3 font-semibold">
        Sent announcements
      </h2>
      <ErrorText error={q.error} />
      {q.isPending ? (
        <Skeleton h="h-24" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Sent</th>
              <th className="th">Message</th>
              <th className="th">Audience</th>
              <th className="th text-right">Delivered</th>
              <th className="th text-right">Read</th>
            </tr>
          </thead>
          <tbody>
            {(q.data?.data ?? []).map((b) => (
              <tr key={b.id} className="border-t border-stone-100" data-testid="broadcast-row">
                <td className="td text-xs whitespace-nowrap">{formatDateTime(b.sentAt)}</td>
                <td className="td">
                  <span className="font-medium">{b.title}</span>
                  <span className="block max-w-md truncate text-xs text-stone-500">{b.body}</span>
                </td>
                <td className="td text-xs">{b.audienceLabel}</td>
                <td className="td text-right tabular-nums">
                  {b.inbox.toLocaleString("en-IN")}
                  {b.push ? <span className="block text-xs text-stone-500">Phones: {b.push.status === "SENT" ? b.push.result : b.push.status.toLowerCase()}</span> : null}
                </td>
                <td className="td text-right tabular-nums">{b.inbox ? `${Math.round((b.read / b.inbox) * 100)}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.data?.data.length === 0 ? <Empty>No announcements yet.</Empty> : null}
      {q.data ? <Pager page={page} totalPages={q.data.meta.totalPages} onPage={setPage} /> : null}
    </section>
  );
}
