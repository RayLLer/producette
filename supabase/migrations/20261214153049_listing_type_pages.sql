-- Páginas por categoría (N5; decisiones del 14 de diciembre de 2026 en la sección 5 del alcance):
-- una por cada tipo activo del catálogo, con URL legible en cada idioma
-- (/es/miami/<slug_es> y /en/miami/<slug_en>) y un título y una introducción propios.
--
-- Los slugs no cambian nunca, igual que la clave: son URLs que Google y la gente guardan. Se
-- crean con el tipo a partir de sus nombres (lib/server/catalog.ts). Los textos los escribe el
-- equipo y el admin los ajusta desde el panel, con motivo en audit_log. Sin texto propio, la
-- página usa uno genérico. Son datos públicos: la tabla ya se lee sin sesión.

alter table public.listing_types
  add column slug_es text check (slug_es ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug_es) <= 60),
  add column slug_en text check (slug_en ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug_en) <= 60),
  add column page_title_es text check (length(trim(page_title_es)) between 1 and 80),
  add column page_title_en text check (length(trim(page_title_en)) between 1 and 80),
  add column page_intro_es text check (length(trim(page_intro_es)) between 1 and 400),
  add column page_intro_en text check (length(trim(page_intro_en)) between 1 and 400);

comment on column public.listing_types.slug_es is 'URL de la página de la categoría en español (/es/miami/<slug_es>). No cambia nunca.';
comment on column public.listing_types.slug_en is 'URL de la página de la categoría en inglés (/en/miami/<slug_en>). No cambia nunca.';

update public.listing_types t set
  slug_es = v.slug_es, slug_en = v.slug_en,
  page_title_es = v.title_es, page_title_en = v.title_en,
  page_intro_es = v.intro_es, page_intro_en = v.intro_en
