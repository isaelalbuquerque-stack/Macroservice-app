const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const authView = $("#authView");
const homeView = $("#homeView");
const moduleView = $("#moduleView");
const moduleTitle = $("#moduleTitle");
const moduleSubtitle = $("#moduleSubtitle");
const moduleContent = $("#moduleContent");

const store = {
  get(key, fallback=[]){
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch { return fallback; }
  },
  set(key,val){ localStorage.setItem(key, JSON.stringify(val)); }
};

const money = v => Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const uid = () => Date.now() + Math.floor(Math.random()*9999);
const esc = v => String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));

const MARCAS = Object.keys(VEHICLE_LIBRARY);
const TIPOS = SERVICE_CATEGORIES;
const SLOTS = ["08:00","09:00","10:00","11:00","13:00","14:00","15:00","16:00"];

function getSession(){ return store.get("macro_session", null); }
function setSession(s){ store.set("macro_session", s); }
function clearSession(){ forgetReportSession(); localStorage.removeItem("macro_session"); }
function getRememberedAuth(){ return store.get("macro_auth_remember", null); }
function setRememberedAuth(v){ store.set("macro_auth_remember", v); }
function clearRememberedAuth(){ localStorage.removeItem("macro_auth_remember"); }
function setAuthScreenMode(active){ document.body.classList.toggle("auth-screen", !!active); }
function showOnly(el){ [authView,homeView,moduleView].forEach(v=>v.classList.remove("active")); el.classList.add("active"); }

function customServices(){ return store.get("macro_servicos_custom", []); }
function customParts(){ return store.get("macro_pecas_custom", []); }
function servicosDisponiveis(){ return [...CATALOG_SERVICES, ...customServices()]; }
function pecasDisponiveis(){ return [...CATALOG_PARTS, ...customParts()]; }

function init(){ migrateLegacyData(); const s=getSession(); if(s) renderHome(); else renderAuth("cliente"); }

function migrateLegacyData(){
  if(store.get("macro_catalog_migrated",false)) return;
  const legacySrv=store.get("macro_servicos",[]).filter(x=>x?.nome);
  const legacyPec=store.get("macro_pecas",[]).filter(x=>x?.nome);
  if(legacySrv.length && !customServices().length) store.set("macro_servicos_custom",legacySrv.map(x=>({...x,id:uid()+Math.floor(Math.random()*1000),catalogo:false})));
  if(legacyPec.length && !customParts().length) store.set("macro_pecas_custom",legacyPec.map(x=>({...x,id:uid()+Math.floor(Math.random()*1000),catalogo:false,categoria:x.categoria||"Personalizada",subcategoria:x.subcategoria||"Outros"})));
  store.set("macro_catalog_migrated",true);
}

function authFieldIcon(kind){
  const icons={
    user:`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0"/></svg>`,
    lock:`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
    phone:`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h3l1 5-2 1a15 15 0 0 0 6 6l1-2 5 1v3c0 2-2 4-4 4C9 20 4 15 3 7c0-2 2-4 4-4Z"/></svg>`,
    mail:`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>`
  };
  return icons[kind]||icons.user;
}
function openAuthModal(title, bodyHtml, submitLabel="Fechar", onSubmit=null){
  document.querySelector("#authModal")?.remove();
  const wrap=document.createElement("div");
  wrap.id="authModal";
  wrap.className="auth-modal-backdrop";
  wrap.innerHTML=`<div class="auth-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><button class="auth-modal-close" id="authModalClose" aria-label="Fechar">×</button><h3>${esc(title)}</h3><div class="auth-modal-body">${bodyHtml}</div><div class="auth-modal-actions"><button class="primary-btn" id="authModalSubmit">${esc(submitLabel)}</button></div></div>`;
  document.body.appendChild(wrap);
  const close=()=>wrap.remove();
  $("#authModalClose").onclick=close;
  wrap.addEventListener("click",e=>{if(e.target===wrap)close();});
  $("#authModalSubmit").onclick=()=>{if(onSubmit)onSubmit(close);else close();};
  return wrap;
}

