import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
export const RESULTS_FILE = 'skillproof-results.json';
export const MAX_RESULTS_BYTES = 1024 * 1024;

/** Lê uma entrada do zip pelo diretório central (o `upload-artifact` usa data descriptor, então o cabeçalho local não traz os tamanhos). */
// shortcut: sem zip64 nem criptografia (o que não for lido vira "sem resultado"), subir se o `upload-artifact` passar a gerar zip64 ou o artefato ultrapassar 4 GiB.
export function readZipEntry(zip: Buffer, name: string): Buffer | null {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || zip.length < eocd + 22 || zip.readUInt32LE(eocd) !== EOCD_SIGNATURE) return null;
  const entries = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16);

  for (let i = 0; i < entries; i++) {
    if (offset + 46 > zip.length || zip.readUInt32LE(offset) !== CENTRAL_SIGNATURE) return null;
    const method = zip.readUInt16LE(offset + 10);
    const compressed = zip.readUInt32LE(offset + 20);
    const size = zip.readUInt32LE(offset + 24);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const local = zip.readUInt32LE(offset + 42);
    const entryName = zip.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    offset += 46 + nameLength + extraLength + commentLength;
    if (entryName !== name) continue;

    if (size > MAX_RESULTS_BYTES || local + 30 > zip.length || zip.readUInt32LE(local) !== LOCAL_SIGNATURE) return null;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + compressed);
    try {
      if (method === 0) return data;
      return method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_RESULTS_BYTES }) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export interface ResultsFile {
  sha: string;
  steps: { step: number; tests: { name: string; passed: boolean }[] }[];
}

/** Formato do `skillproof-results.json` (templates/README.md). Qualquer desvio vira `null`: o juiz recusa como sem resultado. */
export function parseResults(raw: string): ResultsFile | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const doc = json as { sha?: unknown; steps?: unknown } | null;
  if (typeof doc?.sha !== 'string' || !Array.isArray(doc.steps)) return null;

  const steps: ResultsFile['steps'] = [];
  for (const entry of doc.steps as Array<{ step?: unknown; tests?: unknown }>) {
    if (!Number.isInteger(entry?.step) || !Array.isArray(entry.tests)) return null;
    const tests: ResultsFile['steps'][number]['tests'] = [];
    for (const test of entry.tests as Array<{ name?: unknown; passed?: unknown }>) {
      if (typeof test?.name !== 'string' || typeof test.passed !== 'boolean') return null;
      tests.push({ name: test.name, passed: test.passed });
    }
    steps.push({ step: entry.step as number, tests });
  }
  return { sha: doc.sha, steps };
}
