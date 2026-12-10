const path = require('path');
const express = require('express');
const { dados, proximoId, transacao } = require('./db');

const app = express();
app.disable('x-powered-by');
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------------------------------------------ */
/* Utilitários                                                         */
/* ------------------------------------------------------------------ */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class HttpError extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

// Data de hoje (AAAA-MM-DD) no fuso de Brasília.
function hoje() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function dataValida(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

function textoValido(valor, max = 200) {
  return typeof valor === 'string' && valor.trim().length > 0 && valor.trim().length <= max;
}

// Aceita número inteiro ou texto numérico ("3"). Devolve o inteiro ou null.
function inteiro(valor) {
  if (typeof valor === 'string' && /^\d+$/.test(valor.trim())) valor = Number(valor);
  return typeof valor === 'number' && Number.isSafeInteger(valor) ? valor : null;
}

function lerId(req) {
  const id = inteiro(req.params.id);
  if (id === null || id <= 0) throw new HttpError(400, 'ID inválido.');
  return id;
}

/* ------------------------------------------------------------------ */
/* Livros                                                              */
/* ------------------------------------------------------------------ */

// Um livro está disponível quando não tem empréstimo ativo.
function livroDisponivel(livroId) {
  return !dados.emprestimos.some((e) => e.livroId === livroId && e.status === 'emprestado');
}

function formatarLivro(l) {
  return { id: l.id, titulo: l.titulo, autor: l.autor, ano: l.ano, disponivel: livroDisponivel(l.id) };
}

function validarLivro(body) {
  const { titulo, autor } = body || {};
  const ano = inteiro(body && body.ano);
  if (!textoValido(titulo) || !textoValido(autor) || ano === null || ano < 1 || ano > 2100) {
    throw new HttpError(400, 'Informe título, autor e ano de publicação válidos (1 a 2100).');
  }
  return { titulo: titulo.trim(), autor: autor.trim(), ano };
}

function buscarLivro(id) {
  const livro = dados.livros.find((l) => l.id === id);
  if (!livro) throw new HttpError(404, 'Livro não encontrado.');
  return livro;
}

app.get('/api/livros', (req, res) => {
  res.json(dados.livros.map(formatarLivro));
});

app.get('/api/livros/:id', (req, res) => {
  res.json(formatarLivro(buscarLivro(lerId(req))));
});

app.post('/api/livros', (req, res) => {
  const campos = validarLivro(req.body);
  const livro = transacao(() => {
    const novo = { id: proximoId('livros'), ...campos };
    dados.livros.push(novo);
    return novo;
  });
  res.status(201).json(formatarLivro(livro));
});

app.put('/api/livros/:id', (req, res) => {
  const id = lerId(req);
  const campos = validarLivro(req.body);
  const livro = buscarLivro(id);
  transacao(() => Object.assign(livro, campos));
  res.json(formatarLivro(livro));
});

app.delete('/api/livros/:id', (req, res) => {
  const id = lerId(req);
  buscarLivro(id);
  if (dados.emprestimos.some((e) => e.livroId === id)) {
    throw new HttpError(409, 'Não é possível excluir: o livro possui empréstimos registrados.');
  }
  transacao(() => {
    dados.livros = dados.livros.filter((l) => l.id !== id);
  });
  res.status(204).end();
});

/* ------------------------------------------------------------------ */
/* Leitores                                                            */
/* ------------------------------------------------------------------ */

function validarLeitor(body) {
  const { nome, email } = body || {};
  if (!textoValido(nome) || !textoValido(email, 254) || !EMAIL_RE.test(email.trim())) {
    throw new HttpError(400, 'Informe nome e e-mail válidos.');
  }
  return { nome: nome.trim(), email: email.trim().toLowerCase() };
}

function buscarLeitor(id) {
  const leitor = dados.leitores.find((l) => l.id === id);
  if (!leitor) throw new HttpError(404, 'Leitor não encontrado.');
  return leitor;
}

// Garante e-mail único (ignorando o próprio leitor ao editar).
function checarEmailUnico(email, idIgnorado = null) {
  if (dados.leitores.some((l) => l.email === email && l.id !== idIgnorado)) {
    throw new HttpError(409, 'Já existe um leitor com este e-mail.');
  }
}

app.get('/api/leitores', (req, res) => {
  res.json(dados.leitores);
});

app.get('/api/leitores/:id', (req, res) => {
  res.json(buscarLeitor(lerId(req)));
});

app.post('/api/leitores', (req, res) => {
  const campos = validarLeitor(req.body);
  checarEmailUnico(campos.email);
  const leitor = transacao(() => {
    const novo = { id: proximoId('leitores'), ...campos };
    dados.leitores.push(novo);
    return novo;
  });
  res.status(201).json(leitor);
});

app.put('/api/leitores/:id', (req, res) => {
  const id = lerId(req);
  const campos = validarLeitor(req.body);
  const leitor = buscarLeitor(id);
  checarEmailUnico(campos.email, id);
  transacao(() => Object.assign(leitor, campos));
  res.json(leitor);
});

app.delete('/api/leitores/:id', (req, res) => {
  const id = lerId(req);
  buscarLeitor(id);
  if (dados.emprestimos.some((e) => e.leitorId === id)) {
    throw new HttpError(409, 'Não é possível excluir: o leitor possui empréstimos registrados.');
  }
  transacao(() => {
    dados.leitores = dados.leitores.filter((l) => l.id !== id);
  });
  res.status(204).end();
});

/* ------------------------------------------------------------------ */
/* Empréstimos                                                         */
/* ------------------------------------------------------------------ */

// O status "atrasado" é calculado na leitura, nunca gravado.
function formatarEmprestimo(e) {
  const atrasado = e.status === 'emprestado' && e.dataDevolucaoPrevista < hoje();
  return {
    id: e.id,
    livroId: e.livroId,
    leitorId: e.leitorId,
    dataEmprestimo: e.dataEmprestimo,
    dataDevolucaoPrevista: e.dataDevolucaoPrevista,
    dataDevolucao: e.dataDevolucao,
    status: atrasado ? 'atrasado' : e.status
  };
}

function buscarEmprestimo(id) {
  const emprestimo = dados.emprestimos.find((e) => e.id === id);
  if (!emprestimo) throw new HttpError(404, 'Empréstimo não encontrado.');
  return emprestimo;
}

function validarDatas(dataEmprestimo, dataDevolucaoPrevista) {
  if (!dataValida(dataEmprestimo) || !dataValida(dataDevolucaoPrevista)) {
    throw new HttpError(400, 'Informe datas válidas no formato AAAA-MM-DD.');
  }
  if (dataDevolucaoPrevista <= dataEmprestimo) {
    throw new HttpError(400, 'A devolução prevista deve ser posterior à data de retirada.');
  }
}

app.get('/api/emprestimos', (req, res) => {
  const lista = [...dados.emprestimos].sort((a, b) => b.id - a.id);
  res.json(lista.map(formatarEmprestimo));
});

app.get('/api/emprestimos/:id', (req, res) => {
  res.json(formatarEmprestimo(buscarEmprestimo(lerId(req))));
});

app.post('/api/emprestimos', (req, res) => {
  const body = req.body || {};
  const livroId = inteiro(body.livroId);
  const leitorId = inteiro(body.leitorId);
  const { dataEmprestimo, dataDevolucaoPrevista } = body;

  if (livroId === null || livroId <= 0 || leitorId === null || leitorId <= 0) {
    throw new HttpError(400, 'Informe livroId e leitorId válidos (números inteiros).');
  }
  validarDatas(dataEmprestimo, dataDevolucaoPrevista);

  buscarLivro(livroId);
  buscarLeitor(leitorId);
  if (!livroDisponivel(livroId)) throw new HttpError(409, 'Este livro já está emprestado.');

  const emprestimo = transacao(() => {
    const novo = {
      id: proximoId('emprestimos'),
      livroId,
      leitorId,
      dataEmprestimo,
      dataDevolucaoPrevista,
      dataDevolucao: null,
      status: 'emprestado'
    };
    dados.emprestimos.push(novo);
    return novo;
  });
  res.status(201).json(formatarEmprestimo(emprestimo));
});

app.put('/api/emprestimos/:id', (req, res) => {
  const id = lerId(req);
  const { dataEmprestimo, dataDevolucaoPrevista } = req.body || {};
  validarDatas(dataEmprestimo, dataDevolucaoPrevista);

  const emprestimo = buscarEmprestimo(id);
  if (emprestimo.status === 'devolvido') throw new HttpError(409, 'Empréstimo já foi devolvido.');

  transacao(() => Object.assign(emprestimo, { dataEmprestimo, dataDevolucaoPrevista }));
  res.json(formatarEmprestimo(emprestimo));
});

app.patch('/api/emprestimos/:id/devolucao', (req, res) => {
  const emprestimo = buscarEmprestimo(lerId(req));
  if (emprestimo.status === 'devolvido') throw new HttpError(409, 'Este livro já foi devolvido.');

  transacao(() => Object.assign(emprestimo, { status: 'devolvido', dataDevolucao: hoje() }));
  res.json(formatarEmprestimo(emprestimo));
});

app.delete('/api/emprestimos/:id', (req, res) => {
  const id = lerId(req);
  buscarEmprestimo(id);
  transacao(() => {
    dados.emprestimos = dados.emprestimos.filter((e) => e.id !== id);
  });
  res.status(204).end();
});

/* ------------------------------------------------------------------ */
/* Erros e rotas inexistentes                                          */
/* ------------------------------------------------------------------ */

app.use('/api', (req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada.' });
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'Requisição grande demais.' });
  if (err instanceof HttpError) return res.status(err.status).json({ erro: err.message });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

const PORT = process.env.PORT || 3000;
const servidor = app.listen(PORT, () => {
  console.log(`Biblioteca disponível em http://localhost:${PORT}`);
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`A porta ${PORT} já está em uso. Feche o outro servidor ou use outra porta (ex.: PORT=3001).`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
