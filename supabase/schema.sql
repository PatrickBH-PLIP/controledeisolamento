-- Execute inteiro no SQL Editor. Cria objetos novos (iso_*) sem apagar tabelas antigas.
begin;
create table if not exists public.iso_pessoas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  cargo text not null check (length(trim(cargo)) > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists public.iso_movimentos (
  id bigint generated always as identity primary key,
  lote uuid not null,
  pessoa_id uuid not null references public.iso_pessoas(id),
  nome text not null,
  cargo text not null,
  tipo text not null check (tipo in ('saida','devolucao')),
  material text not null check (material in ('zebrada','vermelha','pedestal','cone')),
  quantidade numeric(10,2) not null check (quantidade > 0),
  local text not null,
  data date not null,
  criado_em timestamptz not null default now(),
  usuario uuid default auth.uid(),
  check (material in ('zebrada','vermelha') or quantidade = trunc(quantidade))
);
create index if not exists iso_mov_pessoa on public.iso_movimentos(pessoa_id, material);
create index if not exists iso_mov_lote on public.iso_movimentos(lote);

create or replace view public.iso_saldos with (security_invoker = true) as
  select pessoa_id, material,
         sum(case when tipo = 'saida' then quantidade else -quantidade end) as saldo
  from public.iso_movimentos group by pessoa_id, material;

-- Única forma de gravar movimentos: atômica e com bloqueio por pessoa
create or replace function public.iso_registrar(
  p_lote uuid, p_pessoa uuid, p_tipo text, p_data date, p_local text, p_itens jsonb
) returns void language plpgsql security definer set search_path = public as $$
declare v_p iso_pessoas; r record; v_saldo numeric;
begin
  if auth.uid() is null then raise exception 'Faça login para registrar.'; end if;
  select * into v_p from iso_pessoas where id = p_pessoa for update;
  if not found then raise exception 'Pessoa não encontrada.'; end if;
  if exists (select 1 from iso_movimentos where lote = p_lote) then return; end if; -- reenvio
  if p_tipo = 'saida' and not v_p.ativo then raise exception 'Pessoa desativada não pode retirar material.'; end if;
  if p_data is null or coalesce(trim(p_local),'') = '' then raise exception 'Informe data e local.'; end if;
  if coalesce(jsonb_array_length(p_itens),0) = 0 then raise exception 'Adicione ao menos um material.'; end if;
  for r in select material, sum(quantidade) q, bool_and(quantidade > 0 and quantidade = round(quantidade,2)) ok
           from jsonb_to_recordset(p_itens) as x(material text, quantidade numeric) group by material loop
    if r.ok is not true then raise exception 'Quantidade inválida (positiva, até 2 casas).'; end if;
    if p_tipo = 'devolucao' then
      select coalesce(sum(saldo),0) into v_saldo from iso_saldos where pessoa_id = p_pessoa and material = r.material;
      if r.q > v_saldo then raise exception 'Devolução de % maior que o saldo (%).', r.material, v_saldo; end if;
    end if;
    insert into iso_movimentos(lote,pessoa_id,nome,cargo,tipo,material,quantidade,local,data)
    values (p_lote,v_p.id,v_p.nome,v_p.cargo,p_tipo,r.material,r.q,trim(p_local),p_data);
  end loop;
end $$;

alter table public.iso_pessoas enable row level security;
alter table public.iso_movimentos enable row level security;
revoke all on public.iso_pessoas, public.iso_movimentos, public.iso_saldos from anon, authenticated;
grant select, insert, update on public.iso_pessoas to authenticated;
grant select on public.iso_movimentos, public.iso_saldos to authenticated;
revoke all on function public.iso_registrar(uuid,uuid,text,date,text,jsonb) from public, anon;
grant execute on function public.iso_registrar(uuid,uuid,text,date,text,jsonb) to authenticated;
drop policy if exists iso_p_sel on public.iso_pessoas;
drop policy if exists iso_p_ins on public.iso_pessoas;
drop policy if exists iso_p_upd on public.iso_pessoas;
drop policy if exists iso_m_sel on public.iso_movimentos;
create policy iso_p_sel on public.iso_pessoas for select to authenticated using (true);
create policy iso_p_ins on public.iso_pessoas for insert to authenticated with check (true);
create policy iso_p_upd on public.iso_pessoas for update to authenticated using (true) with check (true);
create policy iso_m_sel on public.iso_movimentos for select to authenticated using (true);
commit;
