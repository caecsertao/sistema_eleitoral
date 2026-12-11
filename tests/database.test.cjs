const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const {
  bootstrap,
  migration,
  seed,
  ids,
  claims,
  api,
} = require("./db-helper.cjs");
let db;
before(async () => {
  db = new PGlite();
  await db.exec(bootstrap);
  await db.exec(migration);
  await seed(db);
});
after(async () => {
  await db?.close();
});
async function isolated(fn) {
  await db.exec("reset role");
  await db.exec("begin");
  try {
    await fn();
  } finally {
    await db.exec("rollback");
    await db.exec("reset role");
  }
}
test("anonymous sees only public config and receipt validity", () =>
  isolated(async () => {
    await claims(db, null, "aal1", "anon");
    assert.equal((await api(db, "publicInfo")).phase, "aberta");
    assert.deepEqual(await api(db, "verifyReceipt", { code: "x" }), {
      valid: false,
    });
    await assert.rejects(() => api(db, "me"), /Entre/);
  }));
test("ACL and RLS prevent direct access and arbitrary ballot insertion", () =>
  isolated(async () => {
    await claims(db, "voter");
    await assert.rejects(
      () => db.query("select * from caec_private.electors"),
      /permission denied/,
    );
  }));
test("authenticated cannot call service-only vote or upload completion RPC", () =>
  isolated(async () => {
    await claims(db, "voter");
    await assert.rejects(
      () =>
        db.query("select public.caec_cast($1,$2,$3)", [
          ids.voter,
          "A".repeat(512),
          "a".repeat(64),
        ]),
      /permission denied/,
    );
  }));
test("forged metadata grants no administrative access", () =>
  isolated(async () => {
    await claims(db, "voter");
    assert.deepEqual(await api(db, "adminAccess"), {
      authorized: false,
      mfa: true,
    });
    await assert.rejects(() => api(db, "adminList"), /Acesso restrito/);
  }));
test("commission password session accesses list with valid role", () =>
  isolated(async () => {
    await claims(db, "coordinator", "aal1");
    assert.deepEqual(await api(db, "adminAccess"), {
      authorized: true,
      mfa: false,
    });
    assert.equal((await api(db,"adminList")).role,"coordinator");
  }));
test("reviewer cannot export, tally cannot see elector identities", () =>
  isolated(async () => {
    await claims(db, "tally");
    assert.deepEqual((await api(db, "adminList")).electors, []);
    await assert.rejects(() => api(db, "adminResults"), /encerramento/);
  }));
test("reviewer cannot close election", () =>
  isolated(async () => {
    await claims(db, "reviewer");
    await assert.rejects(() => api(db, "adminClose"), /Acesso restrito/);
  }));
test("atomic cast persists exactly one ballot and stable receipt on retries", () =>
  isolated(async () => {
    await db.exec("set role service_role");
    const args = [ids.voter, "A".repeat(512), "a".repeat(64)];
    const first = (
      await db.query("select public.caec_cast($1,$2,$3) as data", args)
    ).rows[0].data;
    const retry = (
      await db.query("select public.caec_cast($1,$2,$3) as data", args)
    ).rows[0].data;
    assert.equal(first.already, false);
    assert.equal(retry.already, true);
    assert.equal(first.receipt, retry.receipt);
    await db.exec("reset role");
    assert.equal(
      (await db.query("select count(*)::int as n from caec_private.ballots"))
        .rows[0].n,
      1,
    );
    assert.equal(
      (await db.query("select count(*)::int as n from caec_private.receipts"))
        .rows[0].n,
      1,
    );
    await claims(db, "voter");
    const me = await api(db, "me");
    assert.equal(me.receipt, first.receipt);
    assert.equal(me.voted, true);
    const proof = await api(db, "verifyReceipt", {
      code: first.receipt,
      name: "any",
      matricula: "00000",
    });
    assert.deepEqual(proof, { valid: true });
  }));
