import { describe, it, expect } from 'vitest';
import {
  configPadrao, decidirEnvio, validarTextoEnvio, podeGerenciarCanal,
  sanitizarConfig, mascararContato, etiquetaAcao, type CanalConfig,
} from '@/lib/atendimento/canal-envio';

const telegram: CanalConfig = { ...configPadrao, canal_ativo: 'telegram' };
const liberado = { status: 'liberado' as const };

describe('decisão de envio', () => {
  it('canal desligado não faz chamada externa (simulado)', () => {
    expect(decidirEnvio(configPadrao, null)).toEqual({ permitido: true, simulado: true });
  });
  it('Telegram retirado nunca envia', () => {
    expect(decidirEnvio(telegram, liberado).permitido).toBe(false);
    expect(decidirEnvio(telegram, null).permitido).toBe(false);
  });
  it('WhatsApp envia só para contato liberado', () => {
    expect(decidirEnvio({ ...configPadrao, canal_ativo: 'ultramsg' }, liberado).permitido).toBe(true);
    expect(decidirEnvio({ ...configPadrao, canal_ativo: 'ultramsg' }, null).permitido).toBe(false);
  });
});

describe('validação do texto no servidor', () => {
  it('bloqueia texto vazio', () => {
    expect(validarTextoEnvio('   ')).toBe('A mensagem está vazia.');
  });
  it('bloqueia campos {entre_chaves} não preenchidos', () => {
    expect(validarTextoEnvio('Olá, sua consulta é {data}')).toBe('Preencha todos os campos entre chaves antes de enviar.');
  });
  it('bloqueia "Link não registrado" em qualquer forma', () => {
    expect(validarTextoEnvio('link NÃO registrado')).toBe('Registre o link do contrato antes de enviar.');
  });
  it('aceita mensagem pronta', () => {
    expect(validarTextoEnvio('Olá, tudo bem?')).toBeNull();
  });
});

describe('permissões e configuração', () => {
  it('perfil sem permissão não altera a configuração', () => {
    expect(podeGerenciarCanal(['atendente'])).toBe(false);
    expect(podeGerenciarCanal(['operacoes'])).toBe(false);
    expect(podeGerenciarCanal(['advogada_senior'])).toBe(true);
    expect(podeGerenciarCanal(['admin'])).toBe(true);
  });
  it('configuração antiga de Telegram vira canal desligado', () => {
    const c = sanitizarConfig({ canal_ativo: 'telegram', modo_teste: false, agente_ativo: true, fonte_sugestoes: 'agente' });
    expect(c.canal_ativo).toBe('desligado'); expect(c.agente_ativo).toBe(false);
    expect(sanitizarConfig({canal_ativo:'desligado',agente_ativo:true}).agente_ativo).toBe(false);
    expect(sanitizarConfig({ canal_ativo: 'ultramsg' }).canal_ativo).toBe('ultramsg');
  });
  it('etiquetas das ações: real no WhatsApp e no Telegram', () => {
    expect(etiquetaAcao('enviarMensagem', telegram)).toBe('Real (Telegram)');
    expect(etiquetaAcao('enviarMensagem', { ...configPadrao, canal_ativo: 'ultramsg' })).toBe('Real (WhatsApp)');
    expect(etiquetaAcao('gerarCobranca', telegram)).toBe('Simulado');
    expect(etiquetaAcao('enviarMensagem', configPadrao)).toBe('Simulado');
  });
  it('mascara o chat_id', () => {
    expect(mascararContato('123456789')).toBe('••••6789');
  });
});