function googleIntegration(){ return window.MACROSERVICE_INTEGRATIONS?.google || {}; }
function supabaseIntegration(){
  const base=window.MACROSERVICE_INTEGRATIONS?.supabase || {};
  const saved=store.get("macro_supabase_config",{});
  return {...base,...(saved||{})};
}
function plateIntegration(){
  const base=window.MACROSERVICE_INTEGRATIONS?.plateLookup || {};
  const sup=supabaseIntegration();
  const savedEndpoint=sup.url
    ? sup.url.replace(/\/$/,"")+"/functions/v1/consultar-placa"
    : "";
  return {
    ...base,
    endpoint:savedEndpoint || base.endpoint || "",
    publishableKey:sup.publishableKey || base.publishableKey || ""
  };
}
function normalizePlate(plate){ return String(plate||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,7); }
function decodeJwtPayload(token){
  try{
    const part=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const json=decodeURIComponent(atob(part).split("").map(c=>"%"+("00"+c.charCodeAt(0).toString(16)).slice(-2)).join(""));
    return JSON.parse(json);
  }catch{return null;}
}
function handleGoogleCredentialResponse(response){
  const payload=decodeJwtPayload(response?.credential||"");
  if(!payload?.email){
    document.querySelector("#loginStatus") && (document.querySelector("#loginStatus").textContent="Não foi possível validar os dados da conta Google.");
    return;
  }
  const clientes=store.get("macro_clientes");
  let cli=clientes.find(c=>String(c.email||"").toLowerCase()===String(payload.email).toLowerCase());
  if(!cli){
    cli={id:uid(),nome:payload.name||payload.given_name||payload.email,email:payload.email,telefone:"",senha:"",provider:"google",googleSub:payload.sub||"",foto:payload.picture||""};
    clientes.push(cli);
  }else{
    cli.provider="google"; cli.googleSub=payload.sub||cli.googleSub||""; cli.foto=payload.picture||cli.foto||""; if(payload.name)cli.nome=payload.name;
  }
  store.set("macro_clientes",clientes);
  setSession({role:"cliente",id:cli.id,nome:cli.nome,telefone:cli.telefone||"",email:cli.email||"",provider:"google",foto:cli.foto||""});
  renderHome();
}
window.handleMacroserviceGoogleCredential=handleGoogleCredentialResponse;
function renderGoogleIdentityButton(attempt=0){
  const host=$("#googleOfficialButton"); if(!host)return;
  const cfg=googleIntegration();
  if(!cfg.clientId){
    host.innerHTML=`<button type="button" class="google-fallback-btn" id="googleSetupBtn"><img src="https://developers.google.com/static/identity/images/g-logo.png" alt=""><span>Continuar com Google</span></button><small class="integration-hint">Login Google ainda precisa do Client ID OAuth.</small>`;
    $("#googleSetupBtn").onclick=()=>openAuthModal("Ativar login Google",`<p>O botão usa o Google Identity Services.</p><p>Para entrar de verdade, configure o <b>Client ID OAuth 2.0</b> e autorize o domínio do GitHub Pages.</p><p>A integração de banco/autenticação com Supabase será a próxima etapa.</p>`,`Fechar`);
    return;
  }
  if(!window.google?.accounts?.id){ if(attempt<15)setTimeout(()=>renderGoogleIdentityButton(attempt+1),300); return; }
  host.innerHTML="";
  google.accounts.id.initialize({client_id:cfg.clientId,callback:handleGoogleCredentialResponse,auto_select:false,cancel_on_tap_outside:true});
  google.accounts.id.renderButton(host,{type:"standard",theme:"outline",size:"large",text:"continue_with",shape:"rectangular",logo_alignment:"left",width:Math.min(360,Math.max(250,host.clientWidth||340)),locale:"pt-BR"});
}
function normalizePlateResponse(raw,plate){
  // Formato limpo da Edge Function V5.6.
  if(raw?.veiculo && raw?.fipe){
    return {
      placa:normalizePlate(raw.placa||plate),
      marca:String(raw.veiculo.marca||"").trim(),
      modelo:String(raw.veiculo.modelo||"").trim(),
      versao:"",
      anoFabricacao:String(raw.veiculo.anoFabricacao||"").trim(),
      anoModelo:String(raw.veiculo.anoModelo||"").trim(),
      motor:"",
      codigoMotor:"",
      combustivel:String(raw.veiculo.combustivel||"").trim(),
      cambio:"",
      chassi:String(raw.veiculo.chassiParcial||"").trim().toUpperCase(),
      cor:String(raw.veiculo.cor||"").trim(),
      fipe:String(raw.fipe.codigo||"").trim(),
      fipeValor:raw.fipe.valor ?? "",
      fipeReferencia:String(raw.fipe.mesReferencia||"").trim(),
      cilindradas:String(raw.veiculo.cilindradas||"").trim(),
      potenciaCv:String(raw.veiculo.potenciaCv||"").trim(),
      homologacao:raw.homologacao===true,
      opcoesFipe:Array.isArray(raw.opcoesFipe)?raw.opcoesFipe:[],
      fonteConsulta:"APIBrasil Fipe via Supabase"
    };
  }

  // Compatibilidade com a resposta bruta da APIBrasil usada durante os testes.
  const apiPayload=raw?.dados?.data?.data || raw?.data?.data || raw?.data || raw || {};
  const options=Array.isArray(apiPayload?.data)?apiPayload.data:[];
  const principal=options.find(x=>x?.principal===true)||options[0]||{};
  const veic=apiPayload?.veiculo||{};
  if(options.length || Object.keys(veic).length){
    return {
      placa:normalizePlate(plate),
      marca:String(principal.marca||"").trim(),modelo:String(principal.modelo||"").trim(),versao:"",
      anoFabricacao:String(principal.anoFabricacao||"").trim(),anoModelo:String(principal.anoModelo||"").trim(),
      motor:"",codigoMotor:"",combustivel:String(veic.combustivel||principal.combustivel||"").trim(),cambio:"",
      chassi:String(veic.chassi||"").trim().toUpperCase(),cor:String(veic.cor||"").trim(),
      fipe:String(principal.codigoFipe||"").trim(),fipeValor:principal.valor??"",fipeReferencia:String(principal.mesReferencia||"").trim(),
      cilindradas:String(veic.cilindradas||"").trim(),potenciaCv:String(veic.potencia||"").trim(),
      homologacao:raw?.homologacao===true || raw?.homolog===true || raw?.dados?.homolog===true,
      opcoesFipe:options.map(x=>({principal:x.principal===true,marca:x.marca||"",modelo:x.modelo||"",anoFabricacao:x.anoFabricacao||"",anoModelo:x.anoModelo||"",combustivel:x.combustivel||"",codigoFipe:x.codigoFipe||"",valor:x.valor??null,mesReferencia:x.mesReferencia||""})),
      fonteConsulta:"APIBrasil Fipe via Supabase"
    };
  }

  // Compatibilidade com provedores genéricos da V5.5.
  const d=raw?.result||raw?.vehicle||raw||{};
  const pick=(...keys)=>{for(const k of keys){if(d?.[k]!=null&&d[k]!=="")return d[k];}return "";};
  return {
    placa:normalizePlate(pick("placa","plate")||plate),marca:String(pick("marca","brand","make","fabricante")||"").trim(),modelo:String(pick("modelo","model","vehicleModel")||"").trim(),
    versao:String(pick("versao","version","trim")||"").trim(),anoFabricacao:String(pick("anoFabricacao","ano_fabricacao","manufactureYear","year")||"").trim(),anoModelo:String(pick("anoModelo","ano_modelo","modelYear")||"").trim(),
    motor:String(pick("motor","engine","motorizacao","engineDescription")||"").trim(),codigoMotor:String(pick("codigoMotor","engineCode","motorCode")||"").trim(),combustivel:String(pick("combustivel","fuel","fuelType")||"").trim(),cambio:String(pick("cambio","transmissao","transmission")||"").trim(),
    chassi:String(pick("chassi","vin","VIN")||"").trim(),cor:String(pick("cor","color")||"").trim(),fipe:String(pick("fipe","codigoFipe","fipeCode")||"").trim(),
    fipeValor:pick("valorFipe","fipeValue","valor")||"",fipeReferencia:String(pick("mesReferencia","referenceMonth")||"").trim(),cilindradas:String(pick("cilindradas","engineCapacity")||"").trim(),potenciaCv:String(pick("potencia","potenciaCv","powerCv")||"").trim(),
    homologacao:false,opcoesFipe:[],fonteConsulta:"Consulta por placa"
  };
}
function lookupVehiclePlateJsonp(endpoint,plate){
  return new Promise((resolve,reject)=>{
    const callback="__macroPlate_"+Date.now()+"_"+Math.floor(Math.random()*99999);
    const script=document.createElement("script");
    const cleanup=()=>{clearTimeout(timer);script.remove();try{delete window[callback];}catch{window[callback]=undefined;}};
    const timer=setTimeout(()=>{cleanup();reject(new Error("PLATE_JSONP_TIMEOUT"));},12000);
    window[callback]=(data)=>{cleanup();if(data?.sucesso===false){const e=new Error("PLATE_API_ERROR");e.status=data.status||400;e.detail=data.erro||data.message||"Falha na consulta.";e.raw=data;reject(e);}else resolve(data);};
    script.onerror=()=>{cleanup();reject(new TypeError("Falha de rede na consulta JSONP."));};
    script.src=endpoint+(endpoint.includes("?")?"&":"?")+"placa="+encodeURIComponent(plate)+"&callback="+encodeURIComponent(callback)+"&_="+Date.now();
    document.head.appendChild(script);
  });
}
async function lookupVehiclePlate(plate){
  const cfg=plateIntegration(), clean=normalizePlate(plate);
  if(clean.length!==7)throw new Error("PLACA_INVALIDA");
  if(!cfg.endpoint)throw new Error("PLATE_API_NOT_CONFIGURED");

  let res;
  if(cfg.mode==="supabase-edge" || cfg.endpoint.includes("supabase.co/functions/v1/")){
    // V5.11: tenta POST simples; se o navegador/proxy bloquear CORS, cai para JSONP.
    try{
      res=await fetch(cfg.endpoint,{
        method:"POST",
        headers:{"Content-Type":"text/plain;charset=UTF-8","Accept":"application/json"},
        body:JSON.stringify({placa:clean})
      });
    }catch(err){
      const raw=await lookupVehiclePlateJsonp(cfg.endpoint,clean);
      return normalizePlateResponse(raw,clean);
    }
  }else{
    const url=cfg.endpoint.includes("{plate}")?cfg.endpoint.replace("{plate}",encodeURIComponent(clean)):cfg.endpoint+(cfg.endpoint.includes("?")?"&":"?")+"plate="+encodeURIComponent(clean);
    const headers={Accept:"application/json",...(cfg.additionalHeaders||{})};
    if(cfg.token)headers[cfg.tokenHeader||"Authorization"]=(cfg.tokenPrefix??"Bearer ")+cfg.token;
    res=await fetch(url,{headers});
  }

  let raw={};
  try{raw=await res.json();}catch{}
  if(!res.ok||raw?.sucesso===false){
    const msg=raw?.erro||raw?.error||raw?.message||raw?.detalhe?.message||"";
    const e=new Error("PLATE_API_"+res.status);e.status=res.status;e.detail=msg;e.raw=raw;throw e;
  }
  return normalizePlateResponse(raw,clean);
}
function vehicleFields(prefix,clientSelect=""){
  return `${clientSelect}<div class="plate-row"><label>Placa<input id="${prefix}Placa" maxlength="7" placeholder="ABC1D23" autocomplete="off"></label><button type="button" class="secondary-btn lookup-plate-btn" id="${prefix}Lookup">Consultar placa</button></div><div class="plate-status" id="${prefix}PlateStatus"></div>
  <label>Marca<select id="${prefix}Marca">${marcaOptions()}</select></label><label>Modelo<select id="${prefix}Modelo"><option value="">Selecione a marca</option></select></label>
  <label>Versão<input id="${prefix}Versao" placeholder="Ex.: Attack LE"></label><div class="two-cols"><label>Ano fabricação<input id="${prefix}AnoFab" placeholder="2012"></label><label>Ano modelo<input id="${prefix}AnoMod" placeholder="2013"></label></div>
  <label>Motor / motorização<input id="${prefix}Motor" placeholder="Ex.: 2.5 YD25"></label><label>Código do motor<input id="${prefix}CodMotor" placeholder="Ex.: YD25"></label>
  <div class="two-cols"><label>Cilindrada (cm³)<input id="${prefix}Cilindradas" placeholder="Ex.: 2499"></label><label>Potência (cv)<input id="${prefix}Potencia" placeholder="Ex.: 190"></label></div>
  <div class="two-cols"><label>Combustível<input id="${prefix}Combustivel" placeholder="Diesel / Flex / Gasolina"></label><label>Câmbio<input id="${prefix}Cambio" placeholder="Manual / Automático / CVT"></label></div>
  <label>Chassi parcial / identificação da placa<input id="${prefix}Chassi" placeholder="Pode vir mascarado na consulta"></label>
  <label>VIN completo lido pelo Autel<input id="${prefix}VinAutel" maxlength="17" placeholder="Cole o VIN obtido pelo AutoVIN do DS900BT"></label>
  <div class="two-cols"><label>Cor<input id="${prefix}Cor"></label><label>Código FIPE<input id="${prefix}Fipe"></label></div>
  <div class="two-cols"><label>Valor FIPE (R$)<input id="${prefix}FipeValor" type="number" step="0.01"></label><label>Referência FIPE<input id="${prefix}FipeRef" placeholder="Ex.: janeiro de 2026"></label></div>`;
}
function bindVehicleFields(prefix){
  bindMarcaModelo($("#"+prefix+"Marca"),$("#"+prefix+"Modelo"));
  $("#"+prefix+"Placa").oninput=e=>e.target.value=normalizePlate(e.target.value);
  const vin=$("#"+prefix+"VinAutel");if(vin)vin.oninput=e=>e.target.value=String(e.target.value||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,17);
}
function fillVehicleFields(prefix,v){
  if(!v)return;
  const marcaSel=$("#"+prefix+"Marca"),modeloSel=$("#"+prefix+"Modelo");
  const rawMarca=String(v.marca||"").trim(), alias={"VW":"Volkswagen","VOLKSWAGEN - VW":"Volkswagen","GM":"Chevrolet","GM - CHEVROLET":"Chevrolet","MERCEDES BENZ":"Mercedes-Benz","MERCEDES-BENZ":"Mercedes-Benz","CAOA/CHERY":"Caoa Chery","CHERY":"Caoa Chery"};
  const matchedMarca=MARCAS.find(m=>m.toLowerCase()===rawMarca.toLowerCase())||alias[rawMarca.toUpperCase()]||rawMarca;
  $("#"+prefix+"Placa").value=v.placa||"";
  if(matchedMarca&&!MARCAS.includes(matchedMarca))marcaSel.insertAdjacentHTML("beforeend",`<option value="${esc(matchedMarca)}">${esc(matchedMarca)}</option>`);
  marcaSel.value=matchedMarca||"";
  modeloSel.innerHTML=modeloOptions(matchedMarca||"",v.modelo||"");
  if(v.modelo&&![...modeloSel.options].some(o=>o.value===v.modelo))modeloSel.insertAdjacentHTML("beforeend",`<option value="${esc(v.modelo)}">${esc(v.modelo)}</option>`);
  modeloSel.value=v.modelo||"";
  [["Versao","versao"],["AnoFab","anoFabricacao"],["AnoMod","anoModelo"],["Motor","motor"],["CodMotor","codigoMotor"],["Cilindradas","cilindradas"],["Potencia","potenciaCv"],["Combustivel","combustivel"],["Cambio","cambio"],["Chassi","chassi"],["VinAutel","vinAutel"],["Cor","cor"],["Fipe","fipe"],["FipeValor","fipeValor"],["FipeRef","fipeReferencia"]].forEach(([a,b])=>{const el=$("#"+prefix+a);if(el&&v[b]!=null&&v[b]!=="")el.value=v[b];});
}
function readVehicleFields(prefix){
  const f=(s)=>$("#"+prefix+s)?.value?.trim?.()||"";
  return {placa:normalizePlate(f("Placa")),marca:f("Marca"),modelo:f("Modelo"),versao:f("Versao"),anoFabricacao:f("AnoFab"),anoModelo:f("AnoMod"),ano:[f("AnoFab"),f("AnoMod")].filter(Boolean).join("/"),motor:f("Motor"),codigoMotor:f("CodMotor"),cilindradas:f("Cilindradas"),potenciaCv:f("Potencia"),combustivel:f("Combustivel"),cambio:f("Cambio"),chassi:f("Chassi").toUpperCase(),vinAutel:f("VinAutel").toUpperCase(),cor:f("Cor"),fipe:f("Fipe"),fipeValor:Number(f("FipeValor")||0),fipeReferencia:f("FipeRef")};
}
function openFipeChoice(prefix,data){
  const opts=data.opcoesFipe||[];if(opts.length<2)return;
  const html=`<p>A consulta encontrou mais de uma versão FIPE possível. A opção marcada como principal já foi aplicada. Você pode trocar:</p><label>Versão FIPE<select id="fipeOptionSelect">${opts.map((x,i)=>`<option value="${i}" ${x.principal?"selected":""}>${esc(x.modelo||"Versão")} • ${esc(String(x.anoModelo||""))} • ${esc(x.codigoFipe||"")}${x.valor?" • "+money(x.valor):""}</option>`).join("")}</select></label>`;
  openAuthModal("Escolher versão FIPE",html,"Aplicar",close=>{const idx=Number($("#fipeOptionSelect").value||0),o=opts[idx]||opts[0];fillVehicleFields(prefix,{...data,marca:o.marca||data.marca,modelo:o.modelo||data.modelo,anoFabricacao:o.anoFabricacao||data.anoFabricacao,anoModelo:o.anoModelo||data.anoModelo,combustivel:o.combustivel||data.combustivel,fipe:o.codigoFipe||data.fipe,fipeValor:o.valor??data.fipeValor,fipeReferencia:o.mesReferencia||data.fipeReferencia});close();});
}
function bindPlateLookup(prefix){
  $("#"+prefix+"Lookup").onclick=async()=>{
    const status=$("#"+prefix+"PlateStatus"),plate=normalizePlate($("#"+prefix+"Placa").value);
    status.textContent="Consultando Supabase / APIBrasil...";status.className="plate-status";
    try{
      const data=await lookupVehiclePlate(plate);fillVehicleFields(prefix,data);
      const hom=data.homologacao?`<strong>HOMOLOGAÇÃO:</strong> dados de teste; não use para cotação real. `:"";
      const multi=(data.opcoesFipe||[]).length>1?`<button type="button" class="mini-inline-btn" id="${prefix}FipeOptions">Escolher versão FIPE (${data.opcoesFipe.length})</button>`:"";
      status.innerHTML=`${hom}Dados encontrados. Confira antes de salvar. ${multi}`;status.classList.add(data.homologacao?"warn":"ok");
      const b=$("#"+prefix+"FipeOptions");if(b)b.onclick=()=>openFipeChoice(prefix,data);
    }catch(err){
      if(err.message==="SUPABASE_KEY_NOT_CONFIGURED"){
        status.textContent="Falta a chave publicável do Supabase. Abra Configurações no painel administrador e cole a chave sb_publishable_...";status.classList.add("error");
      }else if(err.message==="PLATE_API_NOT_CONFIGURED"){
        status.textContent="Endpoint da consulta por placa não configurado.";status.classList.add("error");
      }else if(err.message==="PLACA_INVALIDA"){
        status.textContent="Informe uma placa com 7 caracteres.";status.classList.add("error");
      }else if(err.status===401){
        status.textContent="A função recusou a autenticação. Confira a chave publicável do Supabase.";status.classList.add("error");
      }else if(err.status===403){
        status.textContent="A API recusou a consulta. Confira liberação do serviço/saldo.";status.classList.add("error");
      }else if(err instanceof TypeError){
        status.textContent="Falha de comunicação com a função. Confira se 'Verificar JWT com segredo legado' está DESATIVADO na Edge Function e se a chave publicável foi salva.";status.classList.add("error");
      }else{
        status.textContent=`Falha na consulta${err.status?" (HTTP "+err.status+")":""}: ${err.detail||err.message||"erro desconhecido"}`;status.classList.add("error");
      }
    }
  };
}
function openServiceProcedure(service){
  if(!service)return; const pr=window.getServiceProcedure?window.getServiceProcedure(service):null; if(!pr)return;
  const ol=arr=>`<ol class="procedure-list">${arr.map(x=>`<li>${esc(x)}</li>`).join("")}</ol>`, ul=arr=>`<ul class="procedure-list">${arr.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`;
  openAuthModal(service.nome,`<div class="procedure-modal-content"><div class="procedure-time">⏱ Tempo estimado: <b>${pr.time} h</b></div><p>${esc(pr.objective)}</p><h4>Ferramentas</h4>${ul(pr.tools)}<h4>Segurança / preparação</h4>${ul(pr.safety)}<h4>Passo a passo</h4>${ol(pr.steps)}<h4>Conferências finais</h4>${ul(pr.checks)}<div class="procedure-note">${esc(pr.note)}</div></div>`,`Fechar`);
}

