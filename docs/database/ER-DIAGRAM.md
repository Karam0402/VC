# Database ER diagrams

The full schema has 83 tables (`packages/database/prisma/schema.prisma`). It is drawn here per domain so each diagram stays readable. Only keys and the most important columns are shown; see the schema file for every column.

Notation: `||--o{` one-to-many, `||--o|` one-to-zero-or-one, `}o--o{` many-to-many through a join table.

## 1. Users, authentication and RBAC

```mermaid
erDiagram
  users ||--o{ auth_identities : "logs in with"
  users ||--o{ auth_sessions : "has devices"
  users ||--o{ password_reset_tokens : ""
  users ||--o{ device_tokens : "FCM"
  users ||--o{ customer_addresses : ""
  users ||--o{ loyalty_transactions : ""
  users ||--o{ user_roles : ""
  roles ||--o{ user_roles : ""
  branches ||--o{ user_roles : "optional scope"
  roles ||--o{ role_permissions : ""
  permissions ||--o{ role_permissions : ""
  users ||--o| staff_profiles : "is staff"
  users ||--o{ users : "referred"

  users {
    uuid id PK
    enum type "CUSTOMER STAFF ADMIN"
    enum status
    citext email UK
    varchar phone UK "E.164"
    text password_hash "argon2id"
    varchar referral_code UK
    int loyalty_balance
    timestamptz deleted_at
  }
  roles {
    uuid id PK
    varchar code UK "OWNER CASHIER ..."
    bool is_system
  }
  permissions {
    uuid id PK
    varchar code UK "orders.update_status"
    varchar module
  }
  user_roles {
    uuid id PK
    uuid user_id FK
    uuid role_id FK
    uuid branch_id FK "NULL = all branches"
  }
  auth_sessions {
    uuid id PK
    text refresh_token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
  }
  otp_codes {
    uuid id PK
    text target
    enum purpose
    text code_hash
    int attempts
  }
```

## 2. Catalogue

```mermaid
erDiagram
  categories ||--o{ categories : "subcategories"
  categories ||--o{ products : ""
  tax_rates ||--o{ products : ""
  products ||--o{ product_images : ""
  products ||--|{ product_variants : "at least one"
  products ||--o{ product_addons : ""
  products ||--o{ product_availability : "per branch"
  branches ||--o{ product_availability : ""
  products ||--o{ product_recipes : ""
  products ||--o{ customer_reviews : ""
  users ||--o{ customer_reviews : ""
  order_items ||--o| customer_reviews : "verified purchase"
  users }o--o{ products : "wishlist_items"
  product_variants ||--o| inventory_items : "if stock tracked"

  categories {
    uuid id PK
    uuid parent_id FK
    enum catalog_type "FOOD BAKERY"
    text slug UK
    int display_order
    text banner_url
  }
  products {
    uuid id PK
    uuid category_id FK
    uuid tax_rate_id FK
    text slug UK
    enum diet_type "VEG EGG NON_VEG"
    enum kitchen_station
    int prep_time_minutes
    bool is_custom_cake
    int max_qty_per_order
  }
  product_variants {
    uuid id PK
    uuid product_id FK
    varchar sku UK
    varchar barcode UK
    decimal mrp
    decimal selling_price
    bool track_stock
  }
  product_addons {
    uuid id PK
    uuid product_id FK
    decimal price
  }
  cake_options {
    uuid id PK
    enum type "FLAVOUR WEIGHT EGG SHAPE DESIGN"
    decimal price_adjustment
    decimal price_per_kg
  }
  banners {
    uuid id PK
    enum placement
    timestamptz starts_at
    timestamptz ends_at
  }
```

## 3. Cart, orders, payments, coupons

