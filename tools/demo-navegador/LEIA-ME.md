# Demonstração no navegador

Gera uma versão do Manager ADV que roda **inteira no navegador**, sem Supabase,
sem servidor e sem chaves. Serve para mostrar o sistema e para a fase 1 de
testes (fluxo do Atendimento com dados fictícios).

O que muda em relação ao sistema real (só nesta demonstração):

- `supabase-fake.ts` — banco e login falsos; os dados ficam no navegador de
  quem usa (botão "Restaurar dados" volta ao início). Casos de `seed.json`
  (os mesmos 5 casos fictícios da migração `0000`).
- `start-shim.ts` — as "server functions" rodam no próprio navegador, passando
  pelos mesmos middlewares e validações.
- `legal-ai-fake.ts`, `ai-fake.ts`, `openai-fake.ts` — IA simulada; os prompts
  jurídicos internos **não** entram na demonstração.
- `lovable-auth-fake.ts` — "Entrar com Google/Lovable" entra direto.
- Integrações (n8n, WhatsApp, ZapSign…) continuam simuladas como no sistema.

Nada aqui é usado pelo sistema real; o código do app (`src/`) não muda.

## Como abrir localmente

Na raiz do projeto, com as dependências instaladas (Node instalado):

```sh
node node_modules/vite/bin/vite.js --config tools/demo-navegador/vite.spa.config.ts
```

Abre em <http://localhost:8090>. No Claude Code, a configuração `demo-navegador` de `.claude/launch.json` faz o
mesmo. Não precisa de nenhum pacote extra.

As rotas de MCP e os webhooks (`/api/public/*`) entram na árvore de rotas, mas não rodam no navegador: a demo usa
substitutos em `stubs/` (`@lovable.dev/mcp-js` e `node:crypto`). O banco falso (`supabase-fake.ts`) aceita qualquer
método de consulta novo que o app passe a usar sem quebrar (métodos desconhecidos encadeiam sem filtrar).

## Capturas de tela automáticas

Com a demonstração aberta em <http://localhost:8090>, `capturar-telas.mjs` abre o Chrome (ou o Edge) sem janela, com
um perfil temporário próprio, entra com um login fictício e grava um PNG por tela e tamanho, mais um JSON com medidas
(rolagem horizontal, altura da página, título). Usa o Chrome DevTools Protocol direto do Node; não precisa de
Playwright nem de dependência nova. Só acessa `localhost`.

```sh
node tools/demo-navegador/capturar-telas.mjs docs/research/capturas/depois-refinamento 1280x720,1366x768 /,/producao,/auditoria
node tools/demo-navegador/capturar-telas.mjs <pasta> 1366x768 /auditoria --full
node tools/demo-navegador/capturar-telas.mjs <pasta> 1366x768 /auditoria "--acao=document.querySelector('[role=combobox]').click()" --sufixo=-seletor
```

A demonstração usa histórico em memória: o script abre sempre a raiz e chega à rota pelo link do menu (rotas sem link
no menu, como a ficha de um processo, precisam de `--acao`). Fora do Windows, defina `CHROME_PATH`. Com `--toque`,
abaixo de 1024px a captura emula tela de toque (`pointer: coarse`, sem hover), como num celular ou tablet.

## Auditoria de celular e tablet

`auditar-responsivo.mjs` usa a mesma entrada e a mesma navegação e, para cada tela e tamanho (com toque emulado abaixo
de 1024px), lista a rolagem horizontal da página, o que passa da borda da tela sem estar dentro de algo que rola de
lado, texto visível abaixo de 12px e a contagem de controles com menos de 44px. Uma tela que não responde (a demo
recarrega quando outro arquivo muda) fica marcada com `??` e a auditoria segue.

```sh
node tools/demo-navegador/auditar-responsivo.mjs 375x812,768x1024 /,/atendimento,/producao --saida=auditoria.json
```

## Como gerar o arquivo único

```sh
npm i --no-save vite-plugin-singlefile
npx vite build --config tools/demo-navegador/vite.spa.config.ts
```

O resultado é um único arquivo: `tools/demo-navegador/dist/index.html`. Abra no navegador ou publique como página.
