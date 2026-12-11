begin;
-- Acesso administrativo por senha: a conta continua individual, confirmada e autorizada.
create or replace function caec_private.require_admin(roles text[]) returns text language plpgsql
set search_path='' as $$
declare r text:=caec_private.admin_role();
begin
 if r is null or not(r=any(roles))
 or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is not true and email_confirmed_at is not null) then
  raise exception 'Acesso restrito: conta da comissão e permissão obrigatórias.' using errcode='42501';
 end if;
 return r;
end $$;
revoke all on function caec_private.require_admin(text[]) from public,anon,authenticated;
create or replace function public.caec_can_manage_photos() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from caec_private.admins a join auth.users u on u.id=a.uid where a.uid=auth.uid() and a.role='coordinator' and u.email_confirmed_at is not null and u.is_anonymous is not true)
 and exists(select 1 from caec_private.election where id=true and not enabled and not closed)
$$;
revoke all on function public.caec_can_manage_photos() from public,anon,authenticated;
grant execute on function public.caec_can_manage_photos() to authenticated;
commit;
