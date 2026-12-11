begin;
-- Browser capability, not an account. Only its SHA-256 digest is retained.
alter table caec_private.electors add column session_hash text unique check(session_hash ~ '^[a-f0-9]{64}$');
alter table caec_private.electors add column identity_checked boolean not null default false;
alter table caec_private.electors add constraint caec_session_exclusive check(uid is null or session_hash is null);
-- Session voters cannot be approved through the old review path without proof.
create function caec_private.check_session_approval() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.session_hash is not null and new.status='approved' and not new.identity_checked then
  raise exception 'Confirme a identidade do eleitor pelo contato oficial antes de aprovar.' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function caec_private.check_session_approval() from public,anon,authenticated;
create trigger caec_session_approval before insert or update on caec_private.electors
for each row execute function caec_private.check_session_approval();

-- Service-only dispatcher; raw tokens never enter the database.
create function public.caec_voter_session(p_action text,p_hash text,p_data jsonb default '{}') returns jsonb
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
  if not found or v.uid is not null or v.voted or v.status in ('approved','pending') or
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
revoke all on function public.caec_voter_session(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.caec_voter_session(text,text,jsonb) to service_role;

-- Reviewer must receive the browser code independently through the official contact in the roster.
create function public.caec_confirm_voter(p_matricula text,p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v caec_private.electors%rowtype;
begin
 perform caec_private.require_admin(array['reviewer']);
 perform caec_private.rate(auth.uid(),'session-review',30,60);
 perform 1 from caec_private.election where id=true for update;
 select * into v from caec_private.electors where matricula=p_matricula for update;
 if not found or v.status<>'pending' or v.session_hash is null or
    upper(btrim(coalesce(p_code,'')))<>upper(left(v.session_hash,12)) then
  raise exception 'Código de confirmação inválido.' using errcode='42501';
 end if;
 update caec_private.electors set identity_checked=true where matricula=p_matricula;
 return public.caec_api('adminReview',jsonb_build_object('matricula',p_matricula,'approve',true));
end $$;
revoke all on function public.caec_confirm_voter(text,text) from public,anon,authenticated;
grant execute on function public.caec_confirm_voter(text,text) to authenticated;
commit;
