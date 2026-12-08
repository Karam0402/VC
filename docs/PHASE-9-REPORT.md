# Phase 9 report: staff, reports and notifications

The back office now covers the people who run the shop and the numbers that tell the owner how it is doing. Staff have their own accounts, rosters, attendance and tasks. Thirteen reports, from daily sales to profit and loss and GST, are built from the same posted records as the bills and the stock ledger, and download as CSV, Excel or PDF. Staff are alerted to low stock, expiring batches and the day's production plan. Managers can send announcements to customers who allow offers.

## Completed

### Staff (`/staff`)

- **Accounts.** The owner or a manager creates a staff member with a name, an email or mobile to sign in with, a first password, home branch, job title, joining date, monthly pay, emergency contact and roles. Employee codes (`EMP000001`) are given out automatically. Only an owner can grant the Owner role. A duplicate email or phone is refused.
- **Edit, deactivate, reactivate, reset password.** Deactivating signs the person out everywhere and blocks sign-in, and keeps their history. You can't deactivate yourself or the last owner, or anyone whose till is still open. Setting a new password signs them out everywhere.
- **Pay is private.** Only people who can manage staff see monthly pay.

### Roster, attendance and tasks

- **Roster (`/staff/roster`).** A week view of every person and day. Add the same shift for several people on several days in one go, including overnight shifts. A shift that overlaps one the person already has is refused. Change a shift's time, cancel it, or delete it.
- **Attendance (`/staff/attendance`).** Staff check in and out from My day. A day under four hours counts as a half day. The weekly grid shows present, half day, absent, leave and holiday days, check-in and check-out times, and hours. "Late" means more than 10 minutes after the rostered start. A rostered shift that ended with no check-in shows as absent. Managers can click any past day to correct it, for example to mark leave or add a forgotten check-out.
- **Tasks (`/staff/tasks`).** Managers hand out jobs with a priority and due time. The person assigned gets a notification and sees the task on My day. Overdue tasks are flagged.
- **My day (`/my-day`).** Every staff member's start page: a large Check in / Check out button, their shifts for the week, their tasks (start and tick off), and shortcuts to batches to make, open kitchen tickets and their till. Staff without the overview (bakers, kitchen, cashiers) now land here after signing in.

### Expenses (`/expenses`)

- Rent, electricity, gas, salaries, repairs and so on, with the amount before GST, GST paid, the payment method, who was paid and a bill or UTR number. You can add categories as you go. Future dates are refused. Deleting keeps a record for the audit trail and leaves it out of reports.

### Reports (`/reports`)

All reports use IST calendar days and the branch the person is working in. Each one shows summary tiles, a chart where it helps, and tables with totals. Each one downloads as CSV, Excel (with Indian number formatting) or PDF (A4 landscape).

| Report | What it shows | Who |
|---|---|---|
| Sales summary | Gross sales, discounts, GST, refunds and net sales by day, week or month, online and counter together | Reports |
| Sales by channel | Website, Android, iPhone, phone, counter; delivery against pickup against counter | Reports |
| Product sales | Quantity, sales before and after GST, cost and margin for each product | Reports |
| Category sales | Food against bakery, and each category | Reports |
| Payments | Money in by method for online and counter, less refunds; net cash to check against the till | Reports |
| Customers | New sign-ups, buyers, repeat rate, walk-in bills, top 25 customers (phone shown as last four digits) | Reports |
| Staff performance | Days present, half days, absences, hours, counter bills and value, batches made, tasks done | Reports |
| Wastage | Cost by reason and by item | Reports |
| Stock value | Stock on hand at weighted average cost, ingredients against ready items | Reports |
| GST summary | Output GST by rate (CGST, SGST, IGST), HSN summary, credit notes, and input GST on supplier bills and expenses | Financial reports |
| Purchases | Supplier bills, GST, what has been paid and what is still owed | Financial reports |
| Expenses | By category and over time | Financial reports |
| Profit and loss | Sales, refunds, cost of goods, gross profit, wastage, each expense category, net profit | Financial reports |

How the numbers are worked out:

- **Sales** are online orders by when they were placed (cancelled ones left out) and counter bills by when they were completed.
- **Refunds** are counted on the day they were made, against sales that still stand. A cancelled sale is already left out, so its refund isn't subtracted twice.
- **Cost of goods.** Shelf items use the batch cost recorded when the stock left. Made-to-order items use the cost price on the product size. Where a made-to-order item has no cost price, the report says how many lines are missing one. That product's margin shows as unknown, not 100%.
- **GST** comes from each bill line, so it matches the invoices to the paisa. Credit notes come from the POS return invoices.

Downloading needs the "export reports" permission. Store managers have it, and stock keepers can view reports but not download them.

### Notifications (`/notifications` and the bell)

- **The bell** in the header shows unread alerts and tasks. Clicking one marks it read and opens the related page.
- **Staff alerts** run every 5 minutes on the server:
  - **Low stock** goes to stock keepers and buyers in that branch.
  - **Expiring or expired batches** go to stock keepers.
  - **The day's production plan** goes to production managers and the assigned bakers, from 6 AM.
  - **The daily sales summary** goes to owners and accountants at 9:30 PM.
  - Each item or batch is alerted once, so the same alert doesn't repeat every 5 minutes. Each alert can be switched off.
  - Alerts can also be emailed to up to 10 addresses, once an email service is set up.
  - "Check now" runs the checks straight away.
