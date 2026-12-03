export const center = { x: 0.5, y: 0.5 };

export const clamp = (number, min, max) => Math.max(min, Math.min(max, number));
export const area = (box) => Math.max(0, box.w) * Math.max(0, box.h);

export function normalizeDetection(prediction, width, height) {
  const [x, y, w, h] = prediction.bbox;
  const left = clamp(x / width, 0, 1);
  const top = clamp(y / height, 0, 1);
  return {
    x: left, y: top, w: clamp((x + w) / width, left, 1) - left,
    h: clamp((y + h) / height, top, 1) - top,
    label: prediction.class, score: prediction.score
  };
}

export function intersection(first, second) {
  const w = Math.max(0, Math.min(first.x + first.w, second.x + second.w) - Math.max(first.x, second.x));
  const h = Math.max(0, Math.min(first.y + first.h, second.y + second.h) - Math.max(first.y, second.y));
  return w * h;
}

export function visibleFraction(box, rect) {
  return box && area(box) ? clamp(intersection(box, rect) / area(box), 0, 1) : null;
}

export function cropRect(source, format, point = center) {
  const inputAspect = source.width / source.height;
  const targetAspect = format.width / format.height;
  const w = Math.min(1, targetAspect / inputAspect);
  const h = Math.min(1, inputAspect / targetAspect);
  return { x: clamp(point.x - w / 2, 0, 1 - w), y: clamp(point.y - h / 2, 0, 1 - h), w, h };
}
