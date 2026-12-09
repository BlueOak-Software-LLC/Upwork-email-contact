import { type PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, createTestDb } from "./helpers/db";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

describe("private account row policies", () => {
  it("limits authenticated lead and lead-list reads to the current account", async () => {
    const accounts = await asService<{ id: string }>(
      db,
      `insert into auth.users (email, created_at)
       values ('first@example.com', '2025-01-01'), ('second@example.com', '2025-02-01')
       returning id`,
    );
    const [first, second] = accounts.rows.map((row) => row.id);
    await asService(
      db,
      `insert into public.leads (owner_id, dedupe_key, job_title, raw_payload)
       values ($1, 'first-job', 'First account job', '{}'::jsonb),
              ($2, 'second-job', 'Second account job', '{}'::jsonb)`,
      [first, second],
    );

    await db.query(
      `select set_config('request.jwt.claim.role', 'authenticated', false),
              set_config('request.jwt.claim.sub', $1, false)`,
      [first],
    );
    await db.exec("set role authenticated");
    try {
      const { rows } = await db.query<{ job_title: string }>(
        "select job_title from public.lead_list order by job_title",
      );
      expect(rows).toEqual([{ job_title: "First account job" }]);
      const { rows: updated } = await db.query<{ id: string }>(
        `update public.leads set job_title = 'Changed by first account'
         where dedupe_key = 'second-job' returning id`,
      );
      expect(updated).toEqual([]);
    } finally {
      await db.exec("reset role");
    }
  });

  it("assigns newly inserted leads to the authenticated user", async () => {
    const { rows } = await asService<{ id: string }>(
      db,
      "insert into auth.users (email) values ('owner@example.com') returning id",
    );
    const ownerId = rows[0]!.id;

    await db.query(
      `select set_config('request.jwt.claim.role', 'authenticated', false),
              set_config('request.jwt.claim.sub', $1, false)`,
      [ownerId],
    );
    await db.exec("set role authenticated");
    try {
      const { rows: inserted } = await db.query<{ owner_id: string }>(
        `insert into public.leads (dedupe_key, job_title, raw_payload)
         values ('owned-job', 'Owned job', '{}'::jsonb)
         returning owner_id`,
      );
      expect(inserted[0]?.owner_id).toBe(ownerId);
    } finally {
      await db.exec("reset role");
    }
  });
});
