-- [17-dic-2026] Buzón de solicitudes (ícono «Ayuda» junto a «Salir»).
-- Misma tabla y bucket en cada app (AdminApp, Ingeniería, IS-PMT).
-- Cualquiera que haya iniciado sesión puede mandar; solo ve las suyas.
-- La tarea programada de Fran lo lee con el service role.
create table if not exists public.buzon_solicitudes (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  app         text not null,
  tipo        text not null default 'problema' check (tipo in ('problema','mejora')),
  titulo      text not null check (char_length(titulo) between 1 and 140),
  descripcion text not null check (char_length(descripcion) between 1 and 5000),
  quien       text not null,
  email       text,
  user_id     uuid default auth.uid(),
  screenshot  text,
  pantalla    text,
  estado      text not null default 'nueva' check (estado in ('nueva','en_revision','hecha','descartada')),
  respuesta   text
);
alter table public.buzon_solicitudes enable row level security;
drop policy if exists buzon_insert on public.buzon_solicitudes;
create policy buzon_insert on public.buzon_solicitudes for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists buzon_select on public.buzon_solicitudes;
create policy buzon_select on public.buzon_solicitudes for select to authenticated
  using (user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('buzon','buzon', false, 8388608, array['image/png','image/jpeg','image/webp','image/gif','image/heic'])
on conflict (id) do nothing;
drop policy if exists buzon_subir on storage.objects;
create policy buzon_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'buzon');

-- [17-dic-2026] Aviso a quien pidió cuando su solicitud queda «hecha».
alter table public.buzon_solicitudes add column if not exists correo_aviso text;
alter table public.buzon_solicitudes add column if not exists avisado_at timestamptz;
create extension if not exists pg_net;
create or replace function public.buzon_avisar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'hecha' and old.estado is distinct from 'hecha' and new.avisado_at is null then
    perform net.http_post(
      url := 'https://gkoibrjhlqmuiuedrtaz.supabase.co/functions/v1/buzon-avisar',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type":"application/json"}'::jsonb);
  end if;
  return new;
end $$;
drop trigger if exists buzon_avisar on public.buzon_solicitudes;
create trigger buzon_avisar after update of estado on public.buzon_solicitudes
  for each row execute function public.buzon_avisar();

-- [23-dic-2026] Aviso a Fran en cuanto entra una solicitud (de cualquier app).
alter table public.buzon_solicitudes add column if not exists aviso_nueva_at timestamptz;
create or replace function public.buzon_nueva() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://gkoibrjhlqmuiuedrtaz.supabase.co/functions/v1/buzon-avisar',
    body := jsonb_build_object('id', new.id, 'nueva', true),
    headers := '{"Content-Type":"application/json"}'::jsonb);
  return new;
end $$;
drop trigger if exists buzon_nueva on public.buzon_solicitudes;
create trigger buzon_nueva after insert on public.buzon_solicitudes
  for each row execute function public.buzon_nueva();
