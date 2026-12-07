# Staff guide: the admin website

For owners, managers, cashiers, bakers and kitchen staff. The admin website is at `https://admin.<your domain>`. It works on a computer, a tablet at the counter or in the kitchen, and a phone.

Everyone sees only the screens their role allows. If a screen in this guide is missing for you, ask the owner to check your role in **Roles & permissions**.

## Contents

1. Signing in and your day
2. Point of sale (counter billing)
3. Online orders
4. Kitchen display
5. Production (bakery)
6. Stock and purchasing
7. Customers, coupons and announcements
8. Catalogue: products, categories, cake options, banners, reviews
9. Staff, roster, attendance and tasks
10. Reports and expenses
11. Settings
12. Good habits

---

## 1. Signing in and your day

- Sign in with the email or mobile number and password the owner gave you. Change it the first time: **My day → Change my password**. If you forget it, a manager sets a new one in **Staff**.
- **My day** is everyone's start page: a large **Check in / Check out** button, your shifts this week, your tasks, and shortcuts to your work (batches to make, kitchen tickets, your till).
- People with several branches pick the branch at the top. Everything you see and do is for that branch.
- The bell at the top shows alerts for you: low stock, expiring batches, tasks, the day's production plan.

## 2. Point of sale (counter billing)

**Start a shift.** Point of sale → pick a free till → count the cash in the drawer → Start. One person per till.

**Make a bill.**
- Tap products, or scan a barcode (the scanner types into the search box). Press `/` to jump to search. Items with sizes or add-ons open a picker.
- Add the customer by phone to give reward points, or quick-add a new one. Apply a coupon or points if they ask.
- Discounts only appear for staff allowed to give them.
- **Hold** parks a bill (for example while the customer fetches something); recall it from Held bills.

**Take payment.** Pay → cash, UPI, card or other. Split across methods if needed. Quick cash buttons fill common notes; the screen shows the change. UPI and card can't be more than the bill.

**Receipt.** Print on the till's thermal printer (58 or 80 mm), or download the printer file.

**Mistakes.**
- **Cancel a bill**: Bills → open it → Cancel, with a reason. A manager PIN is needed unless you are a manager.
- **Return items**: Bills → open it → Return. This makes a credit note (`MAIN/C26/…`) and refunds by the method you choose. Cash refunds need an open shift.
- Bills and credit notes are never deleted. GST law requires every number to be kept.

**End of shift.** Shift menu → Close shift → count the cash without looking at the expected figure → the shift report shows expected, counted and the difference. Cash taken out during the day (Pay out, for example milk) or added (Pay in) is recorded from the same menu.

**Day close** (managers): Point of sale → Day close → the day's totals for the branch and every shift's difference. Print it for the file.

Bill numbers look like `MAIN/B26/000042`: branch, B for bill, the financial year (26 = 2026-27) and the number.

## 3. Online orders

**Orders** lists website and app orders, newest first. Filter by status, delivery or pickup, payment, or a delivery date; search by order number, phone or name.

The usual path: **Placed → Confirmed → Preparing → Ready → Out for delivery / Picked up → Delivered**. Each change notifies the customer. Accepting an order sends its food to the kitchen screen.

- Cash-on-delivery orders: mark **Paid** when the money is collected.
- **Cancel** gives a reason to the customer; whatever was paid online is refunded through Razorpay automatically.
- **Refund** part of an order (for example one missing item) from the order page.
- The invoice PDF (`MAIN/I26/…`) is on the order page once paid.

## 4. Kitchen display

Open **Kitchen display** on the kitchen screen or tablet. New tickets from online orders and counter bills appear by themselves. Tap items as they are done and move the ticket to Ready. If the screen stops updating, reload the page.

## 5. Production (bakery)

- **Daily plan** shows cakes and bakery orders due that day that aren't planned yet, and shelf items below their reorder level. **Plan all of this** creates the production order.
- **Recipes** list ingredients, expected loss and yield, with today's cost per piece.
- **Record a batch**: enter the good pieces and any rejects. Ingredients come out of the stores (oldest batch first); the good pieces go on the shelf with today's date.
- **Quality check**: pass makes the batch sellable; fail writes it off.

## 6. Stock and purchasing

- **Stock** shows every item with quantity, value, low-stock and expiry flags. Open an item to see its batches and every movement with who and why.
- **Add or remove stock** for opening stock or corrections, with a reason. **Stock count**: enter what you counted and the system posts the difference. **Wastage**: burnt, damaged, expired, with a reason.
- **Expiring** lists batches near their use-by date. **Transfers** move stock between branches.
- **Purchasing**: suppliers → purchase order → goods received (with batch dates) → supplier bill → payment. What you still owe shows on each supplier.

Never fix stock any other way: the ledger is what the reports and GST rely on.

## 7. Customers, coupons and announcements

- **Customers**: search by name or phone, see orders, addresses, reward points and notes.
- **Coupons**: code, percentage or amount off, minimum order, dates, usage limits.
- **Notifications → Announcements**: send an offer to a group (everyone, ordered in the last 30 days, not ordered for 60 days, birthdays this month). Customers who switched offers off are skipped automatically. Links must point to a page of your shop, such as `/menu/bakery`.

## 8. Catalogue

- **Products**: name, category, photos, sizes with price and GST rate, add-ons, availability (on/off, by time of day), "track stock" for shelf items, barcode, and cost price (needed for margins in reports).
- **Categories**, **Cake options** (flavours, sizes, shapes, messages for custom cakes), **Banners** for the home page, **Reviews** to approve or hide.

## 9. Staff

- **Staff**: add a person with a sign-in email or mobile, a first password, branch, job title, pay and roles. Deactivate when someone leaves: they are signed out at once and their history stays.
- **Roster**: plan the week's shifts. **Attendance**: who checked in, late, half days, absences; managers can correct a day. **Tasks**: give someone a job with a due time.
- **Roles & permissions** (owner): what each role can see and do.

## 10. Reports and expenses

- **Reports**: sales, channels, products, categories, payments, customers, staff, wastage, stock value, GST, purchases, expenses, profit and loss. Pick dates and group by day, week or month. Download as CSV, Excel or PDF. Give the GST report to your accountant each month.
- **Expenses**: rent, electricity, gas, salaries and so on, with GST paid and the bill number. They feed profit and loss.

## 11. Settings

- **Business details**: name, GSTIN, FSSAI number, address and state, invoice footer, tills per branch. Keep each branch code 5 letters or fewer.
- **Store & delivery**: opening hours, holidays, pickup and delivery on/off, delivery radius and charges, minimum order, time slots and their capacity, cash on delivery and online payment on/off.
- **Notifications**: who gets low-stock, expiry, production and daily summary alerts, and by email or not.

## 12. Good habits

- Close your shift before leaving; don't share a till or a password.
- Count stock weekly for fast-moving items and monthly for the rest.
- If something on screen shows an error with a reference code, send the code to whoever looks after the system: it finds the exact problem in the logs.
