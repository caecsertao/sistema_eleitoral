begin;
alter table caec_private.election add column test_mode boolean not null default false;
-- The existing 11 December rehearsal is not the official 17 December election.
update caec_private.election set test_mode=true where id=true and closed and opens_at='2026-12-11 11:00:00+00'::timestamptz and closes_at='2026-12-12 00:00:00+00'::timestamptz;
create table caec_private.test_run_archive(
 id uuid primary key default gen_random_uuid(),
 archived_at timestamptz not null default now(),
 actor uuid not null,
 config jsonb not null,
 summary jsonb not null,
 encrypted_ballots jsonb not null,
 elector_records jsonb not null,
 receipts jsonb not null
);
alter table caec_private.test_run_archive enable row level security;
revoke all on caec_private.test_run_archive from public,anon,authenticated;
do $migration$
declare d text;
begin
 select pg_get_functiondef('public.caec_api(text,jsonb)'::regprocedure) into d;
 if strpos(d,$old$when 'adminClose' then array['coordinator']$old$)=0 or strpos(d,$old$'conditionalVoting',c.conditional_voting),$old$)=0 then raise exception 'Unexpected API definition'; end if;
 d:=replace(d,$old$when 'adminClose' then array['coordinator']$old$,$new$when 'adminReopen' then array['coordinator']
  when 'adminResetTest' then array['coordinator']
  when 'adminClose' then array['coordinator']$new$);
 d:=replace(d,$old$'conditionalVoting',c.conditional_voting),$old$,$new$'conditionalVoting',c.conditional_voting,'testMode',c.test_mode,'finalized',c.finalized),$new$);
 d:=replace(d,$old$enabled=enabled_value,require_roster=$old$,$new$enabled=enabled_value,test_mode=coalesce((p_data->>'testMode')::boolean,c.test_mode),require_roster=$new$);
 d:=replace(d,$old$ elsif p_action='adminClose' then$old$,$new$
 elsif p_action='adminReopen' then
  if not c.enabled or not c.reviewed or not c.closed or not c.conditional_voting or c.finalized or exists(select 1 from caec_private.ballots) then raise exception 'Não é possível reabrir depois da apuração definitiva.'; end if;
  if coalesce(length(btrim(p_data->>'reason')),0) not between 5 and 500 then raise exception 'Informe o motivo da reabertura.'; end if;
  end_time:=to_timestamp((p_data->>'closesAt')::double precision/1000);
  if end_time is null or not isfinite(end_time) or end_time<=now() or end_time<=c.opens_at then raise exception 'Informe um encerramento futuro.'; end if;
  update caec_private.election set closed=false,closes_at=end_time where id=true;
  insert into caec_private.audit(actor,action,details) values(u,'electionReopened',jsonb_build_object('reason',btrim(p_data->>'reason'),'previousClosesAt',c.closes_at,'closesAt',end_time));
 elsif p_action='adminResetTest' then
  if not c.test_mode or not c.closed then raise exception 'Somente uma eleição de teste encerrada pode ser reiniciada.'; end if;
  if p_data->>'confirmation' is distinct from 'REINICIAR TESTE' then raise exception 'Confirmação obrigatória.'; end if;
  if exists(select 1 from caec_private.provisional_ballots) or (not c.finalized and (exists(select 1 from caec_private.ballots) or exists(select 1 from caec_private.electors where voted))) then raise exception 'Conclua a apuração do teste antes de arquivar.'; end if;
  insert into caec_private.test_run_archive(actor,config,summary,encrypted_ballots,elector_records,receipts)
  select u,to_jsonb(c),
   (select jsonb_build_object('received',count(*) filter(where voted),'approved',count(*) filter(where voted and status='approved'),'rejected',count(*) filter(where voted and status='rejected')) from caec_private.electors),
   (select coalesce(jsonb_agg(to_jsonb(b) order by b.id),'[]'::jsonb) from caec_private.ballots b),
   (select coalesce(jsonb_agg(to_jsonb(e)-'session_hash'-'attempt'-'upload_started' order by e.matricula),'[]'::jsonb) from caec_private.electors e),
   (select coalesce(jsonb_agg(code),'[]'::jsonb) from caec_private.receipts);
  delete from caec_private.ballots where id is not null;
  delete from caec_private.electors where matricula is not null;
  delete from caec_private.receipts where code is not null;
  update caec_private.election set enabled=false,reviewed=false,closed=false,finalized=false,test_mode=false,opens_at=null,closes_at=null where id=true;
  insert into caec_private.audit(actor,action,details) values(u,'testArchived',jsonb_build_object('testMode',true));
 elsif p_action='adminClose' then$new$);
 if strpos(d,$check$elsif p_action='adminResetTest' then$check$)=0 or strpos(d,$check$test_mode=coalesce$check$)=0 then raise exception 'Lifecycle patch incomplete'; end if;
 execute d;
end
$migration$;
commit;
