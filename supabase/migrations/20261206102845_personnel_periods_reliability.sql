-- Additive APIs: keep historical snapshots and existing clients intact.
create index if not exists hr_days_work_date on blanco_private.hr_days(work_date);
create or replace function blanco_private.hr_reporting(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
<<reporting>>
declare eid uuid; employee blanco_private.hr_employees%rowtype; report blanco_private.hr_reports%rowtype;
 start_day date; end_day date; month_start date; rows jsonb; snapshot jsonb; revision integer; request uuid;
begin
 if not exists(select 1 from public.menu_admins where user_id=auth.uid()) then raise exception 'Relevés réservés à la direction de Blanco.';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>25000 then raise exception 'Demande invalide.';end if;
 eid:=(payload->>'employeeId')::uuid;
 select * into employee from blanco_private.hr_employees where id=eid for update;
 if not found then raise exception 'Employé introuvable.';end if;
 if action='list' then
 select coalesce(jsonb_agg(to_jsonb(r)-'snapshot'||jsonb_build_object('startDate',coalesce(r.snapshot->>'startDate',r.month::text),'endDate',coalesce(r.snapshot->>'endDate',((r.month+interval '1 month')::date-1)::text)) order by generated_at desc),'[]') into rows
 from (select * from blanco_private.hr_reports where employee_id=eid order by generated_at desc limit 200) r;
 return jsonb_build_object('reports',rows);end if;
 if action<>'create' then raise exception 'Action inconnue.';end if;
 if coalesce(payload->>'startDate','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or coalesce(payload->>'endDate','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then raise exception 'Choisissez une date de début et une date de fin.';end if;
 start_day:=(payload->>'startDate')::date;end_day:=(payload->>'endDate')::date;
 if end_day<start_day or end_day-start_day>3659 then raise exception 'Choisissez une période valide de dix ans maximum.';end if;
 month_start:=date_trunc('month',start_day)::date;request:=(payload->>'requestId')::uuid;
 if request is null then raise exception 'Identifiant de relevé requis.';end if;
 select * into report from blanco_private.hr_reports where request_id=request;
 if found then
 if report.employee_id<>eid or coalesce(report.snapshot->>'startDate',report.month::text)<>start_day::text or coalesce(report.snapshot->>'endDate',((report.month+interval '1 month')::date-1)::text)<>end_day::text then raise exception 'Identifiant de relevé déjà utilisé.';end if;
 return jsonb_build_object('report',to_jsonb(report));end if;
 if exists(select 1 from blanco_private.hr_days where employee_id=eid and work_date between start_day-1 and end_day and proposal_state<>'none' and (work_date>=start_day or proposed->>'overnight'='true' or approved->>'overnight'='true')) then raise exception 'Traitez les brouillons et demandes de cette période avant le relevé définitif. Les heures planifiées restent exclues.';end if;
 perform pg_advisory_xact_lock(hashtextextended(eid::text||month_start::text,0));
 select coalesce(max(version),0)+1 into revision from blanco_private.hr_reports where employee_id=eid and month=month_start;
 select coalesce(jsonb_agg(to_jsonb(d) order by work_date),'[]') into rows from blanco_private.hr_days d where employee_id=eid and work_date between start_day-1 and end_day and approved is not null;
 snapshot:=jsonb_build_object('employee',to_jsonb(employee)-array['pin_hash','link_hash','auth_version'],'month',to_char(month_start,'YYYY-MM'),'startDate',start_day,'endDate',end_day,'days',rows,'generatedAt',now(),'version',revision);
 insert into blanco_private.hr_reports(employee_id,month,version,request_id,snapshot) values(eid,month_start,revision,request,snapshot) returning * into report;
 insert into blanco_private.hr_audit(employee_id,action,actor,after_data) values(eid,'report','admin:'||auth.uid(),jsonb_build_object('id',report.id,'startDate',start_day,'endDate',end_day,'version',revision));
 return jsonb_build_object('report',to_jsonb(report));
end$$;
revoke all on function blanco_private.hr_reporting(text,jsonb) from public,anon;
grant execute on function blanco_private.hr_reporting(text,jsonb) to authenticated;
create or replace function public.personnel_reporting(action text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select blanco_private.hr_reporting(action,payload)$$;
revoke all on function public.personnel_reporting(text,jsonb) from public,anon;
grant execute on function public.personnel_reporting(text,jsonb) to authenticated;

-- Atomic weekly/monthly planning saves, with optimistic versions and overlap checks.
create or replace function blanco_private.hr_planning_period(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
<<period>>
declare eid uuid; start_day date; end_day date; first_week date; last_week date; w date; d date; n integer; k integer:=0;
 current_plan blanco_private.hr_weekly_plans%rowtype; item jsonb; hours jsonb; normalized jsonb; plans jsonb:='[]'; incoming jsonb;
 previous_end timestamptz; next_start timestamptz; before_data jsonb;
begin
 if not exists(select 1 from public.menu_admins where user_id=auth.uid()) then raise exception 'Planning réservé à la direction de Blanco.';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>65000 then raise exception 'Demande invalide.';end if;
 if action not in ('get','save') then raise exception 'Action inconnue.';end if;
 eid:=(payload->>'employeeId')::uuid;start_day:=(payload->>'startDate')::date;end_day:=(payload->>'endDate')::date;
 if start_day is null or end_day is null or start_day<'2000-01-01' or end_day>'2099-12-31' or end_day<start_day or end_day-start_day>30 then raise exception 'Choisissez une semaine ou un mois (31 jours maximum).';end if;
 perform 1 from blanco_private.hr_employees where id=eid for update;if not found then raise exception 'Employé introuvable.';end if;
 first_week:=start_day-(extract(isodow from start_day)::integer-1);last_week:=end_day-(extract(isodow from end_day)::integer-1);
 if action='save' and (jsonb_typeof(payload->'plans') is distinct from 'array' or jsonb_array_length(payload->'plans')<>((last_week-first_week)/7)+1) then raise exception 'Planning incomplet. Rechargez la période.';end if;
 w:=first_week;
 while w<=last_week loop
 select * into current_plan from blanco_private.hr_weekly_plans where employee_id=eid and week_start=w for update;
 if action='get' then
 if current_plan.employee_id is null then
 select jsonb_agg(jsonb_build_object('date',w+i,'hours',null) order by i) into normalized from generate_series(0,6) i;
 plans:=plans||jsonb_build_array(jsonb_build_object('employee_id',eid,'week_start',w,'days',normalized,'note','','version',0));
 else plans:=plans||jsonb_build_array(to_jsonb(current_plan));end if;
 else
 incoming:=payload->'plans'->k;
 if incoming->>'week_start' is distinct from w::text or coalesce((incoming->>'version')::integer,-1)<>coalesce(current_plan.version,0) then raise exception 'Planning modifié ailleurs. Rechargez avant de corriger.';end if;
 if jsonb_typeof(incoming->'days') is distinct from 'array' or jsonb_array_length(incoming->'days')<>7 then raise exception 'Une semaine doit contenir sept journées.';end if;
 normalized:='[]';
 for n in 0..6 loop
 d:=w+n;item:=incoming->'days'->n;
 if item->>'date' is distinct from d::text or not(item ? 'hours') then raise exception 'Date de planning invalide.';end if;
 if item->'hours'='null'::jsonb then hours:=null;else hours:=blanco_private.hr_calculate(d,item->'hours',true);end if;
 if hours->>'kind'='work' then
 if previous_end>(hours->>'startUtc')::timestamptz then raise exception 'Deux postes du planning se chevauchent.';end if;
 previous_end:=(hours->>'endUtc')::timestamptz;
 end if;
 normalized:=normalized||jsonb_build_array(jsonb_build_object('date',d,'hours',hours));
 end loop;
 plans:=plans||jsonb_build_array(jsonb_build_object('employee_id',eid,'week_start',w,'days',normalized,'note',left(coalesce(incoming->>'note',''),1500),'version',coalesce(current_plan.version,0)));
 end if;
 w:=w+7;k:=k+1;
 end loop;
 if action='get' then return jsonb_build_object('plans',plans,'startDate',start_day,'endDate',end_day);end if;
 -- Boundary checks include the untouched neighbouring weeks.
 select (days->6->'hours'->>'endUtc')::timestamptz into previous_end from blanco_private.hr_weekly_plans where employee_id=eid and week_start=first_week-7 and days->6->'hours'->>'kind'='work';
 if plans->0->'days'->0->'hours'->>'kind'='work' and previous_end>(plans->0->'days'->0->'hours'->>'startUtc')::timestamptz then raise exception 'Un poste chevauche la semaine précédente.';end if;
 select (days->0->'hours'->>'startUtc')::timestamptz into next_start from blanco_private.hr_weekly_plans where employee_id=eid and week_start=last_week+7 and days->0->'hours'->>'kind'='work';
 if plans->(k-1)->'days'->6->'hours'->>'kind'='work' and (plans->(k-1)->'days'->6->'hours'->>'endUtc')::timestamptz>next_start then raise exception 'Un poste chevauche la semaine suivante.';end if;
 for incoming in select value from jsonb_array_elements(plans) loop
 w:=(incoming->>'week_start')::date;
 select * into current_plan from blanco_private.hr_weekly_plans where employee_id=eid and week_start=w;
 if current_plan.days is not distinct from incoming->'days' and current_plan.note=incoming->>'note' then continue;end if;
 if current_plan.employee_id is null and incoming->>'note'='' and not exists(select 1 from jsonb_array_elements(incoming->'days') j where j->'hours'<>'null'::jsonb) then continue;end if;
 before_data:=case when current_plan.employee_id is null then null else to_jsonb(current_plan) end;
 insert into blanco_private.hr_weekly_plans(employee_id,week_start,days,note,updated_by) values(eid,w,incoming->'days',incoming->>'note',auth.uid())
 on conflict(employee_id,week_start) do update set days=excluded.days,note=excluded.note,version=hr_weekly_plans.version+1,updated_at=now(),updated_by=auth.uid() returning * into current_plan;
 insert into blanco_private.hr_audit(employee_id,work_date,action,actor,before_data,after_data) values(eid,w,'weekly_planning','admin:'||auth.uid(),before_data,to_jsonb(current_plan));
 end loop;
 return blanco_private.hr_planning_period('get',payload);
end$$;
revoke all on function blanco_private.hr_planning_period(text,jsonb) from public,anon;
grant execute on function blanco_private.hr_planning_period(text,jsonb) to authenticated;
create or replace function public.personnel_planning_period(action text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select blanco_private.hr_planning_period(action,payload)$$;
revoke all on function public.personnel_planning_period(text,jsonb) from public,anon;
grant execute on function public.personnel_planning_period(text,jsonb) to authenticated;
