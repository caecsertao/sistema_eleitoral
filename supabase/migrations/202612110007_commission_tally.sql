begin;
create table caec_private.commission_invites(email text primary key,role text not null check(role in ('reviewer','tally')),code_hash text not null check(code_hash ~ '^[a-f0-9]{64}
alter table caec_private.commission_invites enable row level security;
revoke all on caec_private.commission_invites from public,anon,authenticated;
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
  return jsonb_build_object('phase',case when not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then 'fechada' when now()<c.opens_at then 'aguardando' else 'aberta' end,'choices',c.choices,'members',c.members,'keyFingerprint',c.key_fingerprint,'slates',c.slates,'conditionalVoting',c.conditional_voting);
 elsif p_action='verifyReceipt' then
  if c.conditional_voting then
   select * into v from caec_private.electors where receipt=p_data->>'code' and voted;
   if found then return jsonb_build_object('valid',true,'status',v.status); end if;
  end if;
  return jsonb_build_object('valid',exists(select 1 from caec_private.receipts where code=p_data->>'code'));
 end if;
 if u is null then raise exception 'Entre com sua conta.' using errcode='42501'; end if;
 select lower(email) into user_email from auth.users where id=u and email_confirmed_at is not null;
 if user_email is null then raise exception 'Conta com e-mail verificado obrigatória.' using errcode='42501'; end if;
 if p_action='me' then
  select * into v from caec_private.electors where uid=u;
  if not found then return 'null'::jsonb; end if;
  return jsonb_build_object('name',v.name,'matricula',v.matricula,'status',v.status,'voted',v.voted,'receipt',v.receipt);
 elsif p_action='acceptCommission' then
  if not exists(select 1 from auth.users where id=u and is_anonymous is not true and email_confirmed_at is not null) then raise exception 'Conta confirmada obrigatória.'; end if;
  perform caec_private.rate(u,'acceptCommission',10,3600);
  if coalesce(p_data->>'code','') !~ '^[a-f0-9]{64}$' then raise exception 'Convite inválido.'; end if;
  select role into r from caec_private.commission_invites where email=user_email and code_hash=encode(sha256(convert_to(p_data->>'code','UTF8')),'hex') and expires_at>now() for update;
  if r is null then raise exception 'Convite inválido ou expirado.'; end if;
  if exists(select 1 from caec_private.admins where uid=u) then raise exception 'Conta já autorizada.'; end if;
  insert into caec_private.admins(uid,role) values(u,r);
  delete from caec_private.commission_invites where email=user_email;
  insert into caec_private.audit(actor,action) values(u,'commissionAccepted');
  return jsonb_build_object('ok',true);
 elsif p_action='adminAccess' then
  if not exists(select 1 from auth.users where id=u and is_anonymous is not true and email_confirmed_at is not null) then return jsonb_build_object('authorized',false); end if;
  r:=caec_private.admin_role(); return jsonb_build_object('authorized',r is not null,'mfa',coalesce(auth.jwt()->>'aal','')='aal2');
 elsif p_action='beginUpload' then
  if c.slates is not null then raise exception 'Use o formulário eleitoral atualizado.'; end if;
  perform caec_private.rate(u,'upload',5,3600);
  select * into c from caec_private.election where id=true for update;
  if not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then raise exception 'Inscrições indisponíveis.'; end if;
  m:=p_data->>'matricula'; nm:=btrim(regexp_replace(p_data->>'name','[[:space:]]+',' ','g'));
  if m is null or m !~ '^[0-9]{5,20}$' or nm is null or length(nm) not between 3 and 160 then raise exception 'Nome ou matrícula inválidos.'; end if;
  select * into v from caec_private.electors where matricula=m for update;
  if not found or v.email is distinct from user_email or (v.uid is not null and v.uid<>u) then raise exception 'Conta e matrícula não correspondem à lista eleitoral.' using errcode='42501'; end if;
  if v.voted or v.status in ('approved','pending') or (v.status='uploading' and v.upload_started>now()-interval '5 minutes') then raise exception 'Documento já recebido ou envio em andamento.'; end if;
  a:=gen_random_uuid();
  update caec_private.electors set uid=u,name=nm,status='uploading',attempt=a,upload_started=now() where matricula=m;
  return jsonb_build_object('attempt',a);
 end if;
 -- Role lookup is stored in a protected table, never in user_metadata.
 r:=caec_private.require_admin(case p_action
  when 'adminList' then array['coordinator','reviewer','tally']
  when 'adminReview' then case when c.conditional_voting then array['reviewer','coordinator'] else array['reviewer'] end
  when 'adminResults' then array['tally']
  when 'adminInvite' then array['coordinator']
  when 'adminRevoke' then array['coordinator']
  when 'adminImport' then array['coordinator']
  when 'adminConfigure' then array['coordinator']
  when 'adminSaveMembers' then array['coordinator']
  when 'adminSaveSlates' then array['coordinator']
  when 'adminClose' then array['coordinator'] else array[]::text[] end);
 perform caec_private.rate(u,'admin',120,60);
 -- Same lock order as casting and upload completion. Closure cannot race with vote.
 select * into c from caec_private.election where id=true for update;
 if p_action='adminList' then
  return jsonb_build_object('role',r,'config',jsonb_build_object('enabled',c.enabled,'closed',c.closed,'members',c.members,'choices',c.choices,'opensAt',c.opens_at,'closesAt',c.closes_at,'reviewed',c.reviewed,'keyFingerprint',c.key_fingerprint,'slates',c.slates,'requireRoster',c.require_roster,'conditionalVoting',c.conditional_voting),
  'summary',(select jsonb_build_object('received',count(*) filter(where voted),'approved',count(*) filter(where voted and status='approved'),'rejected',count(*) filter(where voted and status='rejected'),'pending',count(*) filter(where voted and status='pending')) from caec_private.electors),
  'commission',case when r='coordinator' then (select coalesce(jsonb_agg(item),'[]'::jsonb) from (select jsonb_build_object('email',au.email,'role',ad.role,'state','active') item from caec_private.admins ad join auth.users au on au.id=ad.uid union all select jsonb_build_object('email',email,'role',role,'state','invited') from caec_private.commission_invites) t) else '[]'::jsonb end,
  'electors',case when r='tally' then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('matricula',e.matricula,'name',e.name,'email',e.email,'status',e.status,'voted',e.voted,'fileId',e.file_id) order by e.matricula),'[]') from caec_private.electors e) end);
 elsif p_action='adminInvite' then
  em:=lower(btrim(p_data->>'email'));
  if em is null or length(em)>254 or em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or coalesce(p_data->>'role','') not in ('reviewer','tally') then raise exception 'E-mail ou função inválidos.'; end if;
  if exists(select 1 from caec_private.admins ad join auth.users au on au.id=ad.uid where lower(au.email)=em) then raise exception 'Esta conta já faz parte da comissão.'; end if;
  if (select count(*) from caec_private.commission_invites)+(select count(*) from caec_private.admins)>=50 then raise exception 'Limite de membros atingido.'; end if;
  if coalesce(p_data->>'codeHash','') !~ '^[a-f0-9]{64}$' then raise exception 'Convite inválido.'; end if;
  insert into caec_private.commission_invites(email,role,code_hash) values(em,p_data->>'role',p_data->>'codeHash') on conflict(email) do update set role=excluded.role,code_hash=excluded.code_hash,expires_at=now()+interval '7 days';
 elsif p_action='adminRevoke' then
  em:=lower(btrim(p_data->>'email'));
  delete from caec_private.commission_invites where email=em;
  delete from caec_private.admins ad using auth.users au where ad.uid=au.id and lower(au.email)=em and ad.role in ('reviewer','tally');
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
   if slate_id is null or slate_id !~ '^(chapa|chapa-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$' or coalesce(length(slate_name),0) not between 1 and 100 then raise exception 'Identificador ou nome de chapa inválido.'; end if;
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
  if enabled_value and coalesce((p_data->>'requireRoster')::boolean,c.require_roster) and not exists(select 1 from caec_private.electors) then raise exception 'Importe a lista de elegíveis ou desmarque a exigência.'; end if;
  if coalesce(p_data->>'keyFingerprint','') !~ '^[a-f0-9]{64}$' then raise exception 'Configure a impressão digital da chave pública.'; end if;
  if enabled_value and not coalesce((p_data->>'reviewed')::boolean,false) then raise exception 'Homologação pendente.'; end if;
  update caec_private.election set opens_at=start_time,closes_at=end_time,choices=p_data->'choices',members=member_value,key_fingerprint=p_data->>'keyFingerprint',reviewed=coalesce((p_data->>'reviewed')::boolean,false),enabled=enabled_value,require_roster=coalesce((p_data->>'requireRoster')::boolean,c.require_roster) where id=true;
 elsif p_action='adminReview' then
  if c.conditional_voting then
   if not c.enabled or c.finalized then raise exception 'Análise indisponível.'; end if;
   if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Decisão inválida.'; end if;
   if (p_data->>'approve')::boolean and p_data->'identityConfirmed' is distinct from 'true'::jsonb then raise exception 'Confirme a identidade e o vínculo no registro acadêmico oficial.'; end if;
   update caec_private.electors set identity_checked=(p_data->>'approve')::boolean,status=case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end
    where matricula=p_data->>'matricula' and status='pending' and voted
    and exists(select 1 from caec_private.provisional_ballots p where p.matricula=electors.matricula);
   if not found then raise exception 'Não há voto provisório pendente.'; end if;
  else
  if not c.enabled or c.closed or now()>=c.closes_at then raise exception 'Análise encerrada.'; end if;
  if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Decisão inválida.'; end if;
  update caec_private.electors set status=case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end where matricula=p_data->>'matricula' and status='pending' and not voted;
  if not found then raise exception 'Documento não está pendente.'; end if;
  end if;
 elsif p_action='adminClose' then
  if not c.enabled then raise exception 'Eleição não habilitada.'; end if;
  update caec_private.election set closed=true where id=true;
 elsif p_action='adminResults' then
  if not c.enabled or not c.reviewed or not c.closed then raise exception 'Apuração exige encerramento definitivo.'; end if;
  if c.conditional_voting and not c.finalized then
   if exists(select 1 from caec_private.provisional_ballots p join caec_private.electors e using(matricula) where e.status not in ('approved','rejected')) then raise exception 'Há votos provisórios aguardando análise.'; end if;
   insert into caec_private.ballots(ciphertext) select p.ciphertext from caec_private.provisional_ballots p join caec_private.electors e using(matricula) where e.status='approved' and e.identity_checked order by gen_random_uuid();
   delete from caec_private.provisional_ballots;
   update caec_private.election set finalized=true where id=true;
  end if;
  select jsonb_build_object('ciphertexts',coalesce(jsonb_agg(ciphertext order by id),'[]'),'total',count(*),'choices',c.choices,'keyFingerprint',c.key_fingerprint) into result from caec_private.ballots;
  result:=result||jsonb_build_object('summary',(select jsonb_build_object('received',count(*) filter(where voted),'approved',count(*) filter(where voted and status='approved'),'rejected',count(*) filter(where voted and status='rejected'),'pending',count(*) filter(where voted and status='pending')) from caec_private.electors));
  if c.slates is not null then result:=result||jsonb_build_object('slates',(select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name')) from jsonb_array_elements(c.slates) x)); end if;
 end if;
 insert into caec_private.audit(actor,action) values(u,p_action);
 return coalesce(result,'{"ok":true}'::jsonb);
end $$;
commit;
),expires_at timestamptz not null default now()+interval '7 days');
alter table caec_private.commission_invites enable row level security;
revoke all on caec_private.commission_invites from public,anon,authenticated;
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
  return jsonb_build_object('phase',case when not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then 'fechada' when now()<c.opens_at then 'aguardando' else 'aberta' end,'choices',c.choices,'members',c.members,'keyFingerprint',c.key_fingerprint,'slates',c.slates,'conditionalVoting',c.conditional_voting);
 elsif p_action='verifyReceipt' then
  if c.conditional_voting then
   select * into v from caec_private.electors where receipt=p_data->>'code' and voted;
   if found then return jsonb_build_object('valid',true,'status',v.status); end if;
  end if;
  return jsonb_build_object('valid',exists(select 1 from caec_private.receipts where code=p_data->>'code'));
 end if;
 if u is null then raise exception 'Entre com sua conta.' using errcode='42501'; end if;
 select lower(email) into user_email from auth.users where id=u and email_confirmed_at is not null;
 if user_email is null then raise exception 'Conta com e-mail verificado obrigatória.' using errcode='42501'; end if;
 if p_action='me' then
  select * into v from caec_private.electors where uid=u;
  if not found then return 'null'::jsonb; end if;
  return jsonb_build_object('name',v.name,'matricula',v.matricula,'status',v.status,'voted',v.voted,'receipt',v.receipt);
 elsif p_action='acceptCommission' then
  if not exists(select 1 from auth.users where id=u and is_anonymous is not true and email_confirmed_at is not null) then raise exception 'Conta confirmada obrigatória.'; end if;
  perform caec_private.rate(u,'acceptCommission',10,3600);
  if coalesce(p_data->>'code','') !~ '^[a-f0-9]{64}$' then raise exception 'Convite inválido.'; end if;
  select role into r from caec_private.commission_invites where email=user_email and code_hash=encode(sha256(convert_to(p_data->>'code','UTF8')),'hex') and expires_at>now() for update;
  if r is null then raise exception 'Convite inválido ou expirado.'; end if;
  if exists(select 1 from caec_private.admins where uid=u) then raise exception 'Conta já autorizada.'; end if;
  insert into caec_private.admins(uid,role) values(u,r);
  delete from caec_private.commission_invites where email=user_email;
  insert into caec_private.audit(actor,action) values(u,'commissionAccepted');
  return jsonb_build_object('ok',true);
 elsif p_action='adminAccess' then
  if not exists(select 1 from auth.users where id=u and is_anonymous is not true and email_confirmed_at is not null) then return jsonb_build_object('authorized',false); end if;
  r:=caec_private.admin_role(); return jsonb_build_object('authorized',r is not null,'mfa',coalesce(auth.jwt()->>'aal','')='aal2');
 elsif p_action='beginUpload' then
  if c.slates is not null then raise exception 'Use o formulário eleitoral atualizado.'; end if;
  perform caec_private.rate(u,'upload',5,3600);
  select * into c from caec_private.election where id=true for update;
  if not c.enabled or not c.reviewed or c.closed or now()>=c.closes_at then raise exception 'Inscrições indisponíveis.'; end if;
  m:=p_data->>'matricula'; nm:=btrim(regexp_replace(p_data->>'name','[[:space:]]+',' ','g'));
  if m is null or m !~ '^[0-9]{5,20}$' or nm is null or length(nm) not between 3 and 160 then raise exception 'Nome ou matrícula inválidos.'; end if;
  select * into v from caec_private.electors where matricula=m for update;
  if not found or v.email is distinct from user_email or (v.uid is not null and v.uid<>u) then raise exception 'Conta e matrícula não correspondem à lista eleitoral.' using errcode='42501'; end if;
  if v.voted or v.status in ('approved','pending') or (v.status='uploading' and v.upload_started>now()-interval '5 minutes') then raise exception 'Documento já recebido ou envio em andamento.'; end if;
  a:=gen_random_uuid();
  update caec_private.electors set uid=u,name=nm,status='uploading',attempt=a,upload_started=now() where matricula=m;
  return jsonb_build_object('attempt',a);
 end if;
 -- Role lookup is stored in a protected table, never in user_metadata.
 r:=caec_private.require_admin(case p_action
  when 'adminList' then array['coordinator','reviewer','tally']
  when 'adminReview' then case when c.conditional_voting then array['reviewer','coordinator'] else array['reviewer'] end
  when 'adminResults' then array['tally']
  when 'adminInvite' then array['coordinator']
  when 'adminRevoke' then array['coordinator']
  when 'adminImport' then array['coordinator']
  when 'adminConfigure' then array['coordinator']
  when 'adminSaveMembers' then array['coordinator']
  when 'adminSaveSlates' then array['coordinator']
  when 'adminClose' then array['coordinator'] else array[]::text[] end);
 perform caec_private.rate(u,'admin',120,60);
 -- Same lock order as casting and upload completion. Closure cannot race with vote.
 select * into c from caec_private.election where id=true for update;
 if p_action='adminList' then
  return jsonb_build_object('role',r,'config',jsonb_build_object('enabled',c.enabled,'closed',c.closed,'members',c.members,'choices',c.choices,'opensAt',c.opens_at,'closesAt',c.closes_at,'reviewed',c.reviewed,'keyFingerprint',c.key_fingerprint,'slates',c.slates,'requireRoster',c.require_roster,'conditionalVoting',c.conditional_voting),
  'summary',(select jsonb_build_object('received',count(*) filter(where voted),'approved',count(*) filter(where voted and status='approved'),'rejected',count(*) filter(where voted and status='rejected'),'pending',count(*) filter(where voted and status='pending')) from caec_private.electors),
  'commission',case when r='coordinator' then (select coalesce(jsonb_agg(item),'[]'::jsonb) from (select jsonb_build_object('email',au.email,'role',ad.role,'state','active') item from caec_private.admins ad join auth.users au on au.id=ad.uid union all select jsonb_build_object('email',email,'role',role,'state','invited') from caec_private.commission_invites) t) else '[]'::jsonb end,
  'electors',case when r='tally' then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('matricula',e.matricula,'name',e.name,'email',e.email,'status',e.status,'voted',e.voted,'fileId',e.file_id) order by e.matricula),'[]') from caec_private.electors e) end);
 elsif p_action='adminInvite' then
  em:=lower(btrim(p_data->>'email'));
  if em is null or length(em)>254 or em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or coalesce(p_data->>'role','') not in ('reviewer','tally') then raise exception 'E-mail ou função inválidos.'; end if;
  if exists(select 1 from caec_private.admins ad join auth.users au on au.id=ad.uid where lower(au.email)=em) then raise exception 'Esta conta já faz parte da comissão.'; end if;
  if (select count(*) from caec_private.commission_invites)+(select count(*) from caec_private.admins)>=50 then raise exception 'Limite de membros atingido.'; end if;
  insert into caec_private.commission_invites(email,role) values(em,p_data->>'role') on conflict(email) do update set role=excluded.role;
 elsif p_action='adminRevoke' then
  em:=lower(btrim(p_data->>'email'));
  delete from caec_private.commission_invites where email=em;
  delete from caec_private.admins ad using auth.users au where ad.uid=au.id and lower(au.email)=em and ad.role in ('reviewer','tally');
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
   if slate_id is null or slate_id !~ '^(chapa|chapa-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$' or coalesce(length(slate_name),0) not between 1 and 100 then raise exception 'Identificador ou nome de chapa inválido.'; end if;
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
  if enabled_value and coalesce((p_data->>'requireRoster')::boolean,c.require_roster) and not exists(select 1 from caec_private.electors) then raise exception 'Importe a lista de elegíveis ou desmarque a exigência.'; end if;
  if coalesce(p_data->>'keyFingerprint','') !~ '^[a-f0-9]{64}$' then raise exception 'Configure a impressão digital da chave pública.'; end if;
  if enabled_value and not coalesce((p_data->>'reviewed')::boolean,false) then raise exception 'Homologação pendente.'; end if;
  update caec_private.election set opens_at=start_time,closes_at=end_time,choices=p_data->'choices',members=member_value,key_fingerprint=p_data->>'keyFingerprint',reviewed=coalesce((p_data->>'reviewed')::boolean,false),enabled=enabled_value,require_roster=coalesce((p_data->>'requireRoster')::boolean,c.require_roster) where id=true;
 elsif p_action='adminReview' then
  if c.conditional_voting then
   if not c.enabled or c.finalized then raise exception 'Análise indisponível.'; end if;
   if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Decisão inválida.'; end if;
   if (p_data->>'approve')::boolean and p_data->'identityConfirmed' is distinct from 'true'::jsonb then raise exception 'Confirme a identidade e o vínculo no registro acadêmico oficial.'; end if;
   update caec_private.electors set identity_checked=(p_data->>'approve')::boolean,status=case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end
    where matricula=p_data->>'matricula' and status='pending' and voted
    and exists(select 1 from caec_private.provisional_ballots p where p.matricula=electors.matricula);
   if not found then raise exception 'Não há voto provisório pendente.'; end if;
  else
  if not c.enabled or c.closed or now()>=c.closes_at then raise exception 'Análise encerrada.'; end if;
  if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Decisão inválida.'; end if;
  update caec_private.electors set status=case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end where matricula=p_data->>'matricula' and status='pending' and not voted;
  if not found then raise exception 'Documento não está pendente.'; end if;
  end if;
 elsif p_action='adminClose' then
  if not c.enabled then raise exception 'Eleição não habilitada.'; end if;
  update caec_private.election set closed=true where id=true;
 elsif p_action='adminResults' then
  if not c.enabled or not c.reviewed or not c.closed then raise exception 'Apuração exige encerramento definitivo.'; end if;
  if c.conditional_voting and not c.finalized then
   if exists(select 1 from caec_private.provisional_ballots p join caec_private.electors e using(matricula) where e.status not in ('approved','rejected')) then raise exception 'Há votos provisórios aguardando análise.'; end if;
   insert into caec_private.ballots(ciphertext) select p.ciphertext from caec_private.provisional_ballots p join caec_private.electors e using(matricula) where e.status='approved' and e.identity_checked order by gen_random_uuid();
   delete from caec_private.provisional_ballots;
   update caec_private.election set finalized=true where id=true;
  end if;
  select jsonb_build_object('ciphertexts',coalesce(jsonb_agg(ciphertext order by id),'[]'),'total',count(*),'choices',c.choices,'keyFingerprint',c.key_fingerprint) into result from caec_private.ballots;
  result:=result||jsonb_build_object('summary',(select jsonb_build_object('received',count(*) filter(where voted),'approved',count(*) filter(where voted and status='approved'),'rejected',count(*) filter(where voted and status='rejected'),'pending',count(*) filter(where voted and status='pending')) from caec_private.electors));
  if c.slates is not null then result:=result||jsonb_build_object('slates',(select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name')) from jsonb_array_elements(c.slates) x)); end if;
 end if;
 insert into caec_private.audit(actor,action) values(u,p_action);
 return coalesce(result,'{"ok":true}'::jsonb);
end $$;
commit;
