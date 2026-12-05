export function PlaybackIcon({ playing, replay }: { playing: boolean; replay: boolean }) {
  return (
    <svg width="24" height="24" className="demo-play-symbol" viewBox="0 0 24 24" aria-hidden="true">
      {playing ? (
        <path d="M6 5H10V19H6ZM14 5H18V19H14Z" fill="currentColor" />
      ) : replay ? (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 9A9 9 0 1 1 5.6 18.4" />
          <path d="M3.5 3.5V9H9" />
        </g>
      ) : (
        <path d="M7 4.5 20 12 7 19.5Z" fill="currentColor" />
      )}
    </svg>
  );
}