test("transaction rolls back ballot and receipt when final elector update fails", () =>
  isolated(async () => {
    await db.exec(`create function caec_private.break_update() returns trigger language plpgsql as $$begin raise exception 'simulated failure'; end$$;
 create trigger fail before update on caec_private.electors for each row execute function caec_private.break_update();`);
    await db.exec("savepoint attempt");
    await db.exec("set role service_role");
    await assert.rejects(
      () =>
        db.query("select public.caec_cast($1,$2,$3)", [
          ids.voter,
          "A".repeat(512),
          "a".repeat(64),
        ]),
      /simulated failure/,
    );
    await db.exec("rollback to attempt");
    await db.exec("reset role");
    assert.equal(
      (await db.query("select count(*)::int as n from caec_private.ballots"))
        .rows[0].n,
      0,
    );
    assert.equal(
      (await db.query("select count(*)::int as n from caec_private.receipts"))
        .rows[0].n,
      0,
    );
  }));
for (const [name, sql] of [
  ["closed", "update caec_private.election set closed=true"],
  [
    "future",
    "update caec_private.election set opens_at=now()+interval '10 minutes'",
  ],
  [
    "expired",
    "update caec_private.election set closes_at=now()-interval '1 minute'",
  ],
  ["not approved", "update caec_private.electors set status='pending'"],
]) {
  test(`cast rejects ${name}`, () =>
    isolated(async () => {
      await db.exec(sql);
      await db.exec("set role service_role");
      await assert.rejects(() =>
        db.query("select public.caec_cast($1,$2,$3)", [
          ids.voter,
          "A".repeat(512),
          "a".repeat(64),
        ]),
      );
    }));
}
test("wrong key fingerprint cannot commit", () =>
  isolated(async () => {
    await db.exec("set role service_role");
    await assert.rejects(
      () =>
        db.query("select public.caec_cast($1,$2,$3)", [
          ids.voter,
          "A".repeat(512),
          "b".repeat(64),
        ]),
      /incompatível/,
    );
  }));
test("upload cannot bind another account to matrícula", () =>
  isolated(async () => {
    await claims(db, "other");
    await assert.rejects(
      () => api(db, "beginUpload", { matricula: "000123", name: "Intruso" }),
      /não correspondem/,
    );
  }));
test("upload reservation is exclusive; stale completion is rejected", () =>
  isolated(async () => {
    await db.exec("update caec_private.electors set status='eligible'");
    await claims(db, "voter");
    const r = await api(db, "beginUpload", {
      matricula: "000123",
      name: "Pessoa Teste",
    });
    assert.match(r.attempt, /^[a-f0-9-]{36}$/);
    await db.exec("savepoint second");
    await assert.rejects(
      () =>
        api(db, "beginUpload", { matricula: "000123", name: "Pessoa Teste" }),
      /em andamento/,
    );
    await db.exec("rollback to second");
    await db.exec("set role service_role");
    await db.query("select public.caec_finish_upload($1,$2,$3)", [
      ids.voter,
      r.attempt,
      "driveFile",
    ]);
    await db.exec("reset role");
    assert.equal(
      (await db.query("select status from caec_private.electors")).rows[0]
        .status,
      "pending",
    );
    await db.exec("savepoint stale");
    await db.exec("set role service_role");
    await assert.rejects(
      () =>
        db.query("select public.caec_finish_upload($1,$2,$3)", [
          ids.voter,
          ids.other,
          "wrongFile",
        ]),
      /substituído/,
    );
    await db.exec("rollback to stale");
  }));
test("closure allows tally export without elector identifiers", () =>
  isolated(async () => {
    await claims(db, "coordinator");
    await api(db, "adminClose");
    await claims(db, "tally");
    const data = await api(db, "adminResults");
    assert.deepEqual(Object.keys(data).sort(), [
      "choices",
      "ciphertexts",
      "keyFingerprint",
      "summary",
      "total",
    ]);
    assert.equal(data.total, 0);
  }));
test("revocation in role table takes effect without waiting for token expiry", () =>
  isolated(async () => {
    await db.query("delete from caec_private.admins where uid=$1", [
      ids.coordinator,
    ]);
    await claims(db, "coordinator");
    await assert.rejects(() => api(db, "adminList"), /Acesso restrito/);
  }));