function renderAuth(tab="cliente", mode="login"){
  setAuthScreenMode(true);
  showOnly(authView);
  const remembered=getRememberedAuth()||{};
  const rememberedCliente=remembered.role==="cliente"?remembered:{};
  const rememberedAdmin=remembered.role==="admin"?remembered:{};
  const footer=`<div class="auth-brand-footer"><strong>MACROSERVICE</strong><span>Inteligência Automotiva</span><small>Juruti - PA • V5.15</small></div>`;
  const clientLogin=`<div class="form-grid auth-form">
    <label>Telefone ou e-mail<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("user")}</span><input id="clienteLoginId" placeholder="Usuário" value="${esc(rememberedCliente.loginId||"")}" autocomplete="username"></div></label>
    <label>Senha<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("lock")}</span><input id="clienteSenha" type="password" placeholder="Senha" autocomplete="current-password"><button type="button" class="password-toggle" id="toggleClienteSenha" aria-label="Visualizar senha">👁</button></div></label>
    <div class="remember-forgot"><label class="remember-line"><input id="lembrarCliente" type="checkbox" ${rememberedCliente.loginId?"checked":""}> <span>Lembrar de mim</span></label><button class="text-link" id="recuperarSenhaBtn">Esqueci minha senha</button></div>
    <button class="primary-btn login-main-btn" id="entrarCliente">Entrar</button>
    <div class="auth-divider"><span>ou</span></div>
    <div id="googleOfficialButton" class="google-official-wrap"></div>
    <button type="button" class="secondary-btn" id="simularSemLogin">Simular orçamento</button><button class="create-account-btn" id="irCadastro">Criar uma conta</button>
    <div class="login-status" id="loginStatus" aria-live="polite"></div>
  </div>`;
  const clientSignup=`<div class="form-grid auth-form">
    <label>Nome completo<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("user")}</span><input id="cadNome" placeholder="Nome completo" autocomplete="name"></div></label>
    <label>Telefone / WhatsApp<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("phone")}</span><input id="cadTelefone" type="tel" placeholder="(93) 99999-9999" autocomplete="tel"></div></label>
    <label>E-mail<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("mail")}</span><input id="cadEmail" type="email" placeholder="email@exemplo.com" autocomplete="email"></div></label>
    <label>Senha<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("lock")}</span><input id="cadSenha" type="password" placeholder="Crie uma senha" autocomplete="new-password"><button type="button" class="password-toggle" id="toggleCadSenha" aria-label="Visualizar senha">👁</button></div></label>
    <label>Confirmar senha<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("lock")}</span><input id="cadSenha2" type="password" placeholder="Confirme a senha" autocomplete="new-password"><button type="button" class="password-toggle" id="toggleCadSenha2" aria-label="Visualizar senha">👁</button></div></label>
    <button class="primary-btn login-main-btn" id="cadCliente">Cadastrar e entrar</button>
    <button class="create-account-btn" id="irLogin">Já tenho uma conta</button>
  </div>`;
  const adminLogin=`<div class="form-grid auth-form">
    <label>Usuário administrador<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("user")}</span><input id="adminUser" value="${esc(rememberedAdmin.user||"admin")}" placeholder="Usuário" autocomplete="username"></div></label>
    <label>Senha<div class="input-icon-wrap"><span class="field-icon">${authFieldIcon("lock")}</span><input id="adminPass" type="password" placeholder="Senha" autocomplete="current-password"><button type="button" class="password-toggle" id="toggleAdminSenha" aria-label="Visualizar senha">👁</button></div></label>
    <div class="remember-forgot"><label class="remember-line"><input id="lembrarAdmin" type="checkbox" ${rememberedAdmin.user?"checked":""}> <span>Lembrar de mim</span></label><button class="text-link" id="recuperarAdminBtn">Ajuda de acesso</button></div>
    <button class="primary-btn login-main-btn" id="entrarAdmin">Entrar</button>
    <div class="login-status" id="loginStatus" aria-live="polite"></div>
  </div>`;
  authView.innerHTML=`<div class="auth-card login-shell">
    <div class="login-hero"><img src="icon-512.png" alt="Macroservice App" class="login-hero-logo"><h2>${mode==="cadastro"?"Criar conta":"Login"}</h2><p>Seu assistente de oficina</p></div>
    <div class="auth-tabs"><button class="auth-tab ${tab==="cliente"?"active":""}" id="tabCliente">Cliente</button><button class="auth-tab ${tab==="admin"?"active":""}" id="tabAdmin">Administrador</button></div>
    ${tab==="cliente"?(mode==="cadastro"?clientSignup:clientLogin):adminLogin}
    ${footer}
  </div>`;

  const simularSemLogin=$("#simularSemLogin");
  if(simularSemLogin) simularSemLogin.onclick=()=>{setAuthScreenMode(false);showModule("estimativa");};
  const status=(msg,error=false)=>{const el=$("#loginStatus");if(!el)return;el.textContent=msg||"";el.classList.toggle("error",!!error);};
  const bindToggle=(btnSel,inputSel)=>{const btn=$(btnSel),input=$(inputSel);if(!btn||!input)return;btn.onclick=()=>{const show=input.type==="password";input.type=show?"text":"password";btn.textContent=show?"🙈":"👁";btn.setAttribute("aria-label",show?"Ocultar senha":"Visualizar senha");};};
  const findCliente=(loginId)=>{const id=loginId.trim().toLowerCase();return store.get("macro_clientes").find(c=>String(c.telefone||"").trim().toLowerCase()===id||String(c.email||"").trim().toLowerCase()===id);};
  const rememberChoice=(role,payload,checked)=>{if(checked)setRememberedAuth({role,...payload});else if(getRememberedAuth()?.role===role)clearRememberedAuth();};
  const loginCliente=()=>{const loginId=$("#clienteLoginId").value.trim(),senha=$("#clienteSenha").value;if(!loginId||!senha)return status("Informe usuário e senha.",true);const cli=findCliente(loginId);if(!cli||String(cli.senha||"")!==senha)return status("Usuário ou senha incorretos.",true);rememberChoice("cliente",{loginId},$("#lembrarCliente").checked);setSession({role:"cliente",id:cli.id,nome:cli.nome,telefone:cli.telefone||"",email:cli.email||"",provider:cli.provider||"local"});renderHome();};
  const loginAdmin=()=>{const user=$("#adminUser").value.trim(),pass=$("#adminPass").value;if(user==="admin"&&pass==="macroservice2026"){rememberChoice("admin",{user},$("#lembrarAdmin").checked);setSession({role:"admin",nome:"Administrador"});renderHome();}else status("Usuário ou senha incorretos.",true);};

  $("#tabCliente").onclick=()=>renderAuth("cliente","login");
  $("#tabAdmin").onclick=()=>renderAuth("admin","login");

  if(tab==="cliente"&&mode==="login"){
    bindToggle("#toggleClienteSenha","#clienteSenha");
    $("#entrarCliente").onclick=loginCliente;
    $("#clienteLoginId").addEventListener("keydown",e=>{if(e.key==="Enter")$("#clienteSenha").focus();});
    $("#clienteSenha").addEventListener("keydown",e=>{if(e.key==="Enter")loginCliente();});
    $("#irCadastro").onclick=()=>renderAuth("cliente","cadastro");
    $("#recuperarSenhaBtn").onclick=()=>{
      const current=esc($("#clienteLoginId").value||"");
      openAuthModal("Recuperar senha",`<div class="form-grid"><label>Telefone ou e-mail<input id="recLogin" value="${current}" placeholder="Digite seu cadastro"></label><label>Nova senha<input id="recSenha" type="password" placeholder="Nova senha"></label><label>Confirmar nova senha<input id="recSenha2" type="password" placeholder="Repita a nova senha"></label><div class="modal-msg" id="recMsg"></div></div>`,`Atualizar senha`,close=>{const id=$("#recLogin").value.trim(),s1=$("#recSenha").value,s2=$("#recSenha2").value,msg=$("#recMsg");if(!id||!s1||!s2){msg.textContent="Preencha todos os campos.";return;}if(s1!==s2){msg.textContent="As senhas não conferem.";return;}const clientes=store.get("macro_clientes"),cli=clientes.find(c=>String(c.telefone||"").trim().toLowerCase()===id.toLowerCase()||String(c.email||"").trim().toLowerCase()===id.toLowerCase());if(!cli){msg.textContent="Cadastro não encontrado neste aparelho.";return;}cli.senha=s1;store.set("macro_clientes",clientes);close();status("Senha atualizada. Você já pode entrar.");});
    };
    renderGoogleIdentityButton();
  }

  if(tab==="cliente"&&mode==="cadastro"){
    bindToggle("#toggleCadSenha","#cadSenha");bindToggle("#toggleCadSenha2","#cadSenha2");
    $("#irLogin").onclick=()=>renderAuth("cliente","login");
    $("#cadCliente").onclick=()=>{const nome=$("#cadNome").value.trim(),telefone=$("#cadTelefone").value.trim(),email=$("#cadEmail").value.trim(),senha=$("#cadSenha").value,senha2=$("#cadSenha2").value;if(!nome||!telefone||!senha)return alert("Preencha nome, telefone e senha.");if(senha.length<4)return alert("A senha precisa ter pelo menos 4 caracteres.");if(senha!==senha2)return alert("As senhas não conferem.");const clientes=store.get("macro_clientes");if(clientes.some(c=>String(c.telefone||"").trim()===telefone||(email&&String(c.email||"").trim().toLowerCase()===email.toLowerCase())))return alert("Já existe um cadastro com este telefone ou e-mail.");const cli={id:uid(),nome,telefone,email,senha,provider:"local"};clientes.push(cli);store.set("macro_clientes",clientes);setSession({role:"cliente",id:cli.id,nome:cli.nome,telefone:cli.telefone,email:cli.email||"",provider:"local"});renderHome();};
  }

  if(tab==="admin"){
    bindToggle("#toggleAdminSenha","#adminPass");
    $("#entrarAdmin").onclick=loginAdmin;
    $("#adminPass").addEventListener("keydown",e=>{if(e.key==="Enter")loginAdmin();});
    $("#recuperarAdminBtn").onclick=()=>openAuthModal("Acesso do administrador",`<p>Enquanto o app estiver usando autenticação local, o acesso de demonstração é:</p><div class="credential-box"><span>Usuário</span><b>admin</b><span>Senha</span><b>macroservice2026</b></div><p>Quando conectarmos o banco online, essa senha fixa será removida.</p>`,`Fechar`);
  }
}

function renderHome(){
  setAuthScreenMode(false);
  const s=getSession(); if(!s)return renderAuth(); showOnly(homeView);
  const solicitacoes=store.get("macro_solicitacoes"), novas=solicitacoes.filter(x=>x.status==="pendente").length;
  const cardsAdmin=`<button class="menu-card assistant-card" data-view="assistente">
    <span class="menu-icon" aria-hidden="true">✦</span>
    <span><strong>Macro Assistente</strong><small>Orçamentos e relatórios com IA</small></span>
  </button><button class="menu-card" data-view="tabelaPrecos"><span class="menu-icon">🏷️</span><strong>Tabela de preços</strong></button><button class="menu-card" data-view="solicitacoes"><span class="menu-icon">🔔</span><strong>Serviços Solicitados</strong>${novas?`<span class="badge">${novas}</span>`:""}</button><button class="menu-card" data-view="agendamento"><span class="menu-icon">📅</span><strong>Agenda</strong></button><button class="menu-card" data-view="notaServico"><span class="menu-icon">🧾</span><strong>Nota de serviço</strong></button><button class="menu-card" data-view="orcamento"><span class="menu-icon">📄</span><strong>Orçamento Rápido</strong></button><button class="menu-card" data-view="clientes"><span class="menu-icon">👥</span><strong>Clientes</strong></button><button class="menu-card" data-view="veiculos"><span class="menu-icon">🚗</span><strong>Veículos</strong></button><button class="menu-card" data-view="servicos"><span class="menu-icon">🛠️</span><strong>Serviços</strong></button><button class="menu-card" data-view="pecas"><span class="menu-icon">⚙️</span><strong>Peças</strong></button><button class="menu-card" data-view="historico"><span class="menu-icon">🕘</span><strong>Histórico</strong></button><button class="menu-card" data-view="relatorios"><span class="menu-icon">📊</span><strong>Relatórios</strong></button><button class="menu-card" data-view="configuracoes"><span class="menu-icon">⚙️</span><strong>Configurações</strong></button>`;
  const cardsCliente=`<button class="menu-card" data-view="estimativa"><span class="menu-icon">🧮</span><strong>Simular orçamento</strong></button><button class="menu-card" data-view="solicitar"><span class="menu-icon">🛠️</span><strong>Solicitar Serviço</strong></button><button class="menu-card" data-view="meusPedidos"><span class="menu-icon">📋</span><strong>Meus Pedidos</strong></button><button class="menu-card" data-view="meusVeiculos"><span class="menu-icon">🚗</span><strong>Meus Veículos</strong></button><button class="menu-card" data-view="meusOrcamentos"><span class="menu-icon">📄</span><strong>Meus Orçamentos</strong></button>`;
  homeView.innerHTML=`<div class="profile-strip"><div><strong>${s.role==="admin"?"Administrador":"Olá, "+esc(s.nome)+"!"}</strong><br><small>${s.role==="admin"?"Painel administrativo · V5.15":"Área do cliente"}</small></div><button class="link-btn" id="logoutBtn">Sair</button></div><div class="welcome"><h2>${s.role==="admin"?"Painel da Oficina":"Bem-vindo! 👋"}</h2><p>${s.role==="admin"?"Controle de solicitações, agenda e orçamento.":"Solicite serviços e acompanhe seus pedidos."}</p></div><div class="dashboard-grid">${s.role==="admin"?cardsAdmin:cardsCliente}</div>`;
  $("#logoutBtn").onclick=()=>{clearSession();renderAuth();}; $$(".menu-card").forEach(b=>b.onclick=()=>showModule(b.dataset.view));
}

