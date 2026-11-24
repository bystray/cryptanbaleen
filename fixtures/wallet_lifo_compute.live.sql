CREATE OR REPLACE FUNCTION crypton.wallet_lifo_compute(p_token bigint, p_addresses text[] DEFAULT NULL::text[], p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(address text, remaining numeric, cost_usd numeric, entry_usd numeric, entry_at timestamp with time zone, realized_usd numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'crypton', 'public'
AS $function$
#variable_conflict use_column
declare
  r record;
  eps constant numeric := 0.001;
  emit_all boolean := p_addresses is not null;
  tg text[];                 -- кошельки, которые просят вернуть
  closure text[];            -- они и все их родители по цепочке передач, по возрастанию адреса
  nadr integer;
  names text[];
  top integer[];             -- вершина стопки кошелька: индекс лота, 0 — пусто
  realized numeric[];
  had_sell boolean[];
  has_ev boolean[];
  want boolean[];
  nl integer := 0;           -- число лотов во всех стопках
  l_prev integer[] := '{}';  -- лот ниже в той же стопке, 0 — дно
  l_vol numeric[] := '{}';
  l_px numeric[] := '{}';
  l_at timestamptz[] := '{}';
  ai integer;
  j integer;
  need numeric;
  take numeric;
  rem numeric;
  cost numeric;
  first_at timestamptz;
begin
  if emit_all and coalesce(array_length(p_addresses, 1), 0) = 0 then
    return;
  end if;

  if emit_all then
    tg := p_addresses;
  else
    /* как в 277: все адреса, у которых в журнале есть продажа (обнулившиеся кошельки в token_balances уже удалены) */
    select coalesce(array_agg(distinct s.address), '{}') into tg
      from crypton.token_trades s
     where s.token_id = p_token and s.kind = 'sell';
  end if;

  /* Родители по цепочке: кто передавал токены кошелькам из tg, кому передавал тот, и так вверх. Возвраты замыкают цикл, union его обрывает. */
  with recursive
  oi as materialized (
    select q.address, q.kind, q.tx, q.seq,
           nullif(case when q.kind = 'out' then max(case when q.kind = 'in' then q.address end) over (partition by q.tx, q.tokens, q.rn)
                       else max(case when q.kind = 'out' then q.address end) over (partition by q.tx, q.tokens, q.rn) end, q.address) as partner
      from (
        select t.address, t.kind, t.tx, t.tokens, t.seq,
               row_number() over (partition by t.tx, t.tokens, t.kind order by t.seq, t.address) as rn
          from crypton.token_trades t
         where t.token_id = p_token and t.kind in ('out', 'in') and (p_at is null or t.at <= p_at)
      ) q
  ),
  pr as materialized (
    select o.address as parent, o.partner as child from oi o where o.kind = 'out' and o.partner is not null
  ),
  clo(address) as (
    select x from unnest(tg) as x
    union
    select pr.parent from pr join clo on pr.child = clo.address
  )
  select coalesce(array_agg(c.address order by c.address), '{}') into closure from clo c;

  nadr := coalesce(array_length(closure, 1), 0);
  if nadr = 0 then
    return;
  end if;
  names := closure;
  top := array_fill(0, array[nadr]);
  realized := array_fill(0::numeric, array[nadr]);
  had_sell := array_fill(false, array[nadr]);
  has_ev := array_fill(false, array[nadr]);
  select array_agg(x.address in (select unnest(tg)) order by x.ai) into want
    from unnest(closure) with ordinality as x(address, ai);

  for r in
    with
    oi as materialized (
      select q.address, q.kind, q.tx, q.seq,
             nullif(case when q.kind = 'out' then max(case when q.kind = 'in' then q.address end) over (partition by q.tx, q.tokens, q.rn)
                         else max(case when q.kind = 'out' then q.address end) over (partition by q.tx, q.tokens, q.rn) end, q.address) as partner
        from (
          select t.address, t.kind, t.tx, t.tokens, t.seq,
                 row_number() over (partition by t.tx, t.tokens, t.kind order by t.seq, t.address) as rn
            from crypton.token_trades t
           where t.token_id = p_token and t.kind in ('out', 'in') and (p_at is null or t.at <= p_at)
        ) q
    )
    select u.ai::integer as ai, t.kind as k, t.tokens as v, t.price_usd as px, t.at,
           cu.ai::integer as partner_ai, (x.partner is not null) as paired
      from crypton.token_trades t
      join unnest(closure) with ordinality as u(address, ai) on u.address = t.address
      left join oi x on x.address = t.address and x.tx = t.tx and x.seq = t.seq and x.kind = t.kind
      left join unnest(closure) with ordinality as cu(address, ai) on cu.address = x.partner
     where t.token_id = p_token
       and t.kind in ('buy', 'sell', 'out', 'in')
       and (p_at is null or t.at <= p_at)
     order by t.at, t.block, t.seq, t.tx
  loop
    ai := r.ai;
    has_ev[ai] := true;

    if r.k in ('buy', 'in') then
      /* in от родителя лотов не открывает сам: лоты придут вместе с уходом родителя (ниже), с его ценами */
      if r.k = 'in' and r.paired then
        null;
      elsif r.px is not null and r.px > 0 and r.v > 0 then
        nl := nl + 1;
        l_prev[nl] := top[ai];
        l_vol[nl] := r.v;
        l_px[nl] := r.px;
        l_at[nl] := r.at;
        top[ai] := nl;
      end if;
    elsif top[ai] > 0 and r.v > 0 then
      /* передача кошельку: потомок получает вход родителя на этот момент (тот же L, что показывает график: средневзвешенная цена всех оставшихся
         лотов и время самого старого из них) одним лотом на переданную сумму. Считаем до того, как уход снимет лоты родителя. */
      if r.k = 'out' and r.partner_ai is not null then
        rem := 0;
        cost := 0;
        first_at := null;
        j := top[ai];
        while j > 0 loop
          if l_vol[j] > eps then
            rem := rem + l_vol[j];
            cost := cost + l_vol[j] * l_px[j];
            first_at := l_at[j];
          end if;
          j := l_prev[j];
        end loop;
        if rem > eps then
          nl := nl + 1;
          l_prev[nl] := top[r.partner_ai];
          l_vol[nl] := least(r.v, rem);
          l_px[nl] := cost / rem;
          l_at[nl] := first_at;
          top[r.partner_ai] := nl;
        end if;
      end if;
      need := r.v;
      while need > eps and top[ai] > 0 loop
        j := top[ai];
        take := least(need, l_vol[j]);
        if r.k = 'sell' and r.px is not null and r.px > 0 then
          realized[ai] := realized[ai] + take * (r.px - l_px[j]);
          had_sell[ai] := true;
        end if;
        l_vol[j] := l_vol[j] - take;
        need := need - take;
        if l_vol[j] <= eps then
          top[ai] := l_prev[j];
        end if;
      end loop;
      if r.k = 'sell' and r.px is not null and r.px > 0 then
        had_sell[ai] := true;
      end if;
    elsif r.k = 'sell' then
      had_sell[ai] := true;
    end if;
  end loop;

  for ai in 1 .. nadr loop
    if want[ai] and has_ev[ai] and (had_sell[ai] or emit_all) then
      rem := 0;
      cost := 0;
      first_at := null;
      j := top[ai];
      while j > 0 loop
        if l_vol[j] > eps then
          rem := rem + l_vol[j];
          cost := cost + l_vol[j] * l_px[j];
          first_at := l_at[j];   -- идём сверху вниз: последний записанный — самый нижний лот
        end if;
        j := l_prev[j];
      end loop;
      address := names[ai];
      remaining := rem;
      cost_usd := cost;
      entry_usd := case when rem > eps then cost / rem end;
      entry_at := first_at;
      realized_usd := realized[ai];
      return next;
    end if;
  end loop;
end
$function$

