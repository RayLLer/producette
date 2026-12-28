/**
 * The contract's base template (N8; alcance 128-136, 302-307), versioned with the code. It is a
 * PROVISIONAL draft (plan N8 "Antes de empezar"): the final text comes from the Florida lawyer.
 * To publish a new text, change it here and set a new CONTRACT_TEMPLATE_VERSION. Contracts
 * already generated keep their PDF and their version; Hosts with Reserva Inmediata are asked to
 * accept the new version again (instant_book_consents).
 *
 * Only facts the scope states: the facilitator header (alcance 132), filming permits on the
 * Client (alcance 135, 324), cancellations and disputes by the Terms (alcance 300), English
 * prevailing in bilingual contracts (decision of 2026-12-28), the simple electronic signature
 * (alcance 133, 305) and the exact address only after payment (alcance 322). No percentages or
 * deadlines that the Terms don't already state.
 *
 * Placeholders in {braces} are filled by fillTemplate; texts are plain strings (no markup).
 */

export const CONTRACT_TEMPLATE_VERSION = '2026-12-28-borrador';

export interface ContractText {
  title: string;
  draftNotice: string;
  /** Alcance 132. Placeholders: {client}, {host}. */
  header: string;
  partiesTitle: string;
  clientLabel: string;
  hostLabel: string;
  facilitatorNote: string;
  bookingTitle: string;
  listingLabel: string;
  kindLocation: string;
  kindService: string;
  areaLabel: string;
  whenLabel: string;
  /** One hour; and several, with the placeholder {count}. */
  hourOne: string;
  hoursOther: string;
  peopleLabel: string;
  productionLabel: string;
  addressNote: string;
  descriptionLabel: string;
  priceTitle: string;
  lineKinds: Record<'hours' | 'day' | 'overtime' | 'cleaning' | 'extra' | 'discount', string>;
  priceLabel: string;
  protectionLabel: string;
  totalLabel: string;
  paymentClause: string;
  clausesTitle: string;
  clauses: string[];
  extraClauseTitle: string;
  noExtraClause: string;
  /** Only in bilingual contracts. */
  languageClause: string;
  signaturesTitle: string;
  signaturesText: string;
  /** Placeholders: {id}, {version}, {date}. */
  footer: string;
}

