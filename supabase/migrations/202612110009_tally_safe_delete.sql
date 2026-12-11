begin;
-- Preserve the existing API and its role checks. Restrict cleanup to reviewed ballots.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.caec_api(text,jsonb)'::regprocedure) into definition;
 if strpos(definition,'delete from caec_private.provisional_ballots;')=0 then
  raise exception 'Expected tally cleanup not found; review migration.';
 end if;
 execute replace(definition,'delete from caec_private.provisional_ballots;', $cleanup$
delete from caec_private.provisional_ballots p using caec_private.electors e
 where p.matricula=e.matricula and e.status in ('approved','rejected');
 if exists(select 1 from caec_private.provisional_ballots) then raise exception 'Ainda há cédulas provisórias sem revisão.'; end if;
$cleanup$);
end
$migration$;
commit;
