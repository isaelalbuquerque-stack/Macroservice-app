// Tabela de venda da oficina. O rascunho e a versão pública têm ciclos independentes.
const tiposPreco = {servico: "Serviço", mao: "Mão de obra", peca: "Peça"};
const unidadesPreco = ["serviço", "hora", "unidade", "litro", "par", "jogo", "kit"];
const rotuloPreco = item => [item.nome, item.aplicacao].filter(Boolean).join(" · ");
const quantidadePreco = n => n.toLocaleString("pt-BR", {maximumFractionDigits: 6});
const tabelaVazia = () => ({revisao: 0, itens: []});
const projetoPreco = () => String(supabaseIntegration().url || "local").replace(/\/+$/, "");
const chavePreco = tipo => "macro_precos_" + tipo + "_" + projetoPreco();
const tabelaPublicada = () => store.get(chavePreco("publicada"), tabelaVazia());
const lerRascunho = () => store.get(chavePreco("rascunho"), null);
const tabelaOficina = () => lerRascunho()?.itens ?? tabelaPublicada().itens;
// JSONB pode devolver as mesmas propriedades em outra ordem.
function iguaisPreco(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const chaves = Object.keys(a);
  return chaves.length === Object.keys(b).length && chaves.every(k => Object.hasOwn(b,k) && iguaisPreco(a[k],b[k]));
}

function numeroPreco(texto, casas) {
  const s = String(texto).trim();
  if (!new RegExp("^\\d+(?:[.,]\\d{1," + casas + "})?$").test(s)) return NaN;
  return Number(s.replace(",", "."));
}

function precoDaLinha(item, qtd) {
  return item.centavos === null ? null : Math.round(item.centavos * qtd);
}

function linhasEstimativa(itens, escolhas) {
  const linhas = [];
  function incluir(item, qtd, origem) {
    linhas.push({...item, qtd, origem, subtotal: precoDaLinha(item, qtd)});
  }
  for (const [id, qtd] of escolhas) {
    const item = itens.find(i => i.id === id);
    if (!item) continue;
    incluir(item, qtd, "");
    for (const ref of item.componentes) {
      const componente = itens.find(i => i.id === ref.id);
      if (componente) incluir(componente, Math.round(qtd * ref.qtd * 1e6) / 1e6, item.nome);
    }
  }
  return linhas;
}

function resumoEstimativa(linhas) {
  const totais = {mao: 0, servico: 0, peca: 0};
  let pendentes = 0;
  for (const l of linhas) {
    if (l.subtotal === null) pendentes++;
    else totais[l.tipo] += l.subtotal;
  }
  const soma = Object.values(totais).reduce((a,b) => a+b, 0);
  const etiqueta = pendentes ? "Subtotal conhecido" : "Total estimado";
  return `<div class="lista-estimativa">${linhas.map(l => `<div><span><b>${esc(rotuloPreco(l))}</b>
    <small>${esc(tiposPreco[l.tipo])} · ${quantidadePreco(l.qtd)} × ${l.centavos === null ? "a cotar" : money(l.centavos/100)} / ${esc(l.unidade)}${l.origem ? " · " + esc(l.origem) : ""}</small></span>
    <strong>${l.subtotal === null ? "A cotar" : money(l.subtotal/100)}</strong></div>`).join("")}</div>
    <div class="total-box">${Object.entries(tiposPreco).filter(([t]) => linhas.some(l => l.tipo === t && l.subtotal !== null)).map(([t,n]) =>
      `<div class="split"><span>${esc(n)}</span><b>${money(totais[t]/100)}</b></div>`).join("")}
    <div class="total">${pendentes === linhas.length ? "Valor sob consulta" : etiqueta + " · " + money(soma/100)}</div>
    ${pendentes ? `<p>${pendentes} ${pendentes === 1 ? "item a cotar" : "itens a cotar"} pela oficina.</p>` : ""}
    <small>Estimativa sujeita à confirmação do veículo, das peças e do serviço pela Macroservice.</small></div>`;
}

function conferirVinculos(itens) {
  const indice = new Map(itens.map(i => [i.id, i]));
  return itens.every(i => i.componentes.every(c => i.tipo === "servico" && indice.has(c.id) && indice.get(c.id).tipo !== "servico"));
}

