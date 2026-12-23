// Dexterity Hub · 🪟 janela de login do Microsoft Teams (2026-12-22). Duas passagens na MESMA janela:
//  IDA   /teams/entrar.html?state&nonce&cc → marca a janela e vai ao authorize (a URL vem SEMPRE de ?auth=cfg, nunca da query).
//  VOLTA a Microsoft devolve em /#code=…&state=…; o <head> do index.html manda para cá (#code&state) e o resultado volta à aba do Teams.
// O verifier do PKCE nunca passa por aqui: a troca do code é feita na aba que abriu a janela (13c › lgVolta).
// Só o app do Hub recebe o resultado (revisão de 2026-12-22): outro app do Teams pode abrir esta janela (basta pôr o nosso domínio
// nos validDomains dele), e o Teams entrega o resultado a quem abriu. Nas duas passagens a janela pergunta ao Teams qual app a abriu
// (`app.getContext().app.appId`) e recusa quando é outro. Sem o id no contexto (alguns clientes móveis), segue.
(function(){
  'use strict';
  var RE=/^[A-Za-z0-9_-]{20,128}$/;
  var APP_DO_MANIFESTO='fcbfc4ae-51ae-461b-9f85-e8f580f945ef';
  var mt=window.microsoftTeams;
  function diz(t){ var el=document.getElementById('tm-recado'); if(el) el.textContent=t; }
  function falha(motivo, texto){
    diz(texto);
    if(mt) mt.app.initialize().then(function(){ mt.authentication.notifyFailure(motivo); }).catch(function(){});
  }
  function lerCfg(){ return fetch('/api/config?auth=cfg',{ cache:'no-store' }).then(function(r){ return r.ok?r.json():null; }); }
  // true = o app que abriu a janela é o Hub (ou o Teams não disse qual é); false = outro app.
  function eNossoApp(extras){
    if(!mt) return Promise.resolve(false);
    var aceitos=[APP_DO_MANIFESTO].concat(Array.isArray(extras)?extras:[]).map(function(x){ return String(x).toLowerCase(); });
    return mt.app.initialize().then(function(){ return mt.app.getContext(); }).then(function(ctx){
      var id=ctx&&ctx.app&&ctx.app.appId?String(ctx.app.appId).toLowerCase():'';
      return !id||aceitos.indexOf(id)>=0;
    }, function(){ return false; });
  }
  var OUTRO_APP='Esta janela de login é do Dexterity Hub e foi aberta por outro app do Teams. Feche esta janela.';

  var hash=location.hash.slice(1);
  if(/(^|&)(code|error)=/.test(hash)&&/(^|&)state=/.test(hash)){
    var h=new URLSearchParams(hash);
    var code=h.get('code')||'', state=h.get('state')||'', erro=h.get('error')||'';
    history.replaceState(null,'',location.pathname);
    diz('Pode fechar esta janela.');
    if(!mt){ diz('Abra pelo Microsoft Teams. Pode fechar esta janela.'); return; }
    lerCfg().catch(function(){ return null; }).then(function(j){ return eNossoApp(j&&j.teamsApps); }).then(function(nosso){
      if(!nosso){ falha('app', OUTRO_APP); return; }
      if(code) mt.authentication.notifySuccess(JSON.stringify({ code:code, state:state }));
      else mt.authentication.notifyFailure(String(erro||'erro').slice(0,80));
    });
    return;
  }

  var q=new URLSearchParams(location.search);
  var st=q.get('state')||'', nonce=q.get('nonce')||'', cc=q.get('cc')||'';
  if(!(RE.test(st)&&RE.test(nonce)&&RE.test(cc))){ falha('pedido','Pedido de login inválido. Feche esta janela e tente de novo.'); return; }
  lerCfg().then(function(j){
    var e=j&&j.ok&&j.entra;
    if(!e){ falha('servidor','Não consegui falar com o servidor. Feche esta janela e tente de novo.'); return; }
    var aut=String(e.autorizar||'');
    if(!(e.ativo&&/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/)/.test(aut))){ falha('desligado','O login com a Microsoft não está ligado neste painel.'); return; }
    return eNossoApp(j.teamsApps).then(function(nosso){
      if(!nosso){ falha('app', OUTRO_APP); return; }
      var p={ response_type:'code', client_id:String(e.clientId||''), redirect_uri:location.origin+'/', response_mode:'fragment', scope:'openid profile email', state:st, nonce:nonce, code_challenge:cc, code_challenge_method:'S256' };
      var qs=Object.keys(p).map(function(k){ return k+'='+encodeURIComponent(p[k]); }).join('&');
      try{ sessionStorage.setItem('jirainsight_teams_popup', String(Date.now())); }
      catch(err){ falha('armazenamento','O navegador bloqueou o armazenamento temporário. Feche esta janela.'); return; }
      location.replace(aut+(aut.indexOf('?')>=0?'&':'?')+qs);
    });
  }).catch(function(){ falha('servidor','Não consegui falar com o servidor. Feche esta janela e tente de novo.'); });
})();
