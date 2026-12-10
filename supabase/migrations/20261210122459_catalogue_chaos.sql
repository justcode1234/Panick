create extension if not exists vector with schema extensions;

create table public.ap_chunks (
  business text not null,
  mission_version integer not null,
  id text not null,
  embedding_model text not null,
  title text not null,
  content text not null,
  source text not null,
  region text not null,
  authority text not null,
  issued_on date not null,
  version text not null,
  kind text not null,
  is_current boolean not null,
  facts jsonb not null,
  embedding extensions.vector(1536),
  primary key (business, mission_version, embedding_model, id)
);

create table public.ap_runs (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references auth.users(id) on delete cascade,
  mission text not null,
  mission_version integer not null,
  revision integer not null default 0 check (revision >= 0),
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ap_runs_player_updated_idx on public.ap_runs(player_id, updated_at desc);

create table public.ap_actions (
  run_id uuid not null references public.ap_runs(id) on delete cascade,
  request_id uuid not null,
  action jsonb not null,
  created_at timestamptz not null default now(),
  primary key (run_id, request_id)
);

create table public.ap_checkout_attempts (
  id uuid primary key,
  run_id uuid not null references public.ap_runs(id) on delete cascade,
  quote_id uuid not null,
  amount_minor integer not null check (amount_minor between 50 and 20000),
  currency text not null check (currency = 'sgd'),
  status text not null default 'creating' check (status in ('creating','open','pending','paid','failed','expired')),
  stripe_id text unique,
  created_at timestamptz not null default now()
);

create index ap_checkout_attempts_run_idx on public.ap_checkout_attempts(run_id);

create table public.ap_orders (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references public.ap_checkout_attempts(id) on delete cascade,
  stripe_payment_id text not null unique,
  amount_minor integer not null,
  currency text not null,
  created_at timestamptz not null default now()
);

create table public.ap_stripe_events (
  id text primary key,
  attempt_id uuid not null references public.ap_checkout_attempts(id) on delete cascade,
  event_type text not null,
  received_at timestamptz not null default now()
);

create index ap_stripe_events_attempt_idx on public.ap_stripe_events(attempt_id);

alter table public.ap_chunks enable row level security;
alter table public.ap_runs enable row level security;
alter table public.ap_actions enable row level security;
alter table public.ap_checkout_attempts enable row level security;
alter table public.ap_orders enable row level security;
alter table public.ap_stripe_events enable row level security;

revoke all on public.ap_chunks, public.ap_runs, public.ap_actions,
  public.ap_checkout_attempts, public.ap_orders, public.ap_stripe_events from public, anon, authenticated;
grant select on public.ap_runs to authenticated;
grant select, insert, update on public.ap_chunks, public.ap_runs, public.ap_actions,
  public.ap_checkout_attempts, public.ap_orders, public.ap_stripe_events to service_role;

create policy "Guest may read their own mission run"
  on public.ap_runs for select to authenticated
  using ((select auth.uid()) = player_id);

alter publication supabase_realtime add table public.ap_runs;

create function public.ap_find_chunks(
  p_run uuid, p_player uuid, p_model text, p_embedding extensions.vector(1536),
  p_current_only boolean, p_kind text, p_limit integer
)
returns table (
  id text, title text, content text, source text, region text, authority text, issued_on date,
  version text, kind text, facts jsonb, similarity double precision
)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.title, c.content, c.source, c.region, c.authority, c.issued_on, c.version, c.kind, c.facts,
    1 - (c.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.ap_chunks c
  join public.ap_runs r on r.mission = c.business and r.mission_version = c.mission_version
  where r.id = p_run and r.player_id = p_player and c.embedding_model = p_model and c.embedding is not null
    and (not p_current_only or c.is_current)
    and (p_kind = 'all' or c.kind = p_kind)
  order by c.embedding operator(extensions.<=>) p_embedding, c.id
  limit least(greatest(p_limit, 1), 8);
$$;

create function public.ap_apply_step(
  p_run uuid, p_player uuid, p_revision integer, p_request uuid,
  p_action jsonb, p_state jsonb, p_attempt jsonb default null
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  current_revision integer;
  recorded jsonb;
begin
  select revision into current_revision from public.ap_runs
  where id = p_run and player_id = p_player for update;
  if not found then raise sqlstate 'P0002' using message = 'Run not found'; end if;

  select action into recorded from public.ap_actions where run_id = p_run and request_id = p_request;
  if found then
    if recorded <> p_action then
      raise sqlstate '40001' using message = 'Request ID already used';
    end if;
    return jsonb_build_object('applied', false, 'revision', current_revision);
  end if;
  if current_revision <> p_revision then
    raise sqlstate '40001' using message = 'Mission revision changed';
  end if;

  if p_attempt is not null then
    insert into public.ap_checkout_attempts(id, run_id, quote_id, amount_minor, currency)
    values ((p_attempt->>'id')::uuid, p_run, (p_attempt->>'quoteId')::uuid,
      (p_attempt->>'priceMinor')::integer, lower(p_attempt->>'currency'));
  end if;

  insert into public.ap_actions(run_id, request_id, action) values (p_run, p_request, p_action);
  update public.ap_runs set state = p_state, revision = current_revision + 1, updated_at = now()
  where id = p_run;
  return jsonb_build_object('applied', true, 'revision', current_revision + 1);
end;
$$;

create function public.ap_record_stripe_event(
  p_event text, p_type text, p_attempt uuid, p_stripe text, p_payment text,
  p_amount integer, p_currency text, p_status text
)
returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  attempt public.ap_checkout_attempts%rowtype;
  run public.ap_runs%rowtype;
  order_id uuid;
  event jsonb;
  next_status text;
  next_state jsonb;
begin
  select * into attempt from public.ap_checkout_attempts where id = p_attempt;
  if not found then return 'unknown'; end if;
  select * into run from public.ap_runs where id = attempt.run_id for update;
  select * into attempt from public.ap_checkout_attempts where id = p_attempt for update;

  if attempt.stripe_id is null then return 'unlinked'; end if;
  if attempt.stripe_id <> p_stripe or attempt.amount_minor <> p_amount
    or attempt.currency <> p_currency or p_status not in ('pending','paid','failed','expired') then
    return 'mismatch';
  end if;
  if p_status = 'paid' and p_payment is null then return 'mismatch'; end if;

  insert into public.ap_stripe_events(id, attempt_id, event_type)
  values (p_event, p_attempt, p_type) on conflict (id) do nothing;
  if not found then return 'duplicate'; end if;

  -- A confirmed payment is monotonic. Delayed pending/expired notifications cannot undo it.
  if attempt.status = 'paid' or (attempt.status in ('failed','expired') and p_status = 'pending') then
    return 'recorded';
  end if;
  next_status := p_status;
  update public.ap_checkout_attempts set status = next_status where id = p_attempt;

  if next_status = 'paid' then
    insert into public.ap_orders(attempt_id, stripe_payment_id, amount_minor, currency)
    values (p_attempt, p_payment, p_amount, p_currency) on conflict (attempt_id) do nothing;
    select id into order_id from public.ap_orders where attempt_id = p_attempt;
  end if;

  if run.state #>> '{checkout,id}' = p_attempt::text
    and run.state #>> '{quote,id}' = attempt.quote_id::text then
    next_state := jsonb_set(jsonb_set(run.state, '{checkout,status}', to_jsonb(next_status)),
      '{checkout,stripeId}', to_jsonb(p_stripe), true);
    if order_id is not null then
      next_state := jsonb_set(next_state, '{checkout,orderId}', to_jsonb(order_id), true);
    end if;
    event := jsonb_build_object('id', p_event, 'at', now(), 'actor', 'webhook', 'parent', p_attempt::text,
      'label', case next_status when 'paid' then 'Stripe verified the test order'
      when 'expired' then 'Stripe test checkout expired' when 'failed' then 'Stripe could not confirm payment'
      else 'Stripe is waiting for payment confirmation' end);
    next_state := jsonb_set(next_state, '{events}', (next_state->'events') || jsonb_build_array(event));
    next_state := jsonb_set(next_state, '{tasks,payments,status}',
      to_jsonb(case next_status when 'paid' then 'done' when 'pending' then 'working' else 'blocked' end));
    next_state := jsonb_set(next_state, '{tasks,payments,note}', event->'label');
    update public.ap_runs set state = next_state, revision = revision + 1, updated_at = now() where id = run.id;
  end if;
  return 'recorded';
end;
$$;

revoke all on function public.ap_find_chunks(uuid,uuid,text,extensions.vector,boolean,text,integer) from public, anon, authenticated;
revoke all on function public.ap_apply_step(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.ap_record_stripe_event(text,text,uuid,text,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.ap_find_chunks(uuid,uuid,text,extensions.vector,boolean,text,integer) to service_role;
grant execute on function public.ap_apply_step(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb) to service_role;
grant execute on function public.ap_record_stripe_event(text,text,uuid,text,text,integer,text,text) to service_role;
