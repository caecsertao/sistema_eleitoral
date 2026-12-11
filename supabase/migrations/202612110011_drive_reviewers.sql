begin;
create function public.caec_drive_reviewers() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(lower(btrim(u.email)) order by u.email),'[]'::jsonb)
 from caec_private.admins a join auth.users u on a.uid=u.id
 where a.role in ('coordinator','reviewer') and u.email_confirmed_at is not null and u.is_anonymous is not true and u.email is not null
$$;
revoke all on function public.caec_drive_reviewers() from public,anon,authenticated;
grant execute on function public.caec_drive_reviewers() to service_role;
commit;
