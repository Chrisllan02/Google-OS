<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Google OS: Workspace Dashboard

Interface unificada e local-first para os principais apps do Google Workspace com arquitetura 100% gratuita, suporte multi-conta por organização, modo offline (PWA + IndexedDB) e IA configurável (Gemini na nuvem ou Ollama/LM Studio local).

**Apps incluídos:** Central Unificada · Gmail · Agenda · Chat · Drive · Docs · Sheets · Slides · Forms · Tarefas · Keep · Meet · Busca · Segurança · Permissões · Configurações

---

## Rodar Localmente

**Pré-requisitos:** Node.js 20.19+ (ou 22.12+)

```bash
# 1. Instalar dependências
npm install

# 2. Criar arquivo de variáveis de ambiente (opcional para IA cloud, OAuth persistente ou Neon Free)
cp .env.example .env.local

# 3. Rodar em modo desenvolvimento
npm run dev
```

Acesse `http://localhost:3000`.

### Scripts disponíveis

- `npm run dev`: inicia o servidor Vite + middlewares locais de API na porta `3000`
- `npm run build`: gera o bundle de produção e o Service Worker PWA
- `npm run preview`: pré-visualiza o build de produção na porta `3000`
- `npm run lint`: executa verificação de tipos (`tsc --noEmit`)
- `npm test`: executa os testes unitários (`db/*.test.ts`, `api/_lib/*.test.ts`, `utils/*.test.ts`, `firestore.rules.test.ts`)
- `npm run check`: executa `npm run lint && npm test`

---

## Electron Desktop

A pasta `desktop/` contém o wrapper Electron com suporte nativo ao Google Meet:

```bash
cd desktop
npm install
npm run dev
```

O comando `npm run dev` dentro de `desktop/` abre o app apontando para `http://localhost:3000`.

---

## Arquitetura 100% Gratuita

| Camada | Tecnologia | Descrição |
|--------|-----------|-----------|
| Frontend | React 19 + TypeScript + Vite | Interface modular, widgets redimensionáveis e PWA (`vite-plugin-pwa`) |
| Estilo | Tailwind CSS v4 (`@tailwindcss/vite`) | Glassmorfismo e alternância entre tema claro e escuro |
| Multi-conta Google | Google Identity Services + OAuth + REST APIs | Central unificada de Gmail, Agenda, Chat, Drive, Docs, Sheets, Slides, Forms e Tarefas (suporta Chave Própria BYOK em Configurações > Chaves, IA e Offline) |
| Auth & Sync Cloud | Firebase Spark (plano gratuito) | Autenticação Google e preferências isoladas por usuário |
| Cache Local | IndexedDB + `localStorage` | Corpos de e-mail completos e arquivos offline sem custo de armazenamento remoto |
| Banco Remoto (opcional) | Neon PostgreSQL Free (0,5 GB) + Drizzle ORM | Armazena apenas metadados leves de e-mail (preview até 300 chars, `bodyLoaded: false`) e tokens OAuth criptografados (AES-256-GCM) |
| IA | Sua Chave Gemini (AI Studio BYOK), Ollama / LM Studio local ou `/api/gemini` | Chamadas diretas com a chave própria do cliente (zero custo de servidor), IA 100% local em `localhost` ou nuvem via servidor |
| Background | OGL (WebGL) | Aurora animada |
| Vídeo | PeerJS + Electron Desktop (`desktop/`) | Chamadas Google Meet P2P e janela desktop dedicada |

### Segurança & Governança

- **Central de Segurança** (app "Segurança" no launcher): verificação em duas etapas (TOTP), trilha de auditoria e simulador de ataques.
- **Permissões** (app "Permissões" no launcher): criação, edição e revogação de regras de compartilhamento de Agenda e Tarefas.
- **Alerta de eventos**: notificação automática quando um evento da agenda começa em até 15 minutos.
