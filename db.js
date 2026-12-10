// Armazenamento local: todos os dados ficam em memória e são gravados
// no arquivo data/dados.json a cada alteração. Não precisa de banco externo.

const fs = require('fs');
const path = require('path');

const PASTA = path.join(__dirname, 'data');
const ARQUIVO = path.join(PASTA, 'dados.json');

function vazio() {
  return {
    seq: { livros: 0, leitores: 0, emprestimos: 0 },
    livros: [],
    leitores: [],
    emprestimos: []
  };
}

function carregar() {
  let texto;
  try {
    texto = fs.readFileSync(ARQUIVO, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return vazio();
    throw e;
  }
  try {
    const lido = JSON.parse(texto);
    const base = vazio();
    return {
      seq: { ...base.seq, ...(lido.seq || {}) },
      livros: Array.isArray(lido.livros) ? lido.livros : [],
      leitores: Array.isArray(lido.leitores) ? lido.leitores : [],
      emprestimos: Array.isArray(lido.emprestimos) ? lido.emprestimos : []
    };
  } catch {
    throw new Error(`O arquivo ${ARQUIVO} está corrompido. Corrija-o ou apague-o para começar do zero.`);
  }
}

const dados = carregar();

// Grava em arquivo temporário e renomeia, para nunca deixar o JSON pela metade.
function salvar() {
  fs.mkdirSync(PASTA, { recursive: true });
  const temporario = `${ARQUIVO}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(dados, null, 2));
  fs.renameSync(temporario, ARQUIVO);
}

function proximoId(tabela) {
  dados.seq[tabela] += 1;
  return dados.seq[tabela];
}

// Executa a alteração e grava. Se algo falhar, desfaz tudo (nada fica pela metade).
function transacao(alteracao) {
  const copia = structuredClone(dados);
  try {
    const resultado = alteracao();
    salvar();
    return resultado;
  } catch (erro) {
    Object.assign(dados, copia);
    throw erro;
  }
}

module.exports = { dados, proximoId, transacao };
