-- Remove the application assignment step from the two CRM create RPCs.
--
-- The owner handles every application directly, so walk-in creation and admin
-- lead conversion no longer set an assignee or write
-- application_assignment_history / assignments rows.
--
-- application_assignment_history is an append-only audit record. This
-- migration does NOT touch that table, its rows, its trigger or its lock; it
-- only stops these functions from adding new rows. Signatures stay the same so
-- older callers keep working (p_assignee_id / p_assignment_reason are ignored).
--
-- Partner lead conversion keeps assigned_agent_id = the partner, because that
-- column is how a partner sees their own application (ownership, not an
-- assignment step).

do $do$
declare
  v_def text;
  v_new text;
  v_old_part text;
begin
  ---------------------------------------------------------------------------
  -- create_walk_in_application_core
  ---------------------------------------------------------------------------
  select pg_get_functiondef('public.create_walk_in_application_core(uuid,text,uuid,uuid,text,uuid,text,boolean,numeric,text,text,uuid)'::regprocedure)
    into v_def;
  v_new := v_def;

  -- 1. Assignee validation -> ignore the assignee.
  v_old_part := substring(v_new from '  -- Assignment: validate assignee exists when provided; never invent an assignee\..*?    v_assigned_by_system := true;\n  end if;\n');
  if v_old_part is null then
    raise exception 'walk_in: assignment block not found';
  end if;
  v_new := replace(v_new, v_old_part,
    E'  -- No assignment step: the owner handles every application directly.\n  v_assignment_reason := null;\n  v_assigned_by_system := null;\n');

  -- 2. Application row: no assignee.
  if position(E'    p_actor_id,\n    p_assignee_id,\n    p_assignee_id,\n    v_email,' in v_new) = 0 then
    raise exception 'walk_in: insert values not found';
  end if;
  v_new := replace(v_new,
    E'    p_actor_id,\n    p_assignee_id,\n    p_assignee_id,\n    v_email,',
    E'    p_actor_id,\n    null,\n    null,\n    v_email,');

  -- 3. Drop the history insert and the assignments upsert.
  v_old_part := substring(v_new from '  insert into public\.application_assignment_history \(.*?\n  end if;\n\n');
  if v_old_part is null then
    raise exception 'walk_in: history block not found';
  end if;
  v_new := replace(v_new, v_old_part, '');

  -- 4. Response: no assignee.
  if position($s$'assigneeId', p_assignee_id,$s$ in v_new) = 0 then
    raise exception 'walk_in: response assignee not found';
  end if;
  v_new := replace(v_new, $s$'assigneeId', p_assignee_id,$s$, $s$'assigneeId', null,$s$);

  if position('application_assignment_history' in v_new) > 0
     or position('public.assignments' in v_new) > 0 then
    raise exception 'walk_in: assignment writes still present';
  end if;
  execute v_new;

  ---------------------------------------------------------------------------
  -- convert_lead_to_application_core
  ---------------------------------------------------------------------------
  select pg_get_functiondef('public.convert_lead_to_application_core(uuid,text,uuid,uuid,boolean,uuid,text,text,numeric,uuid,text)'::regprocedure)
    into v_def;
  v_new := v_def;

  -- 1. Admin path: no assignee (partner path keeps ownership).
  v_old_part := substring(v_new from '  elsif p_assignee_id is null then\n.*?lead_conversion''\);\n  end if;\n');
  if v_old_part is null then
    raise exception 'convert: assignee block not found';
  end if;
  v_new := replace(v_new, v_old_part,
    E'  else\n    -- No assignment step: the owner handles admin conversions directly.\n    v_assignee := null;\n    v_assignment_reason := null;\n  end if;\n');

  -- 2. Drop the history insert.
  v_old_part := substring(v_new from '  insert into public\.application_assignment_history \(.*?jsonb_build_object\(''leadId'', v_lead\.id\)\n  \);\n\n');
  if v_old_part is null then
    raise exception 'convert: history block not found';
  end if;
  v_new := replace(v_new, v_old_part, '');

  if position('application_assignment_history' in v_new) > 0 then
    raise exception 'convert: assignment history write still present';
  end if;
  execute v_new;
end;
$do$;
