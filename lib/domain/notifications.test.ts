import { describe, expect, it } from 'vitest';
import { isNotificationKind, notificationLink, unreadBadge } from './notifications';

describe('isNotificationKind', () => {
  it('solo los tipos registrados', () => {
    expect(isNotificationKind('test')).toBe(true);
    expect(isNotificationKind('otro')).toBe(false);
    expect(isNotificationKind(undefined)).toBe(false);
  });
});

describe('notificationLink: enlaces internos, sin idioma', () => {
  it('acepta rutas internas y les quita el idioma (lo pone la interfaz)', () => {
    expect(notificationLink('/account')).toBe('/account');
    expect(notificationLink('/es/account/profile')).toBe('/account/profile');
    expect(notificationLink('/en')).toBe('/');
  });

  it('rechaza enlaces externos o raros', () => {
    for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', 'account', '', null]) {
      expect(notificationLink(bad)).toBeNull();
    }
  });

  it('rechaza enlaces demasiado largos', () => {
    expect(notificationLink('/' + 'a'.repeat(400))).toBeNull();
  });
});

describe('unreadBadge', () => {
  it('nada con 0, el número hasta 9 y "9+" desde 10', () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(3)).toBe('3');
    expect(unreadBadge(9)).toBe('9');
    expect(unreadBadge(10)).toBe('9+');
  });
});
