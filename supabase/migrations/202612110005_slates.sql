begin;
alter table caec_private.electors alter column email drop not null;
alter table caec_private.election add column slates jsonb;
-- Preserve the existing official composition; no change to election dates, keys or votes.
update caec_private.election set slates=jsonb_build_array(jsonb_build_object('id','chapa','name','Emílio Baugart','members',members)) where id=true and not enabled and not closed and jsonb_array_length(members)>0;
create or replace function public.caec_api(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 c caec_private.election%rowtype; v caec_private.electors%rowtype;
 u uuid:=auth.uid(); r text; row_data jsonb; m text; em text; nm text;
 user_email text; result jsonb; a uuid; start_time timestamptz; end_time timestamptz;
 enabled_value boolean; member_value jsonb; slate_value jsonb; slate_row jsonb; slate_id text; slate_name text; expected_choices jsonb;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>100000 then raise exception 'Dados inválidos.'; end if;
 select * into c from caec_private.election where id=true;
 if p_action='publicInfo' then
  return jsonb_build_object('phase',case when not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then 'fechada' when now()<c.opens_at then 'aguardando' else 'aberta' end,'choices',c.choices,'members',c.members,'keyFingerprint',c.key_fingerprint,'slates',c.slates);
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
  if c.slates is not null then raise exception 'Use o formulário eleitoral atualizado.'; end if;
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
  when 'adminSaveMembers' then array['coordinator']
  when 'adminSaveSlates' then array['coordinator']
  when 'adminClose' then array['coordinator'] else array[]::text[] end);
 perform caec_private.rate(u,'admin',120,60);
 -- Same lock order as casting and upload completion. Closure cannot race with vote.
 select * into c from caec_private.election where id=true for update;
 if p_action='adminList' then
  return jsonb_build_object('role',r,'config',jsonb_build_object('enabled',c.enabled,'closed',c.closed,'members',c.members,'choices',c.choices,'opensAt',c.opens_at,'closesAt',c.closes_at,'reviewed',c.reviewed,'keyFingerprint',c.key_fingerprint,'slates',c.slates),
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
 elsif p_action='adminSaveSlates' then
  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  if coalesce(p_data->'expectedSlates','null'::jsonb) is distinct from coalesce(c.slates,'null'::jsonb) then raise exception 'As chapas mudaram. Atualize o painel.'; end if;
  if jsonb_typeof(p_data->'slates') is distinct from 'array' or jsonb_array_length(p_data->'slates') not between 1 and 20 then raise exception 'Cadastre de 1 a 20 chapas.'; end if;
  slate_value:='[]'::jsonb;
  for slate_row in select value from jsonb_array_elements(p_data->'slates') loop
   slate_id:=slate_row->>'id'; slate_name:=btrim(slate_row->>'name');
   if slate_id is null or slate_id !~ '^(chapa|chapa-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  if p_data->'expectedMembers' is distinct from c.members then raise exception 'A composição mudou. Atualize o painel antes de publicar.'; end if;
  member_value:=caec_private.validate_members(p_data->'members',true);
  update caec_private.election set members=member_value where id=true;
 elsif p_action='adminConfigure' then
  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  start_time:=to_timestamp((p_data->>'opensAt')::double precision/1000);end_time:=to_timestamp((p_data->>'closesAt')::double precision/1000);
  if start_time is null or end_time is null or not isfinite(start_time) or not isfinite(end_time) or start_time>=end_time then raise exception 'Horários inválidos.'; end if;
  enabled_value:=coalesce((p_data->>'enabled')::boolean,false);
  if c.slates is null then
  if jsonb_typeof(p_data->'choices') is distinct from 'array' or not((p_data->'choices') @> '["chapa"]') or jsonb_array_length(p_data->'choices')>3 then raise exception 'Opções inválidas.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_data->'choices') x where x not in ('chapa','branco','nulo')) or (select count(distinct x) from jsonb_array_elements_text(p_data->'choices') x)<>jsonb_array_length(p_data->'choices') then raise exception 'Opções inválidas.'; end if;
  member_value:=caec_private.validate_members(coalesce(p_data->'members',c.members),enabled_value);

  else
   if jsonb_typeof(p_data->'choices') is distinct from 'array' then raise exception 'Opções inválidas.'; end if;
   select jsonb_agg(x->>'id' order by ord) into expected_choices from jsonb_array_elements(c.slates) with ordinality t(x,ord);
   if not(p_data->'choices' @> expected_choices) or exists(select 1 from jsonb_array_elements_text(p_data->'choices') x where x not in ('branco','nulo') and not(expected_choices ? x)) or (select count(distinct x) from jsonb_array_elements_text(p_data->'choices') x)<>jsonb_array_length(p_data->'choices') then raise exception 'Opções inválidas.'; end if;
   if enabled_value and exists(select 1 from jsonb_array_elements(c.slates) x where jsonb_array_length(x->'members')=0) then raise exception 'Cadastre os integrantes de todas as chapas.'; end if;
   member_value:=c.slates->0->'members';
  end if;
  if coalesce(p_data->>'keyFingerprint','') !~ '^[a-f0-9]{64}$' then raise exception 'Configure a impressão digital da chave pública.'; end if;
  if enabled_value and not coalesce((p_data->>'reviewed')::boolean,false) then raise exception 'Homologação pendente.'; end if;
  update caec_private.election set opens_at=start_time,closes_at=end_time,choices=p_data->'choices',members=member_value,key_fingerprint=p_data->>'keyFingerprint',reviewed=coalesce((p_data->>'reviewed')::boolean,false),enabled=enabled_value where id=true;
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
  if c.slates is not null then result:=result||jsonb_build_object('slates',(select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name')) from jsonb_array_elements(c.slates) x)); end if;
 end if;
 insert into caec_private.audit(actor,action) values(u,p_action);
 return coalesce(result,'{"ok":true}'::jsonb);
end $$; or coalesce(length(slate_name),0) not between 1 and 100 then raise exception 'Identificador ou nome de chapa inválido.'; end if;
   if exists(select 1 from jsonb_array_elements(slate_value) x where x->>'id'=slate_id or lower(x->>'name')=lower(slate_name)) then raise exception 'Chapa duplicada.'; end if;
   member_value:=caec_private.validate_members(slate_row->'members',false);
   slate_value:=slate_value||jsonb_build_array(jsonb_build_object('id',slate_id,'name',slate_name,'members',member_value));
  end loop;
  select jsonb_agg(x->>'id' order by ord) into expected_choices from jsonb_array_elements(slate_value) with ordinality t(x,ord);
  update caec_private.election set slates=slate_value,members=slate_value->0->'members',
   choices=expected_choices || (select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements_text(c.choices) x where x in ('branco','nulo')) where id=true;
 elsif p_action='adminSaveMembers' then
  if c.slates is not null then raise exception 'Atualize o painel para editar as chapas.'; end if;
  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  if p_data->'expectedMembers' is distinct from c.members then raise exception 'A composição mudou. Atualize o painel antes de publicar.'; end if;
  member_value:=caec_private.validate_members(p_data->'members',true);
  update caec_private.election set members=member_value where id=true;
 elsif p_action='adminConfigure' then
  if c.enabled or c.closed then raise exception 'Configuração congelada.'; end if;
  start_time:=to_timestamp((p_data->>'opensAt')::double precision/1000);end_time:=to_timestamp((p_data->>'closesAt')::double precision/1000);
  if start_time is null or end_time is null or not isfinite(start_time) or not isfinite(end_time) or start_time>=end_time then raise exception 'Horários inválidos.'; end if;
  if jsonb_typeof(p_data->'choices') is distinct from 'array' or not((p_data->'choices') @> '["chapa"]') or jsonb_array_length(p_data->'choices')>3 then raise exception 'Opções inválidas.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_data->'choices') x where x not in ('chapa','branco','nulo')) or (select count(distinct x) from jsonb_array_elements_text(p_data->'choices') x)<>jsonb_array_length(p_data->'choices') then raise exception 'Opções inválidas.'; end if;
  enabled_value:=coalesce((p_data->>'enabled')::boolean,false);
  member_value:=caec_private.validate_members(coalesce(p_data->'members',c.members),enabled_value);
  if coalesce(p_data->>'keyFingerprint','') !~ '^[a-f0-9]{64}$' then raise exception 'Configure a impressão digital da chave pública.'; end if;
  if enabled_value and not coalesce((p_data->>'reviewed')::boolean,false) then raise exception 'Homologação pendente.'; end if;
  update caec_private.election set opens_at=start_time,closes_at=end_time,choices=p_data->'choices',members=member_value,key_fingerprint=p_data->>'keyFingerprint',reviewed=coalesce((p_data->>'reviewed')::boolean,false),enabled=enabled_value where id=true;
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
create or replace function public.caec_voter_session(p_action text,p_hash text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare c caec_private.election%rowtype; v caec_private.electors%rowtype;
 m text; nm text; a uuid; code text; f text; ct text;
begin
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>10000 then
  raise exception 'Sessão inválida.' using errcode='42501';
 end if;
 if p_action='me' then
  select * into v from caec_private.electors where session_hash=p_hash;
  if not found then return 'null'::jsonb; end if;
  return jsonb_build_object('name',v.name,'matricula',v.matricula,'status',v.status,'voted',v.voted,'receipt',v.receipt,
   'verificationCode',upper(left(v.session_hash,12)));
 end if;
 select * into c from caec_private.election where id=true for update;
 if p_action='begin' then
  if not c.enabled or not c.reviewed or c.closed or c.closes_at is null or now()>=c.closes_at then raise exception 'Inscrições indisponíveis.'; end if;
  m:=p_data->>'matricula'; nm:=btrim(regexp_replace(p_data->>'name','[[:space:]]+',' ','g'));
  if m is null or m !~ '^[0-9]{5,20}$' or nm is null or length(nm) not between 3 and 160 then raise exception 'Dados inválidos.'; end if;
  if exists(select 1 from caec_private.electors where session_hash=p_hash and matricula<>m) then raise exception 'Sessão já utilizada.'; end if;
  select * into v from caec_private.electors where matricula=m for update;
  if not found then
   if (select count(*) from caec_private.electors)>=5000 then raise exception 'Limite de solicitações atingido.'; end if;
   insert into caec_private.electors(matricula) values(m) returning * into v;
  end if;
  if v.uid is not null or v.voted or v.status in ('approved','pending') or
    (v.session_hash is not null and v.session_hash<>p_hash and v.status<>'rejected') or
    (v.status='uploading' and v.upload_started>now()-interval '5 minutes') then
   raise exception 'Solicitação indisponível.' using errcode='42501';
  end if;
  perform caec_private.rate(md5('matricula:'||m)::uuid,'session-upload',5,3600);
  perform caec_private.rate(left(p_hash,32)::uuid,'session-upload',5,3600);
  a:=gen_random_uuid();
  update caec_private.electors set session_hash=p_hash,identity_checked=false,name=nm,status='uploading',
   attempt=a,upload_started=now(),file_id=null where matricula=m;
  return jsonb_build_object('attempt',a);
 end if;
 select * into v from caec_private.electors where session_hash=p_hash for update;
 if not found then raise exception 'Sessão inválida.' using errcode='42501'; end if;
 if p_action='finish' then
  f:=p_data->>'fileId';
  if f is null or f !~ '^[a-zA-Z0-9_-]{1,200}$' or not c.enabled or c.closed or now()>=c.closes_at or
     v.status<>'uploading' or v.attempt is distinct from (p_data->>'attempt')::uuid then
   raise exception 'Envio inválido.';
  end if;
  update caec_private.electors set status='pending',file_id=f where matricula=v.matricula;
  return jsonb_build_object('status','pending','verificationCode',upper(left(p_hash,12)));
 elsif p_action='cast' then
  if v.voted then return jsonb_build_object('receipt',v.receipt,'already',true); end if;
  if not c.enabled or not c.reviewed or c.closed or c.opens_at is null or c.closes_at is null or now()<c.opens_at or now()>=c.closes_at then raise exception 'Votação fechada.'; end if;
  if v.status<>'approved' or not v.identity_checked then raise exception 'Eleitor não habilitado.' using errcode='42501'; end if;
  ct:=p_data->>'ciphertext';
  if (p_data->>'fingerprint') is distinct from c.key_fingerprint or ct is null or length(ct)<>512 or ct !~ '^[A-Za-z0-9+/]+$' then raise exception 'Cédula inválida.'; end if;
  code:=encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex');
  insert into caec_private.ballots(ciphertext) values(ct);
  insert into caec_private.receipts(code) values(code);
  update caec_private.electors set voted=true,receipt=code where matricula=v.matricula;
  return jsonb_build_object('receipt',code,'already',false);
 end if;
 raise exception 'Operação inválida.';
end $$;
create or replace function public.caec_can_remove_photo(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.caec_can_manage_photos() and not exists(
 select 1 from caec_private.election e cross join lateral jsonb_array_elements(e.members) m where m->>'photo'='storage:'||p_name)
 and not exists(select 1 from caec_private.election e cross join lateral jsonb_array_elements(coalesce(e.slates,'[]'::jsonb)) s cross join lateral jsonb_array_elements(s->'members') m where m->>'photo'='storage:'||p_name)
$$;
commit;
