// Gentle falling snow behind the glass panel.
// Kept light on purpose: few flakes, and it pauses by itself when the window is hidden.

window.startSnow = function startSnow({ color = '#dfe6fa', amount = 90 } = {}) {
  const canvas = document.getElementById('snow');
  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let flakes = [];

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function makeFlake(anywhere) {
    return {
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -5,
      r: 0.6 + Math.random() * 1.8,
      speed: 0.25 + Math.random() * 0.7,
      drift: Math.random() * Math.PI * 2,
      alpha: 0.25 + Math.random() * 0.5,
    };
  }

  resize();
  flakes = Array.from({ length: amount }, () => makeFlake(true));
  window.addEventListener('resize', resize);

  let last = 0;
  function frame(time) {
    requestAnimationFrame(frame);
    if (time - last < 33) return; // about 30 frames a second is plenty
    last = time;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;
    for (const f of flakes) {
      f.y += f.speed;
      f.drift += 0.01;
      f.x += Math.sin(f.drift) * 0.3;
      if (f.y > height + 5) Object.assign(f, makeFlake(false));
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  requestAnimationFrame(frame);
};
