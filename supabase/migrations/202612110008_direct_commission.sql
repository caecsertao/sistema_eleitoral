begin;
create function public.caec_provision_commission(p_actor uuid,p_email text,p_role text,p_new_user uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from caec_private.admins a join auth.users u on u.id=a.uid where a.uid=p_actor and a.role='coordinator' and u.email_confirmed_at is not null and u.is_anonymous is not true) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 if p_role is null or p_role not in ('reviewer','tally') or p_email is null or p_email<>lower(btrim(p_email)) or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Dados inválidos.'; end if;
 perform 1 from caec_private.election where id=true for update;
 if p_new_user is null then
  perform caec_private.rate(p_actor,'provisionCommission',20,3600);
  if exists(select 1 from auth.users where lower(email)=p_email) then return jsonb_build_object('ok',false,'reason','exists'); end if;
  if (select count(*) from caec_private.admins)>=50 then return jsonb_build_object('ok',false,'reason','limit'); end if;
  return jsonb_build_object('ok',true);
 end if;
 if not exists(select 1 from auth.users where id=p_new_user and lower(email)=p_email and email_confirmed_at is not null and is_anonymous is not true) then raise exception 'Conta inválida.'; end if;
 if exists(select 1 from caec_private.admins where uid=p_new_user) or (select count(*) from caec_private.admins)>=50 then raise exception 'Cadastro indisponível.'; end if;
 insert into caec_private.admins(uid,role) values(p_new_user,p_role);
 delete from caec_private.commission_invites where email=p_email;
 insert into caec_private.audit(actor,action) values(p_actor,'commissionCreated');
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.caec_provision_commission(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.caec_provision_commission(uuid,text,text,uuid) to service_role;
commit;
