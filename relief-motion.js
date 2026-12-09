import { prepareReliefLight } from './relief-light.js?v=sun-ray-rotation';
import { prepareRouteStroke } from './relief-route.js?v=1';

const mix = (from, to, amount) => from + (to - from) * amount;
const clamp = value => Math.min(1, Math.max(0, value));
const smooth = progress => progress * progress * (3 - 2 * progress);
// In the 1440px Figma frame, the route cards end at y=6272.
const routeAtGalleryBottom = (6272 - 4779.375) / 1935.09;
const topographyAtGalleryBottom = (6272 - 4001) / 2965;

function easeStart(progress) {
  const ramp = clamp(progress / .28);
  return progress * ramp * (2 - ramp);
}

function cubic(from, control1, control2, to, amount) {
  const remaining = 1 - amount;
  return remaining ** 3 * from + 3 * remaining ** 2 * amount * control1 +
    3 * remaining * amount ** 2 * control2 + amount ** 3 * to;
}

function followPins(stops, position) {
  const nextIndex = stops.findIndex(stop => stop.at > position);
  if (nextIndex === -1) return stops.at(-1);
  const from = stops[nextIndex - 1];
  const to = stops[nextIndex];
  const travel = (position - from.at) / (to.at - from.at);
  const growth = smooth(clamp((travel - .25) / .75));
  const descent = nextIndex === stops.length - 1 ? 1 - easeStart(1 - travel) : travel;
  return {
    x: mix(from.x, to.x, growth),
    y: mix(from.y, to.y, descent),
    diameter: mix(from.diameter, to.diameter, growth)
  };
}

export function prepareReliefMotion(story) {
  const chapter = story.querySelector('.relief-chapter');
  const sun = chapter.querySelector('.relief-sun');
  const list = story.querySelector('.relief-steps');
  const process = list.closest('.relief-process');
  const reading = process.closest('.relief-reading');
  const routeLine = reading.querySelector('.relief-route-line');
  const renderRouteStroke = prepareRouteStroke(routeLine);
  const topography = reading.querySelector('.relief-reading-image');
  const gallery = reading.querySelector('.route-gallery');
  const manifesto = reading.querySelector('#pause-title');
  const rows = Array.from(list.children, row => ({row, pin: row.querySelector('.relief-step-pin')}));
  let light;
  let previousPosition;

  return animated => {
    const position = window.scrollY;
    const viewHeight = window.innerHeight;
    const chapterBox = chapter.getBoundingClientRect();
    const chapterTop = position + chapterBox.top;
    const processBox = process.getBoundingClientRect();
    const fullSize = sun.offsetWidth;
    // The lower sun's center in the 1440 × 813 reference is (694, 763).
    const endInset = Math.max(processBox.height * 50 / 813, chapterBox.width <= 660 ? fullSize / 2 + 10 : 0);
    const lowerSunY = processBox.bottom - endInset;
    const routeStart = lowerSunY + fullSize * .35;
    const readingTop = reading.getBoundingClientRect().top;
    const galleryBottom = gallery.getBoundingClientRect().bottom;
    const wideGallery = window.innerWidth > 850;
    const routeHeight = wideGallery
      ? (galleryBottom - routeStart) / routeAtGalleryBottom
      : manifesto.getBoundingClientRect().top - 18 - routeStart;
    const topographyHeight = (galleryBottom - topography.getBoundingClientRect().top) / topographyAtGalleryBottom;
    reading.style.setProperty('--relief-topography-height', wideGallery ? `${topographyHeight}px` : '');
    routeLine.style.setProperty('--relief-route-top', `${routeStart - readingTop}px`);
    routeLine.style.setProperty('--relief-route-height', `${routeHeight}px`);
    renderRouteStroke(animated ? (viewHeight / 2 - routeStart) / Math.max(1, routeHeight) : 1);
    if (!animated) return;

    if (light === undefined) light = prepareReliefLight(chapter.querySelector('.relief-light'));
    const origin = {
      x: chapterBox.left + sun.offsetLeft + fullSize / 2,
      y: chapterTop + sun.offsetTop + fullSize / 2
    };
    const pins = rows.map(({pin}) => {
      const box = pin.getBoundingClientRect();
      // The 36px disk is centered at (18, 24) in the 43 × 67 pin SVG.
      return {
        x: box.left + box.width * 18 / 43,
        y: position + box.top + box.height * 24 / 67,
        diameter: box.width * 36 / 43
      };
    });
    const first = pins[0];
    const distance = first.y - origin.y;
    const firstArrival = Math.max(chapterTop + Math.max(220, viewHeight * .38), first.y - viewHeight * .42);
    const descent = .8;
    const arrivals = pins.map(pin => ({...pin, at: firstArrival + (pin.y - first.y) * descent}));
    const endY = position + lowerSunY;
    const destination = {
      x: processBox.left + processBox.width * 694 / 1440,
      y: endY,
      at: firstArrival + (endY - first.y) * descent,
      diameter: fullSize
    };

    const approachLength = firstArrival - chapterTop;
    const approach = easeStart(clamp((position - chapterTop) / approachLength));
    const lift = Math.min(chapterBox.height * .34, distance * .58);
    const point = approach < 1 ? {
      x: cubic(origin.x, mix(origin.x, first.x, .34), first.x, first.x, approach),
      y: cubic(origin.y, origin.y - lift, first.y - approachLength / (3 * descent), first.y, approach),
      diameter: mix(fullSize, first.diameter, smooth(clamp(approach / .9)))
    } : followPins([...arrivals, destination], position);

    // The two copies share a transform so only the part behind the slope fades into view.
    chapter.style.setProperty('--relief-sun-offset', `${point.x - origin.x}px ${point.y - origin.y}px`);
    chapter.style.setProperty('--relief-sun-scale', point.diameter / fullSize);
    chapter.style.setProperty('--relief-front-opacity', smooth(clamp((approach - .18) / .26)));
    light?.({
      width: chapterBox.width,
      height: chapterBox.height,
      x: point.x - chapterBox.left,
      y: point.y - chapterTop,
      radius: point.diameter / 2,
      strength: chapterBox.bottom > 0 && chapterBox.top < viewHeight
        ? 1 - smooth(clamp((approach - .48) / .45))
        : 0
    });

    let lineProgress = 0;
    rows.forEach(({row}, index) => {
      const arrivedAt = arrivals[index].at;
      const nextArrival = (arrivals[index + 1] ?? destination).at;
      const elapsed = position - arrivedAt;
      const copyProgress = smooth(clamp(elapsed / ((nextArrival - arrivedAt) * .72)));
      row.style.setProperty('--relief-pin-opacity', smooth(clamp(elapsed / 20)));
      row.style.setProperty('--relief-copy-progress', copyProgress);
      if (elapsed <= 0) row.removeAttribute('data-pin-ripple');
      else if (previousPosition !== undefined && previousPosition <= arrivedAt) {
        row.setAttribute('data-pin-ripple', '');
      }
      lineProgress += copyProgress;
    });
    list.style.setProperty('--relief-line-progress', lineProgress / rows.length);
    previousPosition = position;
  };
}
