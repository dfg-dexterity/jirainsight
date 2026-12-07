// Jira Insights · 16j · 🛠️ PRÉ-APURAÇÃO DO AMS DO PARCEIRO PELOS CHAMADOS DO JIRA (R108, 2026-12-03). Prefixo `ppa`.
// A TELA da pré-apuração: o modal #ppa (regra da frente, conferência chamado a chamado, gravar) + a linha do cartão da frente AMS.
// TODA conta mora no 16h (pcPreCalc / pcPreGrava / pcPreTermosSet / pcPreTkSet / pcApurOficial) — aqui só se lê, se mostra e se grava.
//
// REGRAS QUE NÃO MUDAM
//   • NADA grava antes do botão: incluir / ignorar / tirar / trocar os termos mexem só em `_ppa` (estado do modal aberto). Gravar =
//     pcPreGrava + a regra (pcPreTermosSet/pcPreTkSet) + pcLog + logAcao + UMA salvaCfg(). "Salvar só as escolhas" grava só a regra.
//   • A leitura (GET /api/tempo?desde&ate — a MESMA URL da 🗓 grade) só acontece ao ABRIR o modal (ou no ↻); cache em memória
//     estado.parcerias.pre (TTL 5 min), uma leitura em voo por chave, `nocache=1` só no ↻ e enquanto tkNocacheHoras() valer.
//   • Resposta que chega com o modal já fechado não redesenha nada (ppaAberto()); o título e os nomes vêm do Jira: SEMPRE por esc().
//   • Ver = todos; gravar = pcPodeEditar() (sem identidade → abreIdentidade e continua). Nenhum R$ aparece aqui.
//   • A apuração OFICIAL (planilha, ✔ digitada, timesheet) nunca é tocada: o ciclo com oficial mostra a diferença Jira × oficial e SEM botão.
// ===========================================================================
const PPA_TTL_MS=5*60*1000;
const PPA_MAX_LINHAS=80;
let _ppa=null;           // estado do modal aberto: { cid, fid, ym, termos, rasc (digitado e ainda não aplicado), sobreOn (mostra o aviso de chamado que mudou de frente), tk:{K:1|0|null}, chave, carregando, erro, gravando }
const _ppaVoo={};        // leituras em voo por chave
const ppaH=(h)=>{ const m=Math.round((Number(h)||0)*60); const H=Math.floor(m/60), M=m%60; return M?`${H}h${String(M).padStart(2,'0')}`:`${H}h`; };
const ppaSt=()=>{ const st=estado.parcerias=estado.parcerias||{}; if(!st.pre) st.pre={}; return st; };
// O modal só está "aberto" enquanto o #ppa está na tela (outro modal por cima, Esc e × tiram o #ppa do DOM ou escondem o #modal).
function ppaAberto(){ const m=document.getElementById('modal'); return !!(_ppa&&m&&!m.hidden&&document.getElementById('ppa')); }
// As frentes AMS do contrato (a pré-apuração é só para elas).
const ppaFrentes=(c)=>pcFrentes(c).filter(f=>pcFrTipo(f)==='ams');
// O ciclo: `ini/fim` = o do pcPeriodo (a MESMA janela da 🗓 grade, que divide o cache do servidor); `iniPlano/fimPlano` = recortado pela vigência.
function ppaPer(c, ym){ const P=pcPeriodo(c,ym); let fetchFim=P.fim; if(pcDias(P.ini,fetchFim)>123) fetchFim=somaDias(P.ini,123);
  const iniPlano=(pcData(c.inicio)&&c.inicio>P.ini)?c.inicio:P.ini; const fimPlano=(pcData(c.fim)&&!c.semFim&&c.fim<P.fim)?c.fim:P.fim;
  return { ym, ini:P.ini, fim:P.fim, fetchFim, iniPlano, fimPlano, nota:P.nota, fora:iniPlano>fimPlano, rot:`${labelMesAbbr(ym)} · ${dataBR(P.ini).slice(0,5)} → ${dataBR(P.fim).slice(0,5)}` }; }
// O ciclo que abre por padrão: o anterior, se ele ainda não tem apuração oficial e cabe na vigência; senão o atual.
function ppaYmPadrao(c, f){ const hoje=hojeSP(); const atual=pcYmDaData(c,hoje); const ant=pcYmSoma(atual,-1); const ap=pcApurDe(c,ant,f.id); const P=ppaPer(c,ant);
  const noInicio=!pcData(c.inicio)||pcYmDaData(c,c.inicio)<=ant; const desde=!pcData(f.de)||f.de<=P.fim;
  return (!P.fora&&noInicio&&desde&&!(ap&&!ap.pre))?ant:atual; }