async function redeTabela(metodo = "GET", atual, itens) {
  const config = reportConfig();
  const campos = "select=revisao,itens&id=eq.1";
  const filtro = metodo === "PATCH" ? "&revisao=eq." + atual.revisao : "";
  const headers = {apikey: config.key, Accept: "application/json"};
  const options = {method: metodo, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000)};
  if (metodo === "PATCH") {
    if (reportSession?.origin !== config.origin || !(reportSession.expires > Date.now()+5000))
      throw Error("Entre com a conta da oficina para publicar.");
    headers.Authorization = "Bearer " + reportSession.token;
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
    options.body = JSON.stringify({revisao: atual.revisao+1, itens});
  }
  const resposta = await fetch(config.origin + "/rest/v1/macro_tabela_precos?" + campos + filtro, options);
  if ([401,403].includes(resposta.status)) {
    if (metodo === "PATCH") forgetReportSession();
    throw Error("Confira a chave publicável e a autorização da conta da oficina no Supabase.");
  }
  if (!resposta.ok) throw Error("Tabela online indisponível. Confira a conexão e a configuração do Supabase.");
  const rows = await resposta.json();
  if (!rows.length && metodo === "PATCH") throw Error("Publicação não confirmada. Confira a autorização da conta e tente novamente para buscar a última versão.");
  const row = rows[0];
  if (!row || !Array.isArray(row.itens) || !Number.isSafeInteger(row.revisao)) throw Error("A tabela de preços ainda não está configurada.");
  return row;
}

function guardarPublicada(row) {
  if (row.revisao >= tabelaPublicada().revisao) store.set(chavePreco("publicada"), row);
}

function salvarItemPreco(id, anterior, novo) {
  const rascunho = lerRascunho() || {base: tabelaPublicada(), itens: tabelaPublicada().itens};
  const itens = rascunho.itens.slice();
  const pos = itens.findIndex(i => i.id === id);
  if (!iguaisPreco(itens[pos], anterior)) throw Error("Este item mudou. Abra-o novamente para editar.");
  if (!novo) itens.splice(pos, 1);
  else if (pos < 0) itens.push(novo);
  else itens[pos] = novo;
  if (!conferirVinculos(itens)) throw Error("Remova o vínculo deste item nos serviços que o utilizam antes de alterar o tipo ou excluir.");
  store.set(chavePreco("rascunho"), {base: rascunho.base, itens});
}

// Soma alterações feitas em aparelhos diferentes, preservando a edição concorrente do mesmo item.
function combinarTabela(base, locais, publicados) {
  const resultado = new Map(publicados.map(i => [i.id, i]));
  const antigos = new Map(base.map(i => [i.id, i]));
  const novos = new Map(locais.map(i => [i.id, i]));
  for (const id of new Set([...antigos.keys(), ...novos.keys()])) {
    const antes = antigos.get(id), depois = novos.get(id), remoto = resultado.get(id);
    if (iguaisPreco(antes, depois) || iguaisPreco(remoto, depois)) continue;
    if (!iguaisPreco(antes, remoto)) throw Error("Edição simultânea em “" + (antes || depois).nome + "”. Confira a tabela publicada antes de substituir o rascunho.");
    if (depois) resultado.set(id, depois);
    else resultado.delete(id);
  }
  const itens = [...resultado.values()];
  if (!conferirVinculos(itens)) throw Error("Um componente mudou em outro aparelho. Confira os vínculos antes de publicar.");
  return itens;
}

async function publicarTabela() {
  const local = lerRascunho();
  if (!local) throw Error("Nenhuma alteração para publicar.");
  const remoto = await redeTabela();
  guardarPublicada(remoto);
  const itens = combinarTabela(local.base.itens, local.itens, remoto.itens);
  const confirmada = iguaisPreco(itens, remoto.itens) ? remoto : await redeTabela("PATCH", remoto, itens);
  guardarPublicada(confirmada);
  if (iguaisPreco(lerRascunho(), local)) localStorage.removeItem(chavePreco("rascunho"));
  return confirmada;
}

function opcoesDosItens(itens) {
  return itens.map(i => `<option value="${esc(i.id)}">${esc(rotuloPreco(i))} · ${i.centavos === null ? "A cotar" : money(i.centavos/100)} / ${esc(i.unidade)}</option>`).join("");
}

