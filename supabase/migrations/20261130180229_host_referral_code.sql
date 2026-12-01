-- Enlace propio del Host (alcance 62 y 426): un código corto y único por perfil Host, que forma
-- el enlace /r/<código>. La persona que se registra desde él queda con
-- accounts.referred_by_host_id de ese Host (lo escribe el servidor en su primer onboarding).
-- Reglas en lib/domain/referral.ts.

alter table public.profiles
  add column referral_code text unique
    check (referral_code ~ '^[a-z0-9]{8,16}$');

comment on column public.profiles.referral_code is
  'Código del enlace propio del Host (/r/<código>). Solo perfiles Host, siempre presente en ellos. Lo genera el servidor al activar el Modo Host; no cambia.';

-- Perfiles Host que ya existen (en dev y staging, los del seed): un código de 10 caracteres.
update public.profiles
set referral_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
where segment = 'host' and referral_code is null;

alter table public.profiles
  add constraint profiles_referral_code_host_only
    check ((segment = 'host') = (referral_code is not null));

-- Sin grants nuevos: authenticated ya lee sus propios perfiles y no puede escribir esta columna
-- (solo display_name y bio). La búsqueda por código la hace el servidor.
