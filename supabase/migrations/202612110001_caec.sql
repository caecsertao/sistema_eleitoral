begin;
revoke create on schema public from public,anon,authenticated;
create schema caec_private;
revoke all on schema caec_private from public, anon, authenticated;

create table caec_private.election (
 id boolean primary key default true check(id),
 enabled boolean not null default false, reviewed boolean not null default false,
 closed boolean not null default false,
 opens_at timestamptz, closes_at timestamptz,
 choices jsonb not null default '["chapa"]', members jsonb not null default '[]',
 key_fingerprint text,
 check(opens_at < closes_at),
 check(key_fingerprint is null or key_fingerprint ~ '^[a-f0-9]{64}$')
);
insert into caec_private.election(id) values(true);
create table caec_private.admins (
 uid uuid primary key references auth.users(id),
 role text not null check(role in ('coordinator','reviewer','tally'))
);
create table caec_private.electors (
 matricula text primary key check(matricula ~ '^[0-9]{5,20}$'),
 email text unique not null check(email=lower(btrim(email)) and length(email)<=254),
 uid uuid unique references auth.users(id), name text check(length(name) between 3 and 160),
 status text not null default 'eligible' check(status in ('eligible','uploading','pending','approved','rejected')),
 attempt uuid, upload_started timestamptz, file_id text,
 voted boolean not null default false, receipt text unique,
 check(voted=(receipt is not null))
);
-- No UID, matrícula, receipt, timestamp or foreign key in ballot rows.
create table caec_private.ballots (
 id uuid primary key default gen_random_uuid(),
 version integer not null default 2 check(version=2),
 ciphertext text not null check(length(ciphertext)=512)
);
create table caec_private.receipts (code text primary key check(length(code)=64));
create table caec_private.audit (
 id bigint generated always as identity primary key,
 actor uuid not null, action text not null, at timestamptz not null default now(),
 details jsonb not null default '{}'
);
create table caec_private.rate_limits (
 uid uuid not null, action text not null, window_start timestamptz not null, n integer not null,
 primary key(uid,action)
);
alter table caec_private.election enable row level security;
alter table caec_private.admins enable row level security;
alter table caec_private.electors enable row level security;
alter table caec_private.ballots enable row level security;
alter table caec_private.receipts enable row level security;
alter table caec_private.audit enable row level security;
alter table caec_private.rate_limits enable row level security;
revoke all on all tables in schema caec_private from public,anon,authenticated;

create function caec_private.admin_role() returns text language sql stable
set search_path='' as $$ select role from caec_private.admins where uid=auth.uid() $$;
create function caec_private.require_admin(roles text[]) returns text language plpgsql
set search_path='' as $$
declare r text:=caec_private.admin_role();
begin
 if r is null or not(r=any(roles)) or coalesce(auth.jwt()->>'aal','')<>'aal2' then
  raise exception 'Acesso restrito: permissão e MFA obrigatórios.' using errcode='42501';
 end if;
 return r;
end $$;
create function caec_private.rate(u uuid,a text,lim integer,seconds integer) returns void language plpgsql
set search_path='' as $$
declare hits integer;
begin
 insert into caec_private.rate_limits values(u,a,clock_timestamp(),1)
 on conflict(uid,action) do update set
 n=case when caec_private.rate_limits.window_start < clock_timestamp()-make_interval(secs=>seconds) then 1 else caec_private.rate_limits.n+1 end,
 window_start=case when caec_private.rate_limits.window_start < clock_timestamp()-make_interval(secs=>seconds) then clock_timestamp() else caec_private.rate_limits.window_start end
 returning n into hits;
 if hits>lim then raise exception 'Limite temporário de operações.'; end if;
end $$;

