/**
 * A project's name as part of a file name (Night 28): the exports, and the folder inside a
 * ZIP of stems. A name is whatever someone typed, or whatever an opened file says, so `/`
 * and `..` must not make folders and `:` or `?` must not stop Windows from unpacking it.
 * It is cut to 80 characters and to 180 bytes, which leaves room in a disk's 255 for what the
 * exports add: a Japanese character is three bytes, an emoji four.
 */
export function fileNamePart(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '-').trim().replace(/^[. ]+/, '');
  let part = '';
  let bytes = 0;
  for (const c of Array.from(clean).slice(0, 80)) {
    bytes += new TextEncoder().encode(c).length;
    if (bytes > 180) break;
    part += c;
  }
  return part.replace(/[. ]+$/, '') || 'bckgrnd-msc';
}