// Tudo o que o desenho e as ações precisam, calculado de uma vez (pcPreCalc com as decisões AINDA não salvas do modal).
function ppaCalc(){ if(!_ppa) return null; const c=pcDe(_ppa.cid); const f=c&&pcFrente(c,_ppa.fid); if(!c||!f) return null;
  const hoje=hojeSP(); const per=ppaPer(c,_ppa.ym); const ap=pcApurDe(c,_ppa.ym,f.id);
  const ft=Object.assign({},f,{ jira:Object.assign({},(f.jira&&typeof f.jira==='object')?f.jira:{},{ termos:_ppa.termos }) });
  const e=ppaSt().pre[`${per.ini}|${per.fetchFim}`]; const dados=(e&&e.dados)||null;
  const R=(dados&&!per.fora)?pcPreCalc(c,ft,{ ym:per.ym, ini:per.iniPlano, fim:per.fimPlano },dados,{ hoje, tk:_ppa.tk }):null;
  const z=pcFrPeriodo(c,f,Object.assign({},pcPeriodo(c,per.ym),{ iniPlano:per.iniPlano, fimPlano:per.fimPlano }));
  const est=pcFrPrevisto(c,f,per.iniPlano,per.fimPlano);
  return { c, f, ft, per, hoje, ap, dados, R, z, est, futuro:hoje<per.iniPlano, oficial:!!(ap&&pcApurOficial(ap)), lidoEm:(e&&e.em)||0 }; }
// Mudou alguma coisa em relação ao que está salvo na regra da frente? (habilita "Salvar só as escolhas")
function ppaMudou(X){ if(!X) return false; const salvo=(X.f.jira&&X.f.jira.termos)||''; if(String(_ppa.termos).replace(/\s+/g,' ').trim()!==salvo) return true;
  return Object.keys(_ppa.tk).length>0; }
// Decisão do modal sobre um chamado: guarda só o que DIFERE do salvo (igual ao salvo = tira do rascunho).
function ppaDecide(k, v){ const X=ppaCalc(); if(!X) return; const K=String(k).toUpperCase(); const salvo=pcPreRegra(X.f).tk[K];
  const igual=(v===null&&salvo===undefined)||v===salvo; if(igual) delete _ppa.tk[K]; else _ppa.tk[K]=v; }
// ---------- leitura ----------
async function ppaBusca(ini, fim, nc){ try{ const r=await fetch(`/api/tempo?desde=${ini}&ate=${fim}${nc?'&nocache=1':''}`); const j=await r.json().catch(()=>null);
    if(!r.ok||!j||!Array.isArray(j.worklogs)) return { ok:false, erro:(j&&j.erro)||`o Jira não respondeu (${r.status})` }; return { ok:true, j }; }
  catch(e){ return { ok:false, erro:'sem conexão com o servidor' }; } }
async function ppaCarrega(forca){ const mine=_ppa; const X=ppaCalc(); if(!mine||!X) return; const per=X.per; const cache=ppaSt().pre;
  if(per.fora){ mine.carregando=false; mine.erro=''; mine.chave=''; ppaPinta(); return; }
  const chave=`${per.ini}|${per.fetchFim}`; mine.chave=chave; const e=cache[chave];
  if(e&&!forca&&Date.now()-e.em<PPA_TTL_MS){ mine.carregando=false; mine.erro=''; ppaPinta(); return; }
  const nc=!!forca||(typeof tkNocacheHoras==='function'&&tkNocacheHoras());
  mine.carregando=true; mine.erro=''; ppaPinta();
  let p=_ppaVoo[chave]; if(!p){ p=_ppaVoo[chave]=ppaBusca(per.ini,per.fetchFim,nc).then(r=>{ delete _ppaVoo[chave]; return r; }); }
  const r=await p;
  if(r.ok) cache[chave]={ em:Date.now(), dados:r.j, nc };
  if(_ppa!==mine||mine.chave!==chave) return;
  mine.carregando=false; mine.erro=r.ok?'':r.erro;
  if(!ppaAberto()) return;
  ppaPinta(); }