function renderTabelaPrecos(mensagem = "") {
  if (getSession()?.role !== "admin") return renderHome();
  moduleContent.innerHTML = `<div class="form-grid" id="painelPrecos">
    <div class="actions"><button class="primary-btn" id="novoPreco">Cadastrar item</button>
    <button class="secondary-btn" id="abrirPlanilha">Importar ou revisar planilha</button>
    <button class="secondary-btn" id="previaPrecos">Testar estimativa</button></div>
    <label>Buscar na tabela<input type="search" id="buscaPreco" placeholder="Nome ou aplicação"></label>
    <div id="listaPrecos" class="section-list"></div>
    <div class="report-panel form-grid"><strong>Preços para os clientes</strong><div id="estadoPrecos" role="status"></div>
    <button class="primary-btn" id="publicarPrecos">Publicar preços</button>
    <div id="acessoPrecos" class="form-grid" hidden><label>E-mail da oficina no Supabase<input id="emailPreco" type="email" autocomplete="username"></label>
    <label>Senha da oficina<input id="senhaPreco" type="password" autocomplete="current-password"></label>
    <button class="secondary-btn" id="entrarPreco">Entrar e publicar</button></div>
    <button class="secondary-btn" id="reporPreco" hidden>Substituir rascunho pela tabela publicada</button></div></div>`;
  const painel = $("#painelPrecos"), lista = $("#listaPrecos"), estado = $("#estadoPrecos");
  const publicar = $("#publicarPrecos"), acesso = $("#acessoPrecos"), entrar = $("#entrarPreco"), repor = $("#reporPreco");
  const visivel = () => painel.isConnected && moduleView.classList.contains("active") && getSession()?.role === "admin";
  const estadoLocal = () => lerRascunho() ? "Alterações salvas neste aparelho. Publique para atualizar os clientes." :
    tabelaPublicada().revisao ? "Versão publicada: " + tabelaPublicada().revisao + "." : "Cadastre os preços da oficina para começar.";
  function desenhar() {
    const busca = textoOrc($("#buscaPreco").value);
    const itens = tabelaOficina().filter(i => textoOrc(rotuloPreco(i)).includes(busca)).sort((a,b) => a.nome.localeCompare(b.nome,"pt-BR"));
    lista.innerHTML = itens.map(i => `<button class="list-card item-tabela" data-editar-preco="${esc(i.id)}"><span><strong>${esc(rotuloPreco(i))}</strong><small>${tiposPreco[i.tipo]} · ${esc(i.unidade)}${i.componentes.length ? " · " + i.componentes.length + " componente(s)" : ""}</small></span>
      <b>${i.centavos === null ? "A cotar" : money(i.centavos/100)}</b></button>`).join("") || '<div class="empty">Nenhum item encontrado.</div>';
    publicar.disabled = !lerRascunho();
    repor.hidden = !lerRascunho();
  }
  lista.onclick = e => { const b = e.target.closest("[data-editar-preco]"); if (b) editarPreco(b.dataset.editarPreco); };
  $("#buscaPreco").oninput = desenhar;
  $("#abrirPlanilha").onclick = revisarPlanilha;
  $("#novoPreco").onclick = () => editarPreco();
  $("#previaPrecos").onclick = () => renderEstimativa(true);
  async function enviar(login) {
    publicar.disabled = entrar.disabled = true;
    try {
      const config = reportConfig();
      if (reportSession?.origin !== config.origin || !(reportSession.expires > Date.now()+5000)) {
        acesso.hidden = false;
        if (!login) { estado.textContent = "Entre com a conta da oficina para publicar."; $("#emailPreco").focus(); return; }
        const email = $("#emailPreco").value.trim(), senha = $("#senhaPreco").value;
        $("#senhaPreco").value = "";
        const sessao = await entrarNaIA(config,email,senha,AbortSignal.timeout(15000));
        if (!visivel()) return;
        reportSession = sessao;
      }
      estado.textContent = "Publicando…";
      const row = await publicarTabela();
      store.set(chavePreco("publicacao_ativa"), true);
      if (visivel()) { estado.textContent = "Tabela publicada para os clientes · versão " + row.revisao + "."; acesso.hidden = true; }
    } catch(e) { if (visivel()) estado.textContent = e.message; }
    finally { if (visivel()) { desenhar(); entrar.disabled = false; } }
  }
  publicar.onclick = () => enviar(false);
  entrar.onclick = () => enviar(true);
  repor.onclick = async () => {
    const inicio = lerRascunho();
    try {
      const row = await redeTabela();
      if (!visivel() || !iguaisPreco(inicio, lerRascunho())) return;
      if (!confirm("Descartar as alterações locais e usar a versão publicada " + row.revisao + "?")) return;
      guardarPublicada(row); localStorage.removeItem(chavePreco("rascunho")); desenhar(); estado.textContent = estadoLocal();
    } catch(e) { if (visivel()) estado.textContent = e.message; }
  };
  desenhar(); estado.textContent = mensagem || estadoLocal();
  const primeiroAviso = estado.textContent;
  redeTabela().then(row => {
    if (!visivel()) return;
    guardarPublicada(row); desenhar();
    if (!mensagem && estado.textContent === primeiroAviso) estado.textContent = estadoLocal();
  }).catch(() => {});

}

