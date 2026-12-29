export default function Ladybug() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <g transform="rotate(30 12 12)">
      <path d="M9 5 7 3m8 2 2-2M8 8a4 4 0 0 1 8 0M5 11 3 9m16 2 2-2M5 15H2m17 0h3M6 18l-2 2m14-2 2 2"/>
      <path d="M12 7c-4 0-7 3-7 7s2.7 7 7 7 7-3 7-7-3-7-7-7Zm0 0v14"/>
      {[9,15].map(x=><g key={x} fill="currentColor" stroke="none"><circle cx={x} cy="12" r="1.2"/><circle cx={x} cy="16.5" r="1.2"/></g>)}
    </g>
  </svg>;
}