// ---------- desenho ----------
function ppaLinkTk(k){ return `<a class="ppa-k" href="${escA(jiraBase()+'/browse/'+k)}" target="_blank" rel="noopener" data-tip="Abrir ${escA(k)} no Jira">${esc(k)} ↗</a>`; }
function ppaPessoasTxt(ps){ return (ps||[]).map(p=>`${esc(p.nome)} ${ppaH(p.h)}`).join(' · '); }
function ppaTabela(rows, vazio){ return rows.length?`<div class="scroll-x"><table class="mp-tab-mini ppa-tab"><tbody>${rows.slice(0,PPA_MAX_LINHAS).join('')}</tbody></table></div>${rows.length>PPA_MAX_LINHAS?`<div class="muted small">… e mais ${rows.length-PPA_MAX_LINHAS} chamado(s) — afine a regra para ver o resto.</div>`:''}`:`<div class="muted small">${vazio||'—'}</div>`; }
function ppaCorpoHTML(X){ const R=X.R; const per=X.per; let h='';
  if(per.fora) return `<div class="aviso">Este ciclo fica fora da vigência do contrato — não há o que pré-apurar.</div>`;
  if(!X.f.proj) return `<div class="aviso">Este projeto ainda não está <b>vinculado a um projeto do Jira</b>. Vincule-o (🔗 no cartão do projeto) para a pré-apuração achar os chamados.</div>`;
  if(_ppa.carregando&&!R) return `<div class="estado" id="ppa-lendo">Lendo os chamados do Jira (${esc(X.f.proj)}) de ${dataBR(per.ini)} a ${dataBR(per.fim)}…</div>`;
  if(_ppa.erro&&!R) return `<div class="aviso" role="alert" data-ppa-erro="1">Não consegui ler o Jira agora: ${esc(_ppa.erro)}. Nada foi gravado — toque em <b>↻</b> para tentar de novo.</div>`;
  if(!R) return `<div class="estado">Nenhum dado lido ainda.</div>`;
  if(R.motivo==='fora-da-leitura') return `<div class="aviso" role="alert" data-ppa-erro="1">O Jira devolveu um intervalo diferente do ciclo (${dataBR(per.ini)} → ${dataBR(per.fim)}). Toque em <b>↻</b> para ler de novo.</div>`;
  if(R.motivo==='sem-dados'||R.motivo==='sem-proj') return `<div class="aviso">Não há dados do Jira para este ciclo.</div>`;
  const parcialMsg=R.parcial?`<div class="muted small ppa-parcial" data-ppa-parcial="1">⏳ Ciclo em andamento: a pré-apuração vale <b>até hoje (${dataBR(R.ate)})</b>; o resto do ciclo segue pela estimativa.</div>`:'';
  const atual=X.z.pre?`◇ pré ${ppaH(X.z.h)}`:X.ap?`${X.ap.parcial?'◐':'✔'} apurado ${ppaH(X.z.h)}`:`previsto ${ppaH(X.z.h)}`;
  if(_ppa.erro) h+=`<div class="aviso" role="alert" data-ppa-erro="1" data-ppa-erro-velho="1">⚠ Não consegui ler o Jira de novo: ${esc(_ppa.erro)}. Os números abaixo são da <b>leitura anterior</b> — gravar fica desligado até o <b>↻</b> funcionar.</div>`;
  h+=`<div class="ppa-tot" data-ppa-tot="1">Jira: <b>${ppaH(R.h)}</b> em <b>${R.n}</b> chamado${R.n===1?'':'s'} · estimativa do ciclo <b>${ppaH(X.est)}</b> · no ciclo hoje: <b>${atual}</b></div>${parcialMsg}`;
  if(R.truncado) h+=`<div class="aviso" data-ppa-trunc="1" role="alert">⚠ O Clockwork cortou a leitura (muitos apontamentos): o total pode estar <b>incompleto</b>. Estreite o período ou confira no Jira antes de gravar.</div>`;
  if(X.oficial){ const o=Number(X.ap.h)||0; const dif=Math.round((R.h-o)*100)/100; const orig=X.ap.fonte==='planilha'?'planilha':X.ap.fonte==='timesheet'?'timesheet':'digitada';
    h+=`<div class="ppa-oficial" data-ppa-oficial="1">✔ <b>Apuração oficial</b> (${orig}${X.ap.parcial?', parcial':''}) <b>${ppaH(o)}</b> · Jira <b>${ppaH(R.h)}</b> · diferença <b>${dif>0?'+':dif<0?'−':''}${ppaH(Math.abs(dif))}</b><div class="muted small">A oficial manda na nota: o Jira aqui é só conferência — não há o que gravar.</div></div>`; }
  if(R.motivo==='sem-regra') h+=`<div class="aviso" data-ppa-sem-regra="1">Esta frente ainda não tem regra. Preencha <b>Reconhecer no Jira</b> acima (ex.: <code>Cast &gt; Axia; INC0</code>) ou inclua os chamados à mão na lista <b>❓ Sem regra</b>.</div>`;
  const linhaTk=(t)=>`<tr data-ppa-tk="${escA(t.k)}"><td data-l="Chamado">${ppaLinkTk(t.k)}</td><td data-l="Título" class="ppa-tit">${esc(t.resumo||'(sem título)')}${t.subs&&t.subs.length?`<div class="muted small">+ ${t.subs.length} subtarefa${t.subs.length>1?'s':''} (${t.subs.map(esc).join(', ')})</div>`:''}</td><td data-l="Quem" class="small">${ppaPessoasTxt(t.pessoas)}</td><td data-l="Horas" class="num"><b>${ppaH(t.h)}</b></td><td data-l="Origem" class="muted small">${t.porque==='manual'?'incluído à mão':'por termo'}</td><td class="ppa-ac"><button class="btn rt-step" type="button" data-ppa-tira="${escA(t.k)}" data-tip="Tira este chamado desta frente">tirar</button></td></tr>`;
  h+=`<div class="ppa-bloco"><div class="mp-h3">✅ Entram nesta frente <span class="mp-dim">${R.n} chamado${R.n===1?'':'s'} · ${ppaH(R.h)}</span></div>${ppaTabela(R.tickets.map(linhaTk),'Nenhum chamado entra ainda.')}</div>`;
  const linhaSem=(t)=>`<tr data-ppa-sem-k="${escA(t.k)}"><td data-l="Chamado">${ppaLinkTk(t.k)}</td><td data-l="Título" class="ppa-tit">${esc(t.resumo||'(sem título)')}${t.tipo?` <span class="muted small">· ${esc(t.tipo)}</span>`:''}</td><td data-l="Horas" class="num"><b>${ppaH(t.h)}</b></td><td class="ppa-ac"><button class="btn rt-step" type="button" data-ppa-inclui="${escA(t.k)}">＋ incluir</button> <button class="btn rt-step" type="button" data-ppa-ignora="${escA(t.k)}" data-tip="Não é desta frente — o app lembra a escolha">ignorar</button></td></tr>`;
  if(R.semRegra.length) h+=`<div class="ppa-bloco" data-ppa-sem="1"><div class="mp-h3">❓ Sem regra <span class="mp-dim">${R.semRegra.length} chamado${R.semRegra.length===1?'':'s'} · ${ppaH(R.hSemRegra)} que nenhuma frente pegou — inclua ou ignore</span></div>${ppaTabela(R.semRegra.map(linhaSem))}</div>`;
  if(R.conflitos.length) h+=`<div class="ppa-bloco" data-ppa-conf="1"><div class="mp-h3">⚠ Em conflito <span class="mp-dim">casam em mais de uma frente — não entram em nenhuma até você decidir</span></div>${ppaTabela(R.conflitos.map(t=>`<tr data-ppa-conf-k="${escA(t.k)}"><td data-l="Chamado">${ppaLinkTk(t.k)}</td><td data-l="Título" class="ppa-tit">${esc(t.resumo||'(sem título)')}<div class="muted small">frentes: ${t.frentes.map(esc).join(' · ')}</div></td><td data-l="Horas" class="num"><b>${ppaH(t.h)}</b></td><td class="ppa-ac"><button class="btn rt-step" type="button" data-ppa-inclui="${escA(t.k)}">é desta frente</button> <button class="btn rt-step" type="button" data-ppa-ignora="${escA(t.k)}">não é</button></td></tr>`))}</div>`;
  if(R.ignorados.length) h+=`<details class="rm-det ppa-bloco" data-ppa-ign="1" ${_ppa.abre.ign?'open':''}><summary>🚫 Ignorados nesta frente <span class="muted small">${R.ignorados.length}</span></summary>${ppaTabela(R.ignorados.map(t=>`<tr data-ppa-ign-k="${escA(t.k)}"><td data-l="Chamado">${ppaLinkTk(t.k)}</td><td data-l="Título" class="ppa-tit">${esc(t.resumo||'(sem título)')}</td><td data-l="Horas" class="num">${ppaH(t.h)}</td><td class="ppa-ac"><button class="btn rt-step" type="button" data-ppa-volta="${escA(t.k)}">↩ voltar</button></td></tr>`))}</details>`;
  if(R.porPessoa.length) h+=`<details class="rm-det ppa-bloco" data-ppa-pessoas="1" ${_ppa.abre.pessoas?'open':''}><summary>👤 Por pessoa <span class="muted small">${R.porPessoa.length}</span></summary><div class="ppa-pessoas">${R.porPessoa.map(p=>`<span class="badge">${esc(p.nome)} <b>${ppaH(p.h)}</b></span>`).join(' ')}</div></details>`;
  if(_ppa.sobreOn){ const so=ppaSobre(X); if(so.length) h+=`<div class="aviso" role="alert" data-ppa-sobrepoe="1">⚠ ${so.map(s=>`a pré-apuração de <b>${esc(pcFrNome(s.f))}</b> em <b>${esc(labelMesAbbr(s.ym))}</b>${s.c.id!==X.c.id?` (${esc(s.c.consultoria||'')})`:''} usa chamados que mudaram de frente — regrave-a`).join('; ')}.</div>`; }
  if(R.naoFat.n) h+=`<div class="muted small ppa-nf" data-ppa-nf="1">Não faturável, fora da conta: <b>${ppaH(R.naoFat.h)}</b> em ${R.naoFat.n} chamado${R.naoFat.n===1?'':'s'} (tipo ou subtarefa de ticket não faturável).</div>`;
  return h; }
