-- Respuestas a una cotización (N7, parte 7b; decisiones del 21 de diciembre de 2026 en la sección 5
-- del alcance; docs/cotizaciones.md). El Cliente acepta, rechaza o contraoferta; el Host acepta o
-- declina la contraoferta. Todo lo escribe el servidor (lib/server/quotes.ts); esta migración solo
-- agrega el motivo opcional del rechazo. Aditiva.

-- Motivo del rechazo del Cliente: opcional, de una lista corta, con una nota opcional. Lo ven las
-- dos partes en la tarjeta. Las claves coinciden con REJECT_REASONS de lib/domain/quotes.ts.
alter table public.quotes
  add column reject_reason text check (reject_reason in ('price', 'dates', 'foundOther', 'other')),
  add column reject_note text check (length(reject_note) <= 500),
  -- Solo en una cotización rechazada.
  add constraint quotes_reject_only_when_rejected check (
    (reject_reason is null and reject_note is null) or status = 'rejected'
  );

comment on column public.quotes.reject_reason is
  'Motivo opcional del rechazo del Cliente (price, dates, foundOther, other). Lo ven las dos partes.';

-- El grant de quotes es por columna (oculta la comisión y el neto del Host): las columnas nuevas
-- se agregan a mano. Las dos partes pueden leer el motivo.
grant select (reject_reason, reject_note) on public.quotes to authenticated;