-- Single exposed dispatcher: table ACLs remain closed. Identity comes from signed JWT.
create function public.caec_api(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 c caec_private.election%rowtype; v caec_private.electors%rowtype;
 u uuid:=auth.uid(); r text; row_data jsonb; m text; em text; nm text;
 user_email text; result jsonb; a uuid; start_time timestamptz; end_time timestamptz;
 enabled_value boolean;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>100000 then raise exception 'Dados inválidos.'; end if;
 select * into c from caec_private.election where id=true;
 if p_action='publicInfo' then
  return jsonb_build_object('phase',case when not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then 'fechada' when now()<c.opens_at then 'aguardando' else 'aberta' end,'choices',c.choices,'members',c.members,'keyFingerprint',c.key_fingerprint);
 elsif p_action='verifyReceipt' then
  return jsonb_build_object('valid',exists(select 1 from caec_private.receipts where code=p_data->>'code'));
 end if;
 if u is null then raise exception 'Entre com sua conta.' using errcode='42501'; end if;
 select lower(email) into user_email from auth.users where id=u and email_confirmed_at is not null;
 if user_email is null then raise exception 'Conta com e-mail verificado obrigatória.' using errcode='42501'; end if;
 if p_action='me' then
  select * into v from caec_private.electors where uid=u;
  if not found then return 'null'::jsonb; end if;
  return jsonb_build_object('name',v.name,'matricula',v.matricula,'status',v.status,'voted',v.voted,'receipt',v.receipt);
 elsif p_action='adminAccess' then
  r:=caec_private.admin_role(); return jsonb_build_object('authorized',r is not null,'mfa',coalesce(auth.jwt()->>'aal','')='aal2');
 elsif p_action='beginUpload' then
  perform caec_private.rate(u,'upload',5,3600);
  select * into c from caec_private.election where id=true for update;
  if not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then raise exception 'Inscrições indisponíveis.'; end if;
  m:=p_data->>'matricula'; nm:=btrim(regexp_replace(p_data->>'name','[[:space:]]+',' ','g'));
  if m is null or m !~ '^[0-9]{5,20}$' or nm is null or length(nm) not between 3 and 160 then raise exception 'Nome ou matrícula inválidos.'; end if;
  select * into v from caec_private.electors where matricula=m for update;
  if not found or v.email<>user_email or (v.uid is not null and v.uid<>u) then raise exception 'Conta e matrícula não correspondem à lista eleitoral.' using errcode='42501'; end if;
  if v.voted or v.status in ('approved','pending') or (v.status='uploading' and v.upload_started>now()-interval '5 minutes') then raise exception 'Documento já recebido ou envio em andamento.'; end if;
  a:=gen_random_uuid();
  update caec_private.electors set uid=u,name=nm,status='uploading',attempt=a,upload_started=now() where matricula=m;
  return jsonb_build_object('attempt',a);
 end if;
 -- Role lookup is stored in a protected table, never in user_metadata.
 r:=caec_private.require_admin(case p_action
  when 'adminList' then array['coordinator','reviewer','tally']
  when 'adminReview' then array['reviewer']
  when 'adminResults' then array['tally']
  when 'adminImport' then array['coordinator']
  when 'adminConfigure' then array['coordinator']
  when 'adminClose' then array['coordinator'] else array[]::text[] end);
 perform caec_private.rate(u,'admin',120,60);
 -- Same lock order as casting and upload completion. Closure cannot race with vote.
 select * into c from caec_private.election where id=true for update;
 if p_action='adminList' then
  return jsonb_build_object('role',r,'config',jsonb_build_object('enabled',c.enabled,'closed',c.closed,'members',c.members,'choices',c.choices),
  'electors',case when r='tally' then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('matricula',e.matricula,'name',e.name,'email',e.email,'status',e.status,'voted',e.voted,'fileId',e.file_id) order by e.matricula),'[]') from caec_private.electors e) end);
 elsif p_action='adminImport' then
  if c.enabled or c.closed then raise exception 'Lista congelada.'; end if;
  if jsonb_typeof(p_data->'rows') is distinct from 'array' or jsonb_array_length(p_data->'rows') not between 1 and 200 then raise exception 'Importe de 1 a 200 registros.'; end if;
  for row_data in select value from jsonb_array_elements(p_data->'rows') loop
   m:=btrim(row_data->>'matricula');em:=lower(btrim(row_data->>'email'));
   if m is null or m !~ '^[0-9]{5,20}$' or em is null or em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(em)>254 then raise exception 'Lista inválida.'; end if;
   select * into v from caec_private.electors where matricula=m;
   if found and v.email<>em then raise exception 'Matrícula já associada.'; end if;
   insert into caec_private.electors(matricula,email) values(m,em) on conflict(matricula) do nothing;
  end loop;
  if (select count(*) from caec_private.electors)>5000 then raise exception 'Máximo de 5000 eleitores.'; end if;
 elsif p_action='adminConfigure' then
  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  start_time:=to_timestamp((p_data->>'opensAt')::double precision/1000);end_time:=to_timestamp((p_data->>'closesAt')::double precision/1000);
  if start_time is null or end_time is null or not isfinite(start_time) or not isfinite(end_time) or start_time>=end_time then raise exception 'Horários inválidos.'; end if;
  if jsonb_typeof(p_data->'choices') is distinct from 'array' or not((p_data->'choices') @> '["chapa"]') or jsonb_array_length(p_data->'choices')>3 then raise exception 'Opções inválidas.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_data->'choices') x where x not in ('chapa','branco','nulo')) or (select count(distinct x) from jsonb_array_elements_text(p_data->'choices') x)<>jsonb_array_length(p_data->'choices') then raise exception 'Opções inválidas.'; end if;
  if jsonb_typeof(p_data->'members') is distinct from 'array' or jsonb_array_length(p_data->'members') not between 1 and 100 then raise exception 'Integrantes inválidos.'; end if;
  for row_data in select value from jsonb_array_elements(p_data->'members') loop
   if coalesce(length(btrim(row_data->>'name')),0) not between 1 and 120 or coalesce(length(btrim(row_data->>'role')),0) not between 1 and 100 or (coalesce(row_data->>'photo','')<>'' and (row_data->>'photo') !~ '^/integrantes/[a-zA-Z0-9_.-]+$') then raise exception 'Integrante inválido.'; end if;
  end loop;
  if coalesce(p_data->>'keyFingerprint','') !~ '^[a-f0-9]{64}$' then raise exception 'Configure a impressão digital da chave pública.'; end if;
  enabled_value:=coalesce((p_data->>'enabled')::boolean,false);
  if enabled_value and not coalesce((p_data->>'reviewed')::boolean,false) then raise exception 'Homologação pendente.'; end if;
  update caec_private.election set opens_at=start_time,closes_at=end_time,choices=p_data->'choices',members=p_data->'members',key_fingerprint=p_data->>'keyFingerprint',reviewed=coalesce((p_data->>'reviewed')::boolean,false),enabled=enabled_value where id=true;
 elsif p_action='adminReview' then
  if not c.enabled or c.closed or now()>=c.closes_at then raise exception 'Análise encerrada.'; end if;
  if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Decisão inválida.'; end if;
  update caec_private.electors set status=case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end where matricula=p_data->>'matricula' and status='pending' and not voted;
  if not found then raise exception 'Documento não está pendente.'; end if;
 elsif p_action='adminClose' then
  if not c.enabled then raise exception 'Eleição não habilitada.'; end if;
  update caec_private.election set closed=true where id=true;
 elsif p_action='adminResults' then
  if not c.enabled or not c.reviewed or not c.closed then raise exception 'Apuração exige encerramento definitivo.'; end if;
  select jsonb_build_object('ciphertexts',coalesce(jsonb_agg(ciphertext order by id),'[]'),'total',count(*),'choices',c.choices,'keyFingerprint',c.key_fingerprint) into result from caec_private.ballots;
 end if;
 insert into caec_private.audit(actor,action) values(u,p_action);
 return coalesce(result,'{"ok":true}'::jsonb);