export const CONTRACT_TEXT: Record<'es' | 'en', ContractText> = {
  es: {
    title: 'Contrato de reserva',
    draftNotice: 'Borrador provisional, pendiente de revisión legal.',
    header: 'Contrato entre {client} y {host}, facilitado por Producette como plataforma tecnológica.',
    partiesTitle: 'Partes',
    clientLabel: 'Cliente',
    hostLabel: 'Proveedor (Host)',
    facilitatorNote:
      'Producette actúa como Marketplace Facilitador: conecta a las partes, procesa el pago y cobra una comisión. No es parte de este contrato, ni empleador ni subcontratista de ninguna de las partes.',
    bookingTitle: 'Objeto de la reserva',
    listingLabel: 'Publicación',
    kindLocation: 'Locación',
    kindService: 'Servicio',
    areaLabel: 'Zona',
    whenLabel: 'Fecha y horario (hora de Miami)',
    hourOne: '1 hora',
    hoursOther: '{count} horas',
    peopleLabel: 'Personas',
    productionLabel: 'Tipo de producción',
    addressNote: 'La dirección exacta se comparte con el Cliente después del pago.',
    descriptionLabel: 'Descripción',
    priceTitle: 'Precio',
    lineKinds: { hours: 'Horas', day: 'Día completo', overtime: 'Hora extra', cleaning: 'Limpieza', extra: 'Extra', discount: 'Descuento' },
    priceLabel: 'Precio acordado',
    protectionLabel: 'Pago Protegido (5%)',
    totalLabel: 'Total que paga el Cliente',
    paymentClause:
      'El Cliente paga a través de Producette con Pago Protegido. El monto queda retenido mientras ocurre el trabajo y se libera al Proveedor según los Términos y Condiciones de Producette.',
    clausesTitle: 'Condiciones',
    clauses: [
      'El Proveedor presta el espacio o el servicio descrito, en la fecha y el horario indicados.',
      'Los permisos de rodaje (incluidos los de Miami-Dade) están a cargo del Cliente.',
      'Las cancelaciones, las ausencias ("No se presentó"), los cambios de monto y las disputas se rigen por los Términos y Condiciones de Producette vigentes al firmar, que ambas partes aceptan al firmar este contrato.',
      'Las partes son independientes entre sí. Nada en este contrato crea una relación laboral.',
    ],
    extraClauseTitle: 'Cláusula adicional',
    noExtraClause: 'Sin cláusula adicional.',
    languageClause:
      'Este contrato se emite en español y en inglés. Si las dos versiones difieren, prevalece la versión en inglés.',
    signaturesTitle: 'Firmas',
    signaturesText:
      'Las partes firman electrónicamente en Producette con el botón "Firmar y aceptar" (firma electrónica simple, E-SIGN Act y UETA). Cada firma registra el nombre escrito por quien firma, la fecha y la hora, la IP, su verificación de identidad y el hash SHA-256 de este documento. Firma primero el Proveedor y después el Cliente.',
    footer: 'Contrato {id} · Plantilla {version} · Generado el {date}',
  },
  en: {
    title: 'Booking Agreement',
    draftNotice: 'Provisional draft, pending legal review.',
    header: 'Agreement between {client} and {host}, facilitated by Producette as a technology platform.',
    partiesTitle: 'Parties',
    clientLabel: 'Client',
    hostLabel: 'Provider (Host)',
    facilitatorNote:
      'Producette acts as a Marketplace Facilitator: it connects the parties, processes the payment and charges a fee. It is not a party to this agreement, nor an employer or subcontractor of either party.',
    bookingTitle: 'Booking',
    listingLabel: 'Listing',
    kindLocation: 'Location',
    kindService: 'Service',
    areaLabel: 'Area',
    whenLabel: 'Date and time (Miami time)',
    hourOne: '1 hour',
    hoursOther: '{count} hours',
    peopleLabel: 'People',
    productionLabel: 'Production type',
    addressNote: 'The exact address is shared with the Client after payment.',
    descriptionLabel: 'Description',
    priceTitle: 'Price',
    lineKinds: { hours: 'Hours', day: 'Full day', overtime: 'Overtime hour', cleaning: 'Cleaning', extra: 'Extra', discount: 'Discount' },
    priceLabel: 'Agreed price',
    protectionLabel: 'Protected Payment (5%)',
    totalLabel: 'Total paid by the Client',
    paymentClause:
      'The Client pays through Producette with Protected Payment. The amount is held while the work takes place and is released to the Provider under the Producette Terms and Conditions.',
    clausesTitle: 'Terms',
    clauses: [
      'The Provider supplies the space or service described, on the date and at the times stated.',
      'Filming permits (including Miami-Dade permits) are the Client’s responsibility.',
      'Cancellations, no-shows, amount changes and disputes are governed by the Producette Terms and Conditions in force at signing, which both parties accept by signing this agreement.',
      'The parties are independent of each other. Nothing in this agreement creates an employment relationship.',
    ],
    extraClauseTitle: 'Additional clause',
    noExtraClause: 'No additional clause.',
    languageClause:
      'This agreement is issued in Spanish and in English. If the two versions differ, the English version prevails.',
    signaturesTitle: 'Signatures',
    signaturesText:
      'The parties sign electronically on Producette with the "Sign and accept" button (simple electronic signature, E-SIGN Act and UETA). Each signature records the name typed by the signer, the date and time, the IP address, their identity verification and the SHA-256 hash of this document. The Provider signs first, then the Client.',
    footer: 'Agreement {id} · Template {version} · Generated on {date}',
  },
};

/** Fills {name} placeholders. */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
