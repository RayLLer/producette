// Public pages linked from the top bar and the menus. Each new page joins this list when it
// exists (N5 adds Explorar). Keys are in messages/*.json → Nav.
export const PUBLIC_LINKS = [
  { href: '/how-it-works', key: 'howItWorks' },
  { href: '/pricing', key: 'pricing' },
  { href: '/become-a-host', key: 'becomeHost' },
] as const;