end $$;

-- Only the Edge Function service credential may seal/commit ballots. Never exposed to client.
create function public.caec_cast(p_uid uuid,p_ciphertext text,p_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c caec_private.election%rowtype; v caec_private.electors%rowtype; code text;
begin
 perform caec_private.rate(p_uid,'vote',30,60);
 select * into c from caec_private.election where id=true for update;
 select * into v from caec_private.electors where uid=p_uid for update;
 if not found then raise exception 'Eleitor não identificado.' using errcode='42501'; end if;
 -- Retry after lost response returns original receipt; never inserts another ballot.
 if v.voted then return jsonb_build_object('receipt',v.receipt,'already',true); end if;
 if not c.enabled or not c.reviewed or c.closed or now()<c.opens_at or now()>=c.closes_at then raise exception 'Votação fechada.'; end if;
 if v.status<>'approved' or not exists(select 1 from auth.users where id=p_uid and email_confirmed_at is not null and lower(email)=v.email) then raise exception 'Eleitor não habilitado.' using errcode='42501'; end if;
 if p_fingerprint is distinct from c.key_fingerprint or p_ciphertext is null or length(p_ciphertext)<>512 or p_ciphertext !~ '^[A-Za-z0-9+/]+$' then raise exception 'Cédula ou chave incompatível.'; end if;
 code:=encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex');
 insert into caec_private.ballots(ciphertext) values(p_ciphertext);
 insert into caec_private.receipts(code) values(code);
 update caec_private.electors set voted=true,receipt=code where uid=p_uid;
 return jsonb_build_object('receipt',code,'already',false);
end $$;

create function public.caec_finish_upload(p_uid uuid,p_attempt uuid,p_file_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c caec_private.election%rowtype;
begin
 select * into c from caec_private.election where id=true for update;
 if p_file_id is not null and (c.closed or now()>=c.closes_at or p_file_id !~ '^[a-zA-Z0-9_-]{1,200}$') then raise exception 'Envio encerrado ou inválido.'; end if;
 update caec_private.electors set status=case when p_file_id is null then 'rejected' else 'pending' end,file_id=p_file_id
 where uid=p_uid and attempt=p_attempt and status='uploading';
 if not found then raise exception 'Envio substituído.'; end if;
 return '{"ok":true}'::jsonb;
end $$;
revoke all on all functions in schema caec_private from public,anon,authenticated;
revoke all on function public.caec_api(text,jsonb) from public;
grant execute on function public.caec_api(text,jsonb) to anon,authenticated;
revoke all on function public.caec_cast(uuid,text,text) from public,anon,authenticated;
revoke all on function public.caec_finish_upload(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.caec_cast(uuid,text,text),public.caec_finish_upload(uuid,uuid,text) to service_role;
commit;
