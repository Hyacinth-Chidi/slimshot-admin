/**
 * Plays a sound's original from the CDN so the owner can check it before
 * publishing. The browser's own controls (play, seek, time, volume); nothing
 * downloads until play is pressed. No CORS needed: an <audio> tag plays
 * cross-origin media without reading it.
 */
export function SoundPlayer({ src, title }: { src: string; title: string }) {
  return (
    <audio
      controls
      preload="none"
      src={src}
      aria-label={`Play ${title}`}
      className="h-11 w-full max-w-md"
      // The dashboard is dark-only: dark native controls match it.
      style={{ colorScheme: 'dark' }}
    />
  );
}
