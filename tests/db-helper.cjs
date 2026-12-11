const fs = require("node:fs");
const path = require("node:path");
const bootstrap = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets(id),name text,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,insert,delete on storage.objects to authenticated;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema public,auth to anon,authenticated,service_role;
grant execute on all functions in schema auth to anon,authenticated,service_role;
`;
const ids = {
  coordinator: "10000000-0000-4000-8000-000000000001",
  reviewer: "10000000-0000-4000-8000-000000000002",
  tally: "10000000-0000-4000-8000-000000000003",
  voter: "10000000-0000-4000-8000-000000000004",
  other: "10000000-0000-4000-8000-000000000005",
};
const migrationsDir = path.join(__dirname, "../supabase/migrations");
const migration = fs.readdirSync(migrationsDir).filter(f=>f.endsWith(".sql")).sort().map(f=>fs.readFileSync(path.join(migrationsDir,f),"utf8")).join("\n");
async function seed(db) {
  for (const [role, id] of Object.entries(ids))
    await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [
      id,
      `${role}@example.org`,
    ]);
  for (const r of ["coordinator", "reviewer", "tally"])
    await db.query("insert into caec_private.admins values($1,$2)", [
      ids[r],
      r,
    ]);
  await db.exec(
    `update caec_private.election set enabled=true,reviewed=true,opens_at=now()-interval '1 hour',closes_at=now()+interval '1 hour',key_fingerprint=repeat('a',64),members='[{"name":"Pessoa","role":"Cargo"}]';`,
  );
  await db.query(
    "insert into caec_private.electors(matricula,email,uid,name,status) values('000123','voter@example.org',$1,'Pessoa Teste','approved')",
    [ids.voter],
  );
}
async function claims(db, who, aal = "aal2", role = "authenticated") {
  await db.exec("reset role");
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
    [
      ids[who] || "",
      JSON.stringify({
        aal,
        user_metadata: { admin: true, role: "coordinator" },
      }),
    ],
  );
  await db.exec(`set role ${role}`);
}
async function api(db, action, data = {}) {
  return (
    await db.query("select public.caec_api($1,$2::jsonb) as data", [
      action,
      JSON.stringify(data),
    ])
  ).rows[0].data;
}
module.exports = { bootstrap, migration, seed, ids, claims, api };