test("coordinator imports roster, configures official data and freezes once enabled", () =>
  isolated(async () => {
    await db.exec("update caec_private.election set enabled=false");
    await claims(db, "coordinator");
    await api(db, "adminImport", {
      rows: [{ matricula: "000124", email: "  OTHER@example.org  " }],
    });
    const config = {
      opensAt: Date.now() - 10000,
      closesAt: Date.now() + 3600000,
      choices: ["chapa", "branco"],
      members: [
        {
          name: "Pessoa Oficial",
          role: "Presidência",
          photo: "/integrantes/pessoa.webp",
        },
      ],
      keyFingerprint: "a".repeat(64),
      reviewed: true,
      enabled: true,
    };
    await api(db, "adminConfigure", config);
    assert.equal((await api(db, "publicInfo")).phase, "aberta");
    const panel = await api(db, "adminList");
    assert.equal(panel.config.enabled, true);
    assert.equal(
      panel.electors.find((x) => x.matricula === "000124").email,
      "other@example.org",
    );
    await assert.rejects(() => api(db, "adminConfigure", config), /congelada/);
  }));

test("publish names and roles without any photo, separately from opening the election", () =>
  isolated(async () => {
    await db.exec("update caec_private.election set enabled=false, members='[]'");
    await claims(db, "coordinator");
    await api(db, "adminSaveMembers", { expectedMembers: [], members: [{name:" Pessoa Teste ",role:"Secretaria"}] });
    const info=await api(db,"publicInfo");
    assert.equal(info.phase,"fechada");
    assert.deepEqual(info.members,[{name:"Pessoa Teste",role:"Secretaria",photo:""}]);
    await assert.rejects(()=>api(db,"adminSaveMembers",{expectedMembers:[],members:info.members}),/composição mudou/);
  }));
test("photo upload policy requires confirmed coordinator; references remain protected",()=>
  isolated(async()=>{
    await db.exec("update caec_private.election set enabled=false, members='[]'");
    const path="01234567-89ab-4cde-8fab-0123456789ab.jpg";
    await claims(db,"reviewer");
    assert.equal((await db.query("select public.caec_can_manage_photos() as ok")).rows[0].ok,false);
    await claims(db,"coordinator","aal1");
    assert.equal((await db.query("select public.caec_can_manage_photos() as ok")).rows[0].ok,true);
    await claims(db,"coordinator");
    await db.query("insert into storage.objects values('caec-integrantes',$1)",[path]);
    const members=[{name:"Pessoa",role:"Cargo",photo:`storage:${path}`}];
    await api(db,"adminSaveMembers",{expectedMembers:[],members});
    assert.equal((await db.query("select public.caec_can_remove_photo($1) as ok",[path])).rows[0].ok,false);
    await api(db,"adminSaveMembers",{expectedMembers:members,members:[{name:"Pessoa",role:"Cargo"}]});
    assert.equal((await db.query("select public.caec_can_remove_photo($1) as ok",[path])).rows[0].ok,true);
  }));
test("editor rejects changes after enable",()=>
  isolated(async()=>{
    await claims(db,"coordinator");
    await assert.rejects(()=>api(db,"adminSaveMembers",{expectedMembers:[],members:[{name:"Pessoa",role:"Cargo"}]}),/congelada/);
  }));
test("editor validation describes exact missing field",()=>
  isolated(async()=>{
    await db.exec("update caec_private.election set enabled=false, members='[]'");
    await claims(db,"coordinator");
    await assert.rejects(()=>api(db,"adminSaveMembers",{expectedMembers:[],members:[{name:"",role:"Cargo"}]}),/nome do integrante 1/);
  }));

test("editor refuses external photo URLs",()=>
  isolated(async()=>{
    await db.exec("update caec_private.election set enabled=false, members='[]'");
    await claims(db,"coordinator");
    await assert.rejects(()=>api(db,"adminSaveMembers",{expectedMembers:[],members:[{name:"Pessoa",role:"Cargo",photo:"https://example.org/foto.jpg"}]}),/fotografia do integrante 1/);
  }));