// Chamados que mudaram de frente depois de uma pré gravada (só depois de gravar/salvar; pré antiga sem `ks` nunca avisa) — não bloqueia nada.
function ppaSobre(X){ try{ if(!X||!X.dados||typeof pcPreSobrepoe!=='function') return []; const perDe=(c2)=>{ const p=ppaPer(c2,X.per.ym); return { ym:p.ym, ini:p.iniPlano, fim:p.fimPlano }; };
    return pcPreSobrepoe(X.c,X.f,X.per.ym,{ ym:X.per.ym, ini:X.per.iniPlano, fim:X.per.fimPlano },X.dados,{ hoje:X.hoje, perDe }); }catch(e){ return []; } }
function ppaPinta(){ const el=document.getElementById('ppa'); if(!el||!_ppa) return;
  const cur=document.getElementById('ppa-termos'); if(cur) _ppa.rasc=(cur.value!==_ppa.termos)?cur.value:null;   // o que a pessoa digitou e ainda não aplicou NÃO se perde em nenhum outro botão
  const X=ppaCalc(); if(!X){ el.innerHTML='<div class="aviso">Este projeto não existe mais.</div>'; return; }
  const foco=document.activeElement&&document.activeElement.id==='ppa-termos'; const ini=foco?document.activeElement.selectionStart:0, fim=foco?document.activeElement.selectionEnd:0;
  const ams=ppaFrentes(X.c); const podeEd=pcPodeEditar(); const per=X.per; const R=X.R;
  const lido=X.lidoEm?`lido às ${new Date(X.lidoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`:(_ppa.carregando?'lendo…':'não lido');
  const frSel=ams.length>1?`<select id="ppa-fr" aria-label="Projeto AMS">${ams.map(f=>`<option value="${escA(f.id)}" ${f.id===X.f.id?'selected':''}>🛠️ ${esc(pcFrNome(f))}${f.proj?' · '+esc(f.proj):''}</option>`).join('')}</select>`:`<b>🛠️ ${esc(pcFrNome(X.f))}</b>${X.f.proj?` <span class="badge">${esc(X.f.proj)}</span>`:''}`;
  const ymMin=pcData(X.c.inicio)?pcYmDaData(X.c,X.c.inicio):''; const ymMax=pcYmSoma(pcYmDaData(X.c,X.hoje),1);
  const nav=`<span class="ppa-ciclo"><button class="btn rt-step" type="button" data-ppa-ciclo="-1" aria-label="Ciclo anterior" ${ymMin&&_ppa.ym<=ymMin?'disabled':''}>‹</button> <b data-ppa-rot="1">Ciclo ${esc(per.rot)}</b> <button class="btn rt-step" type="button" data-ppa-ciclo="1" aria-label="Próximo ciclo" ${_ppa.ym>=ymMax?'disabled':''}>›</button></span>`;
  const pre=X.ap&&X.ap.pre; const mudou=ppaMudou(X);
  const podeGravar=!X.oficial&&!X.futuro&&!!R&&R.ok&&R.n>0&&!_ppa.carregando&&!_ppa.gravando&&!per.fora&&!_ppa.erro;
  const termosDif=pcPreNorm(_ppa.termos)!==pcPreNorm((X.f.jira&&X.f.jira.termos)||'')||_ppa.rasc!=null;
  const acoes=`<div class="ppa-acoes">${X.oficial?'':`<button class="btn primario" type="button" data-ppa-gravar="1" ${podeGravar?'':'disabled'} data-tip="${X.futuro?'O ciclo ainda não começou — não há o que gravar':'Grava as horas do Jira como pré-apuração do ciclo (◇) e a regra desta frente'}">✔ Gravar como pré-apuração${R&&R.ok?` (${ppaH(R.h)})`:''}</button>`}
    <button class="btn" type="button" data-ppa-salva="1" ${mudou&&!_ppa.gravando?'':'disabled'} data-tip="Grava só a regra e as escolhas (incluir/ignorar), sem gravar horas">Salvar só as escolhas</button>
    ${pre?`<button class="btn" type="button" data-ppa-limpa="1" data-tip="Apaga a pré-apuração deste ciclo — volta à estimativa">↺ tirar a pré-apuração</button>`:''}
    <button class="btn" type="button" data-ppa-fechar="1">${mudou?'Cancelar':'Fechar'}</button></div>`;
  const regra=`<div class="ppa-regra"><label for="ppa-termos">Reconhecer no Jira <span class="muted small">trechos do título do chamado, separados por <b>;</b></span></label>
    <div class="ppa-regra-l"><input type="text" id="ppa-termos" value="${escA(_ppa.rasc!=null?_ppa.rasc:_ppa.termos)}" placeholder="ex.: Cast > Axia; INC0" maxlength="300" ${podeEd?'':'aria-readonly="true"'}><button class="btn rt-step" type="button" data-ppa-termos-ok="1">${termosDif?'Aplicar':'Reaplicar'}</button></div></div>`;
  el.innerHTML=`<h3>🛠️ Pré-apuração pelo Jira — ${esc(X.c.consultoria||'')}</h3>
    <div class="muted small">Enquanto a planilha do parceiro não chega, as horas apontadas nos chamados desta frente viram a <b>pré-apuração do ciclo</b> (marcada ◇). A apuração oficial sempre a substitui. <b>Nada é gravado</b> antes do botão.</div>
    <div class="ppa-sel">${frSel} ${nav} <span class="muted small" id="ppa-status" role="status">${esc(lido)}</span> <button class="btn rt-step" type="button" data-ppa-reler="1" aria-label="Ler o Jira de novo" data-tip="Ler o Jira de novo (sem cache)">↻</button></div>
    ${regra}
    <div id="ppa-corpo">${ppaCorpoHTML(X)}</div>${acoes}`;
  if(foco){ const i=document.getElementById('ppa-termos'); if(i){ try{ i.focus(); i.setSelectionRange(ini,fim); }catch(e){} } } }
