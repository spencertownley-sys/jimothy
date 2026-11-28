// The trip: scrolling through the chapters plays one continuous film forwards and backwards.
// The film is fetched once as a Blob so seeking is instant and reverse scroll stays smooth.
(function () {
  const trip = document.querySelector('.jm-trip');
  if (!trip) return;
  const video = trip.querySelector('.jm-trip__video');
  const poster = trip.querySelector('.jm-trip__poster');
  const bar = trip.querySelector('.jm-trip__progress span');
  const mobile = window.matchMedia('(max-width: 768px)').matches;
  if (mobile && poster.dataset.mobileSrc) poster.src = poster.dataset.mobileSrc;

  // Reduced motion: keep the opening frame, fetch no video, the chapters still read in order.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let ready = false;
  let target = 0;
  let pending = false;

  function progress() {
    const r = trip.getBoundingClientRect();
    const span = r.height - window.innerHeight;
    return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
  }

  function update() {
    pending = false;
    const p = progress();
    bar.style.transform = `scaleX(${p})`;
    if (!ready || !video.duration) return;
    target = p * (video.duration - 0.05);
    // only seek when the frame would actually change (24 fps film)
    if (Math.abs(video.currentTime - target) > 1 / 48) video.currentTime = target;
  }

  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(update);
    }
  }

  // Swap the poster out only once a real frame is painted, so there is never a black flash.
  video.addEventListener('seeked', () => {
    if (ready && !trip.classList.contains('is-live')) trip.classList.add('is-live');
  });

  const src = mobile ? video.dataset.mobileSrc : video.dataset.src;
  fetch(src)
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((blob) => {
      video.src = URL.createObjectURL(blob);
      video.addEventListener('loadedmetadata', () => {
        ready = true;
        video.currentTime = 0.001;
        update();
      }, { once: true });
      video.load();
    })
    .catch(() => { /* keep the poster: the page still reads */ });

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
})();