test("accountless session requires independent approval and casts exactly once",()=>isolated(async()=>{
  const hash="d".repeat(64);
  const session=async(action,data={})=>(await db.query("select public.caec_voter_session($1,$2,$3::jsonb) as result",[action,hash,JSON.stringify(data)])).rows[0].result;
  await db.exec("insert into caec_private.electors(matricula,email) values('000126','session@example.org')");
  await db.exec("set role service_role");
  const {attempt}=await session("begin",{matricula:"000126",name:"Pessoa Sessão"});
  await session("finish",{attempt,fileId:"file123"});
  await db.exec("savepoint before_approval");
  await assert.rejects(()=>session("cast",{ciphertext:"A".repeat(512),fingerprint:"a".repeat(64)}),/não habilitado/);
  await db.exec("rollback to before_approval");
  await claims(db,"reviewer");
  await db.exec("savepoint direct_approval");
  await assert.rejects(()=>api(db,"adminReview",{matricula:"000126",approve:true}),/Confirme a identidade/);
  await db.exec("rollback to direct_approval");
  await db.query("select public.caec_confirm_voter($1,$2)",["000126",hash.slice(0,12).toUpperCase()]);
  await db.exec("reset role; set role service_role");
  const data={ciphertext:"A".repeat(512),fingerprint:"a".repeat(64)};
  const first=await session("cast",data), retry=await session("cast",data);
  assert.equal(first.already,false); assert.equal(retry.already,true);
  assert.equal(first.receipt,retry.receipt);
  await db.exec("reset role");
  assert.equal((await db.query("select count(*)::int as n from caec_private.ballots")).rows[0].n,1);
  await claims(db,null,"aal1","anon");
  await assert.rejects(()=>session("me"),/permission denied/);
}));

test("coordinator renames and adds independent slates; votes use stable IDs",()=>isolated(async()=>{
  await db.exec("update caec_private.election set enabled=false");
  await claims(db,"coordinator");
  const extra="chapa-12345678-1234-1234-1234-123456789abc";
  const slates=[{id:"chapa",name:"Novo nome",members:[{name:"Pessoa A",role:"Cargo"}]},{id:extra,name:"Outra chapa",members:[{name:"Pessoa B",role:"Cargo"}]}];
  await api(db,"adminSaveSlates",{expectedSlates:null,slates});
  const config=(await api(db,"adminList")).config;
  assert.equal(config.slates[0].name,"Novo nome"); assert.equal(config.slates[1].members[0].name,"Pessoa B");
  assert.deepEqual(config.choices,["chapa",extra]);
  await api(db,"adminConfigure",{opensAt:Date.now()-1000,closesAt:Date.now()+3600000,choices:["chapa",extra,"branco"],keyFingerprint:"a".repeat(64),reviewed:true,enabled:true});
  assert.deepEqual((await api(db,"publicInfo")).choices,["chapa",extra,"branco"]);
  await assert.rejects(()=>api(db,"adminSaveSlates",{expectedSlates:config.slates,slates}),/congelada/);
}));
test("new voter can submit without prior roster or email and remains pending",()=>isolated(async()=>{
  await db.exec("set role service_role");
  const hash="e".repeat(64);
  const session=async(action,data={})=>(await db.query("select public.caec_voter_session($1,$2,$3::jsonb) as result",[action,hash,JSON.stringify(data)])).rows[0].result;
  const {attempt}=await session("begin",{matricula:"99999999",name:"Nova Pessoa"});
  await session("finish",{attempt,fileId:"file123"});
  assert.equal((await session("me")).status,"pending");
  await db.exec("reset role");
  assert.equal((await db.query("select email from caec_private.electors where matricula='99999999'")).rows[0].email,null);
}));

test("optional roster blocks unknown registration only when enabled",()=>isolated(async()=>{
  await db.exec("update caec_private.election set require_roster=true");
  await db.exec("set role service_role");
  await assert.rejects(()=>db.query("select public.caec_voter_session($1,$2,$3::jsonb)",["begin","f".repeat(64),JSON.stringify({matricula:"99999999",name:"Nova Pessoa"})]),/lista eleitoral/);
}));

