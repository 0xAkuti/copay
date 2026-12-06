import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { hero } from "@/content/home";

/** Native dialog keeps focus inside the player and restores it to the play button. */
export function HeroVideo({ placement = "hero" }: { placement?: "hero" | "nav" }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const playerSrc = `${hero.video.src}?autoplay=1&title=0&byline=0&portrait=0`;

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function showVideo() {
    dialog.current?.showModal();
    setOpen(true);
  }

  const play = (
    <button
      type="button"
      className={`btn btn-primary type-ui${placement === "hero" ? " hero-video-play" : ""}`}
      aria-haspopup="dialog"
      aria-controls={`${id}-dialog`}
      onClick={showVideo}
    >
      <Icon name="play" size={24} />
      {hero.video.label}
    </button>
  );

  return (
    <>
      {placement === "hero" ? (
        <div className="hero-video-action">{play}</div>
      ) : (
        play
      )}
      <dialog
        ref={dialog}
        id={`${id}-dialog`}
        className="hero-video-modal"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        data-lenis-prevent
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        onClose={() => setOpen(false)}
      >
        <div className="hero-video-content">
          <div className="hero-video-heading">
            <h2 id={`${id}-title`} className="type-heading">
              {hero.video.title}
            </h2>
            <button
              type="button"
              autoFocus
              className="btn btn-secondary type-ui"
              aria-label="Close demo"
              onClick={() => dialog.current?.close()}
            >
              Close <Icon name="close" />
            </button>
          </div>
          {open && (
            <iframe
              className="hero-video-player"
              src={playerSrc}
              title={hero.video.title}
              allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          )}
          <p id={`${id}-description`} className="hero-video-caption type-small">
            {hero.video.description}{" "}
            <a href="https://vimeo.com/1253081004" target="_blank" rel="noopener noreferrer" className="link-text">
              Watch on Vimeo
            </a>
          </p>
        </div>
      </dialog>
    </>
  );
}
