begin;
do $migration$
declare d text;
begin
 select pg_get_functiondef('public.caec_api(text,jsonb)'::regprocedure) into d;
 if strpos(d,$old$when 'adminResetTest' then array['coordinator']$old$)=0 or strpos(d,$old$ elsif p_action='adminResetTest' then$old$)=0 then raise exception 'Unexpected API definition'; end if;
 d:=replace(d,$old$when 'adminResetTest' then array['coordinator']$old$,$new$when 'adminNewElection' then array['coordinator']
  when 'adminResetTest' then array['coordinator']$new$);
 d:=replace(d,$old$ elsif p_action='adminResetTest' then$old$,$new$
 elsif p_action='adminNewElection' then
  select * into c from caec_private.election where id=true for update;
  if not c.closed or not c.finalized then raise exception 'Conclua a eleição anterior.'; end if;
  if p_data->>'confirmation' is distinct from 'CRIAR NOVA ELEICAO' then raise exception 'Confirmação obrigatória.'; end if;
  if exists(select 1 from caec_private.provisional_ballots) then raise exception 'Existem votos provisórios.'; end if;
  -- Only empty official runs may be reset; nonempty official elections need a separate archival workflow.
  if exists(select 1 from caec_private.ballots) or exists(select 1 from caec_private.electors) or exists(select 1 from caec_private.receipts) then raise exception 'A eleição possui registros. Preserve a urna anterior antes de criar outra.'; end if;
  insert into caec_private.test_run_archive(actor,config,summary,encrypted_ballots,elector_records,receipts)
  values(u,to_jsonb(c),jsonb_build_object('received',0,'approved',0,'rejected',0),'[]'::jsonb,'[]'::jsonb,'[]'::jsonb);
  update caec_private.election set enabled=false,reviewed=false,closed=false,finalized=false,test_mode=false,opens_at=null,closes_at=null where id=true;
  insert into caec_private.audit(actor,action,details) values(u,'emptyElectionArchived',jsonb_build_object('testMode',c.test_mode));
 elsif p_action='adminResetTest' then$new$);
 execute d;
end
$migration$;
commit;