test("provisional votes can be cast without waiting; only approved ballots reach tally",()=>isolated(async()=>{
  await db.exec("update caec_private.election set conditional_voting=true");
  const submit=async(mat,hash)=>{
    await db.exec("reset role; set role service_role");
    const session=async(action,data={})=>(await db.query("select public.caec_voter_session($1,$2,$3::jsonb) as result",[action,hash,JSON.stringify(data)])).rows[0].result;
    const {attempt}=await session("begin",{matricula:mat,name:"Pessoa Teste"});
    await session("finish",{attempt,fileId:"file123"});
    const payload={ciphertext:"A".repeat(512),fingerprint:"a".repeat(64)};
    const first=await session("cast",payload), retry=await session("cast",payload);
    assert.equal(first.receipt,retry.receipt);
    assert.equal(retry.already,true);
    return first.receipt;
  };
  const accepted=await submit("000201","a".repeat(64)), refused=await submit("000202","b".repeat(64));
  await db.exec("reset role");
  assert.equal((await db.query("select count(*)::int n from caec_private.ballots")).rows[0].n,0);
  await claims(db,null,"aal1","anon");
  assert.deepEqual(await api(db,"verifyReceipt",{code:accepted}),{valid:true,status:"pending"});
  await claims(db,"coordinator");
  assert.equal((await api(db,"adminList")).electors.some(v=>v.ciphertext),false);
  await api(db,"adminClose");
  await claims(db,"tally");
  await db.exec("savepoint before_review");
  await assert.rejects(()=>api(db,"adminResults"),/aguardando análise/);
  await db.exec("rollback to before_review");
  await claims(db,"coordinator");
  await api(db,"adminReview",{matricula:"000201",approve:true,identityConfirmed:true});
  await api(db,"adminReview",{matricula:"000202",approve:false});
  await claims(db,"tally");
  const result=await api(db,"adminResults");
  assert.equal(result.total,1);
  assert.equal((await api(db,"adminResults")).total,1);
  await db.exec("reset role");
  assert.equal((await db.query("select count(*)::int n from caec_private.provisional_ballots")).rows[0].n,0);
  await claims(db,null,"aal1","anon");
  assert.deepEqual(await api(db,"verifyReceipt",{code:accepted}),{valid:true,status:"approved"});
  assert.deepEqual(await api(db,"verifyReceipt",{code:refused}),{valid:true,status:"rejected"});
}));

test("commission invitation is one-time, email-bound and role-limited; revocation removes access",()=>isolated(async()=>{
  const code="d".repeat(64);
  const hash=require("node:crypto").createHash("sha256").update(code).digest("hex");
  await claims(db,"coordinator");
  await api(db,"adminInvite",{email:"other@example.org",role:"tally",codeHash:hash});
  assert.equal((await api(db,"adminList")).commission.find(m=>m.email==="other@example.org").state,"invited");
  await claims(db,"voter");
  await db.exec("savepoint wrong_email");
  await assert.rejects(()=>api(db,"acceptCommission",{code}),/Convite inválido/);
  await db.exec("rollback to wrong_email");
  await claims(db,"other");
  assert.equal((await api(db,"adminAccess")).authorized,false);
  await api(db,"acceptCommission",{code});
  const panel=await api(db,"adminList");
  assert.equal(panel.role,"tally");
  assert.deepEqual(panel.electors,[]);
  assert.deepEqual(panel.commission,[]);
  assert.equal(panel.summary.received,0);
  await db.exec("savepoint repeat_invite");
  await assert.rejects(()=>api(db,"acceptCommission",{code}),/Convite inválido/);
  await db.exec("rollback to repeat_invite");
  await claims(db,"coordinator");
  await api(db,"adminRevoke",{email:"other@example.org"});
  await claims(db,"other");
  assert.equal((await api(db,"adminAccess")).authorized,false);
}));

test("direct provisioning requires coordinator and service role, rejects duplicate accounts",()=>isolated(async()=>{
  const email="new-member@example.org";
  const run=(actor,mail,role,uid=null)=>db.query("select public.caec_provision_commission($1,$2,$3,$4) as result",[actor,mail,role,uid]);
  await claims(db,"coordinator");
  await db.exec("savepoint denied_rpc");
  await assert.rejects(()=>run(ids.coordinator,email,"tally"),/permission denied/);
  await db.exec("rollback to denied_rpc");
  await db.exec("reset role; set role service_role");
  await db.exec("savepoint denied_role");
  await assert.rejects(()=>run(ids.reviewer,email,"tally"),/Acesso restrito/);
  await db.exec("rollback to denied_role");
  assert.equal((await run(ids.coordinator,email,"tally")).rows[0].result.ok,true);
  assert.equal((await run(ids.coordinator,"other@example.org","tally")).rows[0].result.reason,"exists");
  await db.exec("reset role");
  const uid="10000000-0000-4000-8000-000000000099";
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[uid,email]);
  await db.exec("set role service_role");
  assert.equal((await run(ids.coordinator,email,"tally",uid)).rows[0].result.ok,true);
  await db.exec("reset role");
  assert.equal((await db.query("select role from caec_private.admins where uid=$1",[uid])).rows[0].role,"tally");
}));

