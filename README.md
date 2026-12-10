# Biblioteca — API REST e interface web

Sistema de empréstimos de biblioteca. API em **Express** (arquitetura monolítica, CRUD público, sem autenticação) com persistência **local em arquivo JSON** (`data/dados.json`, criado automaticamente) e interface web servida pelo próprio Express. Não usa banco de dados externo nem variáveis de ambiente.

## Como executar

1. Instale o Node.js (versão 18 ou superior).
2. Na pasta do projeto:
   ```
   npm install
   npm start
   ```
3. Acesse `http://localhost:3000`.

Para usar outra porta: `PORT=3001 npm start` (Linux/macOS) ou `$env:PORT=3001; npm start` (PowerShell).
Para zerar os dados, pare o servidor e apague a pasta `data/`.

## Estrutura

```
app.js        API Express (rotas, validações, tratamento de erros)
db.js         armazenamento em arquivo JSON (leitura, gravação e rollback)
public/       interface web (index.html, style.css, script.js)
data/         dados.json (gerado automaticamente)
```

## Rotas

| Recurso | Métodos |
|---|---|
| Livros | `GET /api/livros`, `GET /api/livros/:id`, `POST /api/livros`, `PUT /api/livros/:id`, `DELETE /api/livros/:id` |
| Leitores | `GET /api/leitores`, `GET /api/leitores/:id`, `POST /api/leitores`, `PUT /api/leitores/:id`, `DELETE /api/leitores/:id` |
| Empréstimos | `GET /api/emprestimos`, `GET /api/emprestimos/:id`, `POST /api/emprestimos`, `PUT /api/emprestimos/:id`, `PATCH /api/emprestimos/:id/devolucao`, `DELETE /api/emprestimos/:id` |

### Corpos de requisição

- Livro: `{ "titulo": "Dom Casmurro", "autor": "Machado de Assis", "ano": 1899 }`
- Leitor: `{ "nome": "Maria Santos", "email": "maria@exemplo.com" }`
- Empréstimo: `{ "livroId": 1, "leitorId": 1, "dataEmprestimo": "2026-12-04", "dataDevolucaoPrevista": "2026-12-18" }`
- `PUT /api/emprestimos/:id`: `{ "dataEmprestimo": "...", "dataDevolucaoPrevista": "..." }`

## Status HTTP e validações

| Status | Quando |
|---|---|
| `200` | Consulta, atualização ou devolução realizada |
| `201` | Registro criado |
| `204` | Registro excluído |
| `400` | Dados ausentes ou inválidos, ID inválido, JSON malformado, devolução prevista anterior à retirada |
| `404` | Livro, leitor, empréstimo ou rota inexistente |
| `409` | Conflito: livro já emprestado, e-mail duplicado, empréstimo já devolvido, exclusão de livro/leitor com empréstimos |
| `500` | Erro interno |

Todo erro retorna `{ "erro": "mensagem" }`.

Regras de negócio: um livro só pode ter um empréstimo ativo; a disponibilidade do livro é calculada a partir dos empréstimos ativos; o status `atrasado` é calculado na consulta quando a devolução prevista já passou; toda alteração é gravada de forma atômica (se falhar, é desfeita).
