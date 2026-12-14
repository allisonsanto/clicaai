'use strict';

const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const cors = require('cors');
const multer = require('multer');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());

// Aumentar limite para uploads de imagens em base64 (usado no mapa)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// PORTA DINÂMICA: Essencial para o Render não dar erro de inicialização
const PORT = process.env.PORT || 3000;
const MONGO_URI = 'mongodb+srv://allisonsanto_db:krZ9VZhZley2GrAT@allisonsanto.jykbpor.mongodb.net/?retryWrites=true&w=majority';
const DB_NAME = 'mapaDB';

let db;

// =======================================================
// DEFINIÇÃO DO SCHEMA PARA O PAINEL (MONGOOSE)
// =======================================================
const PostagemSchema = new mongoose.Schema({
    titulo: { type: String, required: true, minlength: 3, maxlength: 120 },
    conteudo: { type: String, required: true, minlength: 10 },
    imagem: { type: String, default: null },
    categoria: { type: String, required: true },
    data_criacao: { type: Date, default: Date.now }
});

const Postagem = mongoose.model('Postagem', PostagemSchema);

// =======================================================
// CONFIGURAÇÃO DO MULTER (UPLOAD DE IMAGENS)
// =======================================================
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = 'uploads/';
        // Garante que o Render criará a pasta caso ela não tenha subido pelo Git
        if (!fs.existsSync(dir)){
            fs.mkdirSync(dir, { recursive: true });
        }
        cb(null, dir); 
    },
    filename: (req, file, cb) => {
        const nomeLimpo = file.originalname.replace(/\s+/g, '-');
        cb(null, Date.now() + '-' + nomeLimpo);
    }
});
const upload = multer({ storage: storage });

// Middlewares de Arquivos Estáticos (Entrega o Front-end direto pelo Render)
app.use(express.static(path.join(__dirname, './'))); 
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Rota para carregar a página inicial ao acessar o link do Render
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// =======================================================
// FUNÇÃO PRINCIPAL DE INICIALIZAÇÃO
// =======================================================
async function start() {
  // 1. Conexão do Driver Nativo (para os Marcadores do Mapa)
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  db = client.db(DB_NAME);
  console.log('Driver Nativo conectado ao MongoDB:', DB_NAME);
  const markersColl = db.collection('markers');

  // 2. Conexão do Mongoose (para o Painel de Postagens)
  await mongoose.connect(MONGO_URI);
  console.log('Mongoose conectado com sucesso ao MongoDB Atlas!');

  // =======================================================
  // ROTAS DO MAPA (MARKERS)
  // =======================================================
  app.get('/markers', async (req, res) => {
    try {
      console.log('[HTTP] GET /markers');
      const docs = await markersColl.find({}).toArray();
      const normalized = docs.map(d => ({ 
        id: d._id.toString(), 
        titulo: d.titulo, 
        info: d.info, 
        imagemSrc: d.imagemSrc, 
        lat: d.lat, 
        lng: d.lng, 
        createdAt: d.createdAt 
      }));
      res.json(normalized);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao obter marcadores' });
    }
  });

  app.post('/markers', async (req, res) => {
    try {
      const { titulo, info, imagemSrc, lat, lng } = req.body || {};
      if (!titulo || (lat === undefined || lng === undefined)) {
        return res.status(400).json({ error: 'titulo, lat e lng são obrigatórios' });
      }
      const doc = { titulo, info, imagemSrc, lat, lng, createdAt: new Date() };
      const r = await markersColl.insertOne(doc);
      res.json({ id: r.insertedId.toString(), ...doc });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao salvar marcador' });
    }
  });

  app.put('/markers/:id', async (req, res) => {
    try {
      const id = req.params.id;
      const { titulo, info, imagemSrc } = req.body;
      const update = { $set: { titulo, info, imagemSrc } };
      await markersColl.updateOne({ _id: new ObjectId(id) }, update);
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao atualizar marcador' });
    }
  });

  app.delete('/markers/:id', async (req, res) => {
    try {
      const id = req.params.id;
      await markersColl.deleteOne({ _id: new ObjectId(id) });
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao excluir marcador' });
    }
  });

  app.get('/health', (req, res) => {
    res.json({ ok: true });
  });

// =======================================================
// ROTAS DO PAINEL DE POSTAGENS (MODIFICADA)
// =======================================================
app.post('/receber-post', async (req, res) => {
    try {
        // Agora a 'imagem' vem diretamente do req.body enviada como string/texto pelo painel
        const { titulo, conteudo, categoria, imagem } = req.body;

        const novaPostagem = new Postagem({
            titulo,
            conteudo,
            categoria,
            imagem: imagem // Salva a URL externa diretamente no banco
        });

        await novaPostagem.save();
        
        res.status(200).json({ success: true });
    } catch (error) {
        console.error("Erro ao salvar no Mongo:", error);
        res.status(500).send("Erro interno ao salvar a postagem.");
    }
});

  app.get('/api/postagens/:categoria', async (req, res) => {
      try {
          const categoriaSelecionada = req.params.categoria;
          const posts = await Postagem.find({ categoria: categoriaSelecionada })
                                      .sort({ data_criacao: -1 });
          res.json(posts);
      } catch (error) {
          console.error("Erro ao buscar do Mongo:", error);
          res.status(500).json({ error: "Erro ao buscar postagens." });
      }
  });

  // Inicializa o servidor na porta correta atribuída pelo Render
  app.listen(PORT, () => console.log(`Servidor rodando e escutando na porta: ${PORT}`));
}

