// Jira Insights · 14d · 🎙 CONDUZIR POR VOZ o 🧾 Preciso criar meus tickets (R085, 2026-12-07, a pedido do usuário:
// "na tela do 🧾, o app pergunta e escuta os passos seguintes, espelhando a tela; a gravação final só com a palavra confirmar").
// ======================================================================================
// A voz NÃO é um caminho novo: ela só muda os MESMOS campos que os cliques do 14b mudam (it.escolha, it.key, it.tempo,
// it.stId/it.stCat, m.passo) e chama renderMeusTickets() — a tela mostra o que foi entendido e a pessoa pode corrigir com o mouse.
// Nada é gravado por conta própria: só a fala "confirmar" chama mtExecuta(). Trava do planejamento e pedido de token ficam na tela
// (a voz diz "olhe a tela" e para). Sem SpeechRecognition o botão não aparece. Estado só em memória (estado.meus.voz).
// Funções PURAS (testadas em node + vm): mtvNorm, mtvTempo, mtvIntent, mtvPergunta. As demais têm efeito (microfone, fala, tela).
// O 14b só conhece este módulo por dois ganchos com typeof (mtvBotaoHTML, mtvBarraHTML). Listeners no FIM deste arquivo.
// ======================================================================================

// ---------------------------------------- PURAS ----------------------------------------
function mtvNorm(s){
  return String(s==null?'':s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')
    .replace(/[^a-z0-9:,.\s]/g,' ').replace(/[.,:]+/g,(m,i,t)=>(m.length===1&&i>0&&/\d/.test(t[i-1])&&/\d/.test(t[i+1]||''))?m:' ')   /* sem lookbehind (Safari < 16.4): só um separador ENTRE dígitos fica (1,5 · 1:30) */.replace(/\s+/g,' ').trim();
}
const MTV_UN={zero:0,um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,catorze:14,quatorze:14,
  quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20};
const MTV_DZ={vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90};
// "quarenta e cinco" → "45", "duas horas e quinze" → "2 horas e 15": o resto da conta é só de dígitos.
function mtvDigitiza(n){
  const t=n.split(' '); const out=[];
  for(let k=0;k<t.length;k++){
    const w=t[k];
    if(Object.prototype.hasOwnProperty.call(MTV_DZ,w)){
      let v=MTV_DZ[w];
      if(t[k+1]==='e'&&Object.prototype.hasOwnProperty.call(MTV_UN,t[k+2])&&MTV_UN[t[k+2]]>=1&&MTV_UN[t[k+2]]<=9){ v+=MTV_UN[t[k+2]]; k+=2; }
      out.push(String(v)); continue;
    }
    if(Object.prototype.hasOwnProperty.call(MTV_UN,w)){ out.push(String(MTV_UN[w])); continue; }
    out.push(w);
  }
  return out.join(' ');
}
// Fala → segundos (1 min a 24 h) ou null. "uma hora e meia"=5400, "meia hora"=1800, "2h30", "1:30", "90 minutos", "25 horas"=null.
function mtvTempo(fala){
  let s=mtvDigitiza(mtvNorm(fala));
  if(!s) return null;
  s=s.replace(/^(?:(?:foram|foi|levei|gastei|passei|uns|umas|cerca de|mais ou menos|aproximadamente|por volta de|total de|total|deu)\s+)+/,'');
  const num=(x)=>parseFloat(String(x).replace(',','.'));
  let seg=null, m;
  if(s==='meia hora'||s==='hora e meia') seg=s==='meia hora'?1800:5400;
  else if((m=s.match(/^(\d+(?:[.,]\d+)?) ?(?:horas?|h) (?:e )?meia$/))) seg=Math.round(num(m[1])*3600)+1800;
  else if((m=s.match(/^(\d+):(\d{1,2})$/))) seg=(+m[1])*3600+(+m[2])*60;
  else if((m=s.match(/^(\d+) ?(?:horas?|h) ?(?:e )?(\d{1,2}) ?(?:minutos?|min|m)?$/))){ if(+m[2]>59) return null; seg=(+m[1])*3600+(+m[2])*60; }
  else if((m=s.match(/^(\d+(?:[.,]\d+)?) ?(?:horas?|h)$/))) seg=Math.round(num(m[1])*3600);
  else if((m=s.match(/^(\d+(?:[.,]\d+)?) ?(?:minutos?|min|m)$/))) seg=Math.round(num(m[1])*60);
  else if((m=s.match(/^(\d+(?:[.,]\d+)?)$/))){ const v=num(m[1]); if(v>24) return null; seg=Math.round(v*3600); }
  if(seg==null||!(seg>=60)||seg>86400) return null;
  return seg;
}
const MTV_PARAR=['parar','para','chega','para de ouvir','parar de ouvir','cancela a voz','cancelar a voz','encerrar','sair da voz','desligar','desliga'];
const MTV_CONFIRMAR=['confirmar','confirma','confirma tudo','confirmar tudo','pode confirmar','confirmo','confirmo tudo','eu confirmo'];
const MTV_REPETIR=['repete','repetir','repita','de novo','como','o que','nao entendi','nao ouvi','pode repetir'];
const MTV_VOLTAR=['voltar','volta','volte','anterior','voltar passo','passo anterior','voltar um passo'];
const MTV_PROXIMO=['proximo','proxima','seguinte','avancar','continuar','continua','segue','seguir','pode seguir','pode avancar','vamos'];
const MTV_PRONTO=['pronto','prontinho','e isso','e so isso','so isso','e so','acabei','fim','terminei de contar','era isso'];
const MTV_SIM=['sim','isso','esse','este','pode','certo','correto','claro','ok','okay','exato','positivo','perfeito','beleza','fechado','afirmativo','uhum','aham'];
// Fala → {tipo, …}. tipo ∈ nada | parar | confirmar | repetir | voltar | proximo | pronto | status(cat) | tempo(seg) | criar | pular | sim | nao | texto(fala).
// "sim" NUNCA é confirmar: só as frases de MTV_CONFIRMAR gravam.
function mtvIntent(fala){
  const bruto=String(fala==null?'':fala).trim(); const n=mtvNorm(bruto);
  if(!n) return { tipo:'nada' };
  if(MTV_PARAR.includes(n)) return { tipo:'parar' };
  if(MTV_CONFIRMAR.includes(n)) return { tipo:'confirmar' };
  if(MTV_REPETIR.includes(n)) return { tipo:'repetir' };
  if(MTV_VOLTAR.includes(n)) return { tipo:'voltar' };
  if(MTV_PROXIMO.includes(n)) return { tipo:'proximo' };
  if(MTV_PRONTO.includes(n)) return { tipo:'pronto' };
  const ws=n.split(' '); const temNao=ws.includes('nao');
  if(/^(mantem|manter|mantenha|deixa como esta|deixar como esta|deixe como esta|nao muda|nao mudar|nao mexe|nao mexer|como esta|a fazer|aberto|mesmo status)\b/.test(n)) return { tipo:'status', cat:'manter' };
  const done=/\b(concluid[oa]s?|concluir|conclui|finalizad[oa]|finaliza|terminei|terminad[oa]|feito|resolvid[oa]|fechad[oa]|encerrad[oa])\b/.test(n);
  const andam=/\b(em andamento|andamento|fazendo|iniciar|inicia|iniciad[oa]|comecou|comecar)\b/.test(n);
  if(done||andam){ if(temNao) return { tipo:'status', cat:'manter' }; return { tipo:'status', cat:done?'done':'indeterminate' }; }
  const seg=mtvTempo(bruto); if(seg!=null) return { tipo:'tempo', seg };
  if(/^(cria|criar|crie)\b/.test(n)||n==='novo'||n==='nova'||n==='um novo') return { tipo:'criar' };
  if(/^(pula|pular|pule|deixa de fora|deixar de fora|deixe de fora|ignora|ignorar|ignore|descarta|descartar|nenhum|nenhuma)\b/.test(n)) return { tipo:'pular' };
  const w=(ws[0]==='e'&&ws.length>1)?ws.slice(1):ws;
  if(w.length<=4&&!temNao&&MTV_SIM.includes(w[0])) return { tipo:'sim' };
  if(w.length<=4&&(temNao||['errado','outro','outra','negativo','nope'].includes(w[0]))) return { tipo:'nao' };
  return { tipo:'texto', fala:bruto };
}
function mtvFmt(seg){ const h=Math.floor(seg/3600), mi=Math.round((seg%3600)/60); if(h&&mi) return h+'h'+(mi<10?'0':'')+mi; if(h) return h+'h'; return mi+'m'; }
function mtvFalaSeg(seg){
  const h=Math.floor(seg/3600), mi=Math.round((seg%3600)/60); const p=[];
  if(h) p.push(h+(h===1?' hora':' horas'));
  if(mi) p.push(mi+(mi===1?' minuto':' minutos'));
  return p.join(' e ')||'zero';
}
function mtvAtivos(m){ return (m.itens||[]).filter(it=>it.escolha!=='pular'); }
function mtvCurto(s,n){ s=String(s||'').replace(/\s+/g,' ').trim(); return s.length>n?s.slice(0,n-1)+'…':s; }
// Candidatos que a voz oferece no passo 2: a lista do servidor ou, sem ela, o ticket que a pessoa informou pela chave.
function mtvLista(it){
  if((it.cands||[]).length) return it.cands;
  if(it.escolha==='existe'&&it.key) return [{ k:it.key, resumo:it.keyResumo||'', status:it.keyStatus||it.statusAtual||'' }];
  return [];
}
function mtvDecidido(it){ return !!it.vozOk||it.escolha==='pular'; }
function mtvItemPronto(it){ return it.escolha==='pular'||(it.escolha==='existe'&&!!it.key)||(it.escolha==='novo'&&!!it.projeto&&!!String(it.titulo||'').trim()); }
// O que perguntar AGORA, só olhando o estado. Devolve {passo, i, texto, espera:[tipos]} ou um dos marcadores:
//   aguarda:true (leitura em andamento) · avanca:true (a conversa muda de passo) · parar:true (a voz fala e desliga) · auto:'…' (fala sem esperar resposta)
//   fase:'confirmar' = o fim do passo 4 (o "Confirmar tudo" da tela), onde SÓ a fala "confirmar" grava · fim:true = depois de gravar.
function mtvPergunta(m){
  if(!m) return null;
  const v=m.voz||{};
  if(m.passo===1){
    if(m.interpretando) return { passo:1, i:-1, aguarda:true };
    if(m.erro) return { passo:1, i:-1, texto:'Não consegui entender o texto. Olhe a tela.', parar:true };
    if(String(m.texto||'').trim()) return { passo:1, i:-1, texto:'Anotei. Quer acrescentar algo? Diga pronto quando terminar.', espera:['texto','pronto'] };
    return { passo:1, i:-1, texto:'Conte o que você fez, um projeto por vez. Diga pronto quando terminar.', espera:['texto','pronto'] };
  }
  if(m.passo===2){
    const itens=m.itens||[];
    for(const it of itens){
      if((it.chaveFb||'')==='conferindo…'||it.buscando) return { passo:2, i:it.i, aguarda:true };
    }
    for(const it of itens){
      if(mtvDecidido(it)) continue;
      const n=it.i+1; const ativ=mtvCurto(it.atividade||it.titulo,80);
      if(!it.projeto&&!(it.escolha==='existe'&&it.key)) return { passo:2, i:it.i, texto:`Item ${n}: ${ativ}. Não reconheci o projeto: escolha na tela.`, auto:'semProjeto' };
      const lista=mtvLista(it); const c=lista[it.vozC||0];
      if(c) return { passo:2, i:it.i, oferta:'ticket', cand:c.k, texto:`Item ${n}: ${ativ}. Achei ${c.k}${c.resumo?', '+mtvCurto(c.resumo,90):''}. É este?`, espera:['sim','nao','criar','pular'] };
      return { passo:2, i:it.i, oferta:'criar', texto:`Item ${n}: ${ativ}. ${lista.length?'Não há outro parecido.':'Não achei ticket parecido.'} Crio um novo?`, espera:['sim','criar','nao','pular'] };
    }
    const falta=itens.find(it=>!mtvItemPronto(it));
    if(falta) return { passo:2, i:falta.i, texto:`Falta decidir o item ${falta.i+1} na tela. Olhe a tela.`, parar:true };
    if(!mtvAtivos(m).length) return { passo:2, i:-1, texto:'Todos os itens ficaram de fora. Olhe a tela.', parar:true };
    return { passo:2, i:-1, avanca:true, texto:'Certo, vamos às horas.' };
  }
  if(m.passo===3){
    const ativos=mtvAtivos(m);
    for(const it of ativos){
      if(it.exec&&it.exec.apontou) continue;
      if(it.vozT) continue;
      if(mtvTempo(it.tempo||'')!=null) continue;
      const k=(it.exec&&it.exec.key)||(it.escolha==='existe'?it.key:'');
      return { passo:3, i:it.i, texto:`Quanto tempo ${k?'em '+k:'no ticket novo '+mtvCurto(it.titulo,60)}?`, espera:['tempo','pular'] };
    }
    if(!v.totOk){
      const tot=ativos.reduce((s,it)=>s+((it.exec&&it.exec.apontou)?0:(mtvTempo(it.tempo||'')||0)),0);
      return { passo:3, i:-1, fase:'total', texto:tot?`Total ${mtvFalaSeg(tot)}. Posso seguir para os status?`:'Nenhuma hora será apontada. Posso seguir para os status?', espera:['sim','proximo','nao'] };
    }
    return { passo:3, i:-1, avanca:true, texto:'Vamos aos status.' };
  }
  if(m.passo===4){
    const ativos=mtvAtivos(m);
    for(const it of ativos){
      if(it.vozSt||(it.exec&&it.exec.stOk)) continue;
      if(it.escolha==='existe'){
        if(it.transCarr||(!it.trans&&!it.transErro)) return { passo:4, i:it.i, aguarda:true };
        if(it.transErro||!(it.trans||[]).length) return { passo:4, i:it.i, texto:`${it.key}: não consegui ver as mudanças de status possíveis. Olhe a tela se quiser mudar.`, auto:'pulaSt' };
        return { passo:4, i:it.i, texto:`${it.key} está em ${it.statusAtual||'um status que não conheço'}. Muda para concluído, em andamento ou mantém?`, espera:['status','proximo'] };
      }
      return { passo:4, i:it.i, texto:`O ticket novo ${mtvCurto(it.titulo,60)} nasce como a fazer, em andamento ou concluído?`, espera:['status','proximo'] };
    }
    const resumo=(typeof mtResumoPlano==='function')?mtResumoPlano(m):'';
    return { passo:4, i:-1, fase:'confirmar', texto:`Resumo: ${resumo||'tudo pronto'}. Diga confirmar para gravar, ou voltar.`, espera:['confirmar','voltar'] };
  }
  if(m.executando) return { passo:5, i:-1, aguarda:true };
  const falhas=(typeof mtFalhas==='function')?mtFalhas(m):0;
  if(falhas) return { passo:5, i:-1, fim:true, texto:`${falhas} ${falhas===1?'ação não deu':'ações não deram'} certo. Olhe a tela.` };
  return { passo:5, i:-1, fim:true, texto:'Pronto. Tudo foi gravado no Jira.' };
}

// ---------------------------------------- COM EFEITO ----------------------------------------
let _mtv=null;   // {v, rec, tok, got, tmrEsp, tmrVista, tmrTts}
function mtvSR(){ return window.SpeechRecognition||window.webkitSpeechRecognition||null; }
function mtvViva(){ return !!(_mtv&&_mtv.v&&_mtv.v.on&&estado.meus&&estado.meus.voz===_mtv.v&&estado.vista==='meustickets'&&!document.hidden); }
function mtvLimpaTimers(t){ if(!t) return; clearTimeout(t.tmrEsp); clearTimeout(t.tmrTts); clearInterval(t.tmrVista); }
function mtvDesliga(msg){
  const t=_mtv; _mtv=null;
  if(t){ t.tok=-1; mtvLimpaTimers(t); try{ if(t.rec){ if(t.rec.abort) t.rec.abort(); else if(t.rec.stop) t.rec.stop(); } }catch(e){} if(t.v) t.v.on=false; }
  try{ if(window.speechSynthesis) window.speechSynthesis.cancel(); }catch(e){}
  const m=estado.meus; if(m&&m.voz) m.voz=null;
  if(msg){ try{ toast(msg,'warn'); }catch(e){} }
  if(estado.vista==='meustickets'){ try{ renderMeusTickets(); }catch(e){} }
}
// Atualiza só a barra (sem redesenhar a tela inteira: não rouba foco nem apaga o que está sendo digitado).
function mtvPinta(){
  const v=_mtv&&_mtv.v; if(!v) return;
  const e=document.getElementById('mtv-estado'); if(e) e.textContent=mtvEstadoTxt(v);
  const p=document.getElementById('mtv-pergunta'); if(p) p.textContent=v.pergunta||'';
  const o=document.getElementById('mtv-ouvi'); if(o) o.textContent=v.ouvi?('ouvi: “'+v.ouvi+'”'):'';
  const b=document.getElementById('mtv-barra'); if(b) b.setAttribute('data-fase',v.fase||'');
}
function mtvEstadoTxt(v){ return v.fase==='ouvindo'?'🎙 ouvindo…':v.fase==='falando'?'🔊 falando…':'⏳ um instante…'; }
function mtvFala(texto, depois){
  const t=_mtv; if(!t) return; const v=t.v; const tok=++t.tok;
  v.fase='falando'; v.pergunta=texto; mtvPinta();
  let feito=false;
  const fim=()=>{ if(feito) return; feito=true; clearTimeout(t.tmrTts);
    if(_mtv!==t||t.tok!==tok||!mtvViva()) return;
    v.fase='parado'; mtvPinta(); if(depois) depois(); };
  const S=window.speechSynthesis; const U=window.SpeechSynthesisUtterance;
  if(!S||!U){ t.tmrTts=setTimeout(fim,0); return; }
  try{
    S.cancel();
    const u=new U(texto); u.lang='pt-BR';
    try{ const vs=S.getVoices?S.getVoices():[]; const pt=vs.find(x=>/^pt[-_]BR/i.test(x.lang||''))||vs.find(x=>/^pt/i.test(x.lang||'')); if(pt) u.voice=pt; }catch(e){}
    u.onend=fim; u.onerror=fim;
    t.tmrTts=setTimeout(fim, 4000+String(texto).length*110);   // rede de segurança: alguns navegadores não disparam o onend
    S.speak(u);
  }catch(e){ t.tmrTts=setTimeout(fim,0); }
}
function mtvOuve(){
  const t=_mtv; if(!t||!mtvViva()) return; const v=t.v;
  if(v.fase==='falando') return;   // nunca ouvir enquanto fala (eco): quem chama espera o fim da fala
  const SR=mtvSR(); if(!SR){ mtvDesliga('Este navegador não escuta por voz.'); return; }
  const tok=++t.tok; t.got=false;
  v.fase='ouvindo'; mtvPinta();
  let rec;
  try{ rec=new SR(); rec.lang='pt-BR'; rec.interimResults=false; rec.continuous=false; rec.maxAlternatives=1; }catch(e){ mtvDesliga('Não consegui usar o microfone.'); return; }
  t.rec=rec;
  rec.onresult=(ev)=>{ try{
      if(_mtv!==t||t.tok!==tok||t.got) return;
      const fala=String((ev&&ev.results&&ev.results[0]&&ev.results[0][0]&&ev.results[0][0].transcript)||'').trim();
      if(!fala) return;
      t.got=true; mtvRecebe(fala);
    }catch(e){} };
  rec.onerror=(ev)=>{ const er=ev&&ev.error; if(_mtv!==t||t.tok!==tok) return;
    if(er==='no-speech'||er==='aborted') return;
    mtvDesliga(er==='not-allowed'||er==='service-not-allowed'?'Permita o microfone para conduzir por voz.':'O microfone parou. Siga pela tela ou ligue a voz de novo.'); };
  rec.onend=()=>{ if(_mtv!==t||t.tok!==tok||t.got||!mtvViva()) return;
    v.nao=(v.nao||0)+1;
    if(v.nao>=2){ mtvDesliga('Não ouvi nada. Parei de ouvir — toque em 🎙 para continuar.'); return; }
    mtvPassa(true); };
  try{ rec.start(); }catch(e){ mtvDesliga('Não consegui usar o microfone.'); }
}
// Um passo da conversa: olha o estado, decide a pergunta e fala; depois da fala, ouve.
function mtvPassa(repete){
  const t=_mtv; if(!t) return;
  if(!mtvViva()){ mtvDesliga(); return; }
  const m=estado.meus; const v=t.v;
  clearTimeout(t.tmrEsp);
  const p=mtvPergunta(m);
  if(!p){ mtvDesliga(); return; }
  v.i=p.i;
  if(p.aguarda){
    v.esp=(v.esp||0)+1;
    if(v.esp>60){ mtvDesliga('Demorou demais. Olhe a tela.'); return; }
    v.fase='parado'; v.pergunta='Um instante…'; mtvPinta();
    t.tmrEsp=setTimeout(()=>mtvPassa(), 400); return;
  }
  v.esp=0;
  if(p.avanca){
    if(m.passo===2){ m.passo=3; }
    else if(m.passo===3){ if(mtTemposInvalidos(m)){ mtvDesliga('Há um tempo inválido. Olhe a tela.'); return; } m.passo=4; }
    renderMeusTickets(); mtvPassa(); return;
  }
  if(p.parar){ mtvFala(p.texto, ()=>mtvDesliga()); return; }
  if(p.fim){ mtvFala(p.texto, ()=>mtvDesliga()); return; }
  if(p.auto){
    mtvFala(p.texto, ()=>{ if(!mtvViva()) return; const it=(m.itens||[])[p.i];
      if(it){ if(p.auto==='semProjeto') it.vozOk=true; else if(p.auto==='pulaSt') it.vozSt=true; }
      mtvPassa(); });
    return;
  }
  v.ultima=p;
  mtvFala(p.texto, ()=>mtvOuve());
}
// O que a pessoa disse vira o mesmo que um clique.
async function mtvRecebe(fala){
  const t=_mtv; if(!t||!mtvViva()) return;
  const m=estado.meus; const v=t.v;
  v.ouvi=fala; v.nao=0; mtvPinta();
  const p=mtvPergunta(m); const it0=p&&p.i>=0?(m.itens||[])[p.i]:null;
  const intent=mtvIntent(fala);
  if(intent.tipo==='pronto'&&p&&(p.passo===2||p.fase==='total')) intent.tipo='sim';   // "é isso" respondendo "é este?" é um sim
  if(intent.tipo==='parar'){ mtvDesliga(); return; }
  if(intent.tipo==='repetir'||intent.tipo==='nada'){ mtvPassa(true); return; }
  if(intent.tipo==='voltar'){ mtvVolta(); return; }
  if(!p||p.aguarda){ mtvPassa(); return; }
  const ret=()=>{ if(_mtv===t&&mtvViva()){ try{ renderMeusTickets(); }catch(e){} mtvPassa(); } };
  const nao=(txt)=>{ mtvFala(txt||'Não entendi.', ()=>mtvPassa(true)); };
  // ---- passo 1: o relato ----
  if(p.passo===1){
    let texto=''; let pronto=intent.tipo==='pronto';
    if(!pronto){
      texto=intent.tipo==='texto'?intent.fala:fala;
      const mm=texto.match(/^([\s\S]*?)[\s,.;]*\b(?:pronto|é isso|e isso)\W*$/i);
      if(mm&&mm[1].trim()){ texto=mm[1].trim(); pronto=true; }
    }
    if(texto){ m.texto=((m.texto||'').trim()+(m.texto?'\n':'')+texto).trim(); try{ mtSalvaRasc(); }catch(e){} const ta=document.getElementById('mt-texto'); if(ta) ta.value=m.texto; }
    if(!pronto){ if(!mtvViva()) return; mtvFala('Anotado. Algo mais? Diga pronto quando terminar.', ()=>mtvOuve()); return; }
    if(!String(m.texto||'').trim()){ nao('Ainda não ouvi o que você fez. Conte, por favor.'); return; }
    if(!idApontar()){ mtvDesliga('Identifique-se na tela e ligue a voz de novo.'); abreIdentidade(); return; }
    await mtEntender();
    if(_mtv!==t||!mtvViva()) return;
    mtvPassa(); return;
  }
  // ---- passo 2: este ticket? ----
  if(p.passo===2&&it0){
    if(p.oferta==='ticket'){
      if(intent.tipo==='sim'){ mtvUsa(it0,p.cand); it0.vozOk=true; ret(); return; }
      if(intent.tipo==='nao'||intent.tipo==='proximo'){ it0.vozC=(it0.vozC||0)+1; mtvPassa(); return; }
      if(intent.tipo==='criar'){ if(mtvNovo(it0)){ it0.vozOk=true; ret(); } else nao('Este item não tem projeto: escolha na tela.'); return; }
      if(intent.tipo==='pular'){ it0.escolha='pular'; it0.vozOk=true; ret(); return; }
    } else {
      if(intent.tipo==='sim'||intent.tipo==='criar'){ if(mtvNovo(it0)){ it0.vozOk=true; ret(); } else nao('Este item não tem projeto: escolha na tela.'); return; }
      if(intent.tipo==='nao'||intent.tipo==='pular'){ it0.escolha='pular'; it0.vozOk=true; ret(); return; }
    }
    nao('Não entendi. Diga sim, não, criar ou pular.'); return;
  }
  // ---- passo 3: horas ----
  if(p.passo===3){
    if(p.fase==='total'){
      if(intent.tipo==='sim'||intent.tipo==='proximo'){ v.totOk=true; mtvPassa(); return; }
      if(intent.tipo==='nao'){ nao('Corrija na tela ou diga voltar.'); return; }
      nao('Diga sim para seguir ou corrija na tela.'); return;
    }
    if(it0){
      if(intent.tipo==='tempo'){ it0.tempo=mtvFmt(intent.seg); it0.vozT=true; ret(); return; }
      if(intent.tipo==='pular'||intent.tipo==='proximo'){ it0.tempo=''; it0.vozT=true; ret(); return; }
    }
    nao('Não entendi o tempo. Diga, por exemplo, uma hora e meia.'); return;
  }
  // ---- passo 4: status e o "confirmar" ----
  if(p.passo===4){
    if(p.fase==='confirmar'){
      if(intent.tipo==='confirmar'){
        v.fase='parado'; v.pergunta='Gravando… não feche a tela.'; mtvPinta();
        await mtExecuta();
        if(_mtv!==t) return;
        if(!estado.meus||estado.meus!==m||m.passo!==5||m.executando){ mtvDesliga('Olhe a tela: a gravação não começou.'); return; }
        mtvPassa(); return;
      }
      if(intent.tipo==='sim'||intent.tipo==='proximo'){ mtvFala('Para gravar, diga confirmar.', ()=>mtvOuve()); return; }
      nao('Diga confirmar para gravar, ou voltar.'); return;
    }
    if(intent.tipo==='confirmar'){ nao('Ainda faltam perguntas. Responda sobre este ticket primeiro.'); return; }
    if(it0&&(intent.tipo==='status'||intent.tipo==='proximo')){
      const cat=intent.tipo==='proximo'?'manter':intent.cat;
      if(it0.escolha==='existe'){
        let tr=null;
        if(cat==='done') tr=(it0.trans||[]).find(x=>x.categoria==='done'&&!/cancel/i.test(x.para||x.nome||''))||(it0.trans||[]).find(x=>x.categoria==='done');
        else if(cat==='indeterminate') tr=(it0.trans||[]).find(x=>x.categoria==='indeterminate');
        if(cat==='manter'){ it0.stId=''; it0.stNome=''; it0.stCatSel=''; }
        else if(tr){ it0.stId=tr.id; it0.stNome=tr.para||tr.nome; it0.stCatSel=tr.categoria; }
        else { nao(`Este ticket não tem a opção ${cat==='done'?'concluído':'em andamento'} agora. Escolha outra ou diga mantém.`); return; }
      } else { it0.stCat=cat==='manter'?'':cat; }
      it0.vozSt=true; ret(); return;
    }
    nao('Não entendi. Diga concluído, em andamento ou mantém.'); return;
  }
  mtvPassa();
}
// Os mesmos efeitos do clique em "este ticket" e em "🆕 Criar novo" do passo 2 (14b).
function mtvUsa(it,k){
  if(it.escolha!=='existe'||it.key!==k) mtTrocaTicket(it);
  it.escolha='existe'; it.key=k; const c=(it.cands||[]).find(x=>x.k===k);
  if(c) it.statusAtual=c.status; else if(it.keyStatus) it.statusAtual=it.keyStatus;
}
function mtvNovo(it){
  if(!it.projeto) return false;
  if(!String(it.titulo||'').trim()) it.titulo=String(it.atividade||'').trim().slice(0,250);
  if(!String(it.titulo||'').trim()) return false;
  if(it.escolha!=='novo'){ mtTrocaTicket(it); it.escolha='novo'; it.key=''; if(it.concluido&&!it.stCat) it.stCat='done'; }
  return true;
}
// "voltar": ao passo anterior (só onde o 14b deixa), e a voz pergunta de novo o que ficou para trás.
function mtvVolta(){
  const t=_mtv; if(!t||!mtvViva()) return; const m=estado.meus; const v=t.v;
  const alvo=m.passo-1;
  if(alvo<1||!mtPodeVoltar(m,alvo)){ mtvFala('Não dá para voltar daqui.', ()=>mtvPassa(true)); return; }
  m.passo=alvo;
  (m.itens||[]).forEach(it=>{
    if(alvo===2){ it.vozOk=false; it.vozC=0; }
    if(alvo===3){ it.vozT=false; v.totOk=false; }
    if(alvo===4){ it.vozSt=false; }
  });
  if(alvo<=3) v.totOk=false;
  renderMeusTickets(); mtvFala('Voltando.', ()=>mtvPassa());
}
function mtvLiga(){
  const SR=mtvSR(); if(!SR) return;
  if(_mtv) return;
  const m=estado.meus; if(!m) return;
  if(!idApontar()){ abreIdentidade('conduzir o relato por voz',{ leitura:true, depois:()=>{ if(estado.vista==='meustickets') renderMeusTickets(); } }); return; }
  const v={ on:true, fase:'parado', ouvi:'', pergunta:'', i:-1, erro:'', nao:0, esp:0, totOk:false };
  m.voz=v;
  _mtv={ v, rec:null, tok:0, got:false, tmrEsp:null, tmrVista:null, tmrTts:null };
  _mtv.tmrVista=setInterval(()=>{ if(_mtv&&!mtvViva()) mtvDesliga(); }, 400);
  renderMeusTickets();
  mtvPassa();
}
// ---------------------------------------- TELA ----------------------------------------
function mtvBotaoHTML(m){
  if(!mtvSR()||!m||m.voz||m.executando||m.passo>=5) return '';
  return `<div class="mtv-liga"><button class="btn" id="mt-voz" data-tip="O app pergunta e escuta cada passo; você responde falando. Nada é gravado até você dizer confirmar.">🎙 Conduzir por voz</button></div>`;
}
function mtvBarraHTML(m){
  const v=m&&m.voz; if(!v) return '';
  return `<div class="mtv-barra" id="mtv-barra" role="region" aria-label="Condução por voz" aria-live="polite" data-fase="${escA(v.fase||'')}">
    <span class="mtv-estado" id="mtv-estado">${esc(mtvEstadoTxt(v))}</span>
    <span class="mtv-pergunta" id="mtv-pergunta">${esc(v.pergunta||'')}</span>
    <span class="mtv-ouvi muted small" id="mtv-ouvi">${v.ouvi?esc('ouvi: “'+v.ouvi+'”'):''}</span>
    <span class="mtv-acoes"><button class="btn" data-mtv-repete type="button">↻ Repetir</button><button class="btn" data-mtv-para type="button">■ Parar</button></span></div>`;
}
// ---------------------------------------- LISTENERS ----------------------------------------
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='meustickets') return;
  const t=e.target.closest&&e.target.closest('#mt-voz,[data-mtv-repete],[data-mtv-para]');
  if(!t) return;
  if(t.id==='mt-voz'){ mtvLiga(); return; }
  if(t.hasAttribute('data-mtv-para')){ mtvDesliga(); return; }
  if(t.hasAttribute('data-mtv-repete')){ if(_mtv&&mtvViva()){ try{ if(_mtv.rec&&_mtv.rec.abort) _mtv.rec.abort(); }catch(x){} _mtv.tok++; mtvPassa(true); } }
});
document.addEventListener('visibilitychange',()=>{ if(document.hidden&&_mtv) mtvDesliga(); });
window.addEventListener('pagehide',()=>{ if(_mtv) mtvDesliga(); });
