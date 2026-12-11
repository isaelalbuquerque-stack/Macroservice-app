// Peças principais por serviço. Quantidades e embalagens são conferidas na edição.
const pecasDoServico = {
  "Troca de óleo e filtro": ["Óleo do motor", "Filtro de óleo"],
  "Troca de óleo do motor": ["Óleo do motor"],
  "Troca do kit de embreagem": ["Kit de embreagem"],
  "Troca de velas de ignição": ["Jogo de velas"],
  "Troca de cabos de velas": ["Jogo de cabos de vela"],
  "Troca de correia dentada": ["Correia dentada"],
  "Troca do kit correia dentada": ["Kit sincronismo"],
  "Troca de amortecedores dianteiros": ["Amortecedor dianteiro"],
  "Troca de amortecedores traseiros": ["Amortecedor traseiro"],
  "Troca de pivô": ["Pivô de suspensão"],
  "Troca de pastilhas de freio": ["Pastilha de freio"],
  "Troca de discos de freio": ["Disco de freio"],
  "Troca do líquido de arrefecimento": ["Líquido de arrefecimento"],
  "Troca da bomba d'água": ["Bomba d'água"],
  "Troca de filtro da transmissão automática": ["Filtro de transmissão"],
  "Troca de sapatas de freio": ["Sapata de freio"],
  "Troca de bicos injetores": ["Bico injetor"],
  "Troca de cilindros de roda": ["Cilindro de roda"],
  "Troca de tambores de freio": ["Tambor de freio"]
};

