# Rule 09: Database Safety

## NEVER Run `db:reset`

**`npm run db:reset` is STRICTLY FORBIDDEN.** This command deletes `.wrangler/` which wipes ALL data — jobs, appointments, call history, everything. Real user-booked data is lost permanently.

## Schema Changes: Use Migrations

When you need to add columns, modify tables, or change schema:

1. **Create a migration file** in `api/schemas/migrations/` with timestamp naming:
   ```
   api/schemas/migrations/YYYY-MM-DD_description.sql
   ```

2. **Use ALTER TABLE**, not DROP/CREATE:
   ```sql
   -- Good: Migration
   ALTER TABLE jobs ADD COLUMN lead_score INTEGER DEFAULT NULL;

   -- FORBIDDEN: Recreating tables
   DROP TABLE jobs;
   CREATE TABLE jobs (...);
   ```

3. **Run the migration** against the existing DB:
   ```bash
   npx wrangler d1 execute home-services-db --local --file=schemas/migrations/2026-03-17_add-lead-score.sql
   ```

## Seeding New Data

To add seed data (e.g., test appointments), write an **additive SQL file** and execute it — never wipe and reseed:

```bash
npx wrangler d1 execute home-services-db --local --file=schemas/seed-additional-data.sql
```

## Summary

| Action | Allowed? |
|--------|----------|
| `npm run db:reset` | NEVER |
| `rm -rf .wrangler` | NEVER |
| `ALTER TABLE` migration | YES |
| Additive `INSERT` seeds | YES |
| `DROP TABLE` | NEVER (without explicit user approval) |
