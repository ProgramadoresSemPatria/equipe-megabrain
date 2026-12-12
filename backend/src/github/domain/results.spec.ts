import { describe, expect, it } from 'vitest';
import { DEFLATED_ZIP, STORED_ZIP } from '../../../test/support/results-zip';
import { parseResults, readZipEntry, RESULTS_FILE } from './results';

const EXPECTED = { sha: 'abc', steps: [{ step: 1, tests: [{ name: 't1', passed: true }] }] };

describe('T36 leitura do artefato skillproof-results (CHAL-12)', () => {
  it('CHAL-12 lê o resultado de um zip com data descriptor, entre outras entradas', () => {
    const entry = readZipEntry(DEFLATED_ZIP, RESULTS_FILE);
    expect(parseResults(entry!.toString('utf8'))).toEqual(EXPECTED);
  });

  it('CHAL-12 lê o resultado de um zip sem compressão', () => {
    expect(parseResults(readZipEntry(STORED_ZIP, RESULTS_FILE)!.toString('utf8'))).toEqual(EXPECTED);
  });

  it('CHAL-12 devolve null quando o zip não tem o arquivo, está truncado ou não é zip', () => {
    expect(readZipEntry(DEFLATED_ZIP, 'nada.json')).toBeNull();
    expect(readZipEntry(DEFLATED_ZIP.subarray(0, 60), RESULTS_FILE)).toBeNull();
    expect(readZipEntry(Buffer.from('não sou um zip'), RESULTS_FILE)).toBeNull();
  });

  it.each([
    ['JSON inválido', '{'],
    ['sem sha', '{"steps":[]}'],
    ['sem etapas', '{"sha":"abc"}'],
    ['teste sem nome', '{"sha":"abc","steps":[{"step":1,"tests":[{"passed":true}]}]}'],
    ['passed fora de boolean', '{"sha":"abc","steps":[{"step":1,"tests":[{"name":"t","passed":"true"}]}]}'],
    ['etapa sem número', '{"sha":"abc","steps":[{"tests":[]}]}'],
  ])('CHAL-12 recusa o resultado malformado: %s', (_label, raw) => {
    expect(parseResults(raw)).toBeNull();
  });
});
