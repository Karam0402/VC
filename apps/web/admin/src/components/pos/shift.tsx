"use client";
import { formatINR, type PosBootstrap } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { apiErrors, type FieldErrors } from "@/lib/form";
import { pos } from "@/lib/pos";
import { useAuth } from "../auth";
import { Field, FormError } from "../field";
import { ErrorText, Modal, Skeleton } from "../ui";
import { ShiftReportView } from "./report";

/** Shown when this cashier has no open shift: pick a till and count the opening float. */
export function OpenShift({ boot }: { boot: PosBootstrap }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const free = boot.terminals.filter((t) => !t.openBy);
  const [terminalId, setTerminalId] = useState(free[0]?.id ?? "");
  const [cash, setCash] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () =>
      pos.sessions.open({ terminalId, openingCash: cash.trim() || "0" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pos-bootstrap"] }),
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <div className="grid h-full place-items-center p-4">
      <form
        className="card w-full max-w-md space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <div>
          <h1 className="text-xl font-bold text-choco-700">Start your shift</h1>
          <p className="text-sm text-stone-500">
            Choose your till and count the cash in the drawer.
          </p>
        </div>
        {boot.terminals.length === 0 ? (
          <p
            role="alert"
            className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          >
            No tills are set up yet.{" "}
            {can(PERMISSIONS.SETTINGS_MANAGE) ? (
              <Link className="font-semibold underline" href="/settings">
                Add a till in Business details
              </Link>
            ) : (
              "Ask the owner to add one in Business details."
            )}
          </p>
        ) : (
          <>
            <fieldset>
              <legend className="label">Till</legend>
              <div className="grid gap-2">
                {boot.terminals.map((t) => (
                  <label
                    key={t.id}
                    className={`flex items-center gap-3 rounded-lg border p-3 text-sm ${t.openBy ? "border-stone-200 text-stone-400" : terminalId === t.id ? "border-brand-400 bg-brand-50" : "border-stone-300"}`}
                  >
                    <input
                      type="radio"
                      name="till"
                      value={t.id}
                      checked={terminalId === t.id}
                      disabled={!!t.openBy}
                      onChange={() => setTerminalId(t.id)}
                    />
                    <span className="font-medium">{t.name}</span>
                    <span className="ml-auto text-xs">
                      {t.openBy
                        ? `In use by ${t.openBy}`
                        : `${t.paperWidthMm} mm printer`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field
              id="opening-cash"
              label="Opening cash (₹)"
              inputMode="decimal"
              placeholder="0"
              value={cash}
              onChange={(e) => setCash(e.target.value)}
              error={errors.openingCash}
            />
            <FormError message={errors._ ?? errors.terminalId} />
            <button
              type="submit"
              className="btn-primary w-full py-3 text-base"
              disabled={!terminalId || m.isPending}
            >
              {m.isPending ? "Opening…" : "Open shift"}
            </button>
          </>
        )}
      </form>
    </div>
  );
}

type Panel = null | "cash" | "report" | "close" | "pin";

/** Shift actions: pay-in/out, X report, close with Z report, and the cashier's approval PIN. */
export function ShiftMenu({ boot }: { boot: PosBootstrap }) {
  const [panel, setPanel] = useState<Panel>(null);
  const s = boot.session!;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 text-stone-500" data-testid="shift-till">
          {s.terminal}
        </span>
        {boot.can.cashMovement ? (
          <button
            type="button"
            className="btn-ghost px-2 py-1"
            onClick={() => setPanel("cash")}
          >
            Cash in/out
          </button>
        ) : null}
        <button
          type="button"
          className="btn-ghost px-2 py-1"
          onClick={() => setPanel("report")}
        >
          Shift report
        </button>
        {boot.can.closeShift ? (
          <button
            type="button"
            className="btn-ghost px-2 py-1"
            onClick={() => setPanel("close")}
          >
            Close shift
          </button>
        ) : null}
        <button
          type="button"
          className="btn-ghost px-2 py-1"
          onClick={() => setPanel("pin")}
        >
          {boot.hasPin ? "Change PIN" : "Set PIN"}
        </button>
      </div>
      {panel === "cash" ? (
        <CashMovement sessionId={s.id} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "report" ? (
        <XReport sessionId={s.id} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "close" ? (
        <CloseShift sessionId={s.id} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "pin" ? <SetPin onClose={() => setPanel(null)} /> : null}
    </>
  );
}

function CashMovement({
  sessionId,
  onClose,
}: {
  sessionId: string;
  onClose: () => void;
}) {
  const [d, setD] = useState({
    type: "PAY_OUT" as "PAY_IN" | "PAY_OUT",
    amount: "",
    reason: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => pos.sessions.cash(sessionId, d),
    onSuccess: () => {
      setDone(
        `${d.type === "PAY_IN" ? "Added" : "Took out"} ${formatINR(d.amount)}`,
      );
      setD({ ...d, amount: "", reason: "" });
      setErrors({});
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <Modal open title="Cash in or out of the drawer" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <div className="flex gap-2" role="radiogroup" aria-label="Direction">
          {(["PAY_OUT", "PAY_IN"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={d.type === t}
              className={d.type === t ? "btn-primary" : "btn-outline"}
              onClick={() => setD({ ...d, type: t })}
            >
              {t === "PAY_OUT" ? "Take cash out" : "Put cash in"}
            </button>
          ))}
        </div>
        <Field
          id="cm-amount"
          label="Amount (₹)"
          inputMode="decimal"
          value={d.amount}
          onChange={(e) => setD({ ...d, amount: e.target.value })}
          error={errors.amount}
        />
        <Field
          id="cm-reason"
          label="Reason"
          placeholder={
            d.type === "PAY_OUT"
              ? "Milk delivery paid in cash"
              : "Change from bank"
          }
          value={d.reason}
          onChange={(e) => setD({ ...d, reason: e.target.value })}
          error={errors.reason}
        />
        <FormError message={errors._} />
        {done ? (
          <p role="status" className="text-sm text-green-800">
            {done}
          </p>
        ) : null}
        <button type="submit" className="btn-primary" disabled={m.isPending}>
          Save
        </button>
      </form>
    </Modal>
  );
}

function XReport({
  sessionId,
  onClose,
}: {
  sessionId: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ["pos-shift-report", sessionId],
    queryFn: () => pos.sessions.report(sessionId),
  });
  return (
    <Modal open wide title="Shift report so far" onClose={onClose}>
      <ErrorText error={q.error} />
      {q.data ? <ShiftReportView r={q.data} /> : <Skeleton />}
    </Modal>
  );
}

function CloseShift({
  sessionId,
  onClose,
}: {
  sessionId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const report = useQuery({
    queryKey: ["pos-shift-report", sessionId],
    queryFn: () => pos.sessions.report(sessionId),
  });
  const [counted, setCounted] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () =>
      pos.sessions.close(sessionId, {
        countedCash: counted.trim() || "0",
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      }),
    onError: (e) => setErrors(apiErrors(e)),
  });
  const finish = () => {
    onClose();
    void qc.invalidateQueries({ queryKey: ["pos-bootstrap"] });
  };
  return (
    <Modal
      open
      wide
      title={m.data ? "Shift closed" : "Close shift"}
      onClose={m.data ? finish : onClose}
    >
      {m.data ? (
        <div className="space-y-4">
          <ShiftReportView r={m.data} />
          <div className="flex gap-2 print:hidden">
            <button
              type="button"
              className="btn-outline"
              onClick={() => window.print()}
            >
              Print
            </button>
            <button type="button" className="btn-primary" onClick={finish}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <p className="text-sm text-stone-600">
            Count the cash in the drawer without looking at the expected figure
            first. The difference is recorded against this shift.
          </p>
          <Field
            id="counted-cash"
            label="Cash counted (₹)"
            inputMode="decimal"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            error={errors.countedCash}
          />
          <Field
            id="close-notes"
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {report.data?.held ? (
            <p
              role="alert"
              className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              {report.data.held} bill{report.data.held === 1 ? " is" : "s are"}{" "}
              still on hold. Complete or discard{" "}
              {report.data.held === 1 ? "it" : "them"} first.
            </p>
          ) : null}
          <FormError message={errors._} />
          <button type="submit" className="btn-danger" disabled={m.isPending}>
            {m.isPending ? "Closing…" : "Close shift"}
          </button>
        </form>
      )}
    </Modal>
  );
}

function SetPin({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => pos.setPin({ pin, currentPassword: password }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pos-bootstrap"] }),
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <Modal open title="Approval PIN" onClose={onClose}>
      {m.isSuccess ? (
        <p role="status" className="text-sm text-green-800">
          PIN saved. Use it to approve discounts, cancellations and returns on
          other cashiers&apos; tills.
        </p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <p className="text-sm text-stone-600">
            Managers type this PIN on a cashier&apos;s till to approve a
            cancellation or return. Avoid easy PINs like 1234 or 0000.
          </p>
          <Field
            id="new-pin"
            label="New PIN (4 to 6 digits)"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            error={errors.pin}
          />
          <Field
            id="pin-password"
            label="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.currentPassword}
          />
          <FormError message={errors._} />
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save PIN
          </button>
        </form>
      )}
    </Modal>
  );
}
