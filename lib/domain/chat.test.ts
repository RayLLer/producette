import { describe, expect, it } from 'vitest';
import {
  MAX_CHAT_PHOTOS,
  MAX_CHAT_PHOTO_BYTES,
  chatPhotoIdFromUpload,
  chatPhotoPath,
  chatUploadPath,
  isAcceptedChatPhoto,
  BLOCKS_ALERT_THRESHOLD,
  CHAT_EMAIL_DELAY_MINUTES,
  CHAT_MASK,
  MAX_MESSAGE_LENGTH,
  MESSAGE_LIMIT,
  MESSAGE_WARNING_AT,
  chatLimit,
  filterContactData,
  messageBodyError,
  needsPanelReview,
  notifiesRecipient,
} from './chat';

const masked = (text: string) => filterContactData(text).text;

describe('filterContactData: lo que pasa sin cambios (alcance 96-102)', () => {
  it.each([
    'Te lo dejo en $1,500 por el día',
    'Son 1500 dólares por 8 horas',
    'Presupuesto: $12,000',
    'Somos 25 personas, de 10:00 a 18:00',
    'El 15/12/2026 a las 9 am',
    'Hola, ¿tienen estacionamiento para 3 camiones?',
    'Mi presupuesto es $1.500.000 COP, ¿se puede?',
    'Pago USD 1,250,000 si incluye el equipo',
    'Nos vemos en la puerta 4',
    'Rodamos un videoclip para Instagramable Studios?', // palabra más larga: no es "instagram"
  ])('deja pasar "%s"', (text) => {
    const result = filterContactData(text);
    expect(result).toEqual({ text, masked: false, kinds: [] });
  });
});

describe('filterContactData: teléfonos (7 o más dígitos seguidos o con separadores típicos)', () => {
  it.each([
    ['Llámame al 3055551234', 'Llámame al •••'],
    ['Mi número: 305 555 1234', 'Mi número: •••'],
    ['(305) 555-1234 cuando quieras', '••• cuando quieras'],
    ['+1 305-555-1234', '•••'],
    ['305.555.1234', '•••'],
    ['5551234', '•••'],
    ['555-1234 es mi cel', '••• es mi cel'],
    ['+57 300 123 4567, escribe', '•••, escribe'],
  ])('tapa "%s"', (text, expected) => {
    const result = filterContactData(text);
    expect(result.text).toBe(expected);
    expect(result.masked).toBe(true);
    expect(result.kinds).toEqual(['phone']);
  });

  it('6 dígitos no son un teléfono', () => {
    expect(filterContactData('El código es 123456').masked).toBe(false);
  });
});

describe('filterContactData: emails, @usuarios y apps', () => {
  it('tapa un email completo', () => {
    expect(filterContactData('Escríbeme a juan.perez+set@gmail.com y te paso todo')).toEqual({
      text: 'Escríbeme a ••• y te paso todo',
      masked: true,
      kinds: ['email'],
    });
  });

  it('tapa un @usuario, pero no una arroba suelta', () => {
    expect(masked('Búscame como @kevin_d.films')).toBe('Búscame como •••');
    expect(masked('Llegamos @ las 5')).toBe('Llegamos @ las 5');
  });

  it.each(['whatsapp', 'WhatsApp', 'whats app', 'Instagram', 'TELEGRAM'])('tapa la palabra "%s"', (word) => {
    const result = filterContactData(`Mejor por ${word}, ¿sí?`);
    expect(result.text).toBe('Mejor por •••, ¿sí?');
    expect(result.kinds).toEqual(['app']);
  });

  it('junta todos los tipos encontrados, sin repetir y en orden fijo', () => {
    const result = filterContactData('Por WhatsApp al 305 555 1234 o a ana@mail.com, o @ana_films; whatsapp otra vez');
    expect(result.text).toBe('Por ••• al ••• o a •••, o •••; ••• otra vez');
    expect(result.kinds).toEqual(['phone', 'email', 'handle', 'app']);
  });

  it('usa la máscara pública', () => {
    expect(CHAT_MASK).toBe('•••');
  });
});

describe('messageBodyError', () => {
  it('pide texto y pone un máximo', () => {
    expect(messageBodyError('   ')).toBe('empty');
    expect(messageBodyError('x'.repeat(MAX_MESSAGE_LENGTH + 1))).toBe('tooLong');
    expect(messageBodyError('Hola')).toBeNull();
    expect(messageBodyError(` ${'x'.repeat(MAX_MESSAGE_LENGTH)} `)).toBeNull(); // se mide sin espacios de los bordes
  });

  it('con fotos el texto es opcional, y van hasta 5 (decisión del 15 de diciembre)', () => {
    expect(MAX_CHAT_PHOTOS).toBe(5);
    expect(messageBodyError('', 1)).toBeNull();
    expect(messageBodyError('Así se ve la entrada', 5)).toBeNull();
    expect(messageBodyError('', 6)).toBe('tooManyPhotos');
    expect(messageBodyError('x'.repeat(MAX_MESSAGE_LENGTH + 1), 2)).toBe('tooLong');
  });
});

