import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { integrationCatalog, integrationReadiness } from '@/lib/integration-readiness';
import { TEMPLATES_OFICIAIS } from '@/lib/atendimento/biblioteca/mensagens-oficiais';

/**
 * A12 (plano de 08/12/2026): nenhuma tela diz "demonstração" sobre serviço que funciona de verdade, nem apresenta
 * simulação como real. As frases abaixo eram falsas em produção e não podem voltar.
 */
const ler = (p: string) => readFileSync(`src/${p}`, 'utf8');

describe('interface honesta', () => {
  it('as frases falsas saíram das telas', () => {
    const telas: Record<string, string[]> = {
      'components/office/settings.tsx': ['Não conectado · Demonstração', 'Ações externas simuladas'],
      'components/office/integrations.tsx': ['Claude Sonnet 5', 'Envios, cobranças e assinaturas reais: bloqueados'],
      'components/office/connection-status.tsx': ['Mensagens, assinaturas, cobranças e importações automáticas desativadas'],
      'components/office/attendance-projuris.tsx': ['inclusive de demonstração'],
      'components/office/attendance-presentation.tsx': ['· demonstração', 'Reproduzir gravação'],
      'components/office/projuris-sync.tsx': ['pendente de Inngest'],
      'components/office/protocol.tsx': ['ProJuris: demonstração'],
      'components/office/canal-agente.tsx': ['Desligado (demonstração)'],
      'components/office/n8n-settings.tsx': ['ações externas simuladas'],
    };
    for (const [arquivo, frases] of Object.entries(telas)) {
      const texto = ler(arquivo);
      for (const f of frases) expect(texto, `${arquivo}: "${f}"`).not.toContain(f);
    }
  });

  it('a IA jurídica aparece com o serviço e o modelo que o servidor usa', () => {
    const ia = integrationCatalog.find(s => s.id === 'ia');
    expect(ia?.purpose).toContain('openai/gpt-6-astra');
    expect(ler('lib/legal/ai.server.ts')).toContain("'openai/gpt-6-astra'");
    expect(integrationReadiness({ LOVABLE_API_KEY: true }).find(s => s.id === 'ia')?.credentialsPresent).toBe(true);
  });

  it('as ações simuladas do Protocolo só aparecem com o canal desligado', () => {
    const protocolo = ler('components/office/protocol.tsx');
    expect(protocolo).toContain('const simular = canal.isSuccess && simulacaoPermitida(canal.data.config.canal_ativo);');
    // A24 (09/12/2026, D02 = só leitura): o "Simular vínculo" saiu; no lugar, a conferência real na cópia do ProJuris.
    expect(protocolo).not.toContain('Simular vínculo ProJuris');
    expect(protocolo).toContain('<ConferenciaProcessoProjuris c={c} cnj={form.cnj}');
    expect(protocolo).toMatch(/\{simular && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">\s*<Button\s*disabled=\{!approved \|\| !pronta/);
  });

  it('a biblioteca descreve a rotina que existe para T04, T11.2, T12.2 e T12.3', () => {
    for (const id of ['T04', 'T11.2', 'T12.2', 'T12.3'] as const) {
      expect(TEMPLATES_OFICIAIS[id].integracao).toMatch(/^Monitor de 5 min \(eventos processuais\)/);
      expect(TEMPLATES_OFICIAIS[id].integracao).not.toContain('Sem rotina automática');
    }
    expect(ler('lib/atendimento/monitor-operacional.server.ts')).toContain("nome: 'eventos-processuais'");
  });
});
