// Os registros da oficina mantêm a chave da versão anterior. Fotos ficam neste aparelho.
const bancoFotosPecas = "macro_fotos_pecas";
let conexaoFotosPecas;
function abrirFotosPecas() {
  if (!conexaoFotosPecas) conexaoFotosPecas = new Promise((resolve,reject)=>{
    const req = indexedDB.open(bancoFotosPecas,1);
    req.onupgradeneeded = ()=>req.result.createObjectStore("fotos");
    req.onerror = ()=>reject(req.error);
    req.onsuccess = ()=>{
      const db=req.result;
      db.onversionchange=()=>{db.close();conexaoFotosPecas=null;};
      resolve(db);
    };
  }).catch(err=>{conexaoFotosPecas=null;throw err;});
  return conexaoFotosPecas;
}
async function fotoPecaDB(acao,id,imagem) {
  const db=await abrirFotosPecas();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("fotos",acao==="ler"?"readonly":"readwrite"), os=tx.objectStore("fotos");
    const req=acao==="ler"?os.get(id):acao==="gravar"?os.put(imagem,id):os.delete(id);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error||new Error("Falha no armazenamento da foto."));
  });
}
async function prepararFotoPeca(file) {
  if (!file || file.size>32*1024*1024) throw Error("Escolha uma imagem de até 32 MB.");
  const url=URL.createObjectURL(file);
  try {
    const img=new Image(); img.src=url;
    await img.decode().catch(()=>{throw Error("Não consegui abrir esta imagem. Tente uma foto JPG, PNG ou WebP.");});
    const scale=Math.min(1,960/Math.max(img.naturalWidth,img.naturalHeight));
    const c=document.createElement("canvas"); c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
    const foto=c.toDataURL("image/jpeg",0.8);
    if(!foto.startsWith("data:image/jpeg;base64,")) throw Error("Não foi possível preparar a foto.");
    return foto;
  } finally { URL.revokeObjectURL(url); }
}
function categoriasPeca() {
  return [...new Set([...PART_CATEGORIES,...customParts().map(p=>p.categoria).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,"pt-BR"));
}
function gruposPeca(cat) {
  return [...new Set(pecasDisponiveis().filter(p=>!cat||p.categoria===cat).map(p=>p.subcategoria).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
}
function renderPecas() {
  const opcoes=arr=>arr.map(x=>`<option>${esc(x)}</option>`).join("");
  moduleContent.innerHTML=`<details class="pec-editor" id="pecEditor"><summary>＋ Cadastrar peça</summary>
  <form id="pecForm" class="form-grid"><label>Nome da peça<input id="pecNome" maxlength="180" required placeholder="Ex.: Bomba injetora"></label>
  <label>Descrição<textarea id="pecDescricao" maxlength="2500" rows="3" placeholder="Marca, referência, medidas ou detalhes da peça"></textarea></label>
  <label>Aplicação<input id="pecAplicacao" maxlength="240" placeholder="Ex.: L200 Sport 2.5 diesel 2005"></label>
  <div class="two-cols"><label>Categoria<input id="pecCat" list="pecCategorias" maxlength="100" placeholder="Ex.: Motor"></label>
  <label>Grupo<input id="pecSub" maxlength="100" placeholder="Ex.: Injeção diesel"></label></div>
  <datalist id="pecCategorias">${opcoes(categoriasPeca())}</datalist>
  <label>Valor estimado (R$)<input id="pecValor" inputmode="decimal" placeholder="0,00"></label>
  <fieldset class="pec-foto"><legend>Foto da peça (opcional)</legend><img id="pecPreview" hidden alt="Prévia da foto da peça">
  <div class="actions"><label class="secondary-btn pec-picker">Escolher foto<input type="file" id="pecArquivo" accept="image/*"></label>
  <label class="secondary-btn pec-picker">Tirar foto<input type="file" id="pecCamera" accept="image/*" capture="environment"></label>
  <button type="button" class="link-btn" id="pecRemFoto" hidden>Remover foto</button></div></fieldset>
  <p role="status" id="pecAviso"></p><div class="actions"><button type="submit" class="primary-btn" id="savePec">Salvar peça</button>
  <button type="button" class="secondary-btn" id="pecCancelar">Cancelar</button></div></form></details>
  <div class="form-grid pec-pesquisa"><label>Pesquisar peças<input type="search" id="pecBusca" placeholder="Nome, descrição, código ou aplicação"></label>
  <div class="two-cols"><label>Categoria<select id="pecFiltroCat"></select></label><label>Grupo<select id="pecFiltroSub"></select></label></div>
  <label>Exibir<select id="pecOrigem"><option value="">Todas as peças</option><option value="oficina">Só peças da oficina</option></select></label></div>
  <p id="pecContagem" class="muted" role="status"></p><div class="section-list" id="pecLista"></div>
  <button type="button" class="secondary-btn" id="pecMais" hidden>Mostrar mais peças</button>`;
  const form=$("#pecForm"),editor=$("#pecEditor"),lista=$("#pecLista"),preview=$("#pecPreview"),aviso=$("#pecAviso"),rem=$("#pecRemFoto"),salvar=$("#savePec");
  let editId=null,novaFoto=null,antiga=null,remover=false,seq=0,limite=30,gravando=false;
  function mostrarFoto(src){preview.hidden=!src;if(src)preview.src=src;else preview.removeAttribute("src");rem.hidden=!src;}
  async function selecionar(e){
    const arquivo=e.target.files[0]; e.target.value="";if(!arquivo)return;
    const vez=++seq;salvar.disabled=true;aviso.textContent="Preparando foto…";
    try{const src=await prepararFotoPeca(arquivo);if(vez!==seq)return;novaFoto=src;remover=false;mostrarFoto(src);aviso.textContent="Foto pronta para salvar.";}
    catch(err){if(vez===seq)aviso.textContent=err.message;}
    finally{if(vez===seq)salvar.disabled=false;}
  }
  $("#pecArquivo").onchange=selecionar;$("#pecCamera").onchange=selecionar;
  rem.onclick=()=>{++seq;novaFoto=null;remover=true;mostrarFoto(null);aviso.textContent="A foto será removida ao salvar.";salvar.disabled=false;};
  function limpar(){
    ++seq;editId=null;novaFoto=null;antiga=null;remover=false;form.reset();mostrarFoto(null);aviso.textContent="";salvar.disabled=false;
    editor.querySelector("summary").textContent="＋ Cadastrar peça";
  }
  $("#pecCancelar").onclick=()=>{limpar();editor.open=false;};
  async function editar(id){
    const p=customParts().find(p=>String(p.id)===id);if(!p||gravando)return;
    limpar();editId=p.id;antiga=p.fotoId||null;
    for(const [campo,valor] of Object.entries({pecNome:p.nome,pecDescricao:p.descricao,pecAplicacao:p.aplicacao,pecCat:p.categoria,pecSub:p.subcategoria,pecValor:p.valor?String(p.valor).replace(".",","):""}))$("#"+campo).value=valor||"";
    editor.open=true;editor.querySelector("summary").textContent="Editar peça";$("#pecNome").focus();editor.scrollIntoView({block:"start"});
    if(antiga){const n=seq;try{const src=await fotoPecaDB("ler",antiga);if(n===seq)mostrarFoto(src);}catch{if(n===seq)aviso.textContent="Não foi possível abrir a foto salva.";}}
  }
  const cat=$("#pecFiltroCat"),sub=$("#pecFiltroSub");
  function categorias(){const anterior=cat.value;cat.innerHTML='<option value="">Todas</option>'+opcoes(categoriasPeca());cat.value=anterior;$("#pecCategorias").innerHTML=opcoes(categoriasPeca());}
  function grupos(){sub.innerHTML='<option value="">Todos</option>'+opcoes(gruposPeca(cat.value));}
  function draw(){
    const termos=textoOrc($("#pecBusca").value).split(/\s+/).filter(Boolean);
    const candidatas=[...customParts().reverse(),...($("#pecOrigem").value?[]:CATALOG_PARTS)];
    const rows=candidatas.filter(p=>{
      if((cat.value&&cat.value!==p.categoria)||(sub.value&&sub.value!==p.subcategoria))return false;
      const texto=textoOrc([p.nome,p.descricao,p.aplicacao,p.categoria,p.subcategoria].filter(Boolean).join(" "));
      return termos.every(t=>texto.includes(t));
    });
    $("#pecContagem").textContent=rows.length===1?"1 peça encontrada":rows.length+" peças encontradas";
    lista.innerHTML=rows.slice(0,limite).map(p=>`<article class="list-card pec-card">
      ${p.fotoId?`<img data-foto="${esc(p.fotoId)}" class="pec-mini" alt="Foto de ${esc(p.nome)}" hidden>`:""}
      <div class="pec-dados"><strong>${esc(p.nome)}</strong><small>${esc([p.categoria,p.subcategoria].filter(Boolean).join(" · "))}</small>
      ${p.descricao?`<p>${esc(p.descricao)}</p>`:""}${p.aplicacao&&!p.catalogo?`<small>Aplicação: ${esc(p.aplicacao)}</small>`:""}
      ${p.valor?`<b>${money(p.valor)}</b>`:""}${!p.catalogo?`<button class="link-btn" type="button" data-editar-peca="${esc(p.id)}">Editar peça</button>`:""}</div></article>`).join("")||'<div class="empty">Nenhuma peça encontrada. Tente outra descrição ou altere os filtros.</div>';
    $("#pecMais").hidden=rows.length<=limite;
    for(const img of lista.querySelectorAll("[data-foto]"))fotoPecaDB("ler",img.dataset.foto).then(src=>{if(src&&img.isConnected){img.src=src;img.hidden=false;}}).catch(()=>{});
  }
  lista.onclick=e=>{const b=e.target.closest("[data-editar-peca]");if(b)editar(b.dataset.editarPeca);};
  $("#pecBusca").oninput=$("#pecOrigem").onchange=sub.onchange=()=>{limite=30;draw();};cat.onchange=()=>{grupos();limite=30;draw();};
  $("#pecMais").onclick=()=>{limite+=30;draw();};categorias();grupos();draw();
  form.onsubmit=async e=>{
    e.preventDefault();if(salvar.disabled||gravando)return;
    const nome=$("#pecNome").value.trim(),v=$("#pecValor").value.trim(),valor=v?numeroPreco(v,2):0;
    if(!nome||!Number.isFinite(valor)||valor<0){aviso.textContent="Confira o nome e o valor da peça.";return;}
    const registro={id:editId??uid(),nome,descricao:$("#pecDescricao").value.trim(),aplicacao:$("#pecAplicacao").value.trim(),
      categoria:$("#pecCat").value.trim()||"Personalizada",subcategoria:$("#pecSub").value.trim()||"Outros",valor,catalogo:false};
    const anterior=antiga;let foto=remover?null:antiga,gravada=null;
    gravando=true;for(const el of form.elements)el.disabled=true;
    try{
      if(novaFoto){foto=crypto.randomUUID();await fotoPecaDB("gravar",foto,novaFoto);gravada=foto;}
      const itens=customParts();const pos=itens.findIndex(p=>p.id===registro.id);
      const item={...(pos>=0?itens[pos]:{}),...registro};if(foto)item.fotoId=foto;else delete item.fotoId;
      if(pos<0)itens.push(item);else itens[pos]=item;
      store.set("macro_pecas_custom",itens);
    }catch{
      if(gravada)fotoPecaDB("apagar",gravada).catch(()=>{});
      aviso.textContent="Não foi possível salvar. Verifique o espaço disponível no aparelho e tente novamente.";return;
    }finally{gravando=false;for(const el of form.elements)el.disabled=false;}
    if(anterior&&anterior!==foto)fotoPecaDB("apagar",anterior).catch(()=>{});
    if(!form.isConnected)return;
    limpar();editor.open=false;categorias();cat.value="";grupos();$("#pecBusca").value=nome;$("#pecOrigem").value="oficina";limite=30;draw();
    $("#pecContagem").textContent="Peça salva. "+$("#pecContagem").textContent;
  };
}