from (values
  ('loft-o-estudio', 'lofts-y-estudios', 'lofts-and-studios',
   'Lofts y estudios en Miami', 'Lofts and studios in Miami',
   'Lofts industriales y estudios con ciclorama para sesiones de fotos, entrevistas, comerciales y eventos pequeños. Hosts verificados, contrato digital y Pago Protegido.',
   'Industrial lofts and studios with cycloramas for photo shoots, interviews, commercials and small events. Verified Hosts, digital contracts and Protected Payment.'),
  ('rooftop-o-terraza', 'rooftops-y-terrazas', 'rooftops-and-terraces',
   'Rooftops y terrazas en Miami', 'Rooftops and terraces in Miami',
   'Terrazas con vista para atardeceres, lanzamientos de marca, videoclips y rodajes con el skyline de Miami de fondo.',
   'Terraces with a view for sunsets, brand launches, music videos and shoots with the Miami skyline behind you.'),
  ('casa-o-villa', 'casas-y-villas', 'houses-and-villas',
   'Casas y villas en Miami', 'Houses and villas in Miami',
   'Casas con jardín o piscina para sesiones de moda, cenas de marca, comerciales y rodajes de varios días.',
   'Homes with gardens or pools for fashion shoots, brand dinners, commercials and multi-day productions.'),
  ('patio-o-jardin', 'patios-y-jardines', 'patios-and-gardens',
   'Patios y jardines en Miami', 'Patios and gardens in Miami',
   'Espacios al aire libre con vegetación tropical y luz natural para fotos, entrevistas y eventos íntimos.',
   'Outdoor spaces with tropical greenery and natural light for photos, interviews and intimate events.'),
  ('yate-o-embarcacion', 'yates-y-embarcaciones', 'yachts-and-boats',
   'Yates y embarcaciones en Miami', 'Yachts and boats in Miami',
   'Yates y embarcaciones para paseos, sesiones de fotos, videoclips y eventos en la bahía de Biscayne.',
   'Yachts and boats for cruises, photo shoots, music videos and events on Biscayne Bay.'),
  ('local-comercial', 'locales-comerciales', 'commercial-spaces',
   'Restaurantes, bares y tiendas en Miami', 'Restaurants, bars and shops in Miami',
   'Restaurantes, bares y tiendas que abren sus puertas para rodajes, comerciales y eventos fuera de horario.',
   'Restaurants, bars and shops that open their doors for shoots, commercials and after-hours events.'),
  ('galeria-o-salon-de-eventos', 'galerias-y-salones-de-eventos', 'galleries-and-event-venues',
   'Galerías y salones de eventos en Miami', 'Galleries and event venues in Miami',
   'Galerías de arte y salones para lanzamientos, exposiciones, presentaciones y eventos de marca.',
   'Art galleries and venues for launches, exhibitions, presentations and brand events.'),
  ('oficina', 'oficinas', 'offices',
   'Oficinas en Miami', 'Offices in Miami',
   'Oficinas y espacios de trabajo para escenas corporativas, entrevistas, castings y reuniones de producción.',
   'Offices and workspaces for corporate scenes, interviews, castings and production meetings.'),
  ('otra-locacion', 'otras-locaciones', 'other-locations',
   'Otras locaciones en Miami', 'Other locations in Miami',
   'Locaciones únicas que no caben en una sola categoría: bodegas, estudios de grabación, canchas y más.',
   'Unique locations that do not fit a single category: warehouses, recording studios, courts and more.'),
  ('catering', 'catering', 'catering',
   'Catering para producciones en Miami', 'Catering for productions in Miami',
   'Catering para rodajes, sesiones y eventos: desde el desayuno del equipo hasta la cena de lanzamiento.',
   'Catering for shoots, sessions and events: from the crew breakfast to the launch dinner.'),
  ('limpieza', 'limpieza', 'cleaning',
   'Limpieza para producciones en Miami', 'Cleaning for productions in Miami',
   'Equipos de limpieza antes y después de un rodaje o un evento, para entregar el espacio como lo encontraste.',
   'Cleaning crews before and after a shoot or an event, so the space is returned as you found it.'),
  ('seguridad', 'seguridad', 'security',
   'Seguridad para producciones en Miami', 'Security for productions in Miami',
   'Personal de seguridad para rodajes en la calle, eventos y cuidado de equipo.',
   'Security staff for street shoots, events and equipment protection.'),
  ('montaje-y-desmontaje-de-set', 'montaje-y-desmontaje-de-set', 'set-build-and-strike',
   'Montaje y desmontaje de set en Miami', 'Set build and strike in Miami',
   'Equipos que arman y desarman escenografías, tarimas y decoración para producciones y eventos.',
   'Crews that build and strike sets, stages and decor for productions and events.'),
  ('drone-con-piloto', 'drones-con-piloto', 'drones-with-pilot',
   'Drones con piloto en Miami', 'Drones with a pilot in Miami',
   'Tomas aéreas con piloto de drone para comerciales, bienes raíces, eventos y videoclips.',
   'Aerial footage with a drone pilot for commercials, real estate, events and music videos.'),
  ('alquiler-de-equipo', 'alquiler-de-equipo', 'equipment-rental',
   'Alquiler de equipo en Miami', 'Equipment rental in Miami',
   'Luces, sonido y mobiliario para producciones y eventos, con entrega en la locación.',
   'Lighting, sound and furniture for productions and events, delivered to the location.'),
  ('transporte', 'transporte', 'transportation',
   'Transporte para producciones en Miami', 'Transportation for productions in Miami',
   'Traslados de equipo, talento y producción entre locaciones de Miami.',
   'Moving crew, talent and gear between locations around Miami.'),
  ('otro-servicio', 'otros-servicios', 'other-services',
   'Otros servicios de producción en Miami', 'Other production services in Miami',
   'Servicios para tu producción que no caben en una sola categoría.',
   'Services for your production that do not fit a single category.')
) as v (key, slug_es, slug_en, title_es, title_en, intro_es, intro_en)
where t.key = v.key;

-- Tipos creados en dev después de la lista inicial: slug a partir de la clave.
update public.listing_types set slug_es = key where slug_es is null;
update public.listing_types set slug_en = key where slug_en is null;

alter table public.listing_types
  alter column slug_es set not null,
  alter column slug_en set not null,
  add constraint listing_types_slug_es_key unique (slug_es),
  add constraint listing_types_slug_en_key unique (slug_en);
