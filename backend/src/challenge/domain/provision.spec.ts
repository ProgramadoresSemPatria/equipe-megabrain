import { describe, expect, it } from 'vitest';
import { buildConfig, decodeProvisionError, encodeProvisionError, fillSteps, pickVariant, repoNameFor, seedFrom } from './provision';

const variants = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, retrieval: { topK: 3, minScore: 0.15 }, statuses: ['pending', 'paid'] }));

describe('T37 provisão do desafio: seed, variante e arquivos do repositório (CHAL-03, CHAL-19)', () => {
  it('CHAL-19 a seed tem o formato xxxx-xxxx e muda com os bytes sorteados', () => {
    expect(seedFrom(Buffer.from([0x7f, 0x3a, 0x91, 0xb2]))).toBe('7f3a-91b2');
    expect(seedFrom(Buffer.from([0, 0, 0, 1]))).not.toBe(seedFrom(Buffer.from([0, 0, 0, 2])));
  });

  it('CHAL-03 a mesma seed escolhe sempre a mesma variante, e as seeds cobrem mais de uma', () => {
    expect(pickVariant('7f3a-91b2', variants)).toBe(pickVariant('7f3a-91b2', variants));
    const ids = new Set(Array.from({ length: 60 }, (_, i) => pickVariant(`s${i}`, variants).id));
    expect(ids.size).toBeGreaterThan(3);
  });

  it('CHAL-19 o nome do repositório leva a trilha e o começo da seed', () => {
    expect(repoNameFor('ai-engineer', '7f3a-91b2')).toBe('skillproof-ai-engineer-7f3a');
    expect(repoNameFor('ai-engineer', '0001-91b2')).not.toBe(repoNameFor('ai-engineer', '7f3a-91b2'));
  });

  it('CHAL-03 o STEPS.md troca cada marcador pelos valores da variante, da seed e da lista', () => {
    const steps = 'Variante `{{variant}}` seed `{{seed}}`: até **{{topK}}** trechos, score {{minScore}}; status {{statuses}}.';

    expect(fillSteps(steps, variants[1]!, '7f3a-91b2')).toBe('Variante `b` seed `7f3a-91b2`: até **3** trechos, score 0.15; status pending, paid.');
  });

  it('CHAL-03 marcador sem valor na variante é erro, em vez de texto solto no STEPS.md', () => {
    expect(() => fillSteps('limite {{naoExiste}}', variants[0]!, 's')).toThrow('{{naoExiste}}');
  });

  it('CHAL-03 a config é a do template com seed, variante e campos da variante, mantendo as etapas', () => {
    const template = JSON.stringify({ seed: 'local', variant: 'local', retrieval: { topK: 9 }, steps: [{ number: 1, allowedFiles: ['src/a.py'] }] });

    const config = JSON.parse(buildConfig(template, variants[2]!, '7f3a-91b2'));

    expect(config).toEqual({
      seed: '7f3a-91b2',
      variant: 'c',
      retrieval: { topK: 3, minScore: 0.15 },
      statuses: ['pending', 'paid'],
      steps: [{ number: 1, allowedFiles: ['src/a.py'] }],
    });
  });

  it('CHAL-06 o erro de provisão guardado como texto volta com código e mensagem, mesmo com dois-pontos na mensagem', () => {
    const stored = encodeProvisionError('GITHUB_WEBHOOK_CREATE_FAILED', 'Validation Failed: url inválida');

    expect(decodeProvisionError(stored)).toEqual({ code: 'GITHUB_WEBHOOK_CREATE_FAILED', message: 'Validation Failed: url inválida' });
    expect(decodeProvisionError(null)).toBeNull();
  });
});