```mermaid
erDiagram
  users ||--o{ carts : ""
  carts ||--o{ cart_items : ""
  product_variants ||--o{ cart_items : ""
  users ||--o{ orders : "customer"
  branches ||--o{ orders : ""
  customer_addresses ||--o{ orders : ""
  delivery_time_slots ||--o{ orders : ""
  coupons ||--o{ orders : ""
  staff_profiles ||--o{ orders : "assigned"
  orders ||--|{ order_items : ""
  product_variants ||--o{ order_items : ""
  order_items ||--o{ order_item_addons : ""
  order_items ||--o| custom_cake_details : ""
  orders ||--o{ order_status_history : ""
  orders ||--o{ payments : ""
  payments ||--o{ refunds : ""
  orders ||--o{ refunds : ""
  orders ||--o{ invoices : ""
  coupons ||--o{ coupon_usages : ""
  orders ||--o| coupon_usages : ""
  coupons }o--o{ products : "coupon_products"
  coupons }o--o{ categories : "coupon_categories"

  orders {
    uuid id PK
    varchar order_number UK
    uuid branch_id FK
    uuid customer_id FK
    enum status
    enum payment_status
    enum fulfillment_type "DELIVERY PICKUP"
    jsonb delivery_address "snapshot"
    timestamptz scheduled_for
    decimal subtotal
    decimal discount_total
    decimal taxable_amount
    decimal cgst_total
    decimal sgst_total
    decimal igst_total
    decimal delivery_charge
    decimal grand_total
    text idempotency_key UK
    int version "optimistic lock"
  }
  order_items {
    uuid id PK
    uuid order_id FK
    text product_name "snapshot"
    decimal unit_price
    decimal tax_rate
    decimal line_total
    decimal unit_cost "COGS"
  }
  payments {
    uuid id PK
    uuid order_id FK
    enum provider
    enum status
    decimal amount
    text razorpay_order_id UK
    text razorpay_payment_id UK
    bool signature_verified
  }
  payment_webhook_events {
    uuid id PK
    text event_id UK "with provider"
    timestamptz processed_at
  }
  coupons {
    uuid id PK
    citext code UK
    enum discount_type
    decimal discount_value
    decimal max_discount
    decimal min_order_value
    int usage_limit_total
    int usage_limit_per_user
    bool first_order_only
  }
  invoices {
    uuid id PK
    varchar invoice_number "UK per branch"
    enum type
    decimal total_amount
  }
```

## 4. POS

```mermaid
erDiagram
  branches ||--o{ pos_terminals : ""
  pos_terminals ||--o{ pos_sessions : "one OPEN at a time"
  staff_profiles ||--o{ pos_sessions : "opened / closed by"
  pos_sessions ||--o{ pos_sales : ""
  pos_sessions ||--o{ cash_movements : ""
  staff_profiles ||--o{ pos_sales : "cashier"
  users ||--o{ pos_sales : "customer (optional)"
  pos_sales ||--|{ pos_sale_items : ""
  pos_sales ||--o{ pos_payments : "split tenders"
  pos_sales ||--o{ refunds : ""
  pos_sales ||--o{ invoices : ""
  pos_sales ||--o{ kitchen_tickets : ""

  pos_sessions {
    uuid id PK
    enum status "OPEN CLOSED"
    decimal opening_cash
    decimal expected_cash
    decimal counted_cash
    decimal cash_variance
    jsonb closing_summary
  }
  pos_sales {
    uuid id PK
    varchar bill_number "UK per branch, gap free"
    enum status "HELD COMPLETED CANCELLED REFUNDED"
    decimal grand_total
    uuid cancel_authorized_by_id
    text idempotency_key UK
  }
  pos_payments {
    uuid id PK
    enum method "CASH UPI CARD ..."
    decimal amount
  }
  cash_movements {
    uuid id PK
    enum type
    decimal amount "signed"
  }
```

## 5. Inventory and purchasing