// ---------- abrir ----------
function ppaAbre(cid, fid, ym){ const c=pcDe(cid); if(!c){ toast('Contrato não encontrado.','warn'); return; } const ams=ppaFrentes(c);
  if(!ams.length){ toast('Este contrato não tem projeto de AMS sob demanda — a pré-apuração é só para eles.','warn'); return; }
  let f=fid?pcFrente(c,fid):null; if(!f||pcFrTipo(f)!=='ams') f=ams.find(x=>x.proj)||ams[0];
  const ok=/^\d{4}-\d{2}$/.test(ym||''); const y=ok?ym:ppaYmPadrao(c,f);
  _ppa={ cid:c.id, fid:f.id, ym:y, termos:(f.jira&&f.jira.termos)||'', rasc:null, sobreOn:false, tk:{}, chave:'', carregando:false, erro:'', gravando:false, abre:{ ign:false, pessoas:false } };
  abreModal('<div class="ppa" id="ppa" data-ppa-raiz="1"></div>'); ppaPinta(); ppaCarrega(false); }
// reabre no mesmo ponto (depois de identificar a pessoa, por exemplo) preservando as escolhas ainda não gravadas
function ppaReabre(snap){ if(!snap) return; ppaAbre(snap.cid,snap.fid,snap.ym); if(_ppa&&snap.termos!=null){ _ppa.termos=snap.termos; _ppa.rasc=snap.rasc!=null?snap.rasc:null; _ppa.tk=snap.tk||{}; ppaPinta(); } }
function ppaPedeIdentidade(motivo){ const snap=_ppa?{ cid:_ppa.cid, fid:_ppa.fid, ym:_ppa.ym, termos:_ppa.termos, rasc:((document.getElementById('ppa-termos')||{}).value!==_ppa.termos&&document.getElementById('ppa-termos'))?document.getElementById('ppa-termos').value:_ppa.rasc, tk:Object.assign({},_ppa.tk) }:null; abreIdentidade(motivo,{ depois:()=>ppaReabre(snap) }); }
// ---------- gravar ----------
// A regra e as exceções do rascunho → f (os setters não chamam salvaCfg). Devolve quantas exceções passaram do teto.
function ppaAplicaRegra(f){ let recusadas=0; pcPreTermosSet(f,_ppa.termos); Object.keys(_ppa.tk).forEach(k=>{ if(!pcPreTkSet(f,k,_ppa.tk[k])) recusadas++; }); return recusadas; }
function ppaFundo(){ try{ if(estado.vista==='parcerias') renderParcerias(); else if(estado.vista==='parctime'&&typeof renderParcTime==='function') renderParcTime(); }catch(e){} }
// O que está digitado em "Reconhecer no Jira" e ainda não foi aplicado: reaplica (a lista muda), avisa e NÃO grava. true = parou.
function ppaReaplicaRasc(verbo){ const campo=document.getElementById('ppa-termos'); const v=campo?campo.value:_ppa.rasc; if(v==null||v===_ppa.termos){ _ppa.rasc=null; return false; }
  _ppa.termos=v; _ppa.rasc=null; ppaPinta(); toast(`A regra mudou: confira a lista e toque em ${verbo} de novo.`,'warn'); return true; }
