-- Counter returns record which bill lines came back (so a line can't be returned twice) and the credit note number.
ALTER TABLE "refunds" ADD COLUMN "items" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "refunds" ADD COLUMN "credit_note_number" VARCHAR(24);

-- One open shift per cashier (one per till already exists).
CREATE UNIQUE INDEX "pos_sessions_one_open_per_cashier" ON "pos_sessions" ("opened_by_id") WHERE "status" = 'OPEN';
