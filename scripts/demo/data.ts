// Demo content for scripts/seed-demo.ts: Hosts and listings that look like production, for
// producette-dev and staging only. Every one of the 17 catalog types has at least one listing;
// a few are written in only one language, to show the "Solo disponible en …" label.
//
// Names, addresses and businesses are invented. Addresses are plausible streets inside each
// zone (they only become visible after a payment, which demo data never has).

export interface DemoHost {
  tag: string; // email alias: base+<tag>@…
  name: string;
  /** Host bio ("Sobre ti como Host") as the Host wrote it; profiles keep a single bio. */
  bioEs: string | null;
  bioEn: string | null;
}

type Zone =
  | 'wynwood' | 'brickell' | 'downtown' | 'midtown' | 'design-district' | 'little-haiti' | 'little-havana'
  | 'south-beach' | 'miami-beach' | 'biscayne' | 'key-biscayne' | 'coconut-grove' | 'coral-gables'
  | 'north-miami' | 'doral';

interface Common {
  slug: string; // stable id of the demo listing (also the id seed)
  host: string; // DemoHost.tag
  type: string; // listing_types.key
  primary: 'es' | 'en';
  titleEs?: string;
  titleEn?: string;
  descriptionEs?: string;
  descriptionEn?: string;
  rulesEs?: string;
  rulesEn?: string;
  hourly: number; // dollars
  minHours: number;
  daily?: number;
  features: string[];
  /**
   * Pixabay photo ids, in order (the first is the cover; 5 minimum to publish). Picked by hand
   * from the search results so they match the listing; never people who could be recognized as
   * public figures, nor characters from films or series.
   */
  photos: number[];
  /** Days since it was published (under 30 gets the "new" bonus). */
  publishedDaysAgo: number;
  /** Weekly hours: [first weekday 1–7, last weekday, start hour, end hour]. */
  hours: [number, number, number, number][];
}

export interface DemoLocation extends Common {
  kind: 'location';
  zone: Zone;
  address: string;
  lat: number;
  lng: number;
  capacity: number;
  cleaningFee?: number;
  permits?: boolean;
  coi?: boolean;
  bufferHours: number;
}

export interface DemoService extends Common {
  kind: 'service';
  allMiami: boolean;
  zones: Zone[];
}

export type DemoListing = DemoLocation | DemoService;

export const DEMO_HOSTS: DemoHost[] = [
  {
    tag: 'demo-valentina',
    name: 'Valentina Ríos',
    bioEs: 'Fotógrafa y productora. Abrí mi loft en Wynwood en 2018 y desde entonces lo uso para mis sesiones y lo comparto con otros equipos. Respondo el mismo día.',
    bioEn: 'Photographer and producer. I opened my Wynwood loft in 2018 and share it with other crews when I am not shooting. I reply the same day.',
  },
  {
    tag: 'demo-marcus',
    name: 'Marcus Bennett',
    bioEs: null,
    bioEn: 'Captain and boat owner for 15 years. I host music videos, brand shoots and sunset sessions on the bay. Safety briefing included on every booking.',
  },
  {
    tag: 'demo-camila',
    name: 'Camila Ortega',
    bioEs: 'Arquitecta. Mi casa en Coral Gables y el jardín de Coconut Grove han salido en catálogos de moda y comerciales. También hago estilismo y maquillaje para set.',
    bioEn: 'Architect. My Coral Gables home and the Coconut Grove garden have been used for fashion catalogs and commercials. I also do on-set styling and makeup.',
  },
  {
    tag: 'demo-diego',
    name: 'Diego Fernández',
    bioEs: 'Administro espacios comerciales en Downtown, Design District y la Pequeña Habana. Conozco los permisos de rodaje de la ciudad y ayudo con el papeleo.',
    bioEn: null,
  },
  {
    tag: 'demo-sofia',
    name: 'Sofía Martínez',
    bioEs: 'Chef y dueña de una empresa de catering para producciones. Menús para equipos de 10 a 200 personas, con opciones veganas y sin gluten.',
    bioEn: 'Chef and owner of a production catering company. Menus for crews of 10 to 200, with vegan and gluten-free options.',
  },
  {
    tag: 'demo-andres',
    name: 'Andrés Castillo',
    bioEs: 'Ex policía con licencia de seguridad de Florida. Coordino guardias y transporte para rodajes y eventos en todo Miami.',
    bioEn: 'Former police officer with a Florida security license. I coordinate guards and transportation for shoots and events across Miami.',
  },
  {
    tag: 'demo-jordan',
    name: 'Jordan Hayes',
    bioEs: null,
    bioEn: 'FAA Part 107 drone pilot and gaffer. I rent lighting and grip packages and build sets for commercials and music videos.',
  },
  {
    tag: 'demo-lucia',
    name: 'Lucía Morales',
    bioEs: 'Directora de arte. Tengo un estudio con ciclorama en Little Haiti, una casa Art Deco en Miami Beach y una bodega en Doral para producciones grandes.',
    bioEn: null,
  },
];