describe('fotos del chat', () => {
  const conv = '11111111-1111-4111-8111-111111111111';
  const photo = '22222222-2222-4222-8222-222222222222';

  it('acepta fotos de teléfono de hasta 10 MB', () => {
    expect(MAX_CHAT_PHOTO_BYTES).toBe(10 * 1024 * 1024);
    expect(isAcceptedChatPhoto('image/jpeg', 3_000_000)).toBe(true);
    expect(isAcceptedChatPhoto('image/heic', 3_000_000)).toBe(true); // el servidor pide JPEG si no puede leerla
    expect(isAcceptedChatPhoto('image/png', MAX_CHAT_PHOTO_BYTES + 1)).toBe(false);
    expect(isAcceptedChatPhoto('application/pdf', 1000)).toBe(false); // documentos: después del pago (N8)
    expect(isAcceptedChatPhoto('image/jpeg', 0)).toBe(false);
  });

  it('el original va a photo-uploads con una ruta que decide el servidor', () => {
    const path = chatUploadPath(conv, photo);
    expect(path).toBe(`chat/${conv}/${photo}`);
    expect(chatPhotoIdFromUpload(conv, path)).toBe(photo);
    expect(chatPhotoIdFromUpload('33333333-3333-4333-8333-333333333333', path)).toBeNull(); // otra conversación
    expect(chatPhotoIdFromUpload(conv, `chat/${conv}/../x`)).toBeNull();
    expect(chatPhotoIdFromUpload(conv, `${conv}/${photo}`)).toBeNull(); // ruta de una publicación
  });

  it('las versiones procesadas viven en chat-files, por conversación', () => {
    expect(chatPhotoPath(conv, photo, 400)).toBe(`${conv}/${photo}-400.webp`);
    expect(chatPhotoPath(conv, photo, 1600)).toBe(`${conv}/${photo}-1600.webp`);
  });
});

describe('chatLimit: 20 mensajes con aviso en el 18 (decisiones del 15 de diciembre)', () => {
  it('los números del alcance', () => {
    expect(MESSAGE_LIMIT).toBe(20);
    expect(MESSAGE_WARNING_AT).toBe(18);
  });

  it('abierto hasta el mensaje 17', () => {
    expect(chatLimit(0)).toEqual({ state: 'open', remaining: 20 });
    expect(chatLimit(17)).toEqual({ state: 'open', remaining: 3 });
  });

  it('aviso desde el mensaje 18', () => {
    expect(chatLimit(18)).toEqual({ state: 'warning', remaining: 2 });
    expect(chatLimit(19)).toEqual({ state: 'warning', remaining: 1 });
  });

  it('pausado en 20: el mensaje 21 se rechaza', () => {
    expect(chatLimit(20)).toEqual({ state: 'paused', remaining: 0 });
    expect(chatLimit(25)).toEqual({ state: 'paused', remaining: 0 });
  });
});

describe('needsPanelReview: más de 3 bloqueos en una conversación', () => {
  it('aparece en la cola con el cuarto bloqueo', () => {
    expect(BLOCKS_ALERT_THRESHOLD).toBe(3);
    expect(needsPanelReview({ blocks: 3, reviewedBlocks: 0 })).toBe(false);
    expect(needsPanelReview({ blocks: 4, reviewedBlocks: 0 })).toBe(true);
  });

  it('sale al revisarla y vuelve con un bloqueo nuevo', () => {
    expect(needsPanelReview({ blocks: 4, reviewedBlocks: 4 })).toBe(false);
    expect(needsPanelReview({ blocks: 5, reviewedBlocks: 4 })).toBe(true);
  });
});

describe('notifiesRecipient: campana y email por racha sin leer', () => {
  it('el email espera 10 minutos por si la conversación se lee antes', () => {
    expect(CHAT_EMAIL_DELAY_MINUTES).toBe(10);
  });

  it('avisa solo si no había nada sin leer de esa persona', () => {
    expect(notifiesRecipient(0)).toBe(true);
    expect(notifiesRecipient(1)).toBe(false);
    expect(notifiesRecipient(7)).toBe(false);
  });
});