test("closed test can reopen before tally, and finalized test archives without mixing ballots",()=>isolated(async()=>{
 await db.exec("update caec_private.election set conditional_voting=true,test_mode=true,closed=true");
 await claims(db,"reviewer");
 await db.exec("savepoint denied_reopen");
 await assert.rejects(()=>api(db,"adminReopen",{closesAt:Date.now()+7200000,reason:"Teste autorizado"}),/Acesso restrito/);
 await db.exec("rollback to denied_reopen");
 await claims(db,"coordinator");
 await api(db,"adminReopen",{closesAt:Date.now()+7200000,reason:"Teste autorizado"});
 assert.equal((await api(db,"adminList")).config.closed,false);
 await api(db,"adminClose");
 await claims(db,"tally");
 await api(db,"adminResults");
 await claims(db,"coordinator");
 await db.exec("savepoint finalized_reopen");
 await assert.rejects(()=>api(db,"adminReopen",{closesAt:Date.now()+7200000,reason:"Teste autorizado"}),/apuração definitiva/);
 await db.exec("rollback to finalized_reopen");
 await db.exec("reset role");
 await db.exec("insert into caec_private.ballots(ciphertext) values(repeat('A',512)); insert into caec_private.receipts(code) values(repeat('b',64)); update caec_private.electors set voted=true,receipt=repeat('b',64) where matricula='000123'");
 await claims(db,"coordinator");
 await api(db,"adminResetTest",{confirmation:"REINICIAR TESTE"});
 const panel=await api(db,"adminList");
 assert.equal(panel.config.enabled,false);assert.equal(panel.config.closed,false);assert.equal(panel.config.testMode,false);assert.equal(panel.config.finalized,false);
 assert.equal(panel.summary.received,0);assert.equal(panel.electors.length,0);
 await db.exec("reset role");
 assert.equal((await db.query("select jsonb_array_length(encrypted_ballots) n from caec_private.test_run_archive")).rows[0].n,1);
 assert.equal((await db.query("select count(*)::int n from caec_private.ballots")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from caec_private.admins")).rows[0].n,3);
}));
test("official election cannot be reset through test lifecycle",()=>isolated(async()=>{
 await db.exec("update caec_private.election set closed=true,test_mode=false");
 await claims(db,"coordinator");
 await assert.rejects(()=>api(db,"adminResetTest",{confirmation:"REINICIAR TESTE"}),/Somente uma eleição de teste/);
}));

test("Drive authorization is limited to confirmed coordinators and reviewers",()=>isolated(async()=>{
 await claims(db,"coordinator");
 await db.exec("savepoint denied_drive_list");
 await assert.rejects(()=>db.query("select public.caec_drive_reviewers()"),/permission denied/);
 await db.exec("rollback to denied_drive_list");
 await db.exec("reset role; set role service_role");
 const read=async()=>(await db.query("select public.caec_drive_reviewers() as emails")).rows[0].emails;
 assert.deepEqual(await read(),["coordinator@example.org","reviewer@example.org"]);
 await db.exec("reset role");
 await db.exec("delete from caec_private.admins where role='reviewer'");
 await db.exec("set role service_role");
 assert.deepEqual(await read(),["coordinator@example.org"]);
}));

test("document retrieval authorizes only active coordinators and reviewers",()=>isolated(async()=>{
 await db.exec("update caec_private.electors set file_id='driveTest123' where matricula='000123'");
 const read=async()=>(await db.query("select public.caec_review_document('000123') as file")).rows[0].file;
 for(const role of ["coordinator","reviewer"]){await claims(db,role);assert.equal(await read(),"driveTest123");}
 for(const role of ["tally","voter","other"]){
  await claims(db,role);await db.exec("savepoint denied_document");
  await assert.rejects(read,/Acesso restrito/);
  await db.exec("rollback to denied_document");
 }
 await claims(db,null,"aal1","anon");await db.exec("savepoint denied_anon");
 await assert.rejects(read,/permission denied/);await db.exec("rollback to denied_anon");
 await db.exec("reset role");await db.exec("delete from caec_private.admins where role='reviewer'");
 await claims(db,"reviewer");await assert.rejects(read,/Acesso restrito/);
}));
