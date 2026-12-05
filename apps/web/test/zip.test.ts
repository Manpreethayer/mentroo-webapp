import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32, readZip, writeZip, ZipError } from '../src/lib/zip';

const text = (s: string) => new Blob([s]);

/** An entry that must be there. */
async function entry(r: { get(name: string): Promise<Blob | null> }, name: string) {
  const b = await r.get(name);
  if (!b) throw new Error(`missing ${name}`);
  return b;
}

describe('zip backups', () => {
  it('computes CRC-32', async () => {
    expect(await crc32(text('123456789'))).toBe(0xcbf43926);
    expect(await crc32(text(''))).toBe(0);
  });

  it('reads back what it wrote: stored and deflated, UTF-8 names', async () => {
    const pdf = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2, 3, 250])]);
    const json = JSON.stringify({ hello: 'world', n: [1, 2, 3] }).repeat(50);
    const zip = await writeZip([
      { name: 'books/Physik – Bewegung.pdf', data: pdf },
      { name: 'mentroo.json', data: text(json), compress: true },
    ]);
    const r = await readZip(zip);
    expect(r.names).toEqual(['books/Physik – Bewegung.pdf', 'mentroo.json']);
    expect(
      new Uint8Array(await (await entry(r, 'books/Physik – Bewegung.pdf')).arrayBuffer()),
    ).toEqual(new Uint8Array(await pdf.arrayBuffer()));
    expect(await (await entry(r, 'mentroo.json')).text()).toBe(json);
    expect(await r.get('missing')).toBeNull();
  });

  it('makes zips other tools accept', async () => {
    const zip = await writeZip([
      { name: 'a.txt', data: text('plain') },
      { name: 'b.json', data: text('{"x":1}'.repeat(100)), compress: true },
    ]);
    const dir = mkdtempSync(join(tmpdir(), 'mentroo-zip-'));
    const file = join(dir, 'backup.zip');
    writeFileSync(file, new Uint8Array(await zip.arrayBuffer()));
    let tested = '';
    try {
      tested = execFileSync('unzip', ['-t', file]).toString();
    } catch (err) {
      // No unzip on this machine: nothing to compare with.
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    expect(tested).toMatch(/No errors detected/);
  });

  it('handles more entries than plain zip allows (zip64)', async () => {
    const entries = Array.from({ length: 66_000 }, (_, i) => ({
      name: `f${i}`,
      data: text(`${i}`),
    }));
    const r = await readZip(await writeZip(entries));
    expect(r.names).toHaveLength(66_000);
    expect(await (await entry(r, 'f65999')).text()).toBe('65999');
  }, 60_000);

  it('refuses files that aren’t zips', async () => {
    await expect(readZip(text('not a zip at all'))).rejects.toBeInstanceOf(ZipError);
  });
});
