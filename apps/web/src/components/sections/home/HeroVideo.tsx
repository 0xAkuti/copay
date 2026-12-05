import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { hero } from "@/content/home";

/** Native dialog keeps focus inside the player and restores it to the play button. */
export function HeroVideo({ placement = "hero" }: { placement?: "hero" | "nav" }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function showVideo() {
    setFailed(false);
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
      <Icon name="play" size={placement === "nav" ? 20 : 24} />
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
        onClose={() => {
          player.current?.pause();
          setOpen(false);
        }}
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
          {open && !failed && (
            <video
              ref={player}
              className="hero-video-player"
              src={hero.video.src}
              controls
              autoPlay
              playsInline
              preload="metadata"
              aria-label={hero.video.title}
              onError={() => setFailed(true)}
            >
              Your browser does not support embedded video.
            </video>
          )}
          {failed && (
            <div className="hero-video-error type-body" role="status">
              <p>The sample video could not load.</p>
              <a
                href={hero.video.src}
                target="_blank"
                rel="noopener noreferrer"
                className="link-text"
              >
                Open the video in a new tab
              </a>
            </div>
          )}
          <p id={`${id}-description`} className="hero-video-caption type-small">
            {hero.video.description}
          </p>
        </div>
      </dialog>
    </>
  );
}
