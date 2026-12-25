import { inflateRawSync } from 'node:zlib';

/** Read named entries out of a ZIP buffer via its central directory (no dependencies). */
function readZipEntries(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  // End-of-central-directory record: 22 bytes + up to 65535 bytes of comment, searched from the end.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 archives are not supported');
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt ZIP central directory');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const extraLength = buf.readUInt16LE(p + 30);
    const commentLength = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength);
    p += 46 + nameLength + extraLength + commentLength;
    if (!want(name)) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Corrupt ZIP local header');
    // Sizes come from the central directory: local headers hold zeros when a data descriptor is used.
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const data = buf.subarray(start, start + compressedSize);
    if (data.length !== compressedSize) throw new Error('Truncated ZIP entry');
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, inflateRawSync(data, { maxOutputLength: 32 * 1024 * 1024 }));
    else throw new Error(`Unsupported ZIP compression method ${method}`);
  }
  return out;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => safeCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&'); // last, so "&amp;lt;" stays a literal "&lt;"
}

function safeCodePoint(n: number): string {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
}

function wordXmlToText(xml: string): string {
  return decodeXmlEntities(
    xml
      // Field codes, tracked deletions and the duplicate legacy copy of text boxes are not visible text.
      .replace(/<w:(instrText|delText)\b[^>]*>[\s\S]*?<\/w:\1>/g, '')
      .replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '')
      // <w:tab/> is a tab character; <w:tab w:val=… w:pos=…/> inside <w:tabs> is only a tab-stop definition.
      .replace(/<w:tab\s*\/>/g, '\t')
      .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Plain text of a .docx (headers, body, footers, plus external hyperlink targets).
 * Throws if the buffer is not a ZIP containing word/document.xml.
 */
export function extractDocxText(buf: Buffer): string {
  const entries = readZipEntries(buf, (name) =>
    /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name) || name === 'word/_rels/document.xml.rels');
  const body = entries.get('word/document.xml');
  if (!body) throw new Error('Not a Word document (word/document.xml is missing)');
  const xml = (b: Buffer) => (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8'));
  const part = (re: RegExp) => [...entries.keys()].filter((k) => re.test(k)).sort().map((k) => wordXmlToText(xml(entries.get(k)!)));
  const sections = [...part(/header/), wordXmlToText(xml(body)), ...part(/footnotes|endnotes/), ...part(/footer/)];
  // Hyperlink URLs live in the relationships part, not in the visible text ("LinkedIn", "GitHub", ...).
  const rels = entries.get('word/_rels/document.xml.rels');
  if (rels) {
    const urls = new Set<string>();
    for (const tag of xml(rels).match(/<Relationship\b[^>]*>/g) || []) {
      if (!/TargetMode="External"/.test(tag) || !/\/hyperlink"/.test(tag)) continue;
      const target = /\bTarget="([^"]*)"/.exec(tag)?.[1];
      if (target) urls.add(decodeXmlEntities(target));
    }
    if (urls.size) sections.push('Links:\n' + [...urls].join('\n'));
  }
  return sections.filter(Boolean).join('\n\n');
}
