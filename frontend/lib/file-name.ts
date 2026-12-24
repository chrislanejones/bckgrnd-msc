/**
 * A project's name as part of a file name (Night 28): the exports, and the folder inside a
 * ZIP of stems. A name is whatever someone typed, or whatever an opened file says, so `/`
 * and `..` must not make folders and `:` or `?` must not stop Windows from unpacking it.
 */
export function fileNamePart(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '-').trim().replace(/^[. ]+/, '');
  return Array.from(clean).slice(0, 80).join('').replace(/[. ]+$/, '') || 'bckgrnd-msc';
}