```mermaid
erDiagram
  inventory_items ||--o| ingredients : "raw material"
  inventory_items ||--o{ stock_levels : "per branch"
  inventory_items ||--o{ stock_batches : ""
  inventory_items ||--o{ stock_movements : "ledger"
  stock_batches ||--o{ stock_movements : ""
  branches ||--o{ stock_levels : ""
  branches ||--o{ stock_transfers : "from / to"
  stock_transfers ||--|{ stock_transfer_items : ""
  suppliers ||--o{ ingredients : "default supplier"
  suppliers ||--o{ purchase_orders : ""
  purchase_orders ||--|{ purchase_order_items : ""
  purchase_orders ||--o{ goods_receipts : ""
  goods_receipts ||--|{ goods_receipt_items : ""
  goods_receipt_items ||--o{ stock_batches : "creates"
  goods_receipts ||--o{ purchase_invoices : ""
  suppliers ||--o{ purchase_invoices : ""
  suppliers ||--o{ supplier_payments : ""
  supplier_payments ||--o{ supplier_payment_allocations : ""
  purchase_invoices ||--o{ supplier_payment_allocations : ""

  inventory_items {
    uuid id PK
    enum kind "FINISHED RAW PACKAGING"
    varchar sku UK
    enum unit
    decimal reorder_level
    uuid product_variant_id FK "UK"
    bool is_perishable
  }
  stock_levels {
    uuid id PK
    decimal quantity_on_hand "CHECK >= 0"
    decimal quantity_reserved
    int version
  }
  stock_batches {
    uuid id PK
    varchar batch_number
    timestamptz expires_at
    decimal quantity_remaining
  }
  stock_movements {
    uuid id PK
    enum type
    decimal quantity "signed"
    decimal balance_after
    varchar reference_type
    uuid reference_id
    text idempotency_key UK "no double deduction"
  }
  purchase_invoices {
    uuid id PK
    text invoice_number "UK per supplier"
    decimal total_amount
    decimal amount_paid
    enum status
  }
```

## 6. Production and kitchen

```mermaid
erDiagram
  products ||--o{ product_recipes : "versioned"
  product_recipes ||--|{ recipe_ingredients : ""
  ingredients ||--o{ recipe_ingredients : ""
  branches ||--o{ production_orders : ""
  staff_profiles ||--o{ production_orders : "assigned"
  production_orders ||--|{ production_order_items : ""
  product_recipes ||--o{ production_order_items : "locked version"
  order_items ||--o{ production_order_items : "custom cake"
  production_order_items ||--o{ production_batches : "output"
  production_batches ||--o| stock_batches : "finished goods"
  production_order_items ||--o{ production_ingredient_usage : "standard vs actual"
  production_order_items ||--o{ production_wastage : ""
  orders ||--o{ kitchen_tickets : "per station"
  kitchen_tickets ||--|{ kitchen_ticket_items : ""

  product_recipes {
    uuid id PK
    int version
    decimal yield_quantity
    bool is_active "one active per variant"
    timestamptz approved_at
  }
  recipe_ingredients {
    uuid id PK
    decimal quantity
    decimal wastage_percent
  }
  production_orders {
    uuid id PK
    varchar production_number UK
    date scheduled_date
    enum priority
    enum status "PLANNED to READY_FOR_SALE"
  }
  production_batches {
    uuid id PK
    varchar batch_number UK
    decimal quantity
    timestamptz expires_at
    decimal unit_cost
  }
  kitchen_tickets {
    uuid id PK
    enum station "FOOD_KITCHEN BAKERY BEVERAGE"
    enum status
    enum priority
    timestamptz due_at
  }
```

## 7. Staff, business settings, notifications, audit

```mermaid
erDiagram
  staff_profiles ||--o{ staff_shifts : ""
  staff_profiles ||--o{ staff_attendance : "one per day"
  staff_shifts ||--o{ staff_attendance : ""
  staff_profiles ||--o{ staff_tasks : "assignee / creator"
  branches ||--o{ staff_profiles : "home branch"
  branches ||--o{ business_hours : ""
  branches ||--o{ branch_holidays : ""
  branches ||--o{ delivery_charge_rules : ""
  branches ||--o{ delivery_time_slots : ""
  branches ||--o{ document_sequences : ""
  branches ||--o{ expenses : ""
  expense_categories ||--o{ expenses : ""
  users ||--o{ notifications : ""
  users ||--o{ audit_logs : "actor"

  business_settings {
    uuid id PK
    text business_name
    varchar gstin
    text fssai_license_no
    jsonb invoice_config
    jsonb notification_config
    jsonb payment_config "no secrets"
  }
  branches {
    uuid id PK
    varchar code UK
    varchar state_code "GST place of supply"
    decimal delivery_radius_km
    decimal min_order_value
  }
  document_sequences {
    uuid id PK
    enum document_type
    varchar financial_year
    int next_value
  }
  audit_logs {
    uuid id PK
    varchar action
    varchar entity_type
    jsonb before
    jsonb after
  }
```
