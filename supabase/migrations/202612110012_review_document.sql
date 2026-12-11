begin;
create function public.caec_review_document(p_matricula text) returns text
language plpgsql security definer set search_path='' as $$
declare f text;
begin
 perform caec_private.require_admin(array['coordinator','reviewer']);
 if p_matricula is null or p_matricula !~ '^[0-9]{5,20}$' then raise exception 'Documento indisponível.'; end if;
 perform caec_private.rate(auth.uid(),'reviewDocument',120,60);
 select file_id into f from caec_private.electors where matricula=p_matricula and status in ('pending','approved','rejected');
 if f is null or f !~ '^[a-zA-Z0-9_-]{1,200}$' then raise exception 'Documento indisponível.'; end if;
 insert into caec_private.audit(actor,action) values(auth.uid(),'reviewDocument');
 return f;
end $$;
revoke all on function public.caec_review_document(text) from public,anon,authenticated;
grant execute on function public.caec_review_document(text) to authenticated;
commit;
