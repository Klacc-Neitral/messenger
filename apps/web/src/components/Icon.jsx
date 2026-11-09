const paths = {
  send: 'm21 3-7.5 18-3.7-7.8L2 9.5 21 3ZM21 3 9.8 13.2',
  plus: 'M12 5v14M5 12h14',
  attach: 'M21 11.5 12.7 20a5 5 0 0 1-7.1-7.1L15 3.5a3.4 3.4 0 1 1 4.8 4.8l-9.4 9.4a1.8 1.8 0 0 1-2.5-2.5l8.5-8.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  close: 'm6 6 12 12M18 6 6 18',
  back: 'm14 5-7 7 7 7M7 12h14',
  logout: 'M10 4H4v16h6M14 8l4 4-4 4M8 12h10',
  check: 'm5 12 4 4L19 6',
  double: 'm2 12 4 4L16 6m-5 9 2 2L23 7',
  group: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  chat: 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z',
};

export default function Icon({ name, size = 22, ...props }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d={paths[name]} />
  </svg>;
}