const EVERY_DAY = (from: number, to: number): [number, number, number, number][] => [[1, 7, from, to]];
const WEEKDAYS_AND_WEEKEND = (wFrom: number, wTo: number, sFrom: number, sTo: number): [number, number, number, number][] => [
  [1, 5, wFrom, wTo],
  [6, 7, sFrom, sTo],
];

export const DEMO_LISTINGS: DemoListing[] = [
  // ---------- Locaciones ----------
  {
    slug: 'loft-wynwood',
    kind: 'location',
    host: 'demo-valentina',
    type: 'loft-o-estudio',
    primary: 'es',
    titleEs: 'Loft industrial con ladrillo y luz norte en Wynwood',
    titleEn: 'Industrial brick loft with north light in Wynwood',
    descriptionEs:
      'Loft de 220 m² con paredes de ladrillo, techos de 5 m y ventanales al norte que dan luz pareja todo el día. Ideal para moda, retratos, entrevistas y comerciales pequeños. Hay zona de maquillaje, cocina y un sofá vintage que se puede mover.\n\nA dos cuadras de los murales de Wynwood.',
    descriptionEn:
      'A 2,400 sq ft loft with brick walls, 16 ft ceilings and north-facing windows that give even light all day. Great for fashion, portraits, interviews and small commercials. Makeup area, kitchen and a movable vintage sofa.\n\nTwo blocks from the Wynwood murals.',
    rulesEs: 'Sin fiestas. Música hasta las 10 pm. Se entrega limpio y con los muebles en su lugar.',
    rulesEn: 'No parties. Music until 10 pm. Leave it clean with the furniture back in place.',
    hourly: 120,
    minHours: 2,
    daily: 900,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'camerino', 'cocina', 'luz-natural', 'luces', 'fondos'],
    photos: [10524673, 593355, 10496593, 1834784, 2600919, 2591376, 10496590, 4863689],
    publishedDaysAgo: 75,
    hours: EVERY_DAY(8, 22),
    zone: 'wynwood',
    address: '2520 NW 2nd Ave, Miami, FL 33127',
    lat: 25.8008,
    lng: -80.1992,
    capacity: 30,
    cleaningFee: 75,
    bufferHours: 1,
  },
  {
    slug: 'estudio-ciclorama-little-haiti',
    kind: 'location',
    host: 'demo-lucia',
    type: 'loft-o-estudio',
    primary: 'es',
    titleEs: 'Estudio con ciclorama blanco de 6 metros',
    titleEn: 'Studio with a 20 ft white cyclorama',
    descriptionEs:
      'Estudio fotográfico con ciclorama blanco de 6 × 4 m, recién pintado, y parrilla de luces en el techo. Incluye kit de flashes, fondos de papel y camerino con espejo iluminado. Entrada de carga a nivel de calle.',
    descriptionEn:
      'Photo studio with a freshly painted 20 × 13 ft white cyclorama and a ceiling lighting grid. Strobe kit, paper backdrops and a dressing room with a lit mirror included. Street-level loading door.',
    rulesEs: 'Calzado limpio sobre el ciclorama. Repintar tiene un cargo si se mancha.',
    rulesEn: 'Clean shoes on the cyc. Repainting is charged if it gets marked.',
    hourly: 95,
    minHours: 2,
    daily: 700,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'camerino', 'ciclorama', 'luces', 'fondos', 'electricidad-alta-capacidad'],
    photos: [1850469, 4303312, 2560956, 643233, 6466671, 5769427, 1867286],
    publishedDaysAgo: 12,
    hours: EVERY_DAY(7, 23),
    zone: 'little-haiti',
    address: '6001 NE 2nd Ave, Miami, FL 33137',
    lat: 25.8302,
    lng: -80.1925,
    capacity: 20,
    bufferHours: 1,
  },
  {
    slug: 'daylight-studio-midtown',
    kind: 'location',
    host: 'demo-diego',
    type: 'loft-o-estudio',
    primary: 'en',
    titleEn: 'Daylight photo studio with props in Midtown',
    descriptionEn:
      'Bright corner studio with floor-to-ceiling windows on two sides, white oak floors and a prop room with chairs, plants and textiles. Popular for e-commerce, beauty and podcast recordings.',
    rulesEn: 'Max 15 people. No confetti or glitter.',
    hourly: 85,
    minHours: 2,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'luz-natural', 'ascensor'],
    photos: [2181947, 2576906, 4859938, 2100434, 6070117, 4508017],
    publishedDaysAgo: 40,
    hours: WEEKDAYS_AND_WEEKEND(8, 20, 10, 18),
    zone: 'midtown',
    address: '3401 N Miami Ave, Miami, FL 33127',
    lat: 25.8092,
    lng: -80.1946,
    capacity: 15,
    bufferHours: 0.5,
  },
  {
    slug: 'rooftop-brickell',
    kind: 'location',
    host: 'demo-valentina',
    type: 'rooftop-o-terraza',
    primary: 'es',
    titleEs: 'Rooftop con vista al skyline de Brickell',
    titleEn: 'Rooftop with Brickell skyline views',
    descriptionEs:
      'Terraza en el piso 28 con vista de 270° al skyline y a la bahía. Atardeceres increíbles, mobiliario lounge y barra. Perfecta para videoclips, lanzamientos de marca y sesiones al atardecer.',
    descriptionEn:
      'A 28th-floor terrace with 270° views of the skyline and the bay. Stunning sunsets, lounge furniture and a bar. Perfect for music videos, brand launches and golden-hour shoots.',
    rulesEs: 'Acceso por ascensor de servicio. Prohibido el uso de drones sin permiso del edificio.',
    rulesEn: 'Access through the service elevator. No drones without building approval.',
    hourly: 250,
    minHours: 3,
    daily: 1800,
    features: ['banos', 'ascensor', 'bar', 'sonido', 'mesas', 'sillas'],
    photos: [8366036, 3623321, 6878056, 552937, 2942991, 1262030, 380741],
    publishedDaysAgo: 60,
    hours: EVERY_DAY(10, 24),
    zone: 'brickell',
    address: '1100 Brickell Bay Dr, Miami, FL 33131',
    lat: 25.7625,
    lng: -80.1889,
    capacity: 60,
    cleaningFee: 150,
    coi: true,
    bufferHours: 2,
  },
  {
    slug: 'oceanfront-rooftop-miami-beach',
    kind: 'location',
    host: 'demo-marcus',
    type: 'rooftop-o-terraza',
    primary: 'en',
    titleEn: 'Oceanfront rooftop terrace in Miami Beach',
    descriptionEn:
      'Private rooftop right on the beach with an infinity-edge planter, daybeds and unobstructed ocean views. Sunrise shoots are our specialty. Building staff helps with load-in.',
    rulesEn: 'No glass on the deck. Quiet hours after 10 pm.',
    hourly: 300,
    minHours: 3,
    daily: 2200,
    features: ['banos', 'ascensor', 'piscina', 'bar'],
    photos: [6878053, 1629161, 1198921, 6953104, 1532170, 5152201],
    publishedDaysAgo: 8,
    hours: EVERY_DAY(6, 22),
    zone: 'miami-beach',
    address: '4401 Collins Ave, Miami Beach, FL 33140',
    lat: 25.8156,
    lng: -80.1226,
    capacity: 40,
    coi: true,
    bufferHours: 1,
  },
  {
    slug: 'villa-coral-gables',
    kind: 'location',
    host: 'demo-camila',
    type: 'casa-o-villa',
    primary: 'es',
    titleEs: 'Villa mediterránea con piscina en Coral Gables',
    titleEn: 'Mediterranean villa with pool in Coral Gables',
    descriptionEs:
      'Casa de 1926 restaurada, con patio central, fuente, piscina de agua salada y cocina de chef. Cinco ambientes distintos en una sola locación: sala con chimenea, biblioteca, comedor formal, terraza y jardín.',
    descriptionEn:
      'A restored 1926 home with a central courtyard, fountain, saltwater pool and chef’s kitchen. Five different looks in one location: living room with fireplace, library, formal dining room, terrace and garden.',
    rulesEs: 'Máximo 25 personas dentro de la casa. Protección de pisos obligatoria para equipo con ruedas.',
    rulesEn: 'Max 25 people inside the house. Floor protection required for wheeled gear.',
    hourly: 350,
    minHours: 4,
    daily: 2800,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'cocina', 'luz-natural', 'piscina', 'camerino'],
    photos: [4955086, 4955087, 4555818, 4955093, 3687691, 5055009, 10488110, 998616],
    publishedDaysAgo: 90,
    hours: EVERY_DAY(8, 20),
    zone: 'coral-gables',
    address: '1250 Alhambra Cir, Coral Gables, FL 33134',
    lat: 25.7489,
    lng: -80.2669,
    capacity: 40,
    cleaningFee: 200,
    permits: true,
    coi: true,
    bufferHours: 2,
  },
  {
    slug: 'casa-art-deco-miami-beach',
    kind: 'location',
    host: 'demo-lucia',
    type: 'casa-o-villa',
    primary: 'es',
    titleEs: 'Casa Art Deco restaurada a dos cuadras del mar',
    descriptionEs:
      'Casa de 1938 con fachada pastel, terrazo original, escalera curva y muebles de época. Funciona para películas de época, catálogos de moda y videoclips con estética retro.',
    rulesEs: 'No se pueden mover los muebles antiguos sin avisar. Estacionamiento para 2 vehículos.',
    hourly: 200,
    minHours: 3,
    daily: 1500,
    features: ['banos', 'aire-acondicionado', 'cocina', 'luz-natural'],
    photos: [3703012, 654918, 1629596, 2605112, 65743, 2573513],
    publishedDaysAgo: 25,
    hours: EVERY_DAY(9, 19),
    zone: 'south-beach',
    address: '1521 Michigan Ave, Miami Beach, FL 33139',
    lat: 25.7869,
    lng: -80.1371,
    capacity: 20,
    bufferHours: 1,
  },
  {
    slug: 'jardin-tropical-coconut-grove',
    kind: 'location',
    host: 'demo-camila',
    type: 'patio-o-jardin',
    primary: 'es',
    titleEs: 'Jardín tropical con pérgola en Coconut Grove',
    titleEn: 'Tropical garden with pergola in Coconut Grove',
    descriptionEs:
      'Media hectárea de jardín con palmas reales, banyan centenario, estanque y pérgola cubierta de buganvilias. Sombra natural toda la tarde. Ideal para bodas íntimas, retratos y comerciales de bienestar.',
    descriptionEn:
      'Over an acre of garden with royal palms, a century-old banyan, a pond and a bougainvillea-covered pergola. Natural shade all afternoon. Ideal for small weddings, portraits and wellness commercials.',
    rulesEs: 'No se permiten fogatas ni fuegos artificiales.',
    rulesEn: 'No bonfires or fireworks.',
    hourly: 150,
    minHours: 2,
    features: ['banos', 'luz-natural', 'mesas', 'sillas', 'generador'],
    photos: [3112055, 976314, 7885138, 1168134, 4161955, 1615341],
    publishedDaysAgo: 50,
    hours: EVERY_DAY(7, 19),
    zone: 'coconut-grove',
    address: '3400 Devon Rd, Coconut Grove, FL 33133',
    lat: 25.7262,
    lng: -80.2414,
    capacity: 80,
    bufferHours: 1,
  },
  {
    slug: 'yacht-key-biscayne',
    kind: 'location',
    host: 'demo-marcus',
    type: 'yate-o-embarcacion',
    primary: 'en',
    titleEn: '65 ft yacht for shoots on Biscayne Bay',
    titleEs: 'Yate de 65 pies para rodajes en la bahía de Biscayne',
    descriptionEn:
      'A 65 ft motor yacht with a flybridge, sun pads and a full salon. Captain and crew included. We cruise to Stiltsville, the Miami skyline or anchor off Key Biscayne for calm-water shots.',
    descriptionEs:
      'Yate de 65 pies con flybridge, solárium y salón completo. Capitán y tripulación incluidos. Navegamos hasta Stiltsville, frente al skyline de Miami, o fondeamos en Key Biscayne para tomas con agua calma.',
    rulesEn: 'Max 12 guests on board (US Coast Guard). Soft-soled shoes only.',
    rulesEs: 'Máximo 12 personas a bordo (Guardia Costera). Solo calzado de suela blanda.',
    hourly: 600,
    minHours: 4,
    daily: 4500,
    features: ['banos', 'aire-acondicionado', 'cocina', 'sonido', 'bar'],
    photos: [1604478, 1620040, 638390, 3480914, 7343151, 1867236, 4364637],
    publishedDaysAgo: 35,
    hours: EVERY_DAY(8, 20),
    zone: 'key-biscayne',
    address: '3301 Rickenbacker Cswy, Key Biscayne, FL 33149',
    lat: 25.7449,
    lng: -80.1715,
    capacity: 12,
    coi: true,
    bufferHours: 2,
  },
  {
    slug: 'cafe-cubano-little-havana',
    kind: 'location',
    host: 'demo-diego',
    type: 'local-comercial',
    primary: 'es',
    titleEs: 'Café cubano de esquina con barra y ventanita',
    titleEn: 'Corner Cuban café with counter and walk-up window',
    descriptionEs:
      'Café auténtico en la Calle Ocho con barra de fórmica, banquetas rojas, ventanita al exterior y letreros de neón. Se alquila fuera del horario de atención para rodajes, sesiones y entrevistas.',
    descriptionEn:
      'An authentic café on Calle Ocho with a formica counter, red stools, a walk-up window and neon signs. Rented outside business hours for shoots, photo sessions and interviews.',
    rulesEs: 'Solo de noche y lunes. No se usa la cocina.',
    rulesEn: 'Nights and Mondays only. The kitchen is not available.',
    hourly: 180,
    minHours: 2,
    features: ['banos', 'aire-acondicionado', 'mesas', 'sillas'],
    photos: [1869656, 2590685, 2600877, 90604, 2376728, 266651],
    publishedDaysAgo: 20,
    hours: [
      [1, 1, 8, 22],
      [2, 7, 18, 24],
    ],
    zone: 'little-havana',
    address: '1550 SW 8th St, Miami, FL 33135',
    lat: 25.7656,
    lng: -80.2182,
    capacity: 25,
    permits: true,
    bufferHours: 1,
  },
  {
    slug: 'galeria-design-district',
    kind: 'location',
    host: 'demo-diego',
    type: 'galeria-o-salon-de-eventos',
    primary: 'es',
    titleEs: 'Galería blanca de doble altura en el Design District',
    titleEn: 'Double-height white gallery in the Design District',
    descriptionEs:
      'Galería de 400 m² con paredes blancas, piso de concreto pulido, techo de 7 m e iluminación de riel regulable. Recibe lanzamientos, desfiles, cenas de marca y exposiciones temporales.',
    descriptionEn:
      'A 4,300 sq ft gallery with white walls, polished concrete floors, 23 ft ceilings and dimmable track lighting. Hosts launches, runway shows, brand dinners and pop-up exhibitions.',
    rulesEs: 'Montaje con cinta sin residuo. Aforo de 150 personas de pie.',
    rulesEn: 'Residue-free tape only. Capacity 150 standing.',
    hourly: 220,
    minHours: 4,
    daily: 1900,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'acceso-silla-de-ruedas', 'electricidad-alta-capacidad', 'luces', 'proyector-o-pantalla', 'sonido'],
    photos: [362163, 3118387, 1649815, 2609526, 2558279, 453799],
    publishedDaysAgo: 70,
    hours: EVERY_DAY(9, 23),
    zone: 'design-district',
    address: '140 NE 39th St, Miami, FL 33137',
    lat: 25.8129,
    lng: -80.1925,
    capacity: 150,
    cleaningFee: 120,
    bufferHours: 2,
  },
  {
    slug: 'oficina-downtown',
    kind: 'location',
    host: 'demo-diego',
    type: 'oficina',
    primary: 'es',
    titleEs: 'Oficina ejecutiva en el piso 30 de Downtown',
    titleEn: 'Executive office on the 30th floor in Downtown',
    descriptionEs:
      'Planta de oficinas con sala de juntas de vidrio, despacho con vista a la bahía, recepción y área abierta con escritorios. Para escenas corporativas, castings y entrevistas.',
    descriptionEn:
      'Office floor with a glass boardroom, a corner office overlooking the bay, a reception desk and an open-plan area. For corporate scenes, castings and interviews.',
    hourly: 140,
    minHours: 2,
    features: ['wi-fi', 'banos', 'aire-acondicionado', 'ascensor', 'proyector-o-pantalla', 'mesas', 'sillas'],
    photos: [2181916, 828546, 730681, 2181919, 2591367, 2181960],
    publishedDaysAgo: 45,
    hours: [
      [1, 5, 18, 23],
      [6, 7, 8, 20],
    ],
    zone: 'downtown',
    address: '200 S Biscayne Blvd, Miami, FL 33131',
    lat: 25.7726,
    lng: -80.1869,
    capacity: 30,
    bufferHours: 0.5,
  },
  {
    slug: 'bodega-doral',
    kind: 'location',
    host: 'demo-lucia',
    type: 'otra-locacion',
    primary: 'es',
    titleEs: 'Bodega industrial con muelle de carga en Doral',
    titleEn: 'Industrial warehouse with loading dock in Doral',
    descriptionEs:
      'Nave de 1.500 m² con techo de 10 m, muelle de carga para camiones y corriente trifásica. Espacio vacío para construir sets, ensayos de coreografía o eventos grandes.',
    descriptionEn:
      'A 16,000 sq ft warehouse with 33 ft ceilings, a truck loading dock and three-phase power. An empty space to build sets, rehearse choreography or host large events.',
    rulesEs: 'Se entrega vacía. Los restos de escenografía se retiran al terminar.',
    rulesEn: 'Delivered empty. Set debris must be removed at the end.',
    hourly: 200,
    minHours: 4,
    daily: 1500,
    features: ['banos', 'electricidad-alta-capacidad', 'generador'],
    photos: [3337207, 2963764, 4757646, 2696005, 7124135, 4275796],
    publishedDaysAgo: 5,
    hours: EVERY_DAY(6, 24),
    zone: 'doral',
    address: '8200 NW 41st St, Doral, FL 33166',
    lat: 25.8105,
    lng: -80.3326,
    capacity: 300,
    bufferHours: 2,
  },

  // ---------- Servicios ----------
  {
    slug: 'catering-de-set',
    kind: 'service',
    host: 'demo-sofia',
    type: 'catering',
    primary: 'es',
    titleEs: 'Catering de set para producciones',
    titleEn: 'On-set catering for productions',
    descriptionEs:
      'Desayuno, almuerzo caliente y snacks para equipos de 10 a 200 personas. Llegamos con carpa, mesas y vajilla compostable. Menús latinos, mediterráneos y opciones veganas.',
    descriptionEn:
      'Breakfast, hot lunch and snacks for crews of 10 to 200. We arrive with a tent, tables and compostable tableware. Latin, Mediterranean and vegan menus.',
    rulesEs: 'Confirmar el número de personas 48 horas antes.',
    rulesEn: 'Confirm headcount 48 hours ahead.',
    hourly: 85,
    minHours: 4,
    daily: 650,
    features: ['montaje-incluido', 'personal-de-servicio', 'mesas', 'sillas'],
    photos: [3955616, 4505965, 4473989, 1283608, 2175326, 1206687],
    publishedDaysAgo: 80,
    hours: EVERY_DAY(5, 23),
    allMiami: true,
    zones: [],
  },
  {
    slug: 'craft-service-cafe',
    kind: 'service',
    host: 'demo-sofia',
    type: 'catering',
    primary: 'es',
    titleEs: 'Craft service y barra de café para rodajes',
    descriptionEs:
      'Mesa de craft service con fruta, sándwiches, snacks y barra de café de especialidad con barista. Reponemos durante toda la jornada.',
    hourly: 60,
    minHours: 4,
    features: ['personal-de-servicio', 'mesas'],
    photos: [4618705, 2344797, 7711529, 4334647, 4322884],
    publishedDaysAgo: 18,
    hours: EVERY_DAY(5, 22),
    allMiami: false,
    zones: ['brickell', 'downtown', 'wynwood', 'midtown', 'design-district'],
  },
  {
    slug: 'limpieza-de-locacion',
    kind: 'service',
    host: 'demo-sofia',
    type: 'limpieza',
    primary: 'es',
    titleEs: 'Limpieza antes y después del rodaje',
    titleEn: 'Cleaning before and after the shoot',
    descriptionEs:
      'Equipo de limpieza para dejar la locación como la encontraste: pisos, baños, cocina y retiro de basura. Productos sin olor fuerte, aptos para casas con mascotas.',
    descriptionEn:
      'A cleaning crew to leave the location as you found it: floors, bathrooms, kitchen and trash removal. Low-odor, pet-safe products.',
    hourly: 45,
    minHours: 2,
    features: ['personal-de-servicio'],
    photos: [10532207, 268126, 2799464, 6752127, 268107],
    publishedDaysAgo: 30,
    hours: EVERY_DAY(6, 24),
    allMiami: true,
    zones: [],
  },
  {
    slug: 'seguridad-rodajes',
    kind: 'service',
    host: 'demo-andres',
    type: 'seguridad',
    primary: 'es',
    titleEs: 'Seguridad para rodajes y eventos',
    titleEn: 'Security for shoots and events',
    descriptionEs:
      'Guardias con licencia de Florida para control de acceso, cuidado de equipo durante la noche y manejo de público en locaciones abiertas. Coordinamos con la policía cuando el permiso lo exige.',
    descriptionEn:
      'Florida-licensed guards for access control, overnight gear watch and crowd management on open locations. We coordinate with police when the permit requires it.',
    rulesEs: 'Mínimo 2 guardias para eventos de más de 100 personas.',
    rulesEn: 'At least 2 guards for events over 100 people.',
    hourly: 55,
    minHours: 4,
    features: ['seguro-incluido', 'personal-de-servicio'],
    photos: [869216, 6835766, 247682, 6849169, 794099],
    publishedDaysAgo: 55,
    hours: EVERY_DAY(0, 24),
    allMiami: false,
    zones: ['wynwood', 'brickell', 'downtown', 'south-beach', 'miami-beach', 'little-havana', 'design-district'],
  },
  {
    slug: 'transporte-produccion',
    kind: 'service',
    host: 'demo-andres',
    type: 'transporte',
    primary: 'es',
    titleEs: 'Vans y camiones para producción',
    titleEn: 'Vans and trucks for production',
    descriptionEs:
      'Sprinter de 12 pasajeros, camión de 16 pies para equipo y conductor con licencia comercial. Traslados de equipo, talento y producción por todo Miami-Dade.',
    descriptionEn:
      '12-passenger Sprinter, 16 ft grip truck and a commercially licensed driver. Moves gear, talent and crew across Miami-Dade.',
    hourly: 95,
    minHours: 4,
    daily: 750,
    features: ['seguro-incluido'],
    photos: [3676, 3332623, 10562968, 7469016, 5459040],
    publishedDaysAgo: 28,
    hours: EVERY_DAY(5, 23),
    allMiami: true,
    zones: [],
  },
  {
    slug: 'drone-faa',
    kind: 'service',
    host: 'demo-jordan',
    type: 'drone-con-piloto',
    primary: 'en',
    titleEn: 'FAA-certified drone pilot with 4K and FPV',
    titleEs: 'Piloto de drone certificado por la FAA, 4K y FPV',
    descriptionEn:
      'Aerial video and photo with a DJI Inspire 3 (8K) and an FPV rig for fly-through shots. I handle airspace authorizations (LAANC) around Miami’s controlled zones.',
    descriptionEs:
      'Video y foto aérea con DJI Inspire 3 (8K) y un equipo FPV para tomas de recorrido. Me encargo de las autorizaciones de espacio aéreo (LAANC) en las zonas controladas de Miami.',
    rulesEn: 'Weather-dependent: free rescheduling for rain or wind over 20 mph.',
    rulesEs: 'Depende del clima: se reprograma sin costo por lluvia o viento de más de 32 km/h.',
    hourly: 175,
    minHours: 2,
    daily: 1200,
    features: ['seguro-incluido', 'permisos-incluidos'],
    photos: [1080844, 3453361, 6585450, 4837189, 2724257, 4204800],
    publishedDaysAgo: 65,
    hours: EVERY_DAY(6, 21),
    allMiami: true,
    zones: [],
  },
  {
    slug: 'lighting-grip-package',
    kind: 'service',
    host: 'demo-jordan',
    type: 'alquiler-de-equipo',
    primary: 'en',
    titleEn: 'Lighting and grip package with delivery',
    descriptionEn:
      'Aputure 600d and 300x kit, LED tubes, C-stands, flags, diffusion frames and sandbags. Delivered, set up and picked up by a gaffer.',
    hourly: 80,
    minHours: 4,
    daily: 450,
    features: ['luces', 'generador', 'fondos', 'montaje-incluido'],
    photos: [2577667, 2562034, 644549, 802633, 2601686],
    publishedDaysAgo: 22,
    hours: EVERY_DAY(6, 22),
    allMiami: true,
    zones: [],
  },
  {
    slug: 'set-build-strike',
    kind: 'service',
    host: 'demo-jordan',
    type: 'montaje-y-desmontaje-de-set',
    primary: 'en',
    titleEn: 'Set build and strike crew',
    titleEs: 'Equipo de montaje y desmontaje de set',
    descriptionEn:
      'Carpenters and art PAs who build flats, platforms and backdrops, then strike and haul everything away. Bring your designs; we bring tools and materials.',
    descriptionEs:
      'Carpinteros y asistentes de arte que construyen paneles, tarimas y fondos, y luego desmontan y retiran todo. Trae tus diseños; nosotros ponemos herramientas y materiales.',
    hourly: 70,
    minHours: 4,
    features: ['montaje-incluido', 'personal-de-servicio', 'seguro-incluido'],
    photos: [3884399, 888134, 1929143, 973107, 2545676],
    publishedDaysAgo: 3,
    hours: EVERY_DAY(6, 24),
    allMiami: false,
    zones: ['doral', 'wynwood', 'little-haiti', 'midtown', 'north-miami', 'downtown'],
  },
  {
    slug: 'estilismo-maquillaje',
    kind: 'service',
    host: 'demo-camila',
    type: 'otro-servicio',
    primary: 'es',
    titleEs: 'Estilismo, maquillaje y peinado para set',
    titleEn: 'Styling, makeup and hair for set',
    descriptionEs:
      'Maquillaje para cámara (HD y piel natural), peinado y estilismo de vestuario. Retoques durante toda la jornada. Trabajo con productos veganos.',
    descriptionEn:
      'Camera-ready makeup (HD and natural skin), hair and wardrobe styling. Touch-ups throughout the day. I work with vegan products.',
    hourly: 90,
    minHours: 2,
    features: ['personal-de-servicio'],
    photos: [487063, 2351765, 3081015, 4556496, 864348],
    publishedDaysAgo: 15,
    hours: EVERY_DAY(5, 22),
    allMiami: false,
    zones: ['coral-gables', 'coconut-grove', 'brickell', 'south-beach', 'miami-beach'],
  },
];