- **Announcements to customers.** Choose who gets it: all customers, those who bought in the last 30 days, those who haven't bought in 60 days, or birthdays this month. You see how many people that is before sending. The message goes to their in-app inbox, and to their phones once Firebase is set up. Customers who turn off offers are never included. A history shows each announcement with how many people received and read it.
- **Customers can opt out.** New `promoOptIn` setting on the customer profile (`PATCH /me`). Order updates are always sent.
- **Email.** A real SMTP sender (`MAIL_PROVIDER=smtp`, `SMTP_URL`, `MAIL_FROM`) now works with any provider (Amazon SES, Zoho, Google Workspace). Password reset emails use it too.

## Tests run

| Suite | Result |
|---|---|
| API end-to-end, 13 new tests. Staff: create, sign in, pay hidden from managers, owner-only Owner role, edit keeps untouched fields, deactivate blocks sign-in, reactivate, reset password, can't deactivate yourself. Roster: clash refused, check in late, check out as a half day, manager correction to 8.5 hours, no marking future days. Tasks: the assignee is notified, reads the note and ticks the task off. Expenses: future date refused, edit, delete. Reports, in a fresh branch with a ₹315 bill (5% GST), a ₹52.50 return, a wasted puff and ₹1,000 rent: sales ₹315 → net ₹262.50, puff margin 60% at ₹20 batch cost, coffee 70% at its ₹30 cost price, GST ₹15 less ₹2.50 credit note, net profit −₹880, stock 5 at ₹100, CSV, Excel and PDF files valid, permissions. Notifications: low-stock alert sent once to the stock keeper (not the cashier) and emailed, announcement skips opted-out customers. Plus 162 earlier tests | 175 / 175 pass |
| Shared packages: stock ledger (database), pricing, validation, API client | 81 / 81 pass |
| Admin in a real browser (Playwright, real API, fresh database, production build), 3 new tests. (1) Add a baker with ₹22,000 pay; roster a shift; assign a task; the baker signs in, sees "1 unread" in the bell, opens My day, checks in and ticks the task off; the owner sees them present. (2) Add a ₹4,200 + ₹756 electricity bill; it shows in the Expenses report and as "Less electricity −₹4,200" in profit and loss; download Excel. (3) Switch off the daily summary, then announce plum cakes to all customers and see it in the history. Plus the 14 earlier tests | 17 / 17 pass |
| Type check: API, admin, shared packages | Pass |

I also took screenshots of the reports, roster and bell and checked them for layout problems.

## Errors found and fixed

- **Document numbers could overflow for longer branch codes.** Bill, invoice, order, credit note, PO, GRN, production and transfer numbers carry the branch code, but the columns held only 24 characters. A second branch with a code longer than 4 letters would have failed on its first bill. All eight columns are now 40 characters (migration `20261209090500_document_number_length`).
- The product report first showed 100% margin for made-to-order items with no cost price. It now shows the margin as unknown, and the overall margin uses only products with a known cost.
- A cash refund needs an open till; the report test was changed to refund by UPI, matching what a manager without a till would do.

## Pending (needs you)

- **GST invoice number format.** GST rules allow at most 16 characters in a tax invoice or credit note number. Today's format, for example `BILL/MAIN/2026-27/000001` (24 characters), is too long for filing. I recommend a short series per branch, such as `MN/2627/00001`. Please confirm the format with your accountant and I'll switch it before go-live (Phase 10). Earlier numbers stay as they are.
- **Email service** for alert emails and password resets: SMTP details from Amazon SES, Zoho Mail or Google Workspace.
- **Staff list:** names, job titles, phones or emails, roles and monthly pay. You can enter them in Staff → Add staff member.
- **Cost prices** for made-to-order items (cakes, coffee, meals), so product margins and profit and loss are complete.
- **Expense categories** you want beyond the defaults (Rent, Electricity, Gas / LPG, Water, Salaries, Packaging, Repairs & Maintenance…).
- Still open from earlier phases: Cloudinary, Razorpay keys, Google Maps key, Firebase (needed for phone notifications) and WhatsApp, GSTIN, printer model, the accountant's GST answers, and the real branch address and state.

## Pending (later phases)

- An offers on/off switch on the customer website and app profile pages. The API supports it now. (Phase 10)
- WhatsApp alerts to staff and WhatsApp announcements to customers need approved Meta templates. (After you have the WhatsApp Business number)
- Salaries are counted in profit and loss when you record them as an expense. Payroll (payslips, deductions, PF/ESI) isn't in scope.
- Very large exports (a full year of product lines) run in the request. A background export job, if needed after load tests. (Phase 10)
- Load tests and the security review of the new endpoints. (Phase 10)

## Run it

```bash
pnpm install
pnpm infra:up
pnpm --filter @erp/database db:deploy           # new migrations: 20261209090000_promo_opt_in, 20261209090500_document_number_length
pnpm --filter @erp/api dev                      # http://localhost:4000
pnpm --filter @erp/web-admin dev                # http://localhost:3001/my-day, /staff, /reports, /expenses, /notifications
```

To send email, set `MAIL_PROVIDER=smtp`, `SMTP_URL` and `MAIL_FROM` in `apps/api/.env`. Alerts run while `JOBS_ENABLED=true`.

Tests: `pnpm --filter @erp/api test`, then `pnpm --filter @erp/api build && pnpm --filter @erp/web-admin test:e2e`.
