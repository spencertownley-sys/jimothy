/**
 * Built games ship every sprite atlas and painted background as WebP as well (scripts/webp.mjs runs
 * after `vite build`): about a sixth of the PNG bytes, the same picture. The dev server keeps the
 * PNGs, so art can be dropped in and seen without a build.
 */
const WEBP = import.meta.env.PROD;

/** The path to load for an image under assets/: atlases and backgrounds come as .webp in a build. */
export function img(path: string): string {
  return WEBP && /(^|\/)(atlases|backgrounds)\/[^/]+\.png$/.test(path) ? path.replace(/\.png$/, '.webp') : path;
}