function showModule(view){showOnly(moduleView);render(view);} $("#backBtn").onclick=()=>renderHome();
function render(view){$("#backBtn").onclick=()=>renderHome();const map={notaServico:["Nova nota de serviço","Peças, serviços e pagamento",montarNota],tabelaPrecos:["Tabela de preços","Serviços, mão de obra e peças",renderTabelaPrecos],estimativa:["Simular orçamento","Preços da oficina",renderEstimativa],assistente:["Macro Assistente","Orçamentos e relatórios de manutenção",renderMacroAssistente],solicitar:["Solicitar Serviço","Escolha veículo, serviço, data e horário",renderSolicitar],meusPedidos:["Meus Pedidos","Acompanhe suas solicitações",renderMeusPedidos],meusVeiculos:["Meus Veículos","Cadastre os veículos que você utiliza",renderMeusVeiculos],meusOrcamentos:["Meus Orçamentos","Orçamentos vinculados ao seu cadastro",renderMeusOrcamentos],solicitacoes:["Serviços Solicitados","Solicitações recebidas dos clientes",renderSolicitacoesAdmin],agendamento:["Agenda","Horários reservados e disponíveis",renderAgendaAdmin],orcamento:["Orçamento Rápido","Cliente, veículo, serviços e peças",renderOrcamento],clientes:["Clientes","Cadastro e consulta de clientes",renderClientes],veiculos:["Veículos","Cadastro dos veículos atendidos",renderVeiculos],servicos:["Serviços","Serviços organizados por sistema",renderServicos],pecas:["Peças","Biblioteca mecânica e elétrica",renderPecas],historico:["Histórico / OS","Orçamentos, manutenção e impressão",renderHistorico],relatorios:["Relatórios","Visão geral da oficina",renderRelatorios],configuracoes:["Configurações","Dados e regras da Macroservice",renderConfig]};const item=map[view]||map.solicitar;moduleTitle.textContent=item[0];moduleSubtitle.textContent=item[1];item[2]();}

function marcaOptions(selected=""){return `<option value="">Selecione</option>`+MARCAS.map(m=>`<option ${m===selected?"selected":""}>${esc(m)}</option>`).join("");}
function modeloOptions(marca,selected=""){const rows=VEHICLE_LIBRARY[marca]||[];return `<option value="">Selecione</option>`+rows.map(m=>`<option ${m===selected?"selected":""}>${esc(m)}</option>`).join("")+`<option value="Outro modelo">Outro modelo</option>`;}
function bindMarcaModelo(marcaSel,modeloSel){const draw=()=>{const atual=modeloSel.value;modeloSel.innerHTML=modeloOptions(marcaSel.value,atual);};marcaSel.onchange=draw;draw();}