function textoOrc(valor) {
  return String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/d['’]agua|de agua/g, "dagua").replace(/[^a-z0-9]+/g, " ").trim();
}

function termosOrc(valor) {
  return textoOrc(valor).split(" ").filter(t => !["de","da","do","dos","das","o","a","e","troca","trocar","substituir","substituicao"].includes(t)).join(" ");
}

function servicoDaLista(pedido, servicos) {
  const texto = textoOrc(pedido);
  const exato = servicos.find(s => textoOrc(s.nome) === texto);
  if (exato) return exato;
  const termos = termosOrc(pedido);
  const candidatos = servicos.filter(s => termosOrc(s.nome) === termos);
  return candidatos.length === 1 ? candidatos[0] : null;
}

function linhasLocais(pedido, servicos, pecas) {
  const servico = servicoDaLista(pedido, servicos);
  if (!servico) return [];
  let nomes = pecasDoServico[servico.nome];
  if (!nomes && /^troca\b/i.test(servico.nome)) {
    const termo = termosOrc(servico.nome);
    const peca = pecas.find(p => termosOrc(p.nome) === termo);
    if (peca) nomes = [peca.nome];
  }
  return [{tipo:"Serviço", nome:servico.nome}, ...(nomes || []).map(nome => ({tipo:"Peça", nome}))];
}

function aplicacoesDoVeiculo(veiculo) {
  const modelos = [veiculo.modelo, [veiculo.marca, veiculo.modelo].join(" ")].filter(Boolean);
  return modelos.flatMap(m => [m, [m,veiculo.motor,veiculo.ano].filter(Boolean).join(" "),
    [m,veiculo.ano,veiculo.motor].filter(Boolean).join(" "), [m,veiculo.motor].filter(Boolean).join(" "),
    [m,veiculo.ano].filter(Boolean).join(" ")]).map(textoOrc);
}

function buscarPrecoAprovado(tipo,nome,veiculo) {
  const aplicacoes = aplicacoesDoVeiculo(veiculo);
  const normalizarMarca = v => textoOrc(v).replace(/^vw\b/,"volkswagen");
  const permitidas = new Set(aplicacoes.map(normalizarMarca));
  const candidatos = tabelaOficina().filter(i => (i.tipo==="peca") === (tipo==="Peça") &&
    textoOrc(i.nome)===textoOrc(nome) && !i.componentes.length && i.centavos!==null);
  const especificos = candidatos.filter(i => i.aplicacao && permitidas.has(normalizarMarca(i.aplicacao)));
  const compativeis = especificos.length ? especificos : candidatos.filter(i=>!i.aplicacao);
  return compativeis.length===1 ? compativeis[0] : null;
}

function precoDaOficina(linha, veiculo, servicos, pecas, historico) {
  const servico = linha.tipo === "Serviço";
  const lista = (servico ? servicos : pecas).filter(x => textoOrc(x.nome) === textoOrc(linha.nome));
  const aplicacoes = aplicacoesDoVeiculo(veiculo);
  const comPreco = lista.filter(x => Number.isFinite(Number(x.valor)) && Number(x.valor) > 0).reverse();
  const personalizado = comPreco.find(x => x.aplicacao && aplicacoes.includes(textoOrc(x.aplicacao))) ||
    comPreco.find(x => !x.aplicacao || servico);
  const base = personalizado || lista[0] || {};
  const item = {tipo:linha.tipo, nome:linha.nome, qtd:1, tempo:servico ? Number(base.tempo || 0) : 0,
    categoria:base.tipo || base.categoria || "", subcategoria:base.subcategoria || "", valor:null, fonte:""};
  const aprovado = buscarPrecoAprovado(linha.tipo,linha.nome,veiculo);
  if (aprovado) return {...item,valor:aprovado.centavos/100,unidade:aprovado.unidade,fonte:"Tabela da oficina" +
    (aprovado.aplicacao ? " · "+aprovado.aplicacao : "")};
  if (personalizado) return {...item, valor:Number(personalizado.valor), fonte:"Cadastro da oficina" +
    (personalizado.aplicacao ? " · " + personalizado.aplicacao : "")};
  for (const doc of historico) {
    if (doc.tipoDocumento === "manutencao" || !veiculo.modelo || textoOrc(doc.marca) !== textoOrc(veiculo.marca) ||
      textoOrc(doc.modelo) !== textoOrc(veiculo.modelo) || textoOrc(doc.motor) !== textoOrc(veiculo.motor)) continue;
    const ano = String(doc.anoFipe || "").match(/\b(?:19|20)\d{2}\b/)?.[0] || "";
    if (!servico && (!veiculo.ano || !veiculo.motor || veiculo.ano !== ano)) continue;
    const anterior = (doc.itens || []).find(x => x.tipo === linha.tipo && textoOrc(x.nome) === textoOrc(linha.nome) &&
      !x.ofertaWeb && Number.isFinite(x.valor) && x.valor > 0);
    if (anterior) return {...item, valor:anterior.valor, fonte:"Orçamento anterior" + (doc.data ? " · " + doc.data : "")};
  }
  return item;
}

function painelAssistenteOrc(servicos) {
  const nomes = [...new Set([...servicos.map(s => s.nome),...tabelaOficina().filter(i=>i.tipo!=="peca").map(i=>i.nome)])].sort((a,b) => a.localeCompare(b, "pt-BR"));
  return `<section class="report-panel form-grid" aria-labelledby="orcAssistTitulo">
    <h3 id="orcAssistTitulo">Orçamento assistido</h3>
    <label>Serviço a orçar<input id="orcPedido" list="orcSugestoes" maxlength="350" placeholder="Ex.: Troca da bomba d'água"></label>
    <datalist id="orcSugestoes">${nomes.map(n => `<option value="${esc(n)}"></option>`).join("")}</datalist>
    <div class="actions"><button type="button" class="secondary-btn" id="orcLocal">Consultar oficina</button>
      <button type="button" class="primary-btn" id="orcWeb">Cotar com IA na internet</button></div>
    <div id="orcAcesso" class="form-grid" hidden>
      <label>E-mail da oficina<input type="email" id="orcEmail" autocomplete="username"></label>
      <label>Senha da oficina<input type="password" id="orcSenha" autocomplete="current-password"></label>
      <button type="button" class="secondary-btn" id="orcEntrar">Entrar e cotar</button></div>
    <p id="orcRetorno" role="status" aria-live="polite"></p><div id="orcPrevia" class="form-grid"></div>
  </section>`;
}

function bindAssistenteOrc({servicos, pecas, veiculo, adicionar}) {
  const pedido = $("#orcPedido"), previa = $("#orcPrevia"), retorno = $("#orcRetorno"), acesso = $("#orcAcesso");
  const local = $("#orcLocal"), web = $("#orcWeb"), entrar = $("#orcEntrar");
  let geracao = 0, controle;
  const contexto = () => JSON.stringify([pedido.value.trim(), veiculo()]);
  function invalidar() {
    ++geracao;
    controle?.abort();
    previa.replaceChildren();
    retorno.textContent = "";
    acesso.hidden = true;
    local.disabled = web.disabled = entrar.disabled = false;
  }
  for (const id of ["orcPedido","orcMarca","orcModelo","orcMotor","orcAnoFipe","orcAnoManual","orcVersaoFipe"]) {
    $("#" + id).addEventListener("input", invalidar);
    $("#" + id).addEventListener("change", invalidar);
  }

  function mostrar(linhas, snapshot) {
    previa.replaceChildren();
    if (!linhas.length) return;
    const aviso = document.createElement("p");
    aviso.textContent = "Selecione os itens. Confira aplicação, embalagem e quantidade antes de salvar.";
    previa.append(aviso);
    const marcados = linhas.map(i => {
      const caixa = document.createElement("div");
      caixa.className = "list-card quote-choice";
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox"; check.checked = true;
      label.append(check, document.createTextNode(i.tipo + " · " + i.nome));
      const detalhe = document.createElement("div");
      detalhe.textContent = i.valor === null ? "A cotar" : money(i.valor) + " · " + i.fonte;
      caixa.append(label, detalhe);
      const referencia = i.ofertaWeb || i.alternativaWeb;
      if (referencia) {
        const link = document.createElement("a");
        link.href = referencia.url; link.target = "_blank"; link.rel = "noopener noreferrer";
        link.textContent = [referencia.produto, money(referencia.valor), new URL(link.href).hostname].join(" · ");
        caixa.append(link);
      }
      previa.append(caixa);
      return check;
    });
    const usar = document.createElement("button");
    usar.type = "button"; usar.className = "secondary-btn"; usar.textContent = "Adicionar selecionados ao orçamento";
    usar.onclick = () => {
      if (contexto() !== snapshot) { invalidar(); retorno.textContent = "Os dados mudaram. Consulte novamente."; return; }
      const selecao = linhas.filter((_, i) => marcados[i].checked);
      if (!selecao.length) { retorno.textContent = "Selecione pelo menos um item."; return; }
      const n = adicionar(selecao, veiculo());
      previa.replaceChildren();
      retorno.textContent = n ? "Orçamento atualizado. Confira quantidades e valores abaixo." : "Os itens selecionados já estão no orçamento.";
    };
    previa.append(usar);
  }

  async function consultar(online, login = false) {
    const dados = veiculo(), descricao = pedido.value.trim();
    if (!descricao || !dados.modelo) { retorno.textContent = "Selecione marca e modelo e informe o serviço a orçar."; return; }
    if (online && (!/^(?:19|20)\d{2}$/.test(dados.ano) || !dados.motor)) { retorno.textContent = "Informe também o ano e o motor para pesquisar a aplicação nas lojas."; return; }
    const assinatura = contexto(), rodada = ++geracao;
    const ativa = () => rodada === geracao && previa.isConnected && moduleView.classList.contains("active") && getSession()?.role === "admin";
    const exibir = () => ativa() && assinatura === contexto();
    const historico = store.get("macro_historico");
    const linhas = linhasLocais(descricao, servicos, pecas);
    if (!linhas.length && buscarPrecoAprovado("Serviço",descricao,dados)) linhas.push({tipo:"Serviço",nome:descricao});
    const itens = linhas.map(l => precoDaOficina(l, dados, servicos, pecas, historico));
    previa.replaceChildren();
    if (!online) {
      acesso.hidden = true;
      retorno.textContent = !itens.length ? "Escolha um serviço da lista ou consulte a IA com sua descrição." :
        itens.length === 1 ? "Mão de obra localizada. Consulte a IA se precisar identificar peças para este serviço." : "Itens encontrados na oficina.";
      mostrar(itens, assinatura); return;
    }
    local.disabled = web.disabled = entrar.disabled = true;
    controle = new AbortController();
    const sinal = controle.signal;
    const atual = controle;
    const timer = setTimeout(() => atual.abort(), 85000);
    try {
      const config = reportConfig();
      if (reportSession?.origin !== config.origin || !(reportSession?.expires > Date.now() + 5000)) forgetReportSession();
      if (!reportSession) {
        acesso.hidden = false;
        if (!login) { retorno.textContent = "Entre com a conta Supabase da oficina para consultar as lojas."; $("#orcEmail").focus(); return; }
        const email = $("#orcEmail").value.trim(), senha = $("#orcSenha").value;
        if (!email || !senha) throw Error("Preencha e-mail e senha.");
        $("#orcSenha").value = "";
        const sessao = await entrarNaIA(config, email, senha, sinal);
        if (!exibir()) return;
        reportSession = sessao;
      }
      acesso.hidden = true; retorno.textContent = "Pesquisando peças e ofertas em lojas brasileiras…";
      const res = await fetch(config.origin + "/functions/v1/relatorio-os-", {
        method:"POST", redirect:"error", signal:sinal,
        headers:{"Content-Type":"application/json", apikey:config.key, Authorization:"Bearer " + reportSession.token},
        body:JSON.stringify({acao:"cotar", veiculo:dados, servico:descricao, pecas:linhas.filter(l => l.tipo === "Peça").map(l => l.nome)})
      });
      if (!exibir()) return;
      const resp = await res.json().catch(() => ({}));
      if (!exibir()) return;
      if ([401,403].includes(res.status)) forgetReportSession();
      if (!res.ok || !Array.isArray(resp.itens)) throw Error(res.status === 400 || res.status === 404 || resp.relatorio ?
        "Atualize a função relatorio-os- no Supabase com o arquivo desta versão." : resp.erro || "A consulta às lojas não retornou uma cotação.");
      for (const linha of resp.itens) {
        if (!linha?.nome || !["Serviço","Peça"].includes(linha.tipo)) continue;
        let item = itens.find(i => i.tipo === linha.tipo && textoOrc(i.nome) === textoOrc(linha.nome));
        if (!item) { item = precoDaOficina(linha, dados, servicos, pecas, historico); itens.push(item); }
        if (linha.oferta && /^https:\/\//i.test(linha.oferta.url) && Number.isFinite(linha.oferta.valor) && linha.oferta.valor > 0) {
          if (item.valor === null) {
            item.valor = linha.oferta.valor;
            item.fonte = "Varejo online · " + new Date().toLocaleDateString("pt-BR");
            item.ofertaWeb = linha.oferta;
          } else {
            item.alternativaWeb = linha.oferta;
          }
        }
      }
      retorno.textContent = itens.length ? "Pesquisa concluída. Ofertas online usam o preço da embalagem anunciada, antes do frete." : "A pesquisa não identificou itens para essa descrição.";
      mostrar(itens, assinatura);
    } catch (e) {
      if (!exibir()) return;
      retorno.textContent = (e.name === "AbortError" ? "A pesquisa demorou demais." : e instanceof TypeError ?
        "Sem conexão com o serviço de cotação." : e.message) + (itens.length ? " Veja abaixo os dados disponíveis na oficina." : "");
      mostrar(itens, assinatura);
    } finally {
      clearTimeout(timer);
      if (ativa()) local.disabled = web.disabled = entrar.disabled = false;
    }
  }
  local.onclick = () => consultar(false);
  web.onclick = () => consultar(true);
  entrar.onclick = () => consultar(true, true);
}