function ppaGravar(){ if(!ppaAberto()||_ppa.gravando) return;
  if(!pcPodeEditar()){ ppaPedeIdentidade('gravar a pré-apuração do AMS pelo Jira'); return; }
  if(ppaReaplicaRasc('gravar')) return;
  if(_ppa.erro){ toast('A leitura do Jira falhou — toque em ↻ antes de gravar.','warn'); return; }
  const X=ppaCalc(); if(!X||!X.R) return; if(X.oficial){ toast('Este ciclo já tem apuração oficial — a pré não a substitui.','warn'); return; }
  if(X.futuro){ toast('O ciclo ainda não começou — não há o que gravar.','warn'); return; }
  const r=pcPreGrava(X.c,X.f,X.per.ym,X.R,pcQuem());
  if(!r.ok){ toast(r.motivo==='oficial'?'Este ciclo já tem apuração oficial.':r.motivo==='vazio'?'Nenhum chamado entra nesta frente — nada a gravar.':'Defina a regra da frente antes de gravar.','warn'); ppaPinta(); return; }
  const rec=ppaAplicaRegra(X.f); const n=Object.keys(_ppa.tk).length;
  pcLog(X.c,'apuração',`🛠️ pré-apuração pelo Jira — ${pcFrNome(X.f)} ${labelMesAbbr(X.per.ym)}: ${ppaH(r.ap.h)} em ${r.ap.n} chamado${r.ap.n===1?'':'s'}${r.ap.parcial?' (parcial até '+dataBR(r.ap.ate)+')':''}${n?` · ${n} escolha(s) lembrada(s)`:''}`);
  logAcao({ acao:'parc-pre-apurar', t:'', para:X.c.consultoria||'', motivo:`${pcFrNome(X.f)} ${X.per.ym}: ${ppaH(r.ap.h)} em ${r.ap.n} chamado(s)${r.ap.parcial?' (parcial)':''}` },false);
  salvaCfg(); _ppa.tk={}; _ppa.termos=(X.f.jira&&X.f.jira.termos)||''; _ppa.rasc=null; _ppa.sobreOn=true;
  const aviso=ppaSobre(ppaCalc()).length>0; if(aviso){ ppaPinta(); } else { _ppa=null; fechaModal(); } ppaFundo();   // com chamado trocado de frente o modal fica aberto para mostrar o aviso
  toast(`Pré-apuração gravada (◇ ${ppaH(r.ap.h)}) — a oficial, quando chegar, substitui.${rec?` ${rec} escolha(s) passaram do limite e não foram lembradas.`:''}${aviso?' Atenção: outra pré-apuração usa chamados que mudaram de frente.':''}`,'ok'); }
