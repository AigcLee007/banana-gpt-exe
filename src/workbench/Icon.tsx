const icons = {
  pin: 'M15 3l6 6-3 1-4 5 1 4-10-10 4 1 5-4zM10 14l-7 7',
  panel:
    'M5 3.5h14a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V6A2.5 2.5 0 0 1 5 3.5ZM9 4v16',
  plus: 'M12 4v16M4 12h16',
  desk: 'M3 4.5A1.5 1.5 0 0 1 4.5 3h4A1.5 1.5 0 0 1 10 4.5v4A1.5 1.5 0 0 1 8.5 10h-4A1.5 1.5 0 0 1 3 8.5ZM15.5 3h4Q21 3 21 4.5v4Q21 10 19.5 10h-4Q14 10 14 8.5v-4Q14 3 15.5 3ZM4.5 14h4Q10 14 10 15.5v4Q10 21 8.5 21h-4Q3 21 3 19.5v-4Q3 14 4.5 14ZM14 17.5h7M17.5 14v7',
  image:
    'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM3 17l5-5 4 4 5-6 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  video: 'M5 5h9q2.5 0 2.5 2.5v9Q16.5 19 14 19H5q-3 0-3-3V8q0-3 3-3Zm11.5 5 5.5-3.5v11L16.5 14Z',
  gallery:
    'M2.5 7V5q0-2 2-2H10l2 2h7q2 0 2 2v1M4 9h16q2 0 1.8 2L21 19q-.2 2-2.5 2h-13Q3 21 3 19l-1-8q-.2-2 2-2Zm5 4h6',
  blocks: 'M3 4h7v7H3zM3 14h7v7H3zM13.5 14h7v7h-7zM17.5 2l4.5 4.5-4.5 4.6L13 6.5Z',
  folder: 'M2.5 6A2 2 0 0 1 4.5 4H10l2.2 2.6h7.3a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z',
  fopen: 'M2 18V5.5q0-2 2-2h5l2.5 3H19q2 0 2 2M4 20q-2 0-2-2l2.5-6.5Q5 10 7 10h13q2.5 0 2 2l-2 6q-.5 2-2 2Z',
  down: 'm6 9 6 6 6-6',
  right: 'm9 5 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  min: 'M4 12h16',
  max: 'M5 5h14v14H5z',
  close: 'M5 5l14 14M5 19 19 5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  branch:
    'M8.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM20.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM6 3v12m3 2q9-.8 9-8',
  split:
    'M5 3.5h14a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V6A2.5 2.5 0 0 1 5 3.5ZM15 4v16',
  file: 'M5 4a2 2 0 0 1 2-2h7l5 5v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2ZM14 2v6h5M9 12h6M9 16h5',
  spark: 'M10 4q1.4 8 8.5 9-7.7 1.1-8.5 9-1.2-7.8-8.5-9Q9 11.9 10 4Zm8.6-3v6M15.6 4h6M4 2v4M2 4h4',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  term: 'M5 3.5h14q3 0 3 3v11q0 3-3 3H5q-3 0-3-3v-11q0-3 3-3ZM6 8.5 9.5 12 6 15.5M12 15.5h5',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-8 10 0 20 8-10 0-20',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM15 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2',
  like: 'M7.5 10 12 2.5q3.4-.5 2.5 6H20q2.5 0 2 2.5l-2 8q-.4 2-3 2H7.5Zm0 0H3v10h4.5',
  refresh: 'M20.5 5v5H15M20 9a8.7 8.7 0 1 0 .1 6',
  play: 'M6 3.5 20 12 6 20.5Z',
  playring: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 8.5l5.5 3.5-5.5 3.5Z',
  agent: 'M12 2v3M5 6h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V9q0-3 3-3ZM8 11v3m8-3v3',
  send: 'M12 20V4m-7 7 7-7 7 7',
  check: 'm4 12 5 5L20 6',
  shield: 'M12 2q4 3 8.5 3v7q0 6.1-8.5 10-8.5-3.9-8.5-10V5Q8 5 12 2Zm-4 10 3 3 5-6',
  laptop: 'M4.5 16V5q0-1 1-1h13q1 0 1 1v11M4 16h16l2 3q0 1-1 1H3q-1 0-1-1Z',
  monitor: 'M4.5 3.5h15q2.5 0 2.5 2.5v8q0 2.5-2.5 2.5h-15Q2 16.5 2 14V6q0-2.5 2.5-2.5ZM12 17v4m-4 0h8',
  diff: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM8.5 8.5h7M12 5.5v6m-3.5 4h7',
  expand: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  phone: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Zm3 17h2',
  out: 'M14 3h7v7M21 3 11 13M10 4H5Q3 4 3 6v13q0 2 2 2h13q2 0 2-2v-5',
  arrow: 'M2 12h19m-6-6 6 6-6 6',
  settings:
    'M9 5l1-3h4l1 3 2 1 3-.3 2 3.6L20 11v2l2 1.7-2 3.6-3-.3-2 1-1 3h-4l-1-3-2-1-3 .3-2-3.6L4 13v-2L2 9.3l2-3.6L7 6Zm6.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
}
export function Icon({ name }: { name: keyof typeof icons | 'dislike' }) {
  const width = name === 'more' ? 3.45 : name === 'send' ? 2 : name === 'playring' ? 1.45 : 1.75
  return (
    <i data-i={name} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path
          d={icons[name === 'dislike' ? 'like' : name]}
          fill={name === 'play' ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
          transform={name === 'dislike' ? 'rotate(180 12 12)' : undefined}
        />
      </svg>
    </i>
  )
}
