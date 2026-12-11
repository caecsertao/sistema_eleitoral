// Real, multi-connection PostgreSQL concurrency tests. Isolated disposable DB only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Client } = require("pg");
const { bootstrap, migration, seed, ids } = require("./db-helper.cjs");
test(
  "20 concurrent requests create one ballot; closure serializes with casts",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = new Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await owner.connect();
    const clients = [];
    try {
      // Deliberately fails if database is already initialized; never drops schemas.
      await owner.query(bootstrap);
      await owner.query(migration);
      await seed({
        query: (...a) => owner.query(...a),
        exec: (s) => owner.query(s),
      });
      for (let i = 0; i < 20; i++) {
        const c = new Client({
          connectionString: process.env.TEST_DATABASE_URL,
        });
        await c.connect();
        await c.query("set role service_role");
        clients.push(c);
      }
      const args = [ids.voter, "A".repeat(512), "a".repeat(64)];
      const results = await Promise.all(
        clients.map((c) =>
          c.query("select public.caec_cast($1,$2,$3) as data", args),
        ),
      );
      assert.equal(new Set(results.map((r) => r.rows[0].data.receipt)).size, 1);
      assert.equal(results.filter((r) => !r.rows[0].data.already).length, 1);
      assert.equal(
        (
          await owner.query(
            "select count(*)::int as n from caec_private.ballots",
          )
        ).rows[0].n,
        1,
      );
      assert.equal(
        (
          await owner.query(
            "select count(*)::int as n from caec_private.receipts",
          )
        ).rows[0].n,
        1,
      );
      await owner.query(
        "insert into caec_private.electors(matricula,email,uid,name,status) values('000124','other@example.org',$1,'Outra Pessoa','approved')",
        [ids.other],
      );
      await owner.query("begin");
      await owner.query("select * from caec_private.election for update");
      const blocked = clients[0].query("select public.caec_cast($1,$2,$3)", [
        ids.other,
        "A".repeat(512),
        "a".repeat(64),
      ]);
      // Attach rejection handler before commit releases lock.
      const rejected = assert.rejects(blocked, /fechada/);
      await owner.query("update caec_private.election set closed=true");
      await owner.query("commit");
      await rejected;
      assert.equal(
        (
          await owner.query(
            "select count(*)::int as n from caec_private.ballots",
          )
        ).rows[0].n,
        1,
      );
    } finally {
      await Promise.all(clients.map((c) => c.end()));
      await owner.end();
    }
  },
);
