// Public pages linked from the top bar and the menus. Each new page joins this list when it
// exists. Keys are in messages/*.json → Nav.
export const PUBLIC_LINKS = [
  { href: '/explore', key: 'explore' },
  { href: '/how-it-works', key: 'howItWorks' },
  { href: '/pricing', key: 'pricing' },
  { href: '/become-a-host', key: 'becomeHost' },
] as const;