function editarPreco(id) {
  const itens = tabelaOficina(), anterior = itens.find(i => i.id === id);
  const item = anterior || {id:crypto.randomUUID(), tipo:"servico", nome:"", unidade:"serviço", aplicacao:"", centavos:null, componentes:[]};
  let componentes = item.componentes.map(c => ({...c}));
  moduleContent.innerHTML = `<form id="formPreco" class="form-grid">
    <label>Tipo<select id="tipoPreco">${Object.entries(tiposPreco).map(([k,n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>
    <label>Nome<input id="nomePreco" list="catalogoNomes" maxlength="100" required></label><datalist id="catalogoNomes"></datalist>
    <label>Aplicação do veículo (opcional)<input id="aplicacaoPreco" maxlength="100" placeholder="Ex.: Strada 1.4 Fire"></label>
    <div class="two-cols"><label>Preço de venda (R$)<input id="valorPreco" inputmode="decimal" placeholder="A cotar"></label>
    <label>Por<select id="unidadePreco">${[...new Set([...unidadesPreco,item.unidade])].map(n => `<option>${esc(n)}</option>`).join("")}</select></label></div>
    <div id="vinculosPreco" class="form-grid report-panel"><b>Composição do serviço</b>
    <small>O cliente recebe os componentes automaticamente. Informe acima apenas o valor próprio do serviço. Se todo o valor vier dos componentes, digite 0.</small>
    <label>Mão de obra ou peça cadastrada<select id="componentePreco"></select></label>
    <label>Quantidade por serviço<input id="qtdComponente" inputmode="decimal" value="1"></label>
    <button type="button" class="secondary-btn" id="vincularPreco">Incluir na composição</button><div id="componentesPreco"></div></div>
    <div role="status" id="erroPreco"></div><div class="actions"><button class="primary-btn">Salvar item</button>
    <button type="button" class="secondary-btn" id="voltarPrecos">Voltar</button>
    ${anterior ? '<button type="button" class="danger-btn" id="excluirPreco">Excluir item</button>' : ""}</div></form>`;
  $("#backBtn").onclick = () => renderTabelaPrecos(); $("#voltarPrecos").onclick = () => renderTabelaPrecos();
  const tipo = $("#tipoPreco"), nome = $("#nomePreco"), valor = $("#valorPreco"), unidade = $("#unidadePreco"), erro = $("#erroPreco");
  tipo.value=item.tipo; nome.value=item.nome; unidade.value=item.unidade; $("#aplicacaoPreco").value=item.aplicacao;
  valor.value=item.centavos === null ? "" : (item.centavos/100).toFixed(2).replace(".",",");
  function modelo() {
    const srv = tipo.value === "servico";
    $("#vinculosPreco").hidden = !srv;
    const catalogo = tipo.value === "peca" ? pecasDisponiveis() : servicosDisponiveis();
    $("#catalogoNomes").innerHTML = [...new Set(catalogo.map(i => i.nome))].map(n => `<option value="${esc(n)}"></option>`).join("");
    $("#componentePreco").innerHTML = '<option value="">Selecione</option>' + opcoesDosItens(itens.filter(i => i.id !== id && i.tipo !== "servico" && !componentes.some(c => c.id === i.id)));
    $("#componentesPreco").innerHTML = componentes.map(c => `<div class="split preco-componente"><span>${quantidadePreco(c.qtd)} × ${esc(rotuloPreco(itens.find(i => i.id === c.id)))}</span><button type="button" class="link-btn" data-retirar="${esc(c.id)}">Retirar</button></div>`).join("");
  }
  tipo.onchange = () => { unidade.value = {servico:"serviço", mao:"hora", peca:"unidade"}[tipo.value]; modelo(); };
  $("#vincularPreco").onclick = () => {
    const cid = $("#componentePreco").value, qtd = numeroPreco($("#qtdComponente").value,3);
    if (!cid || !(qtd > 0 && qtd <= 999)) { erro.textContent="Selecione um componente e informe uma quantidade de até 999."; return; }
    componentes.push({id:cid,qtd}); $("#qtdComponente").value="1"; erro.textContent=""; modelo();
  };
  $("#componentesPreco").onclick = e => { if (e.target.dataset.retirar) { componentes=componentes.filter(c => c.id!==e.target.dataset.retirar); modelo(); } };
  const form = $("#formPreco");
  const autoPublicar = store.get(chavePreco("publicacao_ativa"), false) &&
    reportSession?.origin === projetoPreco() && reportSession.expires > Date.now()+5000;
  if (autoPublicar) form.querySelector(".primary-btn").textContent = "Salvar e publicar";
  async function concluir() {
    if (!autoPublicar) { renderTabelaPrecos(); return; }
    for (const control of form.elements) control.disabled = true;
    erro.textContent = "Salvo neste aparelho. Publicando…";
    let mensagem;
    try {
      const row = await publicarTabela();
      mensagem = "Preços atualizados para os clientes · versão " + row.revisao + ".";
    } catch (e) {
      mensagem = "Alteração salva neste aparelho. Publicação pendente. " + e.message;
    }
    if (form.isConnected && moduleView.classList.contains("active")) renderTabelaPrecos(mensagem);
  }
  form.onsubmit = e => {
    e.preventDefault();
    const preco = valor.value.trim() ? numeroPreco(valor.value,2) : null;
    if (!nome.value.trim() || (preco !== null && !(preco >= 0 && preco <= 999999.99))) {
      erro.textContent="Informe o nome e um preço entre 0 e 999999,99, ou deixe o preço em branco para cotar."; return;
    }
    try {
      salvarItemPreco(item.id, anterior, {id:item.id, tipo:tipo.value, nome:nome.value.trim(), unidade:unidade.value,
        aplicacao:$("#aplicacaoPreco").value.trim(), centavos:preco === null ? null : Math.round(preco*100),
        componentes:tipo.value === "servico" ? componentes : []});
      concluir();
    } catch(e) { erro.textContent=e.message; }
  };
  if (anterior) $("#excluirPreco").onclick = () => {
    if (!confirm("Excluir este item da tabela de preços?")) return;
    try { salvarItemPreco(id, anterior, null); concluir(); } catch(e) { erro.textContent=e.message; }
  };
  modelo(); nome.focus();
}

