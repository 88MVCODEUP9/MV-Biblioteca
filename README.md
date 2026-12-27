# Leia Livro De Graça: 
https://88mvcodeup9.github.io/MV-Biblioteca/

[# APP MV_Biblioteca](https://pdariusxvii.github.io/mv-collection-exposicao/#/projeto/mv-biblioteca)

Aplicativo de biblioteca digital em React + Vite para abrir livros em PDF/EPUB e organizar coleções.

## Requisitos

- Node.js 20+
- npm

## Instalação

```bash
npm install
```

## Desenvolvimento

```bash
npm run dev
```

## Build de produção

```bash
npm run build
```

## Testes

```bash
npm run test     # vitest + Testing Library (lógica da biblioteca e fluxos do app)
npm run lint
npm run ci       # validate:app + lint + test + build
```

## Verificação de segurança da estrutura

```bash
npm run validate:app
```

Este projeto já conta com validação para impedir que o array de coleções seja contaminado por objetos de livro e para barrar IDs ou links de livros repetidos, evitando que a build quebre ao publicar no GitHub.

## Deploy no GitHub Pages

O repositório já vem com dois workflows em [.github/workflows](.github/workflows):

- **`deploy.yml`** — a cada push na branch `main` roda `npm ci`, `npm run build` e publica a pasta `dist` no GitHub Pages automaticamente.
- **`github-pages-check.yml`** — em todo push/PR roda `validate:app`, `typecheck` e `build` para garantir que nada quebra.

Para ativar o deploy automático:

1. Faça push do projeto para o repositório GitHub (branch `main`).
2. Em **Settings → Pages → Source**, escolha **GitHub Actions**.
3. Confirme que o arquivo [vite.config.ts](vite.config.ts) está com `base: '/MV-Biblioteca/'` (o nome do repo precisa bater com o `base`).

Para publicar manualmente, sem Actions:

```bash
npm run build   # gera a pasta dist/
npm run deploy  # build + subtree push da pasta dist para a branch gh-pages
```

> O repositório foi deixado em estado pronto para ser enviado ao GitHub, sem quebrar na publicação.

## Licença

Este projeto está licenciado sob a [MIT](LICENSE).

## Organização do código

- `src/data/catalog.ts`: livros e coleções pré-carregados.
- `src/lib/library.ts`: validação, busca, ordenação e coleções.
- `src/lib/storage.ts`: leitura e gravação dos dados locais.
- `src/App.tsx`: navegação e interface da biblioteca.
- `src/components/reader/`: controles compartilhados pelos leitores PDF e EPUB.

Para adicionar livros, edite o catálogo e execute `npm run ci` antes de publicar.

## Livros e leitura offline
- Livros entram só em `src/data/catalog.ts` (`.epub` ou `.pdf`). O `id` guarda a posição e o download: não o reutilize.
- App Android: `s.setUserAgentString(s.getUserAgentString() + " MVBibliotecaApp/1.0")`, JavaScript, DOM storage e banco ligados, `LOAD_DEFAULT`; não limpe os dados ao fechar.