function ppaSalvaEscolhas(){ if(!ppaAberto()) return; if(!pcPodeEditar()){ ppaPedeIdentidade('salvar a regra do AMS pelo Jira'); return; }
  if(ppaReaplicaRasc('salvar')) return;
  const X=ppaCalc(); if(!X||!ppaMudou(X)) return;
  // a pré deste ciclo já gravada é refeita na MESMA gravação com as escolhas novas (senão guardaria chamados que já não são desta frente)
  const tinhaPre=!!(X.ap&&X.ap.pre); const recalc=tinhaPre&&!!X.R&&(X.R.motivo===''||X.R.motivo==='sem-regra')&&!_ppa.erro&&!X.oficial; let rePre='';
  const rec=ppaAplicaRegra(X.f);
  if(recalc){ if(X.R.ok&&X.R.n>0){ const r=pcPreGrava(X.c,X.f,X.per.ym,X.R,pcQuem()); if(r.ok) rePre=`pré-apuração regravada (◇ ${ppaH(r.ap.h)} em ${r.ap.n} chamado${r.ap.n===1?'':'s'})`; }
    else { pcApurSet(X.c,X.per.ym,X.f.id,null); rePre='a pré-apuração foi apagada (nenhum chamado entra mais nesta frente)'; } }
  else if(tinhaPre) rePre='a pré-apuração NÃO foi recalculada (sem leitura do Jira) — regrave-a';
  pcLog(X.c,'projeto',`${pcFrNome(X.f)}: regra do Jira → ${(X.f.jira&&X.f.jira.termos)||'—'}${Object.keys(_ppa.tk).length?` · ${Object.keys(_ppa.tk).length} escolha(s) de chamado`:''}`);
  logAcao({ acao:'parc-pre-regra', t:'', para:X.c.consultoria||'', motivo:`${pcFrNome(X.f)}: regra e escolhas do Jira` },false);
  if(rePre) pcLog(X.c,'apuração',`🛠️ ${pcFrNome(X.f)} ${labelMesAbbr(X.per.ym)}: ${rePre}`);
  salvaCfg(); _ppa.tk={}; _ppa.termos=(X.f.jira&&X.f.jira.termos)||''; _ppa.rasc=null; _ppa.sobreOn=true; ppaPinta(); ppaFundo();
  toast(`Regra e escolhas salvas${rePre?' — '+rePre:''}.${rec?` ${rec} escolha(s) passaram do limite e não foram lembradas.`:''}`,'ok'); }
function ppaLimpa(){ if(!ppaAberto()) return; if(!pcPodeEditar()){ ppaPedeIdentidade('tirar a pré-apuração do AMS'); return; }
  const X=ppaCalc(); if(!X||!X.ap||!X.ap.pre){ toast('Não há pré-apuração neste ciclo (a oficial não é apagada por aqui).','warn'); return; }
  pcApurSet(X.c,X.per.ym,X.f.id,null); pcLog(X.c,'apuração',`🛠️ pré-apuração tirada — ${pcFrNome(X.f)} ${labelMesAbbr(X.per.ym)}`);
  logAcao({ acao:'parc-pre-limpa', t:'', para:X.c.consultoria||'', motivo:`${pcFrNome(X.f)} ${X.per.ym}` },false); salvaCfg(); ppaPinta(); ppaFundo(); toast('Pré-apuração tirada — o ciclo volta à estimativa.','ok'); }