async function renderEstimativa(previa = false) {
  const usuario = getSession();
  moduleTitle.textContent = previa ? "Testar estimativa" : "Simular orçamento";
  moduleSubtitle.textContent = previa ? "Prévia da tabela da oficina" : "Valores aproximados da Macroservice";
  $("#backBtn").onclick = previa ? () => showModule("tabelaPrecos") : usuario ? renderHome : () => renderAuth("cliente");
  moduleContent.innerHTML = `<div class="form-grid" id="simuladorPreco"><div class="notice" id="fontePreco" role="status"></div>
    <div id="escolhaPreco" hidden class="form-grid"><label>Pesquisar serviço, mão de obra ou peça<input id="pesquisaSim" type="search" placeholder="Nome ou aplicação do veículo"></label>
    <label>Item da tabela<select id="itemSim"></select></label>
    <div class="two-cols"><label>Quantidade<input id="qtdSim" value="1" inputmode="decimal"></label><button class="secondary-btn" id="addSim">Adicionar</button></div>
    <div id="avisoSim" role="status"></div><div id="itensSim"></div><section id="resumoSim" aria-live="polite"></section>
    ${usuario?.role === "cliente" && !previa ? '<button class="primary-btn" id="salvarSim" hidden>Salvar em Meus Orçamentos</button>' : ""}
    </div></div>`;
  const painel = $("#simuladorPreco"), fonte = $("#fontePreco"), visivel = () => painel.isConnected && moduleView.classList.contains("active");
  let itens;
  if (previa) {
    itens = tabelaOficina(); fonte.textContent = "Prévia dos valores salvos neste aparelho.";
  } else {
    let tabela = tabelaPublicada();
    try {
      const nova = await redeTabela();
      if (!visivel()) return;
      guardarPublicada(nova); tabela = tabelaPublicada();
      fonte.textContent = "Tabela publicada pela Macroservice · versão " + tabela.revisao + ".";
    } catch {
      if (!visivel()) return;
      fonte.textContent = tabela.revisao ? "Consulta sem atualização. Exibindo a última tabela recebida neste aparelho · versão " + tabela.revisao + "." :
        "Tabela indisponível neste momento. Tente novamente com internet ou consulte a oficina.";
    }
    itens = tabela.itens;
  }
  if (!itens.length) {
    if (previa) fonte.textContent = "Cadastre um item na tabela para testar o orçamento.";
    else if (fonte.textContent.startsWith("Tabela publicada")) fonte.textContent = "A oficina ainda não publicou itens para orçamento.";
    return;
  }
  $("#escolhaPreco").hidden = false;
  const escolhas = new Map(), aviso = $("#avisoSim"), itemSelect = $("#itemSim"), salvar = $("#salvarSim");
  function filtrar() {
    const q = textoOrc($("#pesquisaSim").value);
    itemSelect.innerHTML = '<option value="">Selecione um item</option>' + Object.entries(tiposPreco).map(([k,n]) => {
      const lista = itens.filter(i => i.tipo === k && textoOrc(rotuloPreco(i)).includes(q)).sort((a,b) => a.nome.localeCompare(b.nome, "pt-BR"));
      return lista.length ? `<optgroup label="${esc(n)}">${opcoesDosItens(lista)}</optgroup>` : "";
    }).join("");
  }
  let linhas;
  function recalcular() {
    linhas = linhasEstimativa(itens, escolhas);
    $("#itensSim").innerHTML = [...escolhas].map(([id,q]) => `<div class="split preco-componente"><span>${quantidadePreco(q)} × ${esc(rotuloPreco(itens.find(i => i.id===id)))}</span>
      <button class="link-btn" data-remover-escolha="${esc(id)}">Retirar</button></div>`).join("");
    $("#resumoSim").innerHTML = linhas.length ? resumoEstimativa(linhas) : "";
    if (salvar) { salvar.hidden = !linhas.length; salvar.disabled=false; }
  }
  $("#pesquisaSim").oninput=filtrar;
  $("#addSim").onclick=() => {
    const id=itemSelect.value, n=numeroPreco($("#qtdSim").value,3);
    const q = Math.round(((escolhas.get(id) || 0) + n)*1000)/1000;
    if (!id || !(n>0 && q<=999)) { aviso.textContent="Selecione um item e informe uma quantidade total de até 999."; return; }
    escolhas.set(id,q); $("#qtdSim").value="1"; aviso.textContent=""; recalcular();
  };
  $("#itensSim").onclick=e => {
    const id=e.target.dataset.removerEscolha;
    if (id) { escolhas.delete(id); aviso.textContent=""; recalcular(); }
  };
  if (salvar) salvar.onclick=() => {
    const registros=store.get("macro_estimativas_cliente");
    registros.unshift({id:crypto.randomUUID(), clienteId:usuario.id, data:new Date().toISOString(), linhas});
    try {
      store.set("macro_estimativas_cliente",registros);
      aviso.textContent="Estimativa salva em Meus Orçamentos neste aparelho."; salvar.disabled=true;
    } catch { aviso.textContent="Não foi possível salvar neste aparelho."; }
  };
  filtrar(); recalcular();
}

function mostrarEstimativasSalvas(clienteId) {
  const estimativas=store.get("macro_estimativas_cliente").filter(e => e.clienteId === clienteId);
  if (!estimativas.length) return;
  const lista=moduleContent.querySelector(".section-list");
  lista.querySelector(".empty")?.remove();
  lista.insertAdjacentHTML("afterbegin",estimativas.map(e => `<details class="list-card"><summary><b>Estimativa · ${esc(new Date(e.data).toLocaleDateString("pt-BR"))}</b>
    <br><small>${esc(e.linhas.filter(l=>!l.origem).map(l=>l.nome).join(", "))}</small></summary>${resumoEstimativa(e.linhas)}</details>`).join(""));
}
