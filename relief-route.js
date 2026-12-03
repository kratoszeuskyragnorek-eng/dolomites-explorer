const sampleCount = 200;

function sampleRoute(path, length) {
  const startY = path.getPointAtLength(0).y;
  const height = Math.max(1, path.getPointAtLength(length).y - startY);
  const projected = Array.from({length: sampleCount + 1}, (_, index) =>
    (path.getPointAtLength(length * index / sampleCount).y - startY) / height);
  const forward = [...projected];
  const backward = [...projected];

  // Assign scroll distance to sideways bends, spreading the extra distance around their screen height.
  const minimumStep = .32 / sampleCount;
  for (let index = 1; index <= sampleCount; index++) {
    forward[index] = Math.max(forward[index], forward[index - 1] + minimumStep);
  }
  for (let index = sampleCount - 1; index >= 0; index--) {
    backward[index] = Math.min(backward[index], backward[index + 1] - minimumStep);
  }
  const pacing = forward.map((value, index) => (value + backward[index]) / 2);
  const start = pacing[0];
  const duration = pacing[sampleCount] - start;
  return pacing.map((value, index) => {
    const before = pacing[index - 1] ?? value;
    const after = pacing[index + 1] ?? value;
    const smoothed = index === 0 || index === sampleCount ? value : (before + 2 * value + after) / 4;
    return (smoothed - start) / duration;
  });
}

function routeProgress(samples, scrollProgress) {
  const next = samples.findIndex(sample => sample > scrollProgress);
  if (next < 0) return 1;
  const fraction = (scrollProgress - samples[next - 1]) / (samples[next] - samples[next - 1]);
  return (next - 1 + fraction) / sampleCount;
}

export function prepareRouteStroke(object) {
  let path;
  let length;
  let samples;
  let scrollProgress = 0;
  let rendered;

  function draw() {
    if (!path || scrollProgress === rendered) return;
    rendered = scrollProgress;
    const progress = routeProgress(samples, scrollProgress);
    path.style.visibility = progress ? 'visible' : 'hidden';
    path.style.strokeDashoffset = String(length * (1 - progress));
  }

  function load() {
    const svg = object.contentDocument?.documentElement;
    const stroke = svg?.querySelector('path');
    if (!stroke?.getTotalLength) return;
    svg.style.width = '100%';
    svg.style.height = '100%';
    path = stroke;
    length = path.getTotalLength();
    samples = sampleRoute(path, length);
    path.style.strokeDasharray = `${length} ${length}`;
    path.style.strokeLinecap = 'round';
    rendered = undefined;
    draw();
    object.setAttribute('data-stroke-ready', '');
  }

  object.addEventListener('load', load);
  load();

  return progress => {
    scrollProgress = Math.max(0, Math.min(1, progress));
    draw();
  };
}
