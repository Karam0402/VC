"use client";
import { formatDay, formatINR, type Expense, type ExpenseMethod } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { expenseSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday } from "@/lib/ops";
import { expenses, METHOD_LABEL } from "@/lib/people";

export default function ExpensesPage() {
  const { can } = useAuth();
  const [from, setFrom] = useState(() => `${istToday().slice(0, 8)}01`);
  const [to, setTo] = useState(() => istToday());
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const allowed = can(PERMISSIONS.EXPENSES_MANAGE);
  const cats = useQuery({ queryKey: ["expense-categories"], queryFn: () => expenses.categories(), enabled: allowed });
  const list = useQuery({ queryKey: ["expenses", from, to, categoryId, page], queryFn: () => expenses.list({ from, to, categoryId: categoryId || undefined, page, pageSize: 50 }), enabled: allowed });
  if (!allowed) return <NoAccess />;
  return (
    <>
      <PageHeader title="Expenses" sub="Rent, gas, power, salaries and other running costs, for profit and loss">
        <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
          Add expense
        </button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field id="ex-from" label="From" type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
        <Field id="ex-to" label="To" type="date" value={to} min={from} max={istToday()} onChange={(e) => (setTo(e.target.value), setPage(1))} />
        <div>
          <label className="label" htmlFor="ex-cat">
            Category
          </label>
          <select id="ex-cat" className="input" value={categoryId} onChange={(e) => (setCategoryId(e.target.value), setPage(1))}>
            <option value="">All</option>
            {(cats.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {list.data ? (
          <p className="ml-auto text-right text-sm text-stone-600">
            Total with GST
            <span className="block text-xl font-semibold text-stone-900 tabular-nums" data-testid="expense-total">
              {formatINR(list.data.meta.total)}
            </span>
          </p>
        ) : null}
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Date</th>
                <th className="th">Category</th>
                <th className="th">Paid to</th>
                <th className="th">Method</th>
                <th className="th text-right">Amount</th>
                <th className="th text-right">GST</th>
                <th className="th text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(list.data?.data ?? []).map((e) => (
                <tr key={e.id} className="border-t border-stone-100" data-testid="expense-row">
                  <td className="td whitespace-nowrap">
                    <button type="button" className="text-brand-700 hover:underline" onClick={() => setEditing(e)}>
                      {formatDay(e.expenseDate)}
                    </button>
                  </td>
                  <td className="td">{e.category.name}</td>
                  <td className="td">
                    {e.paidTo ?? "—"}
                    {e.notes ? <span className="block max-w-xs truncate text-xs text-stone-500">{e.notes}</span> : null}
                  </td>
                  <td className="td text-xs">
                    {METHOD_LABEL[e.method]}
                    {e.reference ? <span className="block font-mono text-stone-500">{e.reference}</span> : null}
                  </td>
                  <td className="td text-right tabular-nums">{formatINR(e.amount)}</td>
                  <td className="td text-right tabular-nums">{formatINR(e.taxAmount)}</td>
                  <td className="td text-right font-medium tabular-nums">{formatINR(e.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No expenses in this period.</Empty> : null}
        </div>
      )}
      {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
      {editing ? <ExpenseForm expense={editing === "new" ? null : editing} categories={cats.data ?? []} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function ExpenseForm({ expense, categories, onClose }: { expense: Expense | null; categories: Array<{ id: string; name: string }>; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({
    categoryId: expense?.category.id ?? "",
    amount: expense?.amount ?? "",
    taxAmount: expense?.taxAmount ?? "0",
    expenseDate: expense?.expenseDate ?? istToday(),
    method: (expense?.method ?? "UPI") as ExpenseMethod,
    paidTo: expense?.paidTo ?? "",
    reference: expense?.reference ?? "",
    notes: expense?.notes ?? "",
  });
  const [newCat, setNewCat] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["expenses"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: async () => {
      let categoryId = d.categoryId;
      if (newCat !== null) {
        if (newCat.trim().length < 2) throw { categoryId: "Name the new category" } satisfies FieldErrors;
        categoryId = (await expenses.addCategory(newCat.trim())).id;
        void qc.invalidateQueries({ queryKey: ["expense-categories"] });
      }
      const r = validate(expenseSchema, { ...d, categoryId, taxAmount: d.taxAmount || "0", paidTo: d.paidTo || undefined, reference: d.reference || undefined, notes: d.notes || undefined });
      if (!r.ok) throw r.errors;
      return expense ? expenses.update(expense.id, r.data) : expenses.create(r.data);
    },
    onSuccess: done,
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const remove = useMutation({ mutationFn: () => expenses.remove(expense!.id), onSuccess: done, onError: (e) => setErrors(apiErrors(e)) });
  const total = (Number(d.amount) || 0) + (Number(d.taxAmount) || 0);
  return (
    <Modal open title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          save.mutate();
        }}
      >
        <FormError message={errors._} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="ef-cat">
              Category
            </label>
            {newCat === null ? (
              <select id="ef-cat" className="input" value={d.categoryId} onChange={(e) => (e.target.value === "__new" ? setNewCat("") : set({ categoryId: e.target.value }))}>
                <option value="">Choose…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__new">+ New category</option>
              </select>
            ) : (
              <input id="ef-cat" className="input" placeholder="New category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} autoFocus />
            )}
            {errors.categoryId ? <p className="mt-1 text-xs text-red-600">{errors.categoryId === "Invalid UUID" ? "Choose a category" : errors.categoryId}</p> : null}
          </div>
          <Field id="ef-date" label="Date" type="date" max={istToday()} value={d.expenseDate} error={errors.expenseDate} onChange={(e) => set({ expenseDate: e.target.value })} />
          <Field id="ef-amount" label="Amount before GST (₹)" inputMode="decimal" value={d.amount} error={errors.amount} onChange={(e) => set({ amount: e.target.value })} />
          <Field id="ef-tax" label="GST paid (₹)" inputMode="decimal" value={d.taxAmount} error={errors.taxAmount} onChange={(e) => set({ taxAmount: e.target.value })} hint="Leave 0 if the bill has no GST" />
          <div>
            <label className="label" htmlFor="ef-method">
              Paid by
            </label>
            <select id="ef-method" className="input" value={d.method} onChange={(e) => set({ method: e.target.value as ExpenseMethod })}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <Field id="ef-to" label="Paid to (optional)" value={d.paidTo} error={errors.paidTo} onChange={(e) => set({ paidTo: e.target.value })} />
          <Field id="ef-ref" label="Bill or UTR number (optional)" value={d.reference} error={errors.reference} onChange={(e) => set({ reference: e.target.value })} />
        </div>
        <Field id="ef-notes" label="Notes (optional)" value={d.notes} error={errors.notes} onChange={(e) => set({ notes: e.target.value })} />
        <p className="text-right text-sm">
          Total <span className="font-semibold tabular-nums">{formatINR(total)}</span>
        </p>
        <div className="flex items-center justify-end gap-2">
          {expense ? (
            <button type="button" className="btn-danger mr-auto" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </button>
          ) : null}
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
