begin;
-- Only official public portraits belong in this bucket. Never upload voter documents.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('caec-integrantes','caec-integrantes',true,524288,array['image/jpeg'])
on conflict (id) do update set public=true,file_size_limit=524288,allowed_mime_types=array['image/jpeg'];

-- Fixed namespace, coordinator role from protected table, MFA and election freeze.
create function public.caec_can_manage_photos() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'aal','')='aal2'
 and exists(select 1 from caec_private.admins a join auth.users u on u.id=a.uid where a.uid=auth.uid() and a.role='coordinator' and u.email_confirmed_at is not null)
 and exists(select 1 from caec_private.election where id=true and not enabled and not closed)
$$;
revoke all on function public.caec_can_manage_photos() from public,anon,authenticated;
grant execute on function public.caec_can_manage_photos() to authenticated;

create function public.caec_can_remove_photo(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.caec_can_manage_photos() and not exists(
 select 1 from caec_private.election e cross join lateral jsonb_array_elements(e.members) m
 where m->>'photo'='storage:'||p_name)
$$;
revoke all on function public.caec_can_remove_photo(text) from public,anon,authenticated;
grant execute on function public.caec_can_remove_photo(text) to authenticated;

create policy caec_portraits_insert on storage.objects for insert to authenticated
with check (bucket_id='caec-integrantes' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' and public.caec_can_manage_photos());
create policy caec_portraits_manage_select on storage.objects for select to authenticated
using (bucket_id='caec-integrantes' and public.caec_can_manage_photos());
create policy caec_portraits_delete on storage.objects for delete to authenticated
using (bucket_id='caec-integrantes' and public.caec_can_remove_photo(name));
-- No update policy: immutable object names, no overwriting published portraits.

create function caec_private.validate_members(p_members jsonb,p_required boolean) returns jsonb
language plpgsql set search_path='' as $$
declare member_row jsonb; idx integer:=0; nm text; cargo text; photo text; output jsonb:='[]';
begin
 if jsonb_typeof(p_members) is distinct from 'array' then raise exception 'A composição deve ser uma lista.'; end if;
 if jsonb_array_length(p_members)>100 then raise exception 'Máximo de 100 integrantes.'; end if;
 if p_required and jsonb_array_length(p_members)=0 then raise exception 'Adicione pelo menos um integrante.'; end if;
 for member_row in select value from jsonb_array_elements(p_members) loop
  idx:=idx+1;
  if jsonb_typeof(member_row) is distinct from 'object' then raise exception 'Confira os dados do integrante %.',idx; end if;
  nm:=btrim(member_row->>'name'); cargo:=btrim(member_row->>'role'); photo:=coalesce(member_row->>'photo','');
  if jsonb_typeof(member_row->'name') is distinct from 'string' or coalesce(length(nm),0) not between 1 and 120 then raise exception 'Preencha o nome do integrante % (até 120 caracteres).',idx; end if;
  if jsonb_typeof(member_row->'role') is distinct from 'string' or coalesce(length(cargo),0) not between 1 and 100 then raise exception 'Preencha o cargo do integrante % (até 100 caracteres).',idx; end if;
  if photo<>'' and photo !~ '^/integrantes/[a-zA-Z0-9_.-]+$' then
   if photo !~ '^storage:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then raise exception 'Confira a fotografia do integrante %.',idx; end if;
   if not exists(select 1 from storage.objects where bucket_id='caec-integrantes' and name=substring(photo from 9)) then raise exception 'Fotografia não encontrada para o integrante %.',idx; end if;
  end if;
  output:=output||jsonb_build_array(jsonb_build_object('name',nm,'role',cargo,'photo',photo));
 end loop;
 return output;
end $$;
revoke all on function caec_private.validate_members(jsonb,boolean) from public,anon,authenticated;

create or replace function public.caec_api(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 c caec_private.election%rowtype; v caec_private.electors%rowtype;
 u uuid:=auth.uid(); r text; row_data jsonb; m text; em text; nm text;
 user_email text; result jsonb; a uuid; start_time timestamptz; end_time timestamptz;
 enabled_value boolean; member_value jsonb;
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
  when 'adminSaveMembers' then array['coordinator']
  when 'adminClose' then array['coordinator'] else array[]::text[] end);
 perform caec_private.rate(u,'admin',120,60);
 -- Same lock order as casting and upload completion. Closure cannot race with vote.
 select * into c from caec_private.election where id=true for update;
 if p_action='adminList' then
  return jsonb_build_object('role',r,'config',jsonb_build_object('enabled',c.enabled,'closed',c.closed,'members',c.members,'choices',c.choices,'opensAt',c.opens_at,'closesAt',c.closes_at,'reviewed',c.reviewed,'keyFingerprint',c.key_fingerprint),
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
 elsif p_action='adminSaveMembers' then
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


commit;
