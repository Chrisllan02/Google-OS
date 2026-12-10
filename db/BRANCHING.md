# Estratégia de Branches e Recuperação no Neon (Postgres Serverless)

## 1. Mapa de branches (copy-on-write, sem duplicar dados)
- `main`: banco oficial de produção (`DATABASE_URL` com pooled endpoint + `DATABASE_URL_UNPOOLED` para migrações).
- `preview`: branch isolada para pré-visualização por versão/PR (`DATABASE_URL_PREVIEW`), criada instantaneamente a partir de `main`.
- `dev`: branch de desenvolvimento local do engenheiro (`NEON_BRANCH=dev`).
- `test`: branch descartável para testes automatizados (`DATABASE_URL_TEST`, ativada automaticamente quando `NODE_ENV=test` ou `NEON_ENV=test`).

## 2. Variáveis de ambiente necessárias (apenas no servidor, nunca com `VITE_`)
- `DATABASE_URL`: string de conexão **pooled** (`-pooler`) do projeto Neon na branch `main`.
- `DATABASE_URL_UNPOOLED`: string de conexão **direct** (sem `-pooler`) usada pelo `drizzle-kit migrate`.
- `DATABASE_URL_PREVIEW`: string de conexão da branch `preview` (opcional; recomendada no Vercel Preview).
- `DATABASE_URL_TEST`: string de conexão da branch `test` (opcional; usada em testes de integração).
- `NEON_BRANCH`: nome informativo da branch ativa (opcional; padrão automático `main` / `preview` / `dev` / `test`).

## 3. Fluxo seguro de migração
1. Crie uma branch de preview a partir de `main` no console ou CLI do Neon (`neon branches create --name preview/minha-mudanca`).
2. Aponte `DATABASE_URL_PREVIEW` (ou `DATABASE_URL_UNPOOLED` local) para essa branch e rode `npm run db:migrate`.
3. Valide os testes e a prévia antes de aplicar `npm run db:migrate` em `main`.

## 4. Point-in-time restore (volta no tempo)
Se uma sincronização ou migração gerar dados inconsistentes, crie uma branch apontando para o instante anterior no Neon (`neon branches create --name restore-check --parent main --timestamp 2026-12-07T20:00:00Z`), confira os dados e promova ou restaure `main` sem perda manual.