// ---------- a linha do cartão da frente AMS (chamada pelo 16b com guarda typeof) ----------
function ppaLinhaCartaoHTML(c, f){ if(pcFrTipo(f)!=='ams') return ''; const k=`${escA(c.id)}|${escA(f.id)}|`;
  if(!f.proj) return `<div class="pc-pre-l muted small" data-pc-pre-l="${escA(f.id)}">🛠️ Vincule este projeto ao projeto do Jira para pré-apurar pelos chamados.</div>`;
  const yms=Object.keys(pcApur(c)).filter(ym=>{ const a=pcApurDe(c,ym,f.id); return a&&a.pre; }).sort(); const ym=yms.pop(); let txt='';
  if(ym){ const a=pcApurDe(c,ym,f.id); txt=` <span class="small">◇ pré ${ppaH(a.h)}${a.parcial?' (parcial)':''} em ${esc(labelMesAbbr(ym))}${a.em?' · gravada em '+dataBR(a.em):''}</span>`;
    try{ const per=ppaPer(c,ym); const e=ppaSt().pre[`${per.ini}|${per.fetchFim}`]; if(e&&e.dados){ const R=pcPreCalc(c,f,{ ym, ini:per.iniPlano, fim:per.fimPlano },e.dados,{ hoje:hojeSP() });
        if(R&&R.ok&&Math.abs(R.h-(Number(a.h)||0))>=0.02) txt+=` <span class="small ppa-dif">· Jira agora ${ppaH(R.h)}</span>`; } }catch(e2){} }
  else txt=' <span class="muted small">Ainda sem pré-apuração.</span>';
  return `<div class="pc-pre-l" data-pc-pre-l="${escA(f.id)}"><button class="btn rt-step" type="button" data-pc-pre="${k}" data-tip="Lê os chamados do Jira deste projeto no ciclo, mostra o que entra e grava como pré-apuração (◇) até a planilha oficial chegar">🛠️ Pré-apurar pelo Jira</button>${txt}</div>`; }
// ---------- listeners (delegados, no fim do arquivo) ----------
document.getElementById('modal-body').addEventListener('click',(e)=>{ if(!ppaAberto()) return; const t=e.target.closest&&e.target.closest('button'); if(!t||!document.getElementById('ppa').contains(t)) return;
  if(t.hasAttribute('data-ppa-fechar')){ _ppa=null; fechaModal(); return; }
  if(t.hasAttribute('data-ppa-ciclo')){ const d=Number(t.getAttribute('data-ppa-ciclo'))||0; if(!d) return; _ppa.ym=pcYmSoma(_ppa.ym,d); _ppa.sobreOn=false; ppaCarrega(false); return; }
  if(t.hasAttribute('data-ppa-reler')){ ppaCarrega(true); return; }
  if(t.hasAttribute('data-ppa-termos-ok')){ const i=document.getElementById('ppa-termos'); if(i) _ppa.termos=i.value; _ppa.rasc=null; ppaPinta(); return; }
  if(t.hasAttribute('data-ppa-inclui')){ ppaDecide(t.getAttribute('data-ppa-inclui'),1); ppaPinta(); return; }
  if(t.hasAttribute('data-ppa-ignora')){ ppaDecide(t.getAttribute('data-ppa-ignora'),0); ppaPinta(); return; }
  if(t.hasAttribute('data-ppa-tira')){ const k=t.getAttribute('data-ppa-tira'); const X=ppaCalc(); const tk=X&&X.R&&X.R.tickets.find(x=>x.k===k);
    // incluído à mão sem casar por termo: tirar = desfazer a inclusão (volta ao ❓); casa por termo (ou foi por termo): ignorar nesta frente
    const casa=!!(tk&&pcPreCasa(X.ft,tk.resumo)); ppaDecide(k,(tk&&tk.porque==='manual'&&!casa)?null:0); ppaPinta(); return; }
  if(t.hasAttribute('data-ppa-volta')){ ppaDecide(t.getAttribute('data-ppa-volta'),null); ppaPinta(); return; }
  if(t.hasAttribute('data-ppa-gravar')){ ppaGravar(); return; }
  if(t.hasAttribute('data-ppa-salva')){ ppaSalvaEscolhas(); return; }
  if(t.hasAttribute('data-ppa-limpa')){ ppaLimpa(); return; } });
document.getElementById('modal-body').addEventListener('change',(e)=>{ if(!ppaAberto()) return; const t=e.target; if(!t||t.id!=='ppa-fr') return;
  const c=pcDe(_ppa.cid); const f=c&&pcFrente(c,t.value); if(!f) return; _ppa.fid=f.id; _ppa.termos=(f.jira&&f.jira.termos)||''; _ppa.rasc=null; _ppa.sobreOn=false; _ppa.tk={}; const ti=document.getElementById('ppa-termos'); if(ti) ti.value=_ppa.termos; ppaCarrega(false); });
document.getElementById('modal-body').addEventListener('keydown',(e)=>{ if(e.key!=='Enter'||!ppaAberto()) return; const t=e.target; if(!t||t.id!=='ppa-termos') return; e.preventDefault(); _ppa.termos=t.value; _ppa.rasc=null; ppaPinta(); });
document.getElementById('modal-body').addEventListener('toggle',(e)=>{ const d=e.target; if(!ppaAberto()||!d||!d.hasAttribute) return;   // guarda: o redesenho recria o <details> e dispara toggle de novo
  const k=d.hasAttribute('data-ppa-ign')?'ign':d.hasAttribute('data-ppa-pessoas')?'pessoas':''; if(k&&_ppa.abre[k]!==d.open) _ppa.abre[k]=d.open; },true);
// ✔ o botão do cartão e da grade por ciclo vive no #conteudo: o 16b delega `[data-pc-pre]` para ppaAbre (com guarda typeof)
