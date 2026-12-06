// Shared, demand-driven playback. No frame callbacks while paused, off-screen,
// or in a hidden tab. A timer paces frames instead of waking at display refresh.
(function () {
  "use strict";
  let active = null;
  const players = [];
  const playIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3 13 8 5 13Z" fill="currentColor"/></svg>';
  const pauseIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>';
  const restartIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10a9 9 0 1 1 2.64 8.36M3 4v6h6"/></svg>';
  function activateVisible() {
    if (document.hidden) return;
    const candidate = players.filter(player => player.autoplay && player.visibility >= 0.1)
      .sort((a, b) => b.visibility - a.visibility)[0];
    if (candidate && candidate !== active) candidate.play();
    else if (!candidate && active) active.suspend();
  }
  window.AnimationPlayer = function (canvas, button, options) {
    const interval = 1000 / (options.fps || 24);
    let playing = false, visible = false, timer = 0, raf = 0, previous = 0;
    let autoplay = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let visibility = 0, iconState = null;
    button.classList.add("anim-play-button");
    const restartButton = canvas.closest("figure").querySelector("[data-restart]");
    if (restartButton) {
      restartButton.innerHTML = restartIcon;
      restartButton.classList.add("anim-restart-button");
      restartButton.title = "Restart";
      restartButton.setAttribute("aria-label", "Restart " + canvas.closest("figure").previousElementSibling.textContent);
    }
    const running = () => playing && visible && !document.hidden;

    function cancel() {
      clearTimeout(timer); cancelAnimationFrame(raf);
      timer = 0; raf = 0;
    }
    function schedule(delay) {
      if (!running()) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (running()) raf = requestAnimationFrame(frame);
      }, delay);
    }
    function frame(now) {
      raf = 0;
      if (!running()) return;
      // Never catch up on work missed while off-screen or in the background.
      const dt = Math.min(0.15, (now - previous) / 1000);
      previous = now;
      if (options.tick(dt) === false) { player.pause(); return; }
      schedule(Math.max(0, interval - (performance.now() - now)));
    }
    function sync() {
      cancel();
      if (running()) { previous = performance.now(); schedule(interval); }
      if (iconState !== playing) {
        button.innerHTML = playing ? pauseIcon : playIcon;
        iconState = playing;
      }
      const label = (playing ? "Pause " : "Play ") + canvas.closest("figure").previousElementSibling.textContent;
      button.setAttribute("aria-label", label);
      button.title = playing ? "Pause" : "Play";
      button.setAttribute("aria-pressed", String(playing));
    }
    const player = {
      get playing() { return playing; },
      get autoplay() { return autoplay; },
      get visibility() { return visibility; },
      play() {
        if (playing) return;
        autoplay = true;
        if (active && active !== player) active.suspend();
        active = player;
        if (options.onStart) options.onStart();
        playing = true; sync();
      },
      pause() {
        autoplay = false;
        player.suspend();
      },
      suspend() {
        playing = false;
        if (active === player) active = null;
        sync();
      }
    };
    players.push(player);
    button.addEventListener("click", () => playing ? player.pause() : player.play());
    document.addEventListener("visibilitychange", () => { activateVisible(); sync(); });
    window.addEventListener("pagehide", () => player.pause());
    new IntersectionObserver(entries => {
      const entry = entries[0];
      visibility = entry.isIntersecting ? entry.intersectionRatio : 0;
      visible = visibility >= 0.1;
      activateVisible();
      sync();
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] }).observe(canvas);
    sync();
    return player;
  };
})();