// V5.11 — catálogo dinâmico FIPE/BrasilAPI para versões, motores e anos.
const FIPE_API_BASES=["https://brasilapi.com.br/api","https://brasilapi.com.br"];
function normalizeCatalogText(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");}
function fipeCacheKey(path){return "macro_fipe_cache_"+path.replace(/[^a-z0-9]/gi,"_");}
async function fipeRequest(path,ttlMs=1000*60*60*24*7){
  const key=fipeCacheKey(path),cached=store.get(key,null);
  if(cached?.at&&Date.now()-cached.at<ttlMs&&cached.data)return cached.data;
  let lastErr=null;
  for(const base of FIPE_API_BASES){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
    try{
      const res=await fetch(base+path,{headers:{Accept:"application/json"},signal:controller.signal});
      if(!res.ok)throw new Error("FIPE_HTTP_"+res.status);
      const data=await res.json();
      store.set(key,{at:Date.now(),data});
      clearTimeout(timer);return data;
    }catch(err){lastErr=err;clearTimeout(timer);}
  }
  if(cached?.data)return cached.data;
  throw lastErr||new Error("FIPE_OFFLINE");
}
async function fipeBrands(){const d=await fipeRequest("/fipe/marcas/v1/carros");return Array.isArray(d)?d:[];}
async function findFipeBrand(marca){
  const brands=await fipeBrands(),wanted=normalizeCatalogText(marca);
  const aliases={
    volkswagen:["volkswagen","vwvolkswagen","vw"],chevrolet:["chevrolet","gmchevrolet","gm"],
    "mercedesbenz":["mercedesbenz"],"caoachery":["caoachery","chery"],
    "landrover":["landrover"],"ram":["ram"],"gwm":["gwm","greatwall"]
  };
  const tries=[wanted,...(aliases[wanted]||[])];
  return brands.find(b=>tries.includes(normalizeCatalogText(b.nome))) ||
    brands.find(b=>tries.some(t=>normalizeCatalogText(b.nome).includes(t)||t.includes(normalizeCatalogText(b.nome))));
}
async function fipeModelsForBrand(marca){
  const brand=await findFipeBrand(marca);if(!brand)return {brand:null,models:[]};
  const d=await fipeRequest(`/fipe/veiculos/v1/carros/${encodeURIComponent(brand.valor)}`);
  return {brand,models:Array.isArray(d)?d:[]};
}
async function fipeYearsForModel(brandCode,modelCode){
  const d=await fipeRequest(`/fipe/anos/v1/carros/${encodeURIComponent(brandCode)}/${encodeURIComponent(modelCode)}`);
  return Array.isArray(d)?d:[];
}
async function fipeDetails(brandCode,modelCode,yearCode){
  return await fipeRequest(`/fipe/detalhes/v1/carros/${encodeURIComponent(brandCode)}/${encodeURIComponent(modelCode)}/${encodeURIComponent(yearCode)}`,1000*60*60*24);
}
function fipeVersionsForBase(models,baseModel){
  const base=normalizeCatalogText(baseModel);if(!base)return models;
  const exact=models.filter(x=>normalizeCatalogText(x.modelo).startsWith(base));
  if(exact.length)return exact;
  const contains=models.filter(x=>normalizeCatalogText(x.modelo).includes(base));
  return contains.length?contains:models;
}
function parseMoneyBR(v){
  const raw=String(v||"").replace(/[^0-9,.-]/g,"").replace(/\./g,"").replace(",",".");
  const n=Number(raw);return Number.isFinite(n)?n:0;
}

function renderMeusVeiculos(){
  const sess=getSession();let veiculos=store.get("macro_veiculos"),meus=veiculos.filter(v=>v.clienteId===sess.id);
  moduleContent.innerHTML=`<details class="vehicle-add-panel"><summary>＋ Cadastrar novo veículo</summary><div class="form-grid vehicle-form">${vehicleFields("meu")}
  <button class="primary-btn" id="saveMeuVeiculo">Salvar veículo</button></div></details>
  <div class="section-list">${meus.length?meus.map(v=>`<div class="list-card vehicle-card"><div><strong>${esc(v.marca)} ${esc(v.modelo)} ${esc(v.versao||"")}</strong><span class="muted">${esc(v.ano||[v.anoFabricacao,v.anoModelo].filter(Boolean).join("/"))} ${esc(v.motor||"")} ${v.codigoMotor?`• ${esc(v.codigoMotor)}`:""} ${v.placa?`• ${esc(v.placa)}`:""}</span></div><div class="actions"><button class="secondary-btn" data-vehicle-catalog="${v.id}" data-return="meusVeiculos">Abrir catálogo</button></div></div>`).join(""):`<div class="empty">Nenhum veículo cadastrado.</div>`}</div>`;
  bindVehicleFields("meu");bindPlateLookup("meu");
  $("#saveMeuVeiculo").onclick=()=>{const data=readVehicleFields("meu");if(!data.marca||!data.modelo)return alert("Informe marca e modelo.");if(data.placa&&veiculos.some(v=>v.placa===data.placa))return alert("Esta placa já está cadastrada.");veiculos.push({id:uid(),clienteId:sess.id,...data});store.set("macro_veiculos",veiculos);renderMeusVeiculos();};
  $$('[data-vehicle-catalog]').forEach(b=>b.onclick=()=>renderVehicleCatalog(Number(b.dataset.vehicleCatalog),b.dataset.return));
}

function overlaps(aStart,aDur,bStart,bDur){const toM=t=>{const[h,m]=t.split(":").map(Number);return h*60+m};const as=toM(aStart),ae=as+aDur*60,bs=toM(bStart),be=bs+bDur*60;return as<be&&bs<ae;}
function slotBusy(date,time,duration,ignoreId=null){const reqs=store.get("macro_solicitacoes").filter(r=>r.id!==ignoreId&&r.data===date&&["pendente","aceito"].includes(r.status));return reqs.some(r=>overlaps(time,duration,r.hora,Number(r.tempo||1)));}
function serviceSubcategories(cat){return Object.keys(SERVICE_CATALOG[cat]||{});}
function servicesBy(cat,sub){return servicosDisponiveis().filter(s=>(!cat||s.tipo===cat)&&(!sub||s.subcategoria===sub));}
function partSubcategories(cat){return Object.keys(PART_CATALOG[cat]||{});}
function partsBy(cat,sub){return pecasDisponiveis().filter(p=>(!cat||p.categoria===cat)&&(!sub||p.subcategoria===sub));}
function simpleOptions(rows,labelFn){return `<option value="">Selecione</option>`+rows.map(r=>`<option value="${r.id}">${esc(labelFn(r))}</option>`).join("");}

function renderSolicitar(){const s=getSession(),veiculos=store.get("macro_veiculos").filter(v=>v.clienteId===s.id);moduleContent.innerHTML=`<button class="secondary-btn" id="simAntesPedido">Simular orçamento</button><div class="form-grid"><label>Veículo<select id="solVeiculo"><option value="">Selecione</option>${veiculos.map(v=>`<option value="${v.id}">${esc(v.marca)} ${esc(v.modelo)}${v.placa?" - "+esc(v.placa):""}</option>`).join("")}</select></label><label>Sistema / categoria<select id="solTipo">${marcaOptions().replace(MARCAS.map(()=>"").join(""),"")}<option value="">Selecione</option>${TIPOS.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label><label>Grupo do serviço<select id="solSub"><option value="">Selecione a categoria</option></select></label><label>Serviço<select id="solServico"><option value="">Selecione o grupo</option></select></label><label>Data<input id="solData" type="date"></label><div><label>Horários disponíveis</label><div class="slot-grid" id="slotGrid"></div></div><label>Observações<textarea id="solObs" placeholder="Descreva o problema ou serviço desejado"></textarea></label><button class="primary-btn" id="enviarSolicitacao">Enviar solicitação</button>${!veiculos.length?`<div class="notice">Cadastre primeiro um veículo em “Meus Veículos”.</div>`:""}</div>`;
  $("#simAntesPedido").onclick=()=>showModule("estimativa");
  // corrige opções da categoria sem alterar o visual
  $("#solTipo").innerHTML=`<option value="">Selecione</option>${TIPOS.map(t=>`<option>${esc(t)}</option>`).join("")}`;
  let selectedSlot="";const fillSub=()=>{$("#solSub").innerHTML=`<option value="">Selecione</option>${serviceSubcategories($("#solTipo").value).map(x=>`<option>${esc(x)}</option>`).join("")}`;$("#solServico").innerHTML=`<option value="">Selecione o grupo</option>`;drawSlots();};const fillSrv=()=>{$("#solServico").innerHTML=simpleOptions(servicesBy($("#solTipo").value,$("#solSub").value),x=>`${x.nome} • ${x.tempo} h`);drawSlots();};
  function drawSlots(){selectedSlot="";const data=$("#solData").value,srv=servicosDisponiveis().find(x=>String(x.id)===$("#solServico").value),dur=Number(srv?.tempo||1);$("#slotGrid").innerHTML=SLOTS.map(t=>{const busy=data?slotBusy(data,t,dur):false;return `<button type="button" class="slot ${busy?"busy":""}" data-time="${t}" ${busy?"disabled":""}>${t}</button>`;}).join("");$$("#slotGrid .slot:not(.busy)").forEach(btn=>btn.onclick=()=>{$$("#slotGrid .slot").forEach(x=>x.classList.remove("selected"));btn.classList.add("selected");selectedSlot=btn.dataset.time;});}
  $("#solTipo").onchange=fillSub;$("#solSub").onchange=fillSrv;$("#solData").onchange=drawSlots;$("#solServico").onchange=drawSlots;drawSlots();
  $("#enviarSolicitacao").onclick=()=>{const veiculo=veiculos.find(v=>String(v.id)===$("#solVeiculo").value),servico=servicosDisponiveis().find(x=>String(x.id)===$("#solServico").value);if(!veiculo||!servico||!$("#solData").value||!selectedSlot)return alert("Selecione veículo, categoria, serviço, data e horário.");const tempo=Number(servico.tempo||1);if(slotBusy($("#solData").value,selectedSlot,tempo))return alert("Esse horário acabou de ficar indisponível. Escolha outro.");const reqs=store.get("macro_solicitacoes");reqs.unshift({id:uid(),clienteId:s.id,cliente:s.nome,telefone:s.telefone,veiculoId:veiculo.id,veiculo:`${veiculo.marca} ${veiculo.modelo}`,tipo:servico.tipo,subcategoria:servico.subcategoria||"",servico:servico.nome,valorEstimado:Number(servico.valor||0),tempo,data:$("#solData").value,hora:selectedSlot,obs:$("#solObs").value.trim(),status:"pendente",criadoEm:new Date().toLocaleString("pt-BR")});store.set("macro_solicitacoes",reqs);alert("Solicitação enviada. O horário ficou reservado enquanto aguarda análise.");renderMeusPedidos();};
}

function renderMeusPedidos(){const s=getSession(),rows=store.get("macro_solicitacoes").filter(r=>r.clienteId===s.id);moduleContent.innerHTML=`<div class="section-list">${rows.length?rows.map(r=>`<div class="list-card"><div class="split"><strong>${esc(r.servico)}</strong><span class="status status-${r.status}">${esc(r.status.toUpperCase())}</span></div><div>${esc(r.veiculo)}</div><span class="muted">${esc(r.data)} às ${esc(r.hora)} • ${r.tempo} h</span>${r.obs?`<div class="muted" style="margin-top:6px">${esc(r.obs)}</div>`:""}</div>`).join(""):`<div class="empty">Nenhuma solicitação enviada.</div>`}</div>`;}
function renderSolicitacoesAdmin(){let rows=store.get("macro_solicitacoes");moduleContent.innerHTML=`<div class="section-list">${rows.length?rows.map(r=>`<div class="list-card"><div class="split"><strong>${esc(r.cliente)}</strong><span class="status status-${r.status}">${esc(r.status.toUpperCase())}</span></div><div>${esc(r.veiculo)}</div><div><b>${esc(r.servico)}</b> • ${esc(r.tipo)}${r.subcategoria?" / "+esc(r.subcategoria):""}</div><span class="muted">${esc(r.data)} às ${esc(r.hora)} • ${r.tempo} h • ${esc(r.telefone||"")}</span>${r.obs?`<div class="muted" style="margin-top:6px">${esc(r.obs)}</div>`:""}${r.status==="pendente"?`<div class="actions"><button class="primary-btn" data-accept="${r.id}">Aceitar</button><button class="danger-btn" data-reject="${r.id}">Recusar</button></div>`:""}${r.status==="aceito"?`<div class="actions"><button class="secondary-btn" data-done="${r.id}">Concluir</button></div>`:""}</div>`).join(""):`<div class="empty">Nenhuma solicitação recebida.</div>`}</div>`;$$('[data-accept]').forEach(b=>b.onclick=()=>updateReq(Number(b.dataset.accept),"aceito"));$$('[data-reject]').forEach(b=>b.onclick=()=>updateReq(Number(b.dataset.reject),"recusado"));$$('[data-done]').forEach(b=>b.onclick=()=>updateReq(Number(b.dataset.done),"concluido"));}
function updateReq(id,status){const rows=store.get("macro_solicitacoes"),r=rows.find(x=>x.id===id);if(r)r.status=status;store.set("macro_solicitacoes",rows);renderSolicitacoesAdmin();}
function renderAgendaAdmin(){const rows=store.get("macro_solicitacoes").filter(r=>["pendente","aceito"].includes(r.status)).sort((a,b)=>(a.data+a.hora).localeCompare(b.data+b.hora));moduleContent.innerHTML=`<div class="section-list">${rows.length?rows.map(r=>`<div class="list-card"><div class="split"><strong>${esc(r.data)} • ${esc(r.hora)}</strong><span class="status status-${r.status}">${esc(r.status)}</span></div><div>${esc(r.cliente)} — ${esc(r.veiculo)}</div><span class="muted">${esc(r.servico)} • ${r.tempo} h</span></div>`).join(""):`<div class="empty">Nenhum horário reservado.</div>`}</div>`;}
function renderClientes(){const rows=store.get("macro_clientes");moduleContent.innerHTML=`<div class="section-list">${rows.length?rows.map(c=>`<div class="list-card"><strong>${esc(c.nome)}</strong><span class="muted">${esc(c.telefone||"Sem telefone")}</span></div>`).join(""):`<div class="empty">Nenhum cliente cadastrado.</div>`}</div>`;}
function renderVeiculos(){
  const rows=store.get("macro_veiculos"),clientes=store.get("macro_clientes");
  moduleContent.innerHTML=`<details class="vehicle-add-panel"><summary>＋ Cadastrar veículo na oficina</summary><div class="form-grid vehicle-form"><label>Cliente<select id="admCliente"><option value="">Sem vínculo</option>${clientes.map(c=>`<option value="${c.id}">${esc(c.nome)}</option>`).join("")}</select></label>${vehicleFields("adm")}<button class="primary-btn" id="saveAdmVehicle">Salvar veículo</button></div></details>
  <div class="section-list">${rows.length?rows.map(v=>{const cli=clientes.find(c=>c.id===v.clienteId);return `<div class="list-card vehicle-card"><div><strong>${esc(v.marca)} ${esc(v.modelo)} ${esc(v.versao||"")}</strong><span class="muted">${esc(v.ano||[v.anoFabricacao,v.anoModelo].filter(Boolean).join("/"))} ${esc(v.motor||"")} ${v.codigoMotor?`• ${esc(v.codigoMotor)}`:""} ${v.placa?`• ${esc(v.placa)}`:""}</span>${cli?`<span class="muted">Cliente: ${esc(cli.nome)}</span>`:""}</div><div class="actions"><button class="secondary-btn" data-vehicle-catalog="${v.id}" data-return="veiculos">Abrir catálogo</button></div></div>`;}).join(""):`<div class="empty">Nenhum veículo cadastrado.</div>`}</div>`;
  bindVehicleFields("adm");bindPlateLookup("adm");
  $("#saveAdmVehicle").onclick=()=>{const all=store.get("macro_veiculos"),data=readVehicleFields("adm");if(!data.marca||!data.modelo)return alert("Informe marca e modelo.");if(data.placa&&all.some(v=>v.placa===data.placa))return alert("Esta placa já está cadastrada.");all.push({id:uid(),clienteId:Number($("#admCliente").value)||null,...data});store.set("macro_veiculos",all);renderVeiculos();};
  $$('[data-vehicle-catalog]').forEach(b=>b.onclick=()=>renderVehicleCatalog(Number(b.dataset.vehicleCatalog),b.dataset.return));
}
function renderVehicleCatalog(id,returnView="veiculos"){
  const all=store.get("macro_veiculos"),v=all.find(x=>x.id===id);if(!v)return render(returnView);
  showOnly(moduleView);moduleTitle.textContent=`${v.marca} ${v.modelo}`;moduleSubtitle.textContent="Catálogo técnico do veículo";
  const hist=store.get("macro_historico").filter(h=>(v.placa&&h.placa===v.placa)||(!v.placa&&h.veiculo===`${v.marca} ${v.modelo}`));
  const vinPreferencial=v.vinAutel||v.chassi||"";
  moduleContent.innerHTML=`<div class="vehicle-tech-card"><div class="vehicle-tech-head"><div><strong>${esc(v.marca)} ${esc(v.modelo)} ${esc(v.versao||"")}</strong><span>${esc(v.ano||"")} ${esc(v.motor||"")}</span></div><span class="plate-chip">${esc(v.placa||"SEM PLACA")}</span></div><div class="vehicle-spec-grid"><span><b>Motor</b>${esc(v.motor||"—")}</span><span><b>Código motor</b>${esc(v.codigoMotor||"—")}</span><span><b>Cilindrada</b>${esc(v.cilindradas?(v.cilindradas+" cm³"):"—")}</span><span><b>Potência</b>${esc(v.potenciaCv?(v.potenciaCv+" cv"):"—")}</span><span><b>Combustível</b>${esc(v.combustivel||"—")}</span><span><b>Câmbio</b>${esc(v.cambio||"—")}</span><span><b>VIN Autel</b>${esc(v.vinAutel||"—")}</span><span><b>Chassi parcial</b>${esc(v.chassi||"—")}</span><span><b>FIPE</b>${esc(v.fipe||"—")}</span><span><b>Valor FIPE</b>${v.fipeValor?money(v.fipeValor):"—"}</span><span><b>Referência</b>${esc(v.fipeReferencia||"—")}</span><span><b>Cor</b>${esc(v.cor||"—")}</span></div><div class="notice">Identificação prioritária para cotação: <b>${esc(vinPreferencial||"VIN ainda não informado")}</b>. Para aplicação exata da peça, confirme VIN completo, código do motor e/ou código OEM.</div></div>
  <div class="catalog-section"><h3>🔎 Identificação pelo Autel DS900BT</h3><div class="form-grid"><label>VIN completo (AutoVIN)<input id="catalogAutelVin" maxlength="17" value="${esc(v.vinAutel||"")}" placeholder="Cole o VIN lido pelo scanner"></label><button class="secondary-btn" id="saveCatalogAutelVin">Salvar VIN do Autel</button><div class="notice">A consulta por placa pode retornar chassi mascarado. O VIN completo lido pelo AutoVIN do Autel fica salvo como referência prioritária para peças e diagnóstico.</div></div></div>
  <div class="catalog-section"><h3>🔩 Peças / cotação</h3><input id="vehPartSearch" class="catalog-search" placeholder="Buscar peça: pivô, bomba, sensor, filtro..."><div id="vehPartList" class="section-list"></div></div>
  <div class="catalog-section"><h3>🛠️ Serviços / procedimentos</h3><input id="vehSrvSearch" class="catalog-search" placeholder="Buscar serviço ou ferramenta..."><div id="vehSrvList" class="section-list"></div></div>
  <div class="catalog-section"><h3>🕘 Histórico deste veículo</h3><div class="section-list">${hist.length?hist.slice(0,20).map(h=>`<div class="list-card"><strong>${esc(h.tipoDocumento||"Registro")}</strong><span class="muted">${esc(h.data||"")} • ${money(h.total||0)}</span></div>`).join(""):`<div class="empty">Ainda não há documentos vinculados a este veículo.</div>`}</div></div>`;
  $("#backBtn").onclick=()=>render(returnView);
  $("#catalogAutelVin").oninput=e=>e.target.value=String(e.target.value||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,17);
  $("#saveCatalogAutelVin").onclick=()=>{const vin=$("#catalogAutelVin").value.trim().toUpperCase();if(vin&&vin.length<11)return alert("Confira o VIN informado.");const row=all.find(x=>x.id===id);if(row){row.vinAutel=vin;row.vinFonte=vin?"Autel DS900BT":"";row.vinAtualizadoEm=vin?new Date().toLocaleString("pt-BR"):"";store.set("macro_veiculos",all);alert("VIN do Autel salvo.");renderVehicleCatalog(id,returnView);}};
  const partDraw=()=>{const q=$("#vehPartSearch").value.trim().toLowerCase();const terms=`${v.marca} ${v.modelo} ${v.versao||""} ${v.motor||""} ${v.codigoMotor||""} ${v.vinAutel||""}`.toLowerCase();let parts=pecasDisponiveis().filter(p=>!q||`${p.nome} ${p.categoria||""} ${p.subcategoria||""} ${p.aplicacao||""}`.toLowerCase().includes(q));if(!q)parts=parts.filter(p=>p.aplicacao&&terms.split(/\s+/).some(t=>t.length>2&&String(p.aplicacao).toLowerCase().includes(t)));$("#vehPartList").innerHTML=parts.length?parts.slice(0,35).map(p=>{const app=String(p.aplicacao||"");const compatible=app&&terms.split(/\s+/).some(t=>t.length>2&&app.toLowerCase().includes(t));return `<div class="list-card"><div class="split"><div><strong>${esc(p.nome)}</strong><span class="muted">${esc(p.categoria||"")} • ${esc(p.subcategoria||"")}</span></div><b>${p.valor?money(p.valor):"—"}</b></div>${app?`<span class="muted">Aplicação cadastrada: ${esc(app)}</span>`:""}<span class="compat-chip ${compatible?"match":"check"}">${compatible?"Possível correspondência":"Confirmar pelo VIN/OEM"}</span></div>`;}).join(""):`<div class="empty">Digite o nome da peça para pesquisar. A biblioteca é genérica; confirme aplicação pelo VIN/OEM.</div>`;};
  const srvDraw=()=>{const q=$("#vehSrvSearch").value.trim().toLowerCase();if(!q){$("#vehSrvList").innerHTML=`<div class="empty">Digite o serviço, sistema ou ferramenta para pesquisar.</div>`;return;}const rows=servicosDisponiveis().filter(s=>{const pr=getServiceProcedure(s);return `${s.nome} ${s.tipo} ${s.subcategoria||""} ${pr.tools.join(" ")} ${pr.steps.join(" ")}`.toLowerCase().includes(q);});$("#vehSrvList").innerHTML=rows.length?rows.slice(0,30).map(s=>`<div class="list-card service-result-card"><div><strong>${esc(s.nome)}</strong><span class="muted">${esc(s.tipo)} • ${esc(s.subcategoria||"")} • ⏱ ${s.tempo} h</span></div><button class="secondary-btn" data-proc="${s.id}">Procedimento</button></div>`).join(""):`<div class="empty">Nenhum serviço encontrado.</div>`;$$('[data-proc]').forEach(b=>b.onclick=()=>openServiceProcedure(servicosDisponiveis().find(s=>String(s.id)===b.dataset.proc)));};
  $("#vehPartSearch").oninput=partDraw;$("#vehSrvSearch").oninput=srvDraw;partDraw();srvDraw();
}


function renderServicos(){
  moduleContent.innerHTML=`<div class="form-grid service-search-panel"><label>Pesquisar serviço<input id="srvBusca" placeholder="Ex.: alternador, compressão, amortecedor, multímetro..."></label><div class="two-cols"><label>Categoria / sistema<select id="srvFiltroCat"><option value="">Todas</option>${TIPOS.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label><label>Grupo<select id="srvFiltroSub"><option value="">Todos</option></select></label></div><div class="notice">A lista não fica mais aberta inteira. Digite na busca ou escolha Categoria → Grupo. A busca também encontra serviços pelas ferramentas e etapas do procedimento.</div></div>
  <div class="section-list" id="srvLista"><div class="empty">Pesquise um serviço para visualizar os resultados.</div></div>
  <details class="service-custom-details"><summary>＋ Cadastrar serviço personalizado</summary><div class="form-grid"><label>Novo serviço personalizado<input id="srvNome"></label><label>Tipo<select id="srvTipo">${TIPOS.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label><label>Grupo<input id="srvSub" placeholder="Ex.: Diagnóstico / testes"></label><label>Mão de obra (R$)<input id="srvValor" type="number" step="0.01"></label><label>Tempo estimado (h)<input id="srvTempo" type="number" step="0.5"></label><button class="primary-btn" id="saveSrv">Salvar serviço personalizado</button></div></details>`;
  const drawSubs=()=>{$("#srvFiltroSub").innerHTML=`<option value="">Todos</option>${serviceSubcategories($("#srvFiltroCat").value).map(x=>`<option>${esc(x)}</option>`).join("")}`;draw();};
  const draw=()=>{const q=$("#srvBusca").value.trim().toLowerCase(),cat=$("#srvFiltroCat").value,sub=$("#srvFiltroSub").value,active=q||cat||sub;if(!active){$("#srvLista").innerHTML=`<div class="empty">Pesquise um serviço ou selecione uma categoria.</div>`;return;}let rows=servicosDisponiveis().filter(s=>{if(cat&&s.tipo!==cat)return false;if(sub&&s.subcategoria!==sub)return false;if(!q)return true;const pr=getServiceProcedure(s),hay=`${s.nome} ${s.tipo} ${s.subcategoria||""} ${pr.tools.join(" ")} ${pr.steps.join(" ")}`.toLowerCase();return hay.includes(q);});$("#srvLista").innerHTML=rows.length?rows.slice(0,40).map(s=>`<div class="list-card service-result-card"><div><strong>${esc(s.nome)}</strong><span class="muted">${esc(s.tipo||"")} • ${esc(s.subcategoria||"")} • ⏱ ${s.tempo} h</span>${s.valor?`<span class="service-price">${money(s.valor)}</span>`:""}</div><button class="secondary-btn" data-proc="${s.id}">Ver procedimento</button></div>`).join("")+(rows.length>40?`<div class="notice">${rows.length} resultados. Refine a busca para reduzir a lista.</div>`:""):`<div class="empty">Nenhum serviço encontrado.</div>`;$$('[data-proc]').forEach(b=>b.onclick=()=>openServiceProcedure(servicosDisponiveis().find(s=>String(s.id)===b.dataset.proc)));};
  $("#srvFiltroCat").onchange=drawSubs;$("#srvFiltroSub").onchange=draw;$("#srvBusca").oninput=draw;
  $("#saveSrv").onclick=()=>{const nome=$("#srvNome").value.trim();if(!nome)return alert("Informe o serviço.");const r=customServices();r.push({id:uid(),nome,tipo:$("#srvTipo").value,subcategoria:$("#srvSub").value.trim()||"Outros",valor:Number($("#srvValor").value||0),tempo:Number($("#srvTempo").value||1),catalogo:false});store.set("macro_servicos_custom",r);renderServicos();};
}


function renderPecas(){moduleContent.innerHTML=`<div class="form-grid"><label>Sistema da peça<select id="pecFiltroCat"><option value="">Todos</option>${PART_CATEGORIES.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label><label>Grupo<select id="pecFiltroSub"><option value="">Todos</option></select></label><label>Pesquisar peça<input id="pecBusca" placeholder="Ex.: bobina, pivô, alternador, bico"></label><div class="notice">Biblioteca geral mecânica e elétrica. A aplicação exata deve ser confirmada pelo veículo/chassi e código da peça.</div><label>Nova peça personalizada<input id="pecNome"></label><label>Categoria<input id="pecCat" placeholder="Ex.: Suspensão"></label><label>Grupo<input id="pecSub" placeholder="Ex.: Dianteira"></label><label>Valor estimado (R$)<input id="pecValor" type="number" step="0.01"></label><label>Aplicação<input id="pecAplicacao" placeholder="Ex.: Gol G6 1.0 2013"></label><button class="primary-btn" id="savePec">Salvar peça personalizada</button></div><div class="section-list" id="pecLista"></div>`;
  const drawSubs=()=>{$("#pecFiltroSub").innerHTML=`<option value="">Todos</option>${partSubcategories($("#pecFiltroCat").value).map(x=>`<option>${esc(x)}</option>`).join("")}`;draw();};
  const draw=()=>{const q=$("#pecBusca").value.trim().toLowerCase(),cat=$("#pecFiltroCat").value,sub=$("#pecFiltroSub").value;let rows=pecasDisponiveis().filter(p=>(!cat||p.categoria===cat)&&(!sub||p.subcategoria===sub)&&(!q||`${p.nome} ${p.categoria||""} ${p.subcategoria||""}`.toLowerCase().includes(q)));$("#pecLista").innerHTML=rows.length?rows.slice(0,250).map(p=>`<div class="list-card split"><div><strong>${esc(p.nome)}</strong><span class="muted">${esc(p.categoria||"")} • ${esc(p.subcategoria||"")}</span></div><b>${p.valor?money(p.valor):"—"}</b></div>`).join(""):`<div class="empty">Nenhuma peça encontrada.</div>`;};
  $("#pecFiltroCat").onchange=drawSubs;$("#pecFiltroSub").onchange=draw;$("#pecBusca").oninput=draw;draw();
  $("#savePec").onclick=()=>{const nome=$("#pecNome").value.trim();if(!nome)return alert("Informe a peça.");const r=customParts();r.push({id:uid(),nome,categoria:$("#pecCat").value.trim()||"Personalizada",subcategoria:$("#pecSub").value.trim()||"Outros",valor:Number($("#pecValor").value||0),aplicacao:$("#pecAplicacao").value.trim(),catalogo:false});store.set("macro_pecas_custom",r);renderPecas();};
}

function renderOrcamento(){
  const clientes=store.get("macro_clientes"),todosSrv=servicosDisponiveis(),todasPec=pecasDisponiveis();
  let fipeState={brandCode:"",modelCode:"",yearCode:"",details:null,versionLabel:""};
  moduleContent.innerHTML=`<div class="form-grid">
    <label>Cliente<select id="orcCliente">${simpleOptions(clientes,c=>c.nome)}</select></label>
    <label>Marca<select id="orcMarca">${marcaOptions()}</select></label>
    <label>Modelo<select id="orcModelo"><option value="">Selecione a marca</option></select></label>
    <label>Versão / motor (FIPE)<select id="orcVersaoFipe" disabled><option value="">Selecione marca e modelo</option></select></label>
    <label>Ano / combustível (FIPE)<select id="orcAnoFipe" disabled><option value="">Selecione a versão</option></select></label>
    <div class="fipe-status" id="orcFipeStatus">A lista FIPE será carregada quando você escolher marca e modelo. Sem internet, digite a versão/motor manualmente.</div>
    <div class="two-cols"><label>Versão / motor selecionado<input id="orcMotor" placeholder="Ex.: Working 1.4 Fire"></label><label>Código FIPE<input id="orcFipeCode" placeholder="Preenchido automaticamente"></label></div>
    <label>Ano do modelo<input id="orcAnoManual" inputmode="numeric" maxlength="4" placeholder="Ex.: 2014"></label>
    <label>Placa<input id="orcPlaca" placeholder="ABC1D23"></label>
    ${painelAssistenteOrc(todosSrv)}
    <section class="form-grid report-panel"><label>Preços aprovados da oficina<select id="orcDaTabela"><option value="">Selecione um item</option>${opcoesDosItens(tabelaOficina())}</select></label>
    <button type="button" id="addAprovadoOrc" class="secondary-btn">Adicionar da tabela de preços</button></section>
    <label>Categoria do serviço<select id="orcTipo"><option value="">Selecione</option>${TIPOS.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label>
    <label>Grupo do serviço<select id="orcSub"><option value="">Selecione a categoria</option></select></label>
    <label>Serviço<select id="orcServico"><option value="">Selecione o grupo</option></select></label><button class="secondary-btn" id="addSrv">Adicionar serviço</button>
    <label>Categoria da peça<select id="orcPecCat"><option value="">Selecione</option>${PART_CATEGORIES.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label>
    <label>Grupo da peça<select id="orcPecSub"><option value="">Selecione a categoria</option></select></label>
    <label>Peça<select id="orcPeca"><option value="">Selecione o grupo</option></select></label><button class="secondary-btn" id="addPec">Adicionar peça</button>
    <div id="orcItens" class="section-list"></div><div class="total-box"><div>Mão de obra: <b id="totMO">R$ 0,00</b></div><div>Peças: <b id="totP">R$ 0,00</b></div><div>Tempo: <b id="totT">0 h</b></div><div class="total" id="totG">R$ 0,00</div></div>
    <label>Observações do orçamento<textarea id="orcObs" placeholder="Condições, validade, recomendações..."></textarea></label><button class="primary-btn" id="saveOrc">Salvar orçamento</button></div>`;

  bindMarcaModelo($("#orcMarca"),$("#orcModelo"));
  $("#orcPlaca").oninput=e=>e.target.value=normalizePlate(e.target.value);
  const status=(msg,kind="")=>{const el=$("#orcFipeStatus");el.textContent=msg;el.className="fipe-status"+(kind?" "+kind:"");};
  const resetFipe=()=>{fipeState={brandCode:"",modelCode:"",yearCode:"",details:null,versionLabel:""};$("#orcVersaoFipe").innerHTML='<option value="">Selecione marca e modelo</option>';$("#orcVersaoFipe").disabled=true;$("#orcAnoFipe").innerHTML='<option value="">Selecione a versão</option>';$("#orcAnoFipe").disabled=true;$("#orcFipeCode").value="";};
  const statusEl = $("#orcFipeStatus");
  let revisaoFipe = 0;
  const fipeAtual = n => n === revisaoFipe && statusEl.isConnected;
  const loadVersions=async()=>{
    const revisao = ++revisaoFipe;
    $("#orcMotor").value = $("#orcAnoManual").value = "";
    resetFipe();const marca=$("#orcMarca").value,modelo=$("#orcModelo").value;if(!marca||!modelo)return;
    status("Consultando versões e motores na FIPE...");
    try{
      const {brand,models}=await fipeModelsForBrand(marca);if(!fipeAtual(revisao))return; if(!brand||!models.length)throw new Error("MARCA_FIPE_NAO_ENCONTRADA");
      fipeState.brandCode=String(brand.valor||"");
      const rows=fipeVersionsForBase(models,modelo).sort((a,b)=>String(a.modelo).localeCompare(String(b.modelo),"pt-BR"));
      $("#orcVersaoFipe").innerHTML='<option value="">Selecione a versão / motor</option>'+rows.map(x=>`<option value="${esc(x.valor)}">${esc(x.modelo)}</option>`).join("");
      $("#orcVersaoFipe").disabled=false;
      status(rows.length===models.length?`FIPE carregada: ${rows.length} versões da montadora. Refine pela opção desejada.`:`FIPE carregada: ${rows.length} versões/motorizações de ${modelo}.`,"ok");
    }catch(err){
      if(!fipeAtual(revisao))return;
      status("Não foi possível carregar a FIPE agora. A lista local continua disponível e a versão/motor pode ser digitada manualmente.","warn");
    }
  };
  const originalMarcaChange=$("#orcMarca").onchange;
  $("#orcMarca").onchange=()=>{++revisaoFipe;originalMarcaChange?.();resetFipe();$("#orcMotor").value=$("#orcAnoManual").value="";status("Escolha o modelo para carregar versões e motores FIPE.");};
  $("#orcModelo").onchange=loadVersions;
  $("#orcVersaoFipe").onchange=async()=>{
    const revisao = ++revisaoFipe; $("#orcAnoManual").value="";
    const sel=$("#orcVersaoFipe"),opt=sel.options[sel.selectedIndex];fipeState.modelCode=sel.value;fipeState.versionLabel=opt?.text||"";fipeState.details=null;fipeState.yearCode="";
    $("#orcMotor").value=sel.value?fipeState.versionLabel:"";$("#orcFipeCode").value="";
    $("#orcAnoFipe").innerHTML='<option value="">Carregando anos...</option>';$("#orcAnoFipe").disabled=true;
    if(!fipeState.modelCode)return;
    try{
      const years=await fipeYearsForModel(fipeState.brandCode,fipeState.modelCode);if(!fipeAtual(revisao))return;
      $("#orcAnoFipe").innerHTML='<option value="">Selecione ano / combustível</option>'+years.map(x=>`<option value="${esc(x.valor)}">${esc(x.nome)}</option>`).join("");
      $("#orcAnoFipe").disabled=false;status(`${years.length} opções de ano/combustível encontradas para ${fipeState.versionLabel}.`,"ok");
    }catch{if(!fipeAtual(revisao))return;status("Versão selecionada. Não consegui carregar os anos agora; o orçamento pode ser salvo normalmente.","warn");}
  };
  $("#orcAnoFipe").onchange=async()=>{
    const revisao = ++revisaoFipe;
    const anoSel=$("#orcAnoFipe");
    $("#orcAnoManual").value=anoSel.value ? (anoSel.selectedOptions[0]?.text.match(/\b(?:19|20)\d{2}\b/)?.[0] || "") : "";
    fipeState.yearCode=$("#orcAnoFipe").value;fipeState.details=null;if(!fipeState.yearCode)return;
    status("Carregando detalhes FIPE...");
    try{
      const d=await fipeDetails(fipeState.brandCode,fipeState.modelCode,fipeState.yearCode);if(!fipeAtual(revisao))return;fipeState.details=d||{};
      $("#orcFipeCode").value=d?.codigoFipe||"";
      const bits=[d?.anoModelo?`Ano ${d.anoModelo}`:"",d?.combustivel||"",d?.valor||"",d?.mesReferencia||""].filter(Boolean);
      status(`FIPE confirmada • ${bits.join(" • ")}`,"ok");
    }catch{if(!fipeAtual(revisao))return;status("Não consegui carregar os detalhes FIPE. A versão/motor escolhida permanece preenchida.","warn");}
  };

  $("#orcTipo").onchange=()=>{$("#orcSub").innerHTML=`<option value="">Selecione</option>${serviceSubcategories($("#orcTipo").value).map(x=>`<option>${esc(x)}</option>`).join("")}`;$("#orcServico").innerHTML=`<option value="">Selecione o grupo</option>`;};
  $("#orcSub").onchange=()=>{$("#orcServico").innerHTML=simpleOptions(servicesBy($("#orcTipo").value,$("#orcSub").value),s=>`${s.nome} • ${s.tempo} h`);};
  $("#orcPecCat").onchange=()=>{$("#orcPecSub").innerHTML=`<option value="">Selecione</option>${partSubcategories($("#orcPecCat").value).map(x=>`<option>${esc(x)}</option>`).join("")}`;$("#orcPeca").innerHTML=`<option value="">Selecione o grupo</option>`;};
  $("#orcPecSub").onchange=()=>{$("#orcPeca").innerHTML=simpleOptions(partsBy($("#orcPecCat").value,$("#orcPecSub").value),p=>p.nome);};
  const itens=[];
  $("#addAprovadoOrc").onclick=()=>{
    const id=$("#orcDaTabela").value;
    if (!id) return;
    for (const l of linhasEstimativa(tabelaOficina(),[[id,1]])) {
      itens.push({tipo:l.tipo==="peca"?"Peça":"Serviço",nome:l.nome,categoria:l.aplicacao,unidade:l.unidade,
        valor:l.centavos===null?null:l.centavos/100,tempo:0,qtd:l.qtd,fonte:"Tabela da oficina"});
    }
    draw();
  };
  const veiculo = () => ({marca:$("#orcMarca").value, modelo:$("#orcModelo").value, ano:$("#orcAnoManual").value.trim(), motor:$("#orcMotor").value.trim()});
  function linkReferencia(item) {
    const oferta = item.ofertaWeb || item.alternativaWeb;
    if (!oferta) return "";
    return `<div class="quote-choice"><a target="_blank" rel="noopener noreferrer" href="${esc(oferta.url)}">${esc(oferta.produto)} · ${money(oferta.valor)}</a></div>`;
  }
  const draw = () => {
    const mo = itens.filter(i => i.tipo === "Serviço").reduce((s,i) => s + Math.round(Math.round(i.valor*100)*i.qtd)/100, 0);
    const pp = itens.filter(i => i.tipo === "Peça").reduce((s,i) => s + Math.round(Math.round(i.valor*100)*i.qtd)/100, 0);
    const tempo = itens.reduce((s,i) => s + i.tempo*i.qtd, 0);
    $("#orcItens").innerHTML = itens.length ? itens.map((i,idx) => `<div class="list-card"><strong>${esc(i.nome)}</strong>
      <span class="muted">${esc([i.tipo,i.categoria,i.fonte].filter(Boolean).join(" · "))}</span>
      ${linkReferencia(i)}
      <div class="form-grid" style="margin-top:8px">
        <label>Quantidade<input data-qtd="${idx}" type="number" min="0.001" step="0.001" value="${i.qtd}"></label>
        <label>Valor unitário (R$)<input data-val="${idx}" type="number" min="0" step="0.01" placeholder="A cotar" value="${i.valor ?? ""}"></label>
        <button class="danger-btn" data-rem="${idx}">Remover</button></div></div>`).join("") : '<div class="empty">Adicione serviços e peças.</div>';
    $("#totMO").textContent = money(mo); $("#totP").textContent = money(pp);
    $("#totT").textContent = tempo.toFixed(1).replace(".0","") + " h";
    $("#totG").textContent = (itens.some(i => i.valor === null) ? "Parcial · " : "") + money(mo+pp);
    $$("[data-qtd]").forEach(x => x.onchange = () => {
      const i = itens[Number(x.dataset.qtd)];
      if (x.validity.valid && Number(x.value) > 0) i.qtd = Number(x.value);
      draw();
    });
    $$("[data-val]").forEach(x => x.onchange = () => {
      const i = itens[Number(x.dataset.val)];
      if (x.validity.valid) {
        i.valor = x.value === "" ? null : Number(x.value);
        i.fonte = i.valor === null ? "" : "Informado na oficina";
      }
      draw();
    });
    $$("[data-rem]").forEach(x => x.onclick = () => { itens.splice(Number(x.dataset.rem),1); draw(); });
  };
  draw();
  bindAssistenteOrc({servicos:todosSrv, pecas:todasPec, veiculo, adicionar(linhas, dados) {
    let alterados = 0;
    for (const linha of linhas) {
      const existente = itens.find(i => i.tipo === linha.tipo && textoOrc(i.nome) === textoOrc(linha.nome));
      if (!existente) {
        itens.push({...linha, veiculoConsulta:JSON.stringify(dados)}); alterados++;
      } else if (existente.valor === null && linha.valor !== null) {
        Object.assign(existente, {valor:linha.valor, fonte:linha.fonte, ofertaWeb:linha.ofertaWeb, veiculoConsulta:JSON.stringify(dados)});
        alterados++;
      }
    }
    draw(); return alterados;
  }});
  $("#addSrv").onclick=()=>{const s=todosSrv.find(x=>String(x.id)===$("#orcServico").value);if(s){const preco=buscarPrecoAprovado("Serviço",s.nome,veiculo());itens.push({tipo:"Serviço",nome:s.nome,categoria:s.tipo,subcategoria:s.subcategoria,valor:preco?preco.centavos/100:Number(s.valor||0),unidade:preco?.unidade,fonte:preco?"Tabela da oficina":"",tempo:Number(s.tempo||1),qtd:1});draw();}};
  $("#addPec").onclick=()=>{const p=todasPec.find(x=>String(x.id)===$("#orcPeca").value);if(p){const preco=buscarPrecoAprovado("Peça",p.nome,veiculo());itens.push({tipo:"Peça",nome:p.nome,categoria:p.categoria,subcategoria:p.subcategoria,valor:preco?preco.centavos/100:Number(p.valor||0),unidade:preco?.unidade,fonte:preco?"Tabela da oficina":"",tempo:0,qtd:1});draw();}};
  $("#saveOrc").onclick=()=>{
    const c=clientes.find(x=>String(x.id)===$("#orcCliente").value);if(!c||!$("#orcMarca").value||!$("#orcModelo").value||!itens.length)return alert("Preencha cliente, veículo e itens.");
    if(itens.some(i => i.valor === null)) return alert("Há itens a cotar. Informe o valor unitário ou remova o item antes de salvar.");
    const veiculoAtual = JSON.stringify(veiculo());
    if(itens.some(i => i.veiculoConsulta && i.veiculoConsulta !== veiculoAtual) &&
      !confirm("O veículo mudou desde a consulta. Você conferiu a aplicação e o preço de todos os itens para este veículo?")) return;
    const total=itens.reduce((a,b)=>a+Math.round(Math.round(b.valor*100)*b.qtd)/100,0),tempo=itens.reduce((a,b)=>a+b.tempo*b.qtd,0),hist=store.get("macro_historico"),d=fipeState.details||{};
    hist.unshift({id:uid(),clienteId:c.id,cliente:c.nome,telefone:c.telefone||"",marca:$("#orcMarca").value,modelo:$("#orcModelo").value,motor:$("#orcMotor").value.trim(),versaoFipe:fipeState.versionLabel||"",anoFipe:$("#orcAnoManual").value.trim(),combustivel:d.combustivel||"",fipe:$("#orcFipeCode").value.trim(),fipeValor:parseMoneyBR(d.valor),fipeValorTexto:d.valor||"",fipeReferencia:d.mesReferencia||"",placa:normalizePlate($("#orcPlaca").value),veiculo:`${$("#orcMarca").value} ${$("#orcModelo").value}`,data:new Date().toLocaleString("pt-BR"),total,tempo,itens:JSON.parse(JSON.stringify(itens)),obs:$("#orcObs").value.trim(),tipoDocumento:"orcamento"});
    store.set("macro_historico",hist);alert("Orçamento salvo.");renderHistorico();
  };
}
function printDocument(doc,title="Orçamento"){
  const isMaint=title.includes("Manutenção");
  const itens=(doc.itens||[]).map(i=>`<tr><td>${esc(i.tipo)}</td><td>${esc(i.nome)}${i.ofertaWeb ? `<br><small>${esc(i.ofertaWeb.produto)}</small>` : ""}</td><td>${Number(i.qtd||1)}</td><td>${money(i.valor||0)}</td><td>${money(Math.round(Math.round(Number(i.valor||0)*100)*Number(i.qtd||1))/100)}</td></tr>`).join("");
  const testes=(doc.testes||[]).filter(x=>x.nome||x.resultado).map(x=>`<tr><td>${esc(x.nome)}</td><td>${esc(x.resultado)}</td></tr>`).join("");
  const w=window.open("","_blank");if(!w)return alert("Permita pop-ups para imprimir o documento.");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Arial,sans-serif;color:#111;margin:28px}header{display:flex;align-items:center;gap:18px;border-bottom:3px solid #ff7a00;padding-bottom:12px}header img{width:120px;height:70px;object-fit:cover}h1{margin:0;color:#0b2a43}h2{margin:4px 0;color:#ff7a00}.box{border:1px solid #bbb;padding:10px;margin:12px 0;border-radius:6px}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #bbb;padding:7px;text-align:left}th{background:#eee}.total{font-size:20px;font-weight:bold;text-align:right;margin-top:12px}.muted{color:#555;font-size:12px}@media print{button{display:none}}</style></head><body><header><img src="logo.png"><div><h1>MACROSERVICE</h1><h2>Inteligência Automotiva</h2><div>Juruti - PA • (93) 98124-8315 • isael.albuquerque@gmail.com</div></div></header><h2>${esc(title)}</h2><div class="box"><b>Cliente:</b> ${esc(doc.cliente||"")} &nbsp; <b>Telefone:</b> ${esc(doc.telefone||"")}<br><b>Veículo:</b> ${esc(doc.veiculo||"")} ${esc(doc.motor||"")} &nbsp; <b>Placa:</b> ${esc(doc.placa||"")}<br>${doc.anoFipe?`<b>Ano/combustível:</b> ${esc(doc.anoFipe||"")} ${esc(doc.combustivel||"")} &nbsp; `:""}${doc.fipe?`<b>FIPE:</b> ${esc(doc.fipe)} ${doc.fipeValorTexto?"• "+esc(doc.fipeValorTexto):""}<br>`:""}<b>Data:</b> ${esc(doc.data||"")}</div>${isMaint?`<div class="box"><b>Diagnóstico inicial:</b><br>${esc(doc.diagnostico||"")}</div>`:""}<table><thead><tr><th>Tipo</th><th>Descrição</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead><tbody>${itens||`<tr><td colspan="5">Sem itens</td></tr>`}</tbody></table><div class="total">Total: ${money(doc.total||0)}</div>${testes?`<h3>Testes e medições</h3><table><thead><tr><th>Teste</th><th>Resultado</th></tr></thead><tbody>${testes}</tbody></table>`:""}${isMaint?`<div class="box"><b>Serviços executados / observações:</b><br>${esc(doc.execucao||"")}</div><div class="box"><b>Recomendações técnicas:</b><br>${esc(doc.recomendacoes||"")}</div><div class="box"><b>Próxima revisão:</b> ${esc(doc.proximaRevisao||"")}</div>`:`<div class="box"><b>Observações:</b><br>${esc(doc.obs||"")}</div>`}${isMaint && doc.resumoCliente ? `<section class="box"><h3>Relatório para o cliente</h3><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(doc.resumoCliente)}</div></section>` : ""}<p class="muted">Documento gerado pelo Macroservice App. Use a opção Imprimir do navegador e selecione “Salvar como PDF” para gerar PDF.</p><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);w.document.close();
}

function renderMacroAssistente() {
  if (getSession()?.role !== "admin") return renderHome();
  const orcamentos = store.get("macro_historico").filter(item => item.tipoDocumento !== "manutencao");
  moduleContent.innerHTML = `<div class="form-grid">
    <button class="primary-btn" id="macroOrcar">Montar orçamento com o assistente</button>
    <button class="secondary-btn" id="macroRelatorioNovo">Iniciar relatório avulso</button>
    ${orcamentos.length ? `<label>Usar um orçamento salvo
      <select id="macroOrcamento"><option value="">Selecione o orçamento</option>
        ${orcamentos.map((item, index) => `<option value="${index}">${esc([item.cliente, item.veiculo, item.data].filter(Boolean).join(" · "))}</option>`).join("")}
      </select></label>
      <button class="secondary-btn" id="macroAbrirOS" disabled>Abrir ficha do orçamento</button>` : ""}
  </div>`;
  $("#macroOrcar").onclick = () => showModule("orcamento");
  $("#macroRelatorioNovo").onclick = () => renderMaintenanceForm(null, "assistente");
  if (!orcamentos.length) return;
  const select = $("#macroOrcamento"), abrir = $("#macroAbrirOS");
  select.onchange = () => { abrir.disabled = select.value === ""; };
  abrir.onclick = () => {
    if (select.value !== "") renderMaintenanceForm(orcamentos[Number(select.value)].id, "assistente");
  };
}

function renderMaintenanceForm(id, origem = "historico") {
  if (getSession()?.role !== "admin") return renderHome();
  const avulso = id == null;
  const base = avulso ? null : store.get("macro_historico").find(x => x.id === id);
  if (!avulso && !base) return showModule(origem);
  $("#backBtn").onclick = () => showModule(origem);
  moduleTitle.textContent = origem === "assistente" ? "Macro Assistente" : "Relatório de manutenção";
  moduleSubtitle.textContent = avulso ? "Novo relatório avulso" : "Relatório do orçamento";
  moduleContent.innerHTML = `<div class="form-grid">${avulso ? `
      <label>Veículo<input id="manVeiculo" maxlength="300" placeholder="Ex.: Chevrolet S10 2.5 Flex 2014"></label>
      <label>Cliente (opcional)<input id="manCliente" maxlength="200"></label>` :
      `<div class="notice">Relatório de manutenção para <b>${esc(base.cliente)}</b> — ${esc(base.veiculo)}</div>`}
      <label>Diagnóstico inicial<textarea id="manDiag" placeholder="Sintomas, falhas encontradas, inspeção inicial..."></textarea></label>
      <label>Teste / medição 1<input id="t1n" placeholder="Ex.: Compressão dos cilindros"></label>
      <label>Resultado 1<input id="t1r" placeholder="Ex.: C1 11,2 | C2 11,2 | C3 11,2 | C4 12,2 bar"></label>
      <label>Teste / medição 2<input id="t2n" placeholder="Ex.: Pressão de óleo"></label>
      <label>Resultado 2<input id="t2r" placeholder="Ex.: 1,2 bar em lenta"></label>
      <label>Teste / medição 3<input id="t3n" placeholder="Ex.: Teste de bateria / CCA"></label>
      <label>Resultado 3<input id="t3r" placeholder="Ex.: 520 CCA / 12,65 V"></label>
      <label>Serviços executados / observações<textarea id="manExec"></textarea></label>
      <label>Recomendações técnicas<textarea id="manRec"></textarea></label>
      <label>Próxima revisão<input id="manProx" placeholder="Ex.: 10.000 km ou 6 meses"></label>
      ${reportPanel()}
      <button class="primary-btn" id="saveMan">Salvar relatório de manutenção</button></div>`;
  const dadosDaOS = () => {
    if (!avulso) return base;
    const veiculo = $("#manVeiculo").value.trim();
    return {veiculo, modelo: veiculo, cliente: $("#manCliente").value.trim(), itens: []};
  };
  bindReportPanel(dadosDaOS);
  $("#saveMan").onclick = () => {
    const ficha = dadosDaOS();
    const resumoCliente = $("#reportText").value.trim();
    if (avulso && !ficha.veiculo) {
      $("#manVeiculo").focus();
      return alert("Informe o veículo para identificar este relatório no histórico.");
    }
    if (avulso && !resumoCliente && !localReport(reportFacts(ficha))) {
      return alert("Registre o serviço ou as medições antes de salvar.");
    }
    const rel = {
      ...ficha, id: uid(), tipoDocumento: "manutencao",
      data: new Date().toLocaleString("pt-BR"), ...maintenanceFields(), resumoCliente
    };
    if (base) rel.origemId = base.id;
    const hist = store.get("macro_historico");
    hist.unshift(rel);
    store.set("macro_historico", hist);
    alert("Relatório de manutenção salvo.");
    showModule("historico");
  };
}

function renderMeusOrcamentos(){const s=getSession(),h=store.get("macro_historico").filter(x=>x.clienteId===s.id&&x.tipoDocumento!=="manutencao");moduleContent.innerHTML=`<button id="novaEstimativa" class="primary-btn">Simular orçamento</button><div class="section-list">${h.length?h.map(x=>`<div class="list-card"><strong>${esc(x.veiculo)}</strong><span class="muted">${esc(x.data)}</span><div style="margin-top:6px;color:#ff8a00;font-weight:900">${money(x.total)}</div><div class="actions"><button class="secondary-btn" data-printorc="${x.id}">Visualizar / Imprimir</button></div></div>`).join(""):`<div class="empty">Nenhum orçamento disponível.</div>`}</div>`;mostrarEstimativasSalvas(s.id);$("#novaEstimativa").onclick=()=>showModule("estimativa");$$('[data-printorc]').forEach(b=>b.onclick=()=>{const x=h.find(i=>i.id===Number(b.dataset.printorc));if(x)printDocument(x,"Orçamento");});}
function renderHistorico(){const h=store.get("macro_historico"); const notas=store.get("macro_notas_servico",[]);moduleContent.innerHTML=`<div class="section-list">${notas.map(n=>`<div class="list-card"><strong>Nota de serviço — ${esc(n.cliente)}</strong><div>${esc(n.veiculo)}</div><span class="muted">${esc(new Date(n.data).toLocaleDateString("pt-BR"))}</span><b>Valor a cobrar · ${money(totaisNota(n.linhas).cobrar/100)}</b><button class="secondary-btn" data-abrir-nota="${esc(n.id)}">Abrir nota / Pix</button></div>`).join("")}${h.length?h.map(x=>`<div class="list-card"><strong>${x.tipoDocumento==="manutencao"?"Relatório de Manutenção":"Orçamento"} — ${esc(x.cliente)}</strong><div>${esc(x.veiculo)}</div><span class="muted">${esc(x.data)} • ${x.tempo||0} h</span><div style="margin-top:6px;color:#ff8a00;font-weight:900">${money(x.total)}</div><div class="actions"><button class="secondary-btn" data-print="${x.id}">Imprimir / PDF</button><button class="secondary-btn" data-emitir-nota="${x.id}">Gerar nota de serviço</button>${x.tipoDocumento!=="manutencao"?`<button class="primary-btn" data-man="${x.id}">Criar relatório de manutenção</button>`:""}</div></div>`).join(""):notas.length?"":`<div class="empty">Nenhum documento salvo.</div>`}</div>`;$$("[data-abrir-nota]").forEach(b=>b.onclick=()=>verNota(notas.find(n=>n.id===b.dataset.abrirNota)));
  $$("[data-emitir-nota]").forEach(b=>b.onclick=()=>montarNota(h.find(x=>x.id===Number(b.dataset.emitirNota))));
  $$('[data-print]').forEach(b=>b.onclick=()=>{const x=h.find(i=>i.id===Number(b.dataset.print));if(x)printDocument(x,x.tipoDocumento==="manutencao"?"Relatório de Manutenção":"Orçamento");});$$('[data-man]').forEach(b=>b.onclick=()=>renderMaintenanceForm(Number(b.dataset.man)));}
function renderRelatorios(){const req=store.get("macro_solicitacoes"),h=store.get("macro_historico"),orc=h.filter(x=>x.tipoDocumento!=="manutencao"),man=h.filter(x=>x.tipoDocumento==="manutencao");moduleContent.innerHTML=`<div class="section-list"><div class="list-card split"><strong>Clientes</strong><b>${store.get("macro_clientes").length}</b></div><div class="list-card split"><strong>Solicitações pendentes</strong><b>${req.filter(x=>x.status==="pendente").length}</b></div><div class="list-card split"><strong>Agendadas</strong><b>${req.filter(x=>x.status==="aceito").length}</b></div><div class="list-card split"><strong>Orçamentos</strong><b>${orc.length}</b></div><div class="list-card split"><strong>Relatórios de manutenção</strong><b>${man.length}</b></div><div class="total-box"><div class="total">${money(orc.reduce((a,b)=>a+Number(b.total||0),0))}</div><div class="muted">Soma dos orçamentos salvos</div></div></div>`;}

let deferredInstallPrompt=null;window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstallPrompt=e;});
function renderConfig(){
  const sup=supabaseIntegration();
  moduleContent.innerHTML=`<div class="form-grid">
    <div class="notice">Horários padrão: 08:00, 09:00, 10:00, 11:00, 13:00, 14:00, 15:00 e 16:00. Solicitações pendentes e aceitas bloqueiam automaticamente o intervalo conforme a duração do serviço.</div>
    <div class="notice">A biblioteca inclui veículos nacionais/importados, peças mecânicas/elétricas e serviços organizados por sistema. Confirme sempre a aplicação exata da peça pelo VIN/chassi ou código OEM.</div>
    <details class="integration-settings" open><summary>☁️ Integração Supabase / consulta por placa</summary><div class="form-grid integration-settings-body">
      <label>URL do projeto Supabase<input id="cfgSupabaseUrl" value="${esc(sup.url||"")}" placeholder="https://xxxx.supabase.co"></label>
      <label>Chave publicável Supabase<input id="cfgSupabaseKey" type="password" value="${esc(sup.publishableKey||"")}" placeholder="sb_publishable_..."></label>
      <div class="notice">Use somente a <b>Publishable Key</b>. O token da APIBrasil permanece protegido em Edge Functions → Secrets como <b>APIBRASIL_TOKEN</b>.</div>
      <div class="actions"><button class="primary-btn" id="saveSupabaseConfig">Salvar integração</button><button class="secondary-btn" id="testSupabasePlate">Testar consulta ABC1234</button></div><div class="plate-status" id="cfgSupabaseStatus"></div>
    </div></details>
    <button class="primary-btn" id="installApp">Instalar Macroservice no celular</button>
    <button class="danger-btn" id="clearData">Limpar dados de demonstração</button>
  </div>`;
  $("#saveSupabaseConfig").onclick=()=>{const url=$("#cfgSupabaseUrl").value.trim().replace(/\/$/,""),publishableKey=$("#cfgSupabaseKey").value.trim();if(!url)return alert("Informe a URL do projeto Supabase.");store.set("macro_supabase_config",{url,publishableKey});$("#cfgSupabaseStatus").textContent="Integração salva neste aparelho.";$("#cfgSupabaseStatus").className="plate-status ok";};
  $("#testSupabasePlate").onclick=async()=>{const status=$("#cfgSupabaseStatus");const url=$("#cfgSupabaseUrl").value.trim().replace(/\/$/,""),publishableKey=$("#cfgSupabaseKey").value.trim();if(url)store.set("macro_supabase_config",{url,publishableKey});status.textContent="Testando...";status.className="plate-status";try{const d=await lookupVehiclePlate("ABC1234");status.textContent=`Conexão OK • ${d.marca||"Veículo"} ${d.modelo||""}${d.homologacao?" • HOMOLOGAÇÃO":""}`;status.classList.add(d.homologacao?"warn":"ok");}catch(e){if(e instanceof TypeError)status.textContent="Falha de rede/CORS ao acessar a Edge Function.";else status.textContent=`Falha no teste${e.status?" (HTTP "+e.status+")":""}${e.detail?": "+e.detail:"."}`;status.classList.add("error");}};
  $("#installApp").onclick=async()=>{if(deferredInstallPrompt){deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;}else alert("Se o app já estiver instalado ou o navegador não liberar o instalador, abra o menu ⋮ do Chrome e procure ‘Instalar app’ ou ‘Adicionar à tela inicial’. Atualize a página uma vez após publicar esta versão.");};
  $("#clearData").onclick=()=>{if(confirm("Apagar dados locais deste aparelho?")){["macro_clientes","macro_veiculos","macro_servicos","macro_pecas","macro_servicos_custom","macro_pecas_custom","macro_historico","macro_solicitacoes","macro_catalog_migrated"].forEach(k=>localStorage.removeItem(k));clearSession();init();}};
}


if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{scope:"./"}).catch(console.error));
init();