// Inicializa a aplicação protegendo contra falhas de conexão
start().catch(err => {
  console.error('Erro crítico ao iniciar servidor:', err);
  process.exit(1);
});

// === LÓGICA DO QUEBRA-CABEÇA DESLIZANTE (15 PEÇAS - 4x4) ===
const IMAGEM_PUZZLE = "img/banner.jpg"; // Substitua pela imagem desejada de Óbidos
const TAMANHO = 4; // Grade 4x4 (15 peças + 1 espaço vazio)

let estadoPuzzle = []; // Valores de 0 a 14 são peças; 15 é o espaço vazio
let movimentos = 0;
let jogoConcluido = false;

const tabuleiroEl = document.getElementById('tabuleiro-puzzle');
const qtdMovimentosEl = document.getElementById('qtd-movimentos');
const imgReferenciaEl = document.getElementById('img-referencia');

imgReferenciaEl.src = IMAGEM_PUZZLE;

// Retorna os índices vizinhos válidos ao espaço vazio
function obterVizinhos(indiceVazio) {
    const vizinhos = [];
    const linha = Math.floor(indiceVazio / TAMANHO);
    const coluna = indiceVazio % TAMANHO;

    if (linha > 0) vizinhos.push(indiceVazio - TAMANHO); // Cima
    if (linha < TAMANHO - 1) vizinhos.push(indiceVazio + TAMANHO); // Baixo
    if (coluna > 0) vizinhos.push(indiceVazio - 1); // Esquerda
    if (coluna < TAMANHO - 1) vizinhos.push(indiceVazio + 1); // Direita

    return vizinhos;
}

// Embaralha realizando movimentos válidos a partir do estado resolvido (garante 100% de solução)
function iniciarPuzzle() {
    estadoPuzzle = Array.from({ length: TAMANHO * TAMANHO }, (_, i) => i);
    movimentos = 0;
    jogoConcluido = false;
    qtdMovimentosEl.textContent = movimentos;

    let ultimoVazio = -1;
    for (let i = 0; i < 160; i++) {
        const indiceVazio = estadoPuzzle.indexOf(15);
        const vizinhos = obterVizinhos(indiceVazio).filter(v => v !== ultimoVazio);
        const escolhido = vizinhos[Math.floor(Math.random() * vizinhos.length)];

        ultimoVazio = indiceVazio;
        [estadoPuzzle[indiceVazio], estadoPuzzle[escolhido]] = [estadoPuzzle[escolhido], estadoPuzzle[indiceVazio]];
    }

    renderizarPuzzle();
}

// Desenha as 15 peças com o recorte exato da imagem de fundo
function renderizarPuzzle() {
    tabuleiroEl.innerHTML = '';

    estadoPuzzle.forEach((valorPeca, posicaoAtual) => {
        if (valorPeca === 15) {
            const vazio = document.createElement('div');
            vazio.className = 'peca-vazia';
            tabuleiroEl.appendChild(vazio);
            return;
        }

        const peca = document.createElement('div');
        peca.className = 'peca-puzzle';

        // Calcula a posição original da peça na imagem 4x4
        const linhaOriginal = Math.floor(valorPeca / TAMANHO);
        const colunaOriginal = valorPeca % TAMANHO;
        const posX = (colunaOriginal * 100) / (TAMANHO - 1);
        const posY = (linhaOriginal * 100) / (TAMANHO - 1);

        peca.style.backgroundImage = `url('${IMAGEM_PUZZLE}')`;
        peca.style.backgroundPosition = `${posX}% ${posY}%`;

        const badge = document.createElement('span');
        badge.className = 'numero-peca';
        badge.textContent = valorPeca + 1;
        peca.appendChild(badge);

        peca.onclick = () => moverPeca(posicaoAtual);
        tabuleiroEl.appendChild(peca);
    });
}

function moverPeca(posicaoClicada) {
    if (jogoConcluido) return;

    const indiceVazio = estadoPuzzle.indexOf(15);
    const vizinhos = obterVizinhos(indiceVazio);

    if (vizinhos.includes(posicaoClicada)) {
        [estadoPuzzle[indiceVazio], estadoPuzzle[posicaoClicada]] = [estadoPuzzle[posicaoClicada], estadoPuzzle[indiceVazio]];
        movimentos++;
        qtdMovimentosEl.textContent = movimentos;
        renderizarPuzzle();
        verificarVitoriaPuzzle();
    }
}

function verificarVitoriaPuzzle() {
    const venceu = estadoPuzzle.every((valor, indice) => valor === indice);

    if (venceu) {
        jogoConcluido = true;
        // Completa o último quadrado com o canto final da imagem
        const vazioEl = tabuleiroEl.querySelector('.peca-vazia');
        if (vazioEl) {
            vazioEl.className = 'peca-puzzle';
            vazioEl.style.backgroundImage = `url('${IMAGEM_PUZZLE}')`;
            vazioEl.style.backgroundPosition = `100% 100%`;
        }

        setTimeout(() => {
            document.getElementById('movimentos-finais').textContent = movimentos;
            document.getElementById('modal-vitoria-puzzle').classList.add('visivel');
        }, 350);
    }
}

function alternarNumeros() {
    const mostrar = document.getElementById('mostrar-numeros').checked;
    tabuleiroEl.classList.toggle('ocultar-numeros', !mostrar);
}

function fecharModalPuzzle() {
    document.getElementById('modal-vitoria-puzzle').classList.remove('visivel');
    iniciarPuzzle();
}

// Inicia o quebra-cabeça ao carregar a página
iniciarPuzzle();
