// Qualquer falha na abertura aparece numa faixa vermelha no rodapé, sem precisar do console.
function mostrarErroGlobal(m){
  let d=document.getElementById('erro-global');
  if(!d){d=document.createElement('div');d.id='erro-global';document.body.appendChild(d)}
  d.setAttribute('style','position:fixed;left:0;right:0;bottom:0;background:#b3261e;color:#fff;padding:10px 14px;z-index:99;font:14px Arial,sans-serif;white-space:pre-wrap');
  d.textContent='Erro inesperado: '+m+'\n\nSe algo não foi gravado, recarregue a página. Copie esta mensagem se o erro voltar.  ';
  const b=document.createElement('button');b.textContent='Fechar';b.onclick=()=>d.remove();d.appendChild(b);
}
window.addEventListener('error',e=>mostrarErroGlobal((e.message||'')+(e.error&&e.error.stack?'\n'+e.error.stack.split('\n').slice(0,3).join('\n'):'')));
window.addEventListener('unhandledrejection',e=>mostrarErroGlobal((e.reason&&e.reason.message)||String(e.reason)));
(async()=>{
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const main=$('#main'),nav=$('#nav');
const dh=iso=>new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
// Aviso curto no canto da tela; erros ficam mais tempo.
function avisar(t,ruim=false,acaoB=null){
  const d=document.createElement('div');d.className='aviso'+(ruim?' ruim':'');d.textContent=t;
  if(ruim)d.setAttribute('role','alert');$('#avisos').appendChild(d);if(acaoB){const b=document.createElement('button');b.type='button';b.textContent=acaoB.rotulo;b.onclick=()=>{d.remove();acaoB.fn()};d.appendChild(b)}setTimeout(()=>d.remove(),ruim||acaoB?9000:5000);
}
// Diálogo próprio. Devolve null ao cancelar; ao confirmar, true ou um objeto com os campos.
function perguntar({titulo,texto='',ok='Confirmar',perigo=false,campos=[]}){
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='dlg';d.setAttribute('aria-labelledby','dlg-t');
    d.innerHTML='<form method="dialog"><h3 id="dlg-t">'+esc(titulo)+'</h3>'+(texto?'<p>'+esc(texto)+'</p>':'')
      +campos.map((c,i)=>'<label for="dlg-c'+i+'">'+esc(c.rotulo)+'</label>'+(c.opcoes?'<select id="dlg-c'+i+'">'+c.opcoes.map(o=>'<option'+(o===c.valor?' selected':'')+'>'+esc(o)+'</option>').join('')+'</select>':'<input id="dlg-c'+i+'" type="'+(c.tipo||'text')+'" value="'+esc(c.valor||'')+'"'+(c.min?' min="'+c.min+'"':'')+(c.dica?' placeholder="'+esc(c.dica)+'"':'')+(c.obrigatorio?' required':'')+'>')).join('')
      +'<div class="row"><button type="button" class="sec">Cancelar</button><button type="submit" class="'+(perigo?'per':'')+'">'+esc(ok)+'</button></div></form>';
    let r=null;
    d.querySelector('.sec').onclick=()=>d.close();
    d.querySelector('form').onsubmit=e=>{e.preventDefault();r=campos.length?Object.fromEntries(campos.map((c,i)=>[c.id,d.querySelector('#dlg-c'+i).value])):true;d.close()};
    d.onclose=()=>{d.remove();res(r)};
    document.body.appendChild(d);d.showModal();
  });
}
// Liga um botão a uma ação e ignora novos cliques enquanto ela não termina.
function acao(b,fn){
  if(!b)return;let ocupado=false;
  b.onclick=async ev=>{if(ev)ev.preventDefault();if(ocupado)return;ocupado=true;if('disabled' in b)b.disabled=true;try{await fn(ev)}catch(e){avisar(e.message||String(e),true)}finally{ocupado=false;if('disabled' in b)b.disabled=false}};
}
// No artifact do Claude o download passa pelo próprio Claude; no arquivo local, é o download normal.
const saida=window.claude&&claude.use?claude.use('downloads').catch(()=>null):null;
async function baixarArquivo(nome,conteudo,tipo){
  const via=saida&&await saida;
  if(via){await via.save({filename:nome,data:new Blob(Array.isArray(conteudo)?conteudo:[conteudo],{type:tipo})});return}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(Array.isArray(conteudo)?conteudo:[conteudo],{type:tipo}));a.download=nome;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
// A janela é aberta antes do processamento: depois dele o navegador poderia bloqueá-la como pop-up.
async function imprimir(nome,gerar){
  let w=null;try{w=window.open('','_blank')}catch(e){}
  try{
    if(w)w.document.write('<p style="font:14px Arial">Gerando documento…</p>');
    const html=await gerar(t=>{if(w&&w.document.body)w.document.body.innerHTML='<p style="font:14px Arial">Gerando documento… '+esc(t)+'</p>'});
    if(!w){await baixarArquivo(nome+'.html',html,'text/html');avisar('O navegador não abriu a janela de impressão. O documento foi baixado em HTML: abra e use Imprimir > Salvar como PDF.');return}
    w.document.open();w.document.write(html);w.document.close();
    await Promise.all([...w.document.images].map(i=>i.decode().catch(()=>{})));
    setTimeout(()=>{try{w.print()}catch(e){}},300);
  }catch(e){if(w)w.close();throw e}
}
const passo=t=>{main.innerHTML='<div class="card"><p class="mut">Abrindo o registro… etapa: '+esc(t)+'</p></div>'};
passo('banco de dados');
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
let store,modoSeguro=false;try{store=RT.idbStore();await store.all('config')}catch(e){main.innerHTML='<div class="card"><b class="bad">Não foi possível abrir os registros neste navegador.</b><p>'+esc(e.message)+'</p><p class="mut">Nada foi gravado nesta sessão. Feche as outras abas do app, recarregue esta página e, se o problema continuar, me envie esta mensagem.</p></div>';const b=document.createElement('button');b.id='bseguro';b.textContent='Abrir em modo seguro (nada é gravado)';main.querySelector('.card').appendChild(b);await new Promise(res=>{b.onclick=res});store=RT.memStore();modoSeguro=true}
const app=RT.makeApp(store);
passo('configurações');
let cfg=await app.getConfig();
// ---- Bloqueio por PIN: ao abrir e depois de um tempo sem uso. A tela fica coberta; o que estava sendo escrito continua lá.
let travado=null,ultimoUso=Date.now(),travaCfg=await app.travaInfo();
function bloquear(){
  if(travado)return travado;
  const d=document.createElement('dialog');d.className='trava';d.setAttribute('aria-labelledby','tr-t');
  const tela=cod=>{d.innerHTML='<form method="dialog"><h2 id="tr-t">Registro bloqueado</h2>'+(cod?'<label for="tr-c">Código de recuperação</label><input id="tr-c" autocomplete="off" autocapitalize="characters" spellcheck="false" required><label for="tr-n">PIN novo, de 4 a 8 números</label><input id="tr-n" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required>':'<label for="tr-p">PIN</label><input id="tr-p" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required>')+'<p id="tr-m" class="bad" role="alert"></p><button class="b pri">'+(cod?'Trocar o PIN e abrir':'Abrir')+'</button><button type="button" class="b sec" id="tr-e">'+(cod?'Voltar':'Esqueci o PIN')+'</button></form>';
    d.querySelector('#tr-e').onclick=()=>tela(!cod);d.querySelector('input').focus()};
  let abrir;travado=new Promise(r=>abrir=r);let ocup=false;
  d.addEventListener('submit',async e=>{
    e.preventDefault();if(ocup)return;ocup=true;const m=d.querySelector('#tr-m'),p=d.querySelector('#tr-p'),b=d.querySelector('.pri');b.disabled=true;m.textContent='';
    try{
      if(p){if(!await app.conferirPin(p.value)){p.value='';throw new Error('PIN incorreto.')}}
      else await app.trocarPin(d.querySelector('#tr-n').value,d.querySelector('#tr-c').value);
      travado=null;ultimoUso=Date.now();d.close();d.remove();abrir();
    }catch(x){m.textContent=x.message;b.disabled=false;d.querySelector('input').focus()}finally{ocup=false}
  });
  d.addEventListener('cancel',e=>e.preventDefault());d.addEventListener('close',()=>{if(travado&&document.body.contains(d))d.showModal()});
  document.body.appendChild(d);d.showModal();tela(false);return travado;
}
if(travaCfg&&travaCfg.ativa&&!modoSeguro)await bloquear();
for(const e of['pointerdown','keydown','wheel','touchstart'])addEventListener(e,()=>{if(!travado&&!semUso())ultimoUso=Date.now()},{passive:true,capture:true});
// Confere também na volta à aba: com o aparelho dormindo, o relógio da página para.
function semUso(){if(travado||!travaCfg||!travaCfg.ativa||Date.now()-ultimoUso<travaCfg.minutos*60000)return false;if(typeof gravarRascunho==='function')gravarRascunho().catch(()=>{});bloquear();return true}
setInterval(semUso,5000);addEventListener('focus',semUso);document.addEventListener('visibilitychange',()=>{if(!document.hidden)semUso()});
app.log('app.open',{}).catch(()=>{});
let hRef=null,alertaPasta=[],precisaAutorizar=false,pastaAutorizada=false;
passo('montando telas');
const V={};let copiaSel=null,termoBusca='';
// Barras horizontais de uma cor: a comparação está no comprimento, e o rótulo fica ao lado de cada uma.
function barras(itens,total){
  const l=itens.filter(x=>x[1]>0),max=Math.max(1,...l.map(x=>x[1]));
  if(!l.length)return '<p class="mut">Sem dados no período.</p>';
  return l.map(([k,v])=>'<div class="barra"><span>'+esc(k)+'</span><div class="trilho"><div style="width:'+(v/max*100).toFixed(1)+'%"></div></div><b title="'+(total?Math.round(v/total*100)+'%':'')+'">'+v+'</b></div>').join('');
}
function painelCopia(c){
  return '<div class="card"><b>Copiar do dia anterior ('+RT.brDate(c.origem)+')</b><p class="mut">Marque as atividades que quer copiar para o dia selecionado.</p><div>'
    +(c.atividades.map(a=>'<label class="copia-item"><input type="checkbox" data-cp="'+a.id+'" checked style="width:auto"> <span class="h">'+esc(a.hora)+'</span> '+esc(a.categoria)+' · '+esc(a.texto)+(a.docsTxt.length?' ['+esc(a.docsTxt.join(', '))+']':'')+'</label>').join('')||'<p class="mut">Nada a copiar.</p>')
    +'</div><div class="row"><button id="cpOk">Copiar selecionadas</button><button id="cpNo" data-t="x">Cancelar</button></div></div>';
}const AUS=app.AUS;

const hm=iso=>new Date(iso).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
let dia=RT.dayKey(Date.now()),edit=null,alvo=null,hojeVisto=dia;
// Texto em digitação: guardado na hora, para nenhuma troca de tela ou de dia perder o que foi escrito.
let rascPend=null,rascTmr=null,editBuf=null;
async function gravarRascunho(){
  clearTimeout(rascTmr);const r=rascPend;rascPend=null;
  if(r){await app.salvarRascunho(r.dia,r.d);return true}
  return false;
}
const largarEdicao=()=>{edit=null;editBuf=null};
let snapAtual=null,voc=null;
async function confirmarSelagem(k){
  const ap=await app.aparelho();if(ap&&!ap.principal)throw new Error('Este aparelho não fecha dias. Feche no aparelho principal.');
  const p=await app.planoFechamento(k),rs=await app.resumoSelo(k),curto=d=>RT.brDate(d).slice(0,5)+', '+RT.weekday(d).toLowerCase();
  if(!p.dias.length||p.dias[p.dias.length-1].dia!==k)throw new Error('Registre uma atividade ou a ausência antes de fechar.');
  const antes=p.dias.slice(0,-1),x=p.dias[p.dias.length-1];
  const txt=(antes.length?'Estes dias anteriores ficaram abertos e serão fechados junto, em ordem:\n'+(antes.length>12?'- '+antes.length+' dias, de '+curto(antes[0].dia)+' a '+curto(antes[antes.length-1].dia):antes.map(d=>'- '+curto(d.dia)+': '+(d.motivo||d.atividades+' atividade(s)')).join('\n'))+'\n\n':'')
    +(x.motivo?RT.brDate(k)+': '+x.motivo:(antes.length?'Dia '+RT.brDate(k)+'\n':'')+'Atividades: '+rs.atividades+'\nEvidências: '+rs.evidencias+(rs.baixas?'\nBaixas do dia: '+rs.baixas:''))+(rs.avisos.length?'\n\nAtenção:\n- '+rs.avisos.join('\n- '):'')
    +'\n\nVocê pode desfazer por 10 minutos, enquanto não marcar o envio. Depois, só retificação.'
    +(p.vazios.length?'\n\nDias de trabalho sem registro'+(p.vazios.length>10?' (os 10 últimos de '+p.vazios.length+'; os demais ficam no Calendário)':'')+'. Escreva a justificativa ou deixe para depois:':'');
  const r=await perguntar({titulo:antes.length?'Fechar '+p.dias.length+' dias?':'Fechar '+RT.brDate(k)+'?',ok:antes.length?'Fechar '+p.dias.length+' dias':'Fechar o dia',texto:txt,campos:p.vazios.slice(-10).map(d=>({id:d,rotulo:curto(d)}))});
  if(!r)return false;
  const f=await app.fecharAte(k,r===true?{}:r);cfg=await app.getConfig();await ligarTarefas(true);
  avisar(f.length>1?f.length+' dias fechados.':'Dia '+RT.brDate(k)+' fechado.',false,{rotulo:'Desfazer',fn:()=>desfazerFecho(k)});return true;
}
async function desfazerFecho(k){
  try{const d=await app.desfazerFechamento(k);cfg=await app.getConfig();await ligarTarefas(true);avisar(d.length>1?d.length+' dias reabertos.':'Dia '+RT.brDate(k)+' reaberto.');await re(atual)}catch(e){avisar(e.message,true)}
}
// Janela de período: férias, folgas e outras ausências, inclusive futuras.
async function marcarPeriodo(){
  const h=RT.dayKey(Date.now()),v=await perguntar({titulo:'Marcar ausência por período',ok:'Marcar',texto:'Os dias ficam previstos e só viram ausência quando você fechar. Feriados e dias sem jornada são pulados.',campos:[{id:'m',rotulo:'Motivo',opcoes:AUS,valor:'Férias'},{id:'de',rotulo:'Primeiro dia',tipo:'date',valor:h,obrigatorio:true},{id:'ate',rotulo:'Último dia',tipo:'date',valor:h,obrigatorio:true},{id:'t',rotulo:'Quais dias',opcoes:['Só dias de trabalho','Todos os dias do período']}]});
  if(!v)return;
  const r=await app.preverAusencia(v.de,v.ate,v.m,v.t.startsWith('Todos'));cfg=await app.getConfig();
  avisar(r.dias.length+' dia(s) marcados como '+v.m+'.'+(r.fora.length?' Pulados por já terem registro: '+r.fora.length+'.':''));await re(atual);
}
// ---- Evidências: preparo, legenda, miniaturas, visualização
const ACEITA=Object.keys(app.FORMATOS).map(x=>'.'+x).join(',');
const ehImg=t=>t.startsWith('image/'),ehVid=t=>t.startsWith('video/'),PDFT='application/pdf';
const sigla=n=>((/\.([a-z0-9]+)$/i.exec(n)||[])[1]||'arq').toUpperCase().slice(0,4);
// PDF.js só é carregado no primeiro PDF. No arquivo único ele vem embutido; no site, em js/vendor.
let pdfP=null;
function leitorPdf(){
  return pdfP||(pdfP=(async()=>{
    const emb=['pdfjs-worker','pdfjs-lib'].map(i=>document.getElementById(i));
    if(!emb[1]){
      const L=await import('./vendor/pdf.min.mjs');
      L.GlobalWorkerOptions.workerSrc=new URL('js/vendor/pdf.worker.min.mjs',document.baseURI).href;return L;
    }
    for(const e of emb)await new Promise((res,rej)=>{
      const s=document.createElement('script');s.type='module';s.textContent=e.textContent+'\n;globalThis.dispatchEvent(new globalThis.Event("'+e.id+'"));';
      const t=setTimeout(()=>rej(new Error('O leitor de PDF não abriu.')),20000);
      addEventListener(e.id,()=>{clearTimeout(t);res()},{once:true});document.head.appendChild(s);
    });
    return globalThis.pdfjsLib;
  })().catch(e=>{pdfP=null;throw e}));
}
async function abrirPdf(bytes){
  const L=await leitorPdf();
  try{return await L.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true,verbosity:0}).promise}
  catch(e){throw new Error(e&&e.name==='PasswordException'?'PDF protegido por senha':'PDF ilegível')}
}
async function telaPdf(doc,n,larg){
  const p=await doc.getPage(n),v1=p.getViewport({scale:1}),v=p.getViewport({scale:Math.min(4,larg/v1.width,larg*1.6/v1.height)}),c=document.createElement('canvas');
  c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);
  await p.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:v,background:'#fff'}).promise;p.cleanup();return c;
}
function reduzir(fonte,w,h,max){
  const s=Math.min(1,max/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(fonte,0,0,c.width,c.height);return c;
}
const emBytes=async c=>new Uint8Array(await(await new Promise(r=>c.toBlob(r,'image/jpeg',.8))).arrayBuffer());
async function quadroVideo(blob){
  const v=document.createElement('video'),u=URL.createObjectURL(blob);v.muted=true;v.playsInline=true;v.preload='auto';
  try{
    await new Promise((res,rej)=>{
      const t=setTimeout(()=>rej(new Error('vídeo sem visualização neste navegador')),8000),fim=f=>x=>{clearTimeout(t);f(x)};
      v.onerror=fim(()=>rej(new Error('vídeo sem visualização neste navegador')));
      v.onloadeddata=()=>{v.onseeked=fim(res);v.currentTime=Math.min(1,(v.duration||0)/2)||.01};v.src=u;
    });
    return reduzir(v,v.videoWidth,v.videoHeight,1280);
  }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(u)}
}
// Primeira imagem de um arquivo, em canvas; null quando o tipo não tem visualização (Word, Excel, e-mail).
async function primeiraImagem(tipo,bytes,max){
  if(ehImg(tipo)){const b=await createImageBitmap(new Blob([bytes],{type:tipo}));const c=reduzir(b,b.width,b.height,max);b.close();return c}
  if(tipo===PDFT){const d=await abrirPdf(bytes);try{return await telaPdf(d,1,max)}finally{d.destroy()}}
  if(ehVid(tipo)){const c=await quadroVideo(new Blob([bytes],{type:tipo}));return reduzir(c,c.width,c.height,max)}
  return null;
}
// Data gravada pela câmera (EXIF DateTimeOriginal), lida do arquivo original.
function dataFoto(b){
  try{
    if(b[0]!==255||b[1]!==216)return null;const d=new DataView(b.buffer,b.byteOffset,Math.min(b.length,262144));let i=2;
    while(i<d.byteLength-12){
      const m=d.getUint16(i),t=d.getUint16(i+2);if((m&0xff00)!==0xff00||m===0xffda)return null;
      if(m===0xffe1&&d.getUint32(i+4)===0x45786966){
        const o=i+10,le=d.getUint16(o)===0x4949,u16=p=>d.getUint16(p,le),u32=p=>d.getUint32(p,le);
        const acha=(ifd,tag)=>{for(let k=0,n=u16(ifd);k<n;k++){const e=ifd+2+k*12;if(u16(e)===tag)return u32(e+8)}return null};
        const ex=acha(o+u32(o+4),0x8769);if(!ex)return null;const p=acha(o+ex,0x9003);if(!p)return null;
        const r=/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(String.fromCharCode(...b.subarray(o+p,o+p+19)));
        return r&&r[1]!=='0000'?r[3]+'/'+r[2]+'/'+r[1]+' '+r[4]:null;
      }
      i+=2+t;
    }
  }catch(e){}
  return null;
}
async function prep(f){
  const tipo=app.tipoDe(f.name,f.type);
  if(!tipo)throw new Error('tipo não aceito');
  if(!f.size)throw new Error('arquivo vazio');
  const bytes=new Uint8Array(await f.arrayBuffer());let mini=null;
  try{const c=await primeiraImagem(tipo,bytes,320);if(c)mini=await emBytes(c)}catch(e){}
  return{nome:f.name,tipo,bytes,mini,tirada:ehImg(tipo)?dataFoto(bytes):null,url:mini?URL.createObjectURL(new Blob([mini],{type:'image/jpeg'})):null};
}
const quadro=(url,nome)=>url?'<img src="'+url+'" alt="">':'<span class="tipo">'+esc(sigla(nome))+'</span>';
// Uma legenda por arquivo, obrigatória; com vários, dá para repetir a mesma.
function pedirLegendas(l){
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='dlg';d.setAttribute('aria-labelledby','leg-t');let r=null;
    d.innerHTML='<form><h3 id="leg-t">'+(l.length>1?'Legenda das '+l.length+' evidências':'Legenda da evidência')+'</h3><p class="mut">Diga o que o arquivo mostra. A legenda sai no dossiê.</p>'
      +(l.length>1?'<label for="leg-todas">Mesma legenda para todas</label><input id="leg-todas" maxlength="200" placeholder="Opcional">':'')
      +'<div class="legs">'+l.map((f,i)=>'<div class="leg-i">'+quadro(f.url,f.nome)+'<div><label for="leg'+i+'">'+esc(f.nome)+' <span class="mut nao">'+app.tamTxt(f.bytes.length)+'</span></label><input id="leg'+i+'" maxlength="200" required value="'+esc(f.legenda||'')+'"></div></div>').join('')
      +'</div><div class="row"><button type="button" class="sec">Cancelar</button><button type="submit">Anexar</button></div></form>';
    if(l.length>1)d.querySelector('#leg-todas').oninput=e=>l.forEach((_,i)=>{d.querySelector('#leg'+i).value=e.target.value});
    d.querySelector('.sec').onclick=()=>d.close();
    d.querySelector('form').onsubmit=e=>{e.preventDefault();const v=l.map((_,i)=>d.querySelector('#leg'+i).value.trim()),q=v.findIndex(x=>!x);if(q>=0){d.querySelector('#leg'+q).focus();return}r=v;d.close()};
    d.onclose=()=>{d.remove();res(r)};document.body.appendChild(d);d.showModal();d.querySelector('input').focus();
  });
}
// Arquivos escolhidos antes de registrar: esperam aqui e entram junto com a atividade.
let filaAnexos=[];
const soltarFila=()=>{filaAnexos.forEach(f=>f.url&&URL.revokeObjectURL(f.url));filaAnexos=[]};
addEventListener('beforeunload',e=>{if(filaAnexos.length){e.preventDefault();e.returnValue=''}});
async function anexarEm(at,l){
  let ok=0;const falhas=[];
  for(const f of l){try{await app.anexar(at,f);ok++}catch(e){falhas.push(f.nome+': '+e.message)}}
  if(falhas.length)avisar((ok?ok+' anexada(s). ':'')+'Falhas:\n'+falhas.join('\n'),true);else avisar(ok===1?'Evidência anexada.':ok+' evidências anexadas.');
}
async function receber(arquivos,at){
  const fs=[...arquivos];if(!fs.length)return;
  const total=fs.reduce((s,f)=>s+f.size,0);
  if(total>50*1048576){
    let q='';try{const e=await navigator.storage.estimate();if(e.quota)q='\nEspaço livre estimado neste navegador: '+app.tamTxt(Math.max(0,e.quota-e.usage))+'.'}catch(e){}
    if(!await perguntar({titulo:'Arquivos grandes',texto:'São '+app.tamTxt(total)+' ao todo.'+q+'\nArquivos deste tamanho deixam o backup em JSON incompleto; o conteúdo fica garantido só na pasta de backup.',ok:'Anexar assim mesmo'}))return;
  }
  if(fs.length>1||total>3*1048576)avisar('Preparando '+fs.length+' arquivo(s)…');
  const l=[],falhas=[];
  for(const f of fs){try{l.push(await prep(f))}catch(e){falhas.push(f.name+': '+e.message)}}
  if(falhas.length)avisar('Não aceitos:\n'+falhas.join('\n'),true);
  if(!l.length)return;
  const leg=await pedirLegendas(l);if(!leg){l.forEach(f=>f.url&&URL.revokeObjectURL(f.url));return}
  l.forEach((f,i)=>{f.legenda=leg[i]});
  if(at){await anexarEm(at,l);l.forEach(f=>f.url&&URL.revokeObjectURL(f.url));await re('hoje')}
  else{filaAnexos.push(...l);pintarFila()}
}
function pintarFila(){
  const c=$('#fila');if(!c)return;
  c.innerHTML=filaAnexos.map((f,i)=>'<div class="leg-i">'+quadro(f.url,f.nome)+'<div>'+esc(f.legenda)+'<br><span class="mut">'+esc(f.nome)+', '+app.tamTxt(f.bytes.length)+'</span></div><button type="button" class="b sec" data-fq="'+i+'">Tirar</button></div>').join('')+(filaAnexos.length?'<p class="mut">Entram junto quando você registrar.</p>':'');
  c.querySelectorAll('[data-fq]').forEach(b=>b.onclick=()=>{const[f]=filaAnexos.splice(+b.dataset.fq,1);if(f.url)URL.revokeObjectURL(f.url);pintarFila()});
}
const minis=new Map();
async function miniUrl(e){
  if(minis.has(e.id))return minis.get(e.id);
  let b=await app.miniatura(e.id);
  if(!b&&(ehImg(e.tipo)||ehVid(e.tipo)||e.tipo===PDFT)){const o=await app.conteudo(e.id);if(o)try{const c=await primeiraImagem(e.tipo,o,320);if(c){b=await emBytes(c);await app.guardarMiniatura(e.id,b)}}catch(x){}}
  const u=b?URL.createObjectURL(new Blob([b],{type:'image/jpeg'})):null;minis.set(e.id,u);return u;
}
async function pintarMinis(evs){for(const e of evs){const u=await miniUrl(e);if(u)main.querySelectorAll('[data-th="'+e.id+'"]').forEach(x=>{x.innerHTML='<img src="'+u+'" alt="">'})}}
function verEvidencia(lista,i,aberto){
  const d=document.createElement('dialog');d.className='dlg ver';d.setAttribute('aria-labelledby','ver-t');let vez=0,url=null;
  const solta=()=>{if(url){URL.revokeObjectURL(url);url=null}};
  async function mostra(){
    const e=lista[i],minha=++vez;solta();
    d.innerHTML='<div class="ver-c"><div class="ver-t"><div><h3 id="ver-t">'+esc(e.legenda||e.nome)+'</h3><p class="mut">'+esc(e.nome)+', '+app.tamTxt(e.tamanho)+(e.tirada?', foto tirada em '+esc(e.tirada):'')+(lista.length>1?' ('+(i+1)+' de '+lista.length+')':'')+'</p></div><button type="button" class="redondo" id="vF" aria-label="Fechar">×</button></div><div class="ver-m" tabindex="0"><p class="mut">Abrindo…</p></div><div class="row">'+(lista.length>1?'<button type="button" class="sec" id="vA">Anterior</button><button type="button" class="sec" id="vP">Próxima</button>':'')+(aberto?'<button type="button" class="sec" id="vL">'+(e.legenda?'Mudar legenda':'Pôr legenda')+'</button>':'')+'<button type="button" id="vB">Baixar original</button></div></div>';
    const m=d.querySelector('.ver-m'),anda=n=>()=>{i=(i+n+lista.length)%lista.length;mostra()};
    d.querySelector('#vF').onclick=()=>d.close();if(lista.length>1){d.querySelector('#vA').onclick=anda(-1);d.querySelector('#vP').onclick=anda(1)}
    acao(d.querySelector('#vB'),async()=>{const b=await app.conteudo(e.id);if(!b)throw new Error('O conteúdo não está neste aparelho. Procure na pasta de backup.');await baixarArquivo(e.nome,b,e.tipo)});
    acao(d.querySelector('#vL'),async()=>{const r=await perguntar({titulo:'Legenda da evidência',ok:'Salvar',campos:[{id:'l',rotulo:'O que o arquivo mostra',valor:e.legenda||'',obrigatorio:true}]});if(!r)return;lista[i]=await app.editarLegenda(e.id,r.l);mostra();re('hoje')});
    const b=await app.conteudo(e.id);if(minha!==vez)return;
    if(!b){m.innerHTML='<p class="bad">O conteúdo não está neste aparelho. Procure na pasta de backup.</p>';return}
    if(ehImg(e.tipo)||ehVid(e.tipo)){url=URL.createObjectURL(new Blob([b],{type:e.tipo}));m.innerHTML=ehImg(e.tipo)?'<img alt="" src="'+url+'">':'<video controls playsinline src="'+url+'"></video>';return}
    if(e.tipo!==PDFT){m.innerHTML='<div class="sem-visao">'+quadro(null,e.nome)+'<p>Este tipo não tem visualização aqui. Baixe para abrir no programa dele.</p></div>';return}
    try{
      const doc=await abrirPdf(b);m.innerHTML='';
      for(let n=1;n<=doc.numPages&&minha===vez&&d.open;n++){const c=await telaPdf(doc,n,1100);c.setAttribute('role','img');c.setAttribute('aria-label','Página '+n+' de '+doc.numPages);if(minha===vez)m.appendChild(c)}
      doc.destroy();
    }catch(x){if(minha===vez)m.innerHTML='<p class="bad">'+esc(x.message)+'. Baixe o original para abrir.</p>'}
  }
  d.onkeydown=e=>{if(lista.length>1&&!/^(INPUT|VIDEO)$/.test(e.target.tagName)&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){i=(i+(e.key==='ArrowLeft'?-1:1)+lista.length)%lista.length;mostra()}};
  d.onclose=()=>{vez++;solta();d.remove()};d.onclick=e=>{if(e.target===d)d.close()};
  document.body.appendChild(d);d.showModal();mostra();
}
// Imagens do dossiê: foto reduzida, uma imagem por página de PDF, um quadro por vídeo.
async function imagensDossie(e,bytes,av){
  const jpg=(c,q=.8)=>c.toDataURL('image/jpeg',q),mini=c=>jpg(reduzir(c,c.width,c.height,240));
  if(e.tipo===PDFT){
    const doc=await abrirPdf(bytes),p=[];let m=null;
    try{for(let n=1;n<=doc.numPages;n++){av(e.nome+', página '+n+' de '+doc.numPages);const c=await telaPdf(doc,n,1240);if(!m)m=mini(c);p.push(jpg(c,.78))}}finally{doc.destroy()}
    return{mini:m,paginas:p};
  }
  av(e.nome);const c=await primeiraImagem(e.tipo,bytes,1600);
  return c?{mini:mini(c),paginas:[jpg(c)]}:{mini:null,paginas:[]};
}
// Arrastar e colar valem na tela Hoje inteira; soltar sobre uma atividade anexa nela.
const temArq=e=>e.dataTransfer&&[...e.dataTransfer.types].includes('Files');
const alvoSolta=e=>{const x=e.target.closest&&e.target.closest('.ev[data-at]');return x||$('#cx-form')};
const limpaAlvo=()=>document.querySelectorAll('.solta').forEach(x=>x.classList.remove('solta'));
document.addEventListener('dragover',e=>{if(!temArq(e))return;e.preventDefault();limpaAlvo();const a=atual==='hoje'&&alvoSolta(e);e.dataTransfer.dropEffect=a?'copy':'none';if(a)a.classList.add('solta')});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)limpaAlvo()});
document.addEventListener('drop',e=>{
  if(!temArq(e))return;e.preventDefault();limpaAlvo();const a=atual==='hoje'&&alvoSolta(e);
  if(!a){avisar(atual==='hoje'?'Este dia está fechado: não recebe evidências.':'Abra Hoje para anexar arquivos.',true);return}
  receber(e.dataTransfer.files,a.dataset.at||(edit||null)).catch(x=>avisar(x.message,true));
});
document.addEventListener('paste',e=>{
  const f=e.clipboardData&&[...e.clipboardData.files];if(!f||!f.length||atual!=='hoje'||document.querySelector('dialog[open]')||!$('#cx-form'))return;
  if([...e.clipboardData.types].includes('text/plain')&&e.target.closest&&e.target.closest('input,textarea'))return;
  e.preventDefault();const h=new Date(),p=n=>String(n).padStart(2,'0'),nome='captura-'+RT.dayKey(+h)+'-'+p(h.getHours())+p(h.getMinutes())+p(h.getSeconds())+'.png';
  receber(f.map(x=>x.name==='image.png'?new File([x],nome,{type:x.type}):x),edit||null).catch(x=>avisar(x.message,true));
});
const DOW=['dom','seg','ter','qua','qui','sex','sáb'],MES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const somaDias=(k,n)=>new Date(Date.parse(k+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
const diaSem=k=>new Date(k+'T12:00:00Z').getUTCDay();
// Janela de 7 dias que termina no máximo hoje; só anda quando o dia escolhido sai dela.
let semFim=null;
const janela=(k,h)=>{if(!semFim||semFim>h||k>semFim||k<somaDias(semFim,-6))semFim=somaDias(k,3)>h?h:somaDias(k,3);return somaDias(semFim,-6)};
const SIT={enviado:'enviado',fechado:'fechado',aberto:'aberto',ausente:'ausente',vazio:'sem registro',previsto:'previsto',dispensado:'sem e-mail',futuro:''};
const ST={'Concluída':'','Em andamento':' and','Aguardando':' agu'};
const cartaoDia=(s,hoje,curto)=>{
  const extra=[s.sit==='ausente'||s.sit==='previsto'?(s.sit==='previsto'?'previsto: ':'')+s.motivo+(s.corrigida?', corrigida':''):s.sit==='vazio'&&!s.util?'':SIT[s.sit]+(s.atraso?', atrasado':''),s.feriado&&'feriado: '+s.feriado,s.justificativa&&'justificado: '+s.justificativa.texto,s.parcial&&'ausência parcial'].filter(Boolean).join(', ');
  const rot=s.sit==='vazio'?(s.feriado?'<span class="fer">feriado</span>':s.justificativa?'justificado':s.util?'<span class="larg">sem registro</span><span class="cel">vazio</span>':''):s.sit==='futuro'?(s.feriado?'<span class="fer">feriado</span>':''):SIT[s.sit];
  return `<button type="button" title="${esc(extra)}" class="dia ${s.sit}${s.atraso?' atraso':''}${s.dia===hoje?' hj':''}" data-dia="${s.dia}" aria-pressed="${s.dia===dia}"${s.dia>hoje?' disabled':''} aria-label="${RT.weekday(s.dia)}, ${RT.brDate(s.dia)}${s.dia===hoje?', hoje':''}${extra?', '+esc(extra):''}, ${s.n} atividade(s)">${curto?`<small>${DOW[diaSem(s.dia)]}</small>`:''}<b>${+s.dia.slice(8)}</b><span class="s">${rot}</span>${s.n?`<small class="larg">${s.n} ${s.n===1?'atividade':'atividades'}</small>`:!curto&&(s.feriado||(s.sit==='ausente'||s.sit==='previsto')&&s.motivo)?`<small class="larg">${esc(s.feriado||s.motivo)}</small>`:''}</button>`;
};
const ligarDias=(m,destino)=>m.querySelectorAll('[data-dia]').forEach(b=>{if(b.classList.contains('dia'))b.onclick=async()=>{await gravarRascunho();dia=b.dataset.dia;copiaSel=null;largarEdicao();go(destino)}});
const minutos=iso=>{const[h,mi]=hm(iso).split(':');return h*60+ +mi};
const faixa=j=>{const r=/^(\d\d)(?::(\d\d))?x(\d\d)(?::(\d\d))?$/.exec(j);return r?[r[1]*60+ +(r[2]||0),r[3]*60+ +(r[4]||0)]:[480,1050]};
const f2=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const min2=h=>h.slice(0,2)*60+ +h.slice(3);
// Pátio do dia: cada atividade é um contêiner no horário em que foi feita; a largura acompanha a duração (mínimo de meia hora).
function patio(lst,jornada,ehHoje,parc){
  let[a,b]=faixa(jornada);const ag=ehHoje?minutos(new Date().toISOString()):null;
  const ms=lst.map(x=>({x,h:app.horaDe(x)})).filter(o=>o.h).map(o=>({x:o.x,t:min2(o.h),d:Math.max(30,o.x.duracao||0)})).sort((p,q)=>p.t-q.t||q.d-p.d);
  if(parc){a=Math.min(a,min2(parc.de));b=Math.max(b,min2(parc.ate))}
  for(const o of ms){a=Math.min(a,o.t);b=Math.max(b,Math.min(1440,o.t+o.d))}
  a=Math.floor(a/60)*60;b=Math.ceil(b/60)*60;
  const n=(b-a)/30,pct=t=>((t-a)/(b-a)*100).toFixed(2),fim=[],cheio=[];
  // Cada contêiner desce até a primeira pilha livre no horário; acima de seis, a sobra vira um número.
  for(const o of ms){let l=fim.findIndex(f=>f<=o.t);if(l<0){if(fim.length<6){l=fim.length;fim.push(0)}else{cheio.push(o);continue}}fim[l]=o.t+o.d;o.l=l}
  const pos=ag!==null&&ag>=a&&ag<=b?pct(ag):null,fora=lst.length-ms.length,ESt=['Concluída','Em andamento','Aguardando'],leg=[['','Concluída'],['#fff','Em andamento'],['#ffd29b','Aguardando']].filter((_,i)=>lst.some(x=>x.status===ESt[i]));
  return `<div class="trilha" role="img" aria-label="${ms.length?ms.length+' atividade(s) entre '+f2(ms[0].t)+' e '+f2(ms[ms.length-1].t):'Nenhuma atividade na jornada'}">${'<div class="vaga"></div>'.repeat(n)}${parc?`<div class="parc" style="left:${pct(Math.max(a,min2(parc.de)))}%;width:${((Math.min(b,min2(parc.ate))-Math.max(a,min2(parc.de)))/(b-a)*100).toFixed(2)}%" title="Ausência parcial: ${esc(parc.motivo)}, ${parc.de} às ${parc.ate}"></div>`:''}${ms.filter(o=>o.l!==undefined).map(o=>`<div class="cont${ST[o.x.status]||''}" style="left:${pct(o.t)}%;width:calc(${(Math.min(o.d,b-o.t)/(b-a)*100).toFixed(2)}% - 2px);bottom:${o.l*13+2}px" title="${esc((app.periodo(o.x)||f2(o.t))+' '+o.x.texto.slice(0,80))}"></div>`).join('')}${cheio.length?`<i class="sobra" style="left:${pct(cheio[0].t)}%">+${cheio.length}</i>`:''}${pos!==null?`<div class="agora" style="left:${pos}%" title="Agora"></div>`:''}</div>
  <div class="horas" aria-hidden="true">${Array.from({length:n},(_,i)=>'<span>'+(i%2?'':String((a+i*30)/60).padStart(2,'0')+'h')+'</span>').join('')}</div>
  <p class="leg">${leg.length>1?leg.map(([c,t])=>`<span><i${c?` style="background:${c}"`:''}></i>${t}</span>`).join(''):''}${pos!==null?'<span><i style="background:var(--lar);width:3px;height:13px;vertical-align:-2px"></i>Agora</span>':''}${parc?`<span><i class="parc-l"></i>Ausência parcial: ${esc(parc.motivo)}</span>`:''}${fora?`<span>${fora} sem hora de execução, fora da faixa</span>`:''}</p>`;
}
const ARTE='<svg class="arte" viewBox="0 0 620 200" aria-hidden="true" preserveAspectRatio="xMaxYMax meet"><g fill="none" stroke="#1a4a84" stroke-width="5" stroke-linejoin="round"><path d="M250 200V92h70v108M250 150h70M250 92l35-52 35 52M285 40v52M150 92h270M285 40L160 92M285 40l130 52"/><path d="M450 200V70h80v130M450 138h80M450 70l40-58 40 58M490 12v58M340 70h290M490 12L352 70M490 12l138 58"/></g><path stroke="#1a4a84" stroke-width="2.5" d="M196 92v36M388 70v30"/><path fill="#1a4a84" d="M176 128h40v18h-40zM368 100h40v18h-40z"/></svg>';
const ligarPatio=m=>{
  ligarDias(m,'hoje');
  const anda=n=>async()=>{await gravarRascunho();const h=RT.dayKey(Date.now()),k=somaDias(dia,n);dia=k>h?h:k;semFim=null;copiaSel=null;largarEdicao();re('hoje')};
  if($('#sAnt'))$('#sAnt').onclick=anda(-7);if($('#sProx'))$('#sProx').onclick=anda(7);
  m.querySelectorAll('[data-ir]').forEach(b=>b.onclick=()=>go(b.dataset.ir));
};
const NOMEDIA=['Todo domingo','Toda segunda','Toda terça','Toda quarta','Toda quinta','Toda sexta','Todo sábado'];
const OPREP=k=>{const d=diaSem(k);return{'Todo dia útil':[1,2,3,4,5],[NOMEDIA[d]]:[d],'Segunda, quarta e sexta':[1,3,5],'Terça e quinta':[2,4],'Todos os dias':[0,1,2,3,4,5,6]}};
// As mais usadas só preenchem o campo; quem grava na hora é o atalho.
const maisUsadas=()=>{const at=new Set(cfg.atalhos.map(t=>t.texto.replace(/[\s.]+$/,'').toLowerCase())),l=voc.textos.filter(t=>t.n>1&&!at.has(t.texto.replace(/[\s.]+$/,'').toLowerCase())).slice(0,8);return l.length?'<details class="det"><summary class="leve">Mais usadas</summary><div class="atalhos">'+l.map(t=>`<button type="button" data-mu="${esc(t.chave)}">${esc(t.texto.slice(0,90))}</button>`).join('')+'</div></details>':''};
function usarTexto(chave,agendar){
  const t=voc.textos.find(x=>x.chave===chave);if(!t)return;
  $('#tx').value=t.texto;if(cfg.categorias.includes(t.categoria))$('#ct').value=t.categoria;
  $('#sug').hidden=true;agendar();$('#tx').focus();
}
function ligarSugestoes(agendar){
  const tx=$('#tx'),cx=$('#sug');
  const mostra=()=>{
    const l=app.sugerir(voc,tx.value);cx.hidden=!l.length;
    cx.innerHTML=l.map(t=>`<button type="button" data-su="${esc(t.chave)}">${esc(t.texto.slice(0,120))}<small>${esc(t.categoria)}</small></button>`).join('');
    cx.querySelectorAll('button').forEach(b=>{b.onclick=()=>usarTexto(b.dataset.su,agendar);b.onkeydown=e=>{
      const irmao=e.key==='ArrowDown'?b.nextElementSibling:e.key==='ArrowUp'?(b.previousElementSibling||tx):null;
      if(irmao){e.preventDefault();irmao.focus()}else if(e.key==='Escape'){cx.hidden=true;tx.focus()}}});
  };
  tx.oninput=()=>{agendar();mostra()};
  tx.addEventListener('keydown',e=>{if(cx.hidden)return;if(e.key==='ArrowDown'&&tx.selectionStart===tx.value.length){e.preventDefault();cx.querySelector('button').focus()}else if(e.key==='Escape')cx.hidden=true});
  main.querySelectorAll('[data-mu]').forEach(b=>b.onclick=()=>usarTexto(b.dataset.mu,agendar));
}
// Ditado: escolha de cada aparelho, desligado de início. O Chrome envia o áudio ao Google para transcrever.
const Fala=window.SpeechRecognition||window.webkitSpeechRecognition;
const ditadoLigado=()=>{try{return!!Fala&&localStorage.getItem('registro-trabalhos.ditado')==='sim'}catch(e){return false}};
let falando=null;
function ligarDitado(agendar){
  const b=$('#mic');if(!b)return;
  const para=()=>{if(falando){const f=falando;falando=null;try{f.stop()}catch(e){}}if($('#mic')){$('#mic').textContent='Ditar';$('#mic').setAttribute('aria-pressed','false')}};
  b.onclick=()=>{
    if(falando){para();return}
    const r=new Fala();r.lang='pt-BR';r.continuous=true;r.interimResults=false;
    r.onresult=e=>{const tx=$('#tx');if(!tx)return;for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal){const t=e.results[i][0].transcript.trim();tx.value+=(tx.value&&!/\s$/.test(tx.value)?' ':'')+(tx.value?t:t.charAt(0).toUpperCase()+t.slice(1))}agendar()};
    r.onerror=e=>{para();if(e.error!=='aborted'&&e.error!=='no-speech')avisar(e.error==='not-allowed'?'O microfone não foi permitido neste endereço.':'O ditado parou: '+e.error+'. Ele precisa de internet.',true)};
    r.onend=()=>{if(falando===r)para()};
    try{r.start();falando=r;b.textContent='Parar ditado';b.setAttribute('aria-pressed','true')}catch(e){avisar('Não foi possível iniciar o ditado aqui.',true)}
  };
}
let ctxHoje='',voltasHoje=0;
V.hoje=async m=>{
  const buf0=editBuf;
  if(falando){try{falando.stop()}catch(e){}falando=null}snapAtual=null;
  await gravarRascunho();
  const hoje=RT.dayKey(Date.now()),sel=(id,o,v,rot)=>`<select id="${id}" aria-label="${rot}">${(v&&!o.includes(v)?[v,...o]:o).map(x=>`<option${x===v?' selected':''}>${esc(x)}</option>`).join('')}</select>`;
  const a0=edit?await store.get('activities',edit):null,rasc=edit?null:await app.getRascunho(dia),base={texto:'',categoria:cfg.categorias[0],status:'Concluída',docTipo:'RO',docNum:'',docsExtra:[],horaExec:'',duracao:'',local:'',pessoas:'',prioridade:'Normal',obs:''},v=a0?{...base,...a0,docTipo:a0.docTipo||'RO',...(editBuf&&editBuf.id===edit?editBuf.d:{})}:(rasc?{...base,...rasc}:base);
  voc=await app.vocabulario();const rot=await app.rotinasDoDia(dia),durAntes=v.duracao&&!v.horaExec?v.duracao:'',fimIni=v.horaFim!==undefined?v.horaFim:v.horaExec&&typeof v.duracao==='number'?(t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0'))((+v.horaExec.slice(0,2)*60+ +v.horaExec.slice(3)+v.duracao)%1440):'',comDet=!!(v.local||v.pessoas||v.obs||(v.prioridade&&v.prioridade!=='Normal'));let docsX=[...(v.docsExtra||[])];
  const lst=await app.emOrdem(dia),sealed=!!await store.get('days',dia),s=app.status(),comForm=!sealed||!!a0;
  const todasEv=await store.all('evidences'),evm={};for(const a of lst)evm[a.id]=todasEv.filter(e=>e.atividade===a.id).sort((x,y)=>x.criadoEm<y.criadoEm?-1:1);
  const retBy={};(await store.all('activities')).forEach(x=>{if(x.retificaId)retBy[x.retificaId]=x.id});
  const ausDia=await store.get('config','ausencia-'+dia),anuladaDia=await store.get('config','ausencia-anulada-'+dia),envio=await store.get('config','envio-'+dia),dispensado=(await app.registroDoDia(dia)).dispensado;
  const ub=await app.ultimoBackup(),diasB=ub?(Date.now()-Date.parse(ub))/864e5:null,docsAb=await app.documentosAbertos(),pend=await app.pendencias(),atras=await app.diasPendentes();
  await lerPonto();await ligarTarefas();const ponto=await app.pontoDoDia(dia);
  const parc=await store.get('config','parcial-'+dia),prazo=sealed?await app.prazoDesfazer(dia):null,fer=app.feriado(dia),prevista=!lst.length&&!sealed&&!ausDia?(cfg.agenda||{})[dia]:null;
  const apS=await app.aparelho(),secund=!!apS&&!apS.principal,decidir=apS?(await app.conflitos()).length+(apS.principal?(await app.sobras()).length:0)+(confirmarTroca?1:0):0;
  const venc=pend.filter(p=>p.prazo&&p.prazo<hoje),ini=janela(dia,hoje),sem=await app.situacaoDias(ini,somaDias(ini,6)),jor=app.jornadaPara(dia,cfg);
  const nAtr=atras.abertos.length+atras.naoEnviados.length,AL=[];
  const al=(cls,txt,bt='')=>AL.push(`<li class="${cls}"><span>${txt}</span>${bt}</li>`);
  if(modoSeguro)al('bad','<b>Modo seguro:</b> nada é gravado permanentemente nesta sessão.');
  if(ausDia&&lst.length)al('bad','Este dia tem atividades e também está marcado como ausência.','<button class="b" id="bauRem">Remover ausência</button>');
  if(alertaPasta.length)al('bad','A pasta de backup diverge do registro: '+esc(alertaPasta.map(x=>x.dia+' '+x.problema).join('; ')));
  if(prevista)al('','Ausência prevista neste dia: <b>'+esc(prevista)+'</b>. Registrar uma atividade retira a previsão.','<button class="b sec" id="bprev">Retirar previsão</button>');
  else if(fer&&!lst.length&&!sealed&&!ausDia)al('',(dia===hoje?'Hoje é feriado: ':'Feriado: ')+'<b>'+esc(fer)+'</b>.','<button class="b sec" id="bfer">Marcar feriado</button>');
  if(dia===hoje&&!sealed&&!secund&&lst.length&&perto(jor))al('wa','O expediente termina às '+f2(faixa(jor)[1])+'. Feche o dia e envie o e-mail.');
  if(atras.abertos.length)al('wa',(atras.abertos.length===1?'Falta fechar o dia ':'Falta fechar '+atras.abertos.length+' dias, a começar por ')+RT.brDate(atras.abertos[0])+'.',atras.abertos[0]!==dia?`<button class="b sec" data-abrir="${atras.abertos[0]}">Abrir esse dia</button>`:'');
  if(atras.naoEnviados.length)al('wa',(atras.naoEnviados.length===1?'Falta enviar o e-mail de ':'Falta enviar o e-mail de '+atras.naoEnviados.length+' dias, a começar por ')+RT.brDate(atras.naoEnviados[0])+'.',`<button class="b sec" data-env="${atras.naoEnviados[0]}">Abrir esse e-mail</button>`);
  if(dia===hoje){const nv=venc.length,nh=pend.filter(p=>p.prazo===hoje).length;if(nv||nh)al(nv?'wa':'',(nv?(nv===1?'1 pendência vencida':nv+' pendências vencidas'):'')+(nv&&nh?' e ':'')+(nh?(nh===1?'1 vence hoje':nh+' vencem hoje'):'')+'.','<button class="b sec" data-ir="pend">Ver pendências</button>')}
  if(decidir)al('wa',decidir+' item(ns) de outro aparelho esperam sua decisão.','<button class="b sec" data-ir="apar">Decidir</button>');
  if(precisaAutorizar)al('wa','A pasta de backup precisa ser autorizada neste computador.','<button class="b" id="bauth">Autorizar pasta</button>');
  else if(!s.pasta&&window.showDirectoryPicker)al('','A pasta de backup ainda não foi escolhida neste aparelho.','<button class="b sec" data-ir="int">Escolher pasta</button>');
  else if(s.pasta&&(s.pendentes.length||s.erro))al('wa','Cópia na pasta atrasada em '+s.pendentes.length+' dia(s).','<button class="b sec" data-ir="int">Ver backup</button>');
  try{const q=await navigator.storage.estimate();if(q.quota&&q.usage/q.quota>.8)al('bad','O espaço deste navegador está '+Math.round(q.usage/q.quota*100)+'% cheio. Confira se a pasta de backup está em dia.','<button class="b sec" data-ir="int">Ver backup</button>')}catch(e){}
  if(diasB===null||diasB>7)al('',(diasB===null?'Nenhum arquivo de backup foi gerado ainda.':'O último arquivo de backup tem '+Math.floor(diasB)+' dias.'),'<button class="b sec" data-ir="int">Fazer backup</button>');
  const ind=(n,t,ir,mau)=>`<button type="button" data-ir="${ir}"${mau&&n?' class="alerta"':''}><b>${n}</b><span>${t}</span></button>`;
  const[,mm,dd]=dia.split('-');
  // Alguém digitou enquanto a tela era montada: monta de novo com o texto. Daqui até o desenho não há espera.
  if(rascPend||(edit&&editBuf!==buf0)){if(++voltasHoje<6)return V.hoje(m);Object.assign(v,edit?editBuf.d:rascPend.d)}
  voltasHoje=0;const ctx=dia+'|'+edit,at=document.activeElement,foco=ctx===ctxHoje&&at&&at.id&&m.contains(at)?[at.id,at.selectionStart,at.selectionEnd]:null;ctxHoje=ctx;
  m.innerHTML=`<section class="patio">${ARTE}<div class="p-topo"><div><h2>${RT.weekday(dia)}, ${+dd} de ${MES[mm-1]}</h2><p><span class="situ${sealed?' fechado':''}">${ausDia&&!lst.length?'Ausência: '+esc(ausDia.motivo)+(anuladaDia?' (corrigida)':''):envio?'Fechado e enviado':dispensado?'Fechado, sem e-mail':sealed?'Fechado, falta enviar':dia===hoje?'Dia aberto':'Dia passado, ainda aberto'}</span>${jor?'Jornada '+esc(jor.replace('x',' às ')):'Sem jornada neste dia'}${fer?', feriado: '+esc(fer):''}${ponto?'<br>Ponto: '+ponto.batidas.map(b=>`<span title="${b.nome}">${b.hora}</span>`).join(', ')+(ponto.trabalhado!==null?' ('+app.durTxt(ponto.trabalhado)+')':''):''}</p></div>
  <div class="p-acoes">${sealed?`<button class="b ${dispensado||ausDia&&!lst.length?'sec':'pri'}" data-ir="email">${envio||dispensado||ausDia&&!lst.length?'Ver e-mail':'Preparar e-mail'}</button>${prazo?`<button class="b sec" id="bdes">Desfazer fechamento (até ${hm(prazo.fim)})</button>`:''}`:(secund?'':'<button class="b pri" id="bsel">Fechar o dia</button>')+'<button class="b sec" id="bcp">Copiar do dia anterior</button>'}<details class="mais"><summary class="b sec">Mais</summary><div class="lista-mais"><button id="bem">E-mail e dossiê deste dia</button>${!lst.length&&!sealed&&!ausDia?'<button id="bau">Marcar ausência</button>':''}${!lst.length&&!sealed&&ausDia?'<button id="bauRem">Remover ausência</button>':''}${ausDia&&sealed&&!anuladaDia?'<button id="bcorr">Corrigir ausência</button>':''}${!sealed&&!ausDia?`<button id="bpar">${parc?'Retirar ausência parcial':'Ausência parcial, com atividades'}</button><button id="bjor">Ajustar a jornada deste dia</button>`:''}<button id="bjson">Baixar registro do dia (JSON)</button><button id="bcar">Carregar registro de um dia (JSON)</button></div></details></div></div>
  ${patio(lst,jor,dia===hoje,parc)}</section><input type="file" id="fdia" accept=".json,application/json" aria-label="Arquivo do registro do dia" hidden>
  <div class="semana"><button class="redondo" id="sAnt" aria-label="7 dias antes">${ic('esq')}</button><div class="dias">${sem.map(x=>cartaoDia(x,hoje,true)).join('')}</div><button class="redondo" id="sProx" aria-label="7 dias depois"${semFim>=hoje?' disabled':''}>${ic('dir')}</button></div>
  ${AL.length?'<ul class="alertas">'+AL.join('')+'</ul>':''}${copiaSel?painelCopia(copiaSel):''}
  <div class="colunas-hoje"><div>
  ${comForm?`<section class="card" id="cx-form"><label for="tx" class="tit">${edit?(sealed?'Retificar atividade':'Editar atividade'):dia===hoje?'O que você fez?':'Atividade de '+RT.brDate(dia)}</label><div class="escreve"><textarea id="tx" rows="3" autocomplete="off" aria-controls="sug">${esc(v.texto)}</textarea><div id="sug" hidden></div></div>
  <div class="campos"><div><label for="ct">Categoria</label>${sel('ct',cfg.categorias,v.categoria,'Categoria')}</div><div><label for="st">Situação</label>${sel('st',app.STATUS,v.status,'Situação')}</div><div><label for="hx">Início</label><input type="time" id="hx" value="${esc(v.horaExec||'')}"></div><div><label for="hf">Término</label><input type="time" id="hf" value="${esc(fimIni)}"></div></div><p class="mut" id="dur" aria-live="polite"></p>
  <div class="docs-l"><div><label for="dt">Documento</label>${sel('dt',cfg.tiposDoc,v.docTipo,'Tipo de documento')}</div><div><label for="dn">Número</label><input id="dn" value="${esc(v.docNum)}" autocomplete="off"></div><button type="button" class="b sec" id="dmais">Mais um documento</button></div><div id="dchips" class="chips"></div>
  <details class="det"${comDet?' open':''}><summary class="leve">Local, pessoas, prioridade e observação interna</summary><div class="campos tres"><div><label for="lo">Local ou setor</label><input id="lo" list="l-lo" maxlength="80" value="${esc(v.local||'')}"></div><div><label for="pe">Pessoas envolvidas</label><input id="pe" list="l-pe" maxlength="200" value="${esc(v.pessoas||'')}"></div><div><label for="pr">Prioridade</label>${sel('pr',app.PRIOR,v.prioridade||'Normal','Prioridade')}</div></div>
  <label for="ob">Observação interna <span class="mut nao">só para você, nunca vai no e-mail nem no dossiê</span></label><textarea id="ob" rows="2">${esc(v.obs||'')}</textarea><datalist id="l-lo">${voc.locais.map(x=>`<option value="${esc(x)}">`).join('')}</datalist><datalist id="l-pe">${voc.pessoas.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></details>
  ${edit&&sealed?`<label for="mr">Motivo da retificação</label><input id="mr" maxlength="300" value="${esc(v.motivoRet||'')}">`:''}
  <div class="anexar"><b>Evidências</b><button type="button" class="b sec" id="aq">Escolher arquivo</button><button type="button" class="b sec toque" id="cam">Câmera</button><span class="mut so-teclado">ou arraste para cá, ou cole com Ctrl+V</span></div><div id="fila"></div><input type="file" id="fq" aria-label="Arquivos de evidência" accept="${ACEITA}" multiple hidden><input type="file" id="fcam" aria-label="Foto da câmera" accept="image/*" capture="environment" hidden>
  <div class="row"><button id="bg" class="pri">${edit?(sealed?'Registrar retificação':'Salvar alteração'):(dia===hoje?'Registrar':'Registrar em '+RT.brDate(dia)+' (retroativo)')}</button>${edit?'<button id="bc" class="sec">Cancelar</button>':''}${ditadoLigado()?'<button type="button" class="sec" id="mic" aria-pressed="false">Ditar</button>':''}<button type="button" class="sec" id="cop">Copiar para revisar no Copilot</button><span id="rs" class="mut"><span class="so-teclado">Ctrl+Enter registra</span></span></div>
  ${edit||!cfg.atalhos.length?'':'<div class="atalhos" aria-label="Atalhos">'+cfg.atalhos.map(t=>`<button data-t="${t.id}">${esc(t.texto.replace(/\.$/,''))}</button>`).join('')+'</div>'}${edit?'':maisUsadas()}</section>`:'<p class="card mut">Este dia está fechado. Para corrigir uma atividade, use Retificar.</p>'}<p id="hm" class="bad" role="alert"></p>
  ${rot.length?`<section class="card"><h3 class="tit">${dia===hoje?'Rotinas de hoje':'Rotinas deste dia'}</h3><p class="mut">Só entram no registro quando você confirma.</p>${rot.map(r=>`<div class="rot"><span>${esc(r.texto)}<br><span class="mut">${esc(r.categoria)}</span></span><span class="acoes"><button data-rs="${esc(r.id)}">Fiz</button><button data-rn="${esc(r.id)}">Hoje não</button></span></div>`).join('')}</section>`:''}
  <section class="card"><h3 class="tit">${lst.length?lst.length+(lst.length===1?' atividade':' atividades'):'Nenhuma atividade ainda'}</h3>
  <div class="linha-tempo">${lst.map(a=>`<article class="ev"${sealed?'':` data-at="${a.id}"`}><div class="hora h">${app.horaDe(a)||'—'}</div><div class="no${ST[a.status]||''}"></div><div><div class="txt pre">${esc(a.texto)}</div><div class="meta">${esc(a.categoria)}, ${esc(a.status.toLowerCase())}${app.docsTxt(a).length?`, <b>${esc(app.docsTxt(a).join(', '))}</b>`:''}${a.horaExec&&a.duracao?`, ${esc(app.periodo(a))} (${esc(app.durTxt(a.duracao))})`:''}</div>${app.foraDoHorario(a,cfg)?`<div class="meta wa">Fora do horário: ${app.foraDoHorario(a,cfg)}</div>`:''}${app.complemento(a)?`<div class="meta">${esc(app.complemento(a))}</div>`:''}${a.obs?`<div class="obs pre"><b>Observação interna:</b> ${esc(a.obs)}</div>`:''}${a.retroativo?`<div class="wa meta">Registrada depois, em ${esc(dh(a.criadoEm).slice(0,10))}</div>`:a.horaExec&&a.horaExec!==hm(a.criadoEm)?`<div class="meta">Registrada às ${hm(a.criadoEm)}</div>`:''}${retBy[a.id]?'<div class="wa meta">Retificada</div>':''}${a.retificaId?'<div class="meta">Retificação de registro fechado'+(a.motivoRet?': '+esc(a.motivoRet):'')+'</div>':''}${evm[a.id].length?'<div class="evis">'+evm[a.id].map(e=>`<figure class="evi"><button type="button" class="mini-b" data-ve="${e.id}" aria-label="Ver ${esc(e.legenda||e.nome)}"><span data-th="${e.id}"><span class="tipo">${esc(sigla(e.nome))}</span></span></button><figcaption>${esc(e.legenda||e.nome)}${sealed?'':` <a href="#" data-r="${e.id}" aria-label="Remover ${esc(e.legenda||e.nome)}">remover</a>`}</figcaption></figure>`).join('')+'</div>':''}<div class="acoes">${a.edicoes?`<button data-vs="${a.id}">Versões (${a.edicoes})</button>`:''}${sealed?`<button data-e="${a.id}">Retificar</button>`:`<button data-e="${a.id}">Editar</button><button data-a="${a.id}">Anexar</button>${a.rotinaId?'':`<button data-rt="${a.id}">Repetir</button>`}<button data-x="${a.id}">Excluir</button>`}</div></div></article>`).join('')||`<p class="mut">${sealed?'Nada foi registrado neste dia.':'Escreva acima ou use um atalho. Ela aparece aqui e no pátio.'}</p>`}</div>
</section></div>
  <aside class="lado"><div class="ind">${ind(lst.length,(lst.length===1?'atividade ':'atividades ')+(dia===hoje?'hoje':'no dia'),'rel')}${ind(venc.length,venc.length===1?'pendência vencida':'pendências vencidas','pend',true)}${ind(docsAb.length,docsAb.length===1?'documento em aberto':'documentos em aberto','docs')}${ind(nAtr,nAtr===1?'dia sem fechar ou enviar':'dias sem fechar ou enviar','cal',true)}</div>
  <section class="card"><h3 class="tit">Documentos em aberto</h3>${docsAb.slice(0,6).map(x=>`<div class="doc-l"><b>${esc(x.doc)}</b>${x.ultimaData?` <span class="mut">desde ${RT.brDate(x.ultimaData).slice(0,5)}</span>`:''}<div class="mut">${x.ultimoTexto?esc(x.ultimoTexto.slice(0,110)):x.pendencias+' pendência(s)'}</div></div>`).join('')||'<p class="mut">Nenhum RO, DC ou requisição em acompanhamento.</p>'}</section>
  <section class="card"><h3 class="tit">Próximas pendências</h3>${pend.slice(0,5).map(p=>`<div class="doc-l">${esc(p.titulo)}<div class="${p.prazo&&p.prazo<hoje?'bad':'mut'}">${p.prazo?(p.prazo<hoje?'Venceu em ':'Prazo ')+RT.brDate(p.prazo).slice(0,5):'Sem prazo'}</div></div>`).join('')||'<p class="mut">Nada em aberto.</p>'}</section>
  <section class="card"><label for="dd" class="tit">Ir para outra data</label><input type="date" id="dd" value="${dia}" max="${hoje}"></section></aside></div>
  <input type="file" id="fi" aria-label="Evidências" accept="${ACEITA}" multiple hidden>`;
  if(foco){const x=$('#'+foco[0]);if(x){x.focus({preventScroll:true});try{if(foco[1]!=null)x.setSelectionRange(foco[1],foco[2])}catch(e){}}}
  pintarMinis(lst.flatMap(a=>evm[a.id])).catch(()=>{});pintarFila();
  m.querySelectorAll('[data-env]').forEach(b=>b.onclick=async()=>{await gravarRascunho();dia=b.dataset.env;largarEdicao();go('email')});
  m.querySelectorAll('[data-abrir]').forEach(b=>b.onclick=async()=>{await gravarRascunho();dia=b.dataset.abrir;largarEdicao();re('hoje')});
  const err=e=>{if($('#hm'))$('#hm').textContent=e.message;avisar(e.message,true)},done=()=>{largarEdicao();return re('hoje')};
  ligarPatio(m);
  $('#dd').onchange=async e=>{await gravarRascunho();const n=e.target.value||hoje;dia=n>hoje?hoje:n;copiaSel=null;largarEdicao();re('hoje')};
  m.querySelectorAll('[data-t]').forEach(b=>{const t=cfg.atalhos.find(x=>x.id===b.dataset.t);if(t)acao(b,async()=>{try{const a=await app.criar({diaRef:dia,texto:t.texto,categoria:t.categoria,status:'Concluída'});await done();comDesfazer(a)}catch(e){err(e)}})});
  m.querySelectorAll('[data-e]').forEach(b=>b.onclick=async()=>{await gravarRascunho();editBuf=null;edit=b.dataset.e;await re('hoje');const t=$('#tx');if(t){t.scrollIntoView({block:'center'});t.focus()}});
  m.querySelectorAll('[data-x]').forEach(b=>acao(b,async()=>{const n=evm[b.dataset.x].length;if(!await perguntar({titulo:'Excluir esta atividade?',texto:'O log registra a exclusão, sem o conteúdo.'+(n?'\n'+n+' evidência(s) anexada(s) também serão apagadas.':''),ok:'Excluir',perigo:true}))return;try{const r=await app.excluir(b.dataset.x);if(r.reabertas)avisar('A pendência que deu origem a esta atividade voltou a ficar em aberto.');await done()}catch(e){err(e)}}));
  if($('#bc'))$('#bc').onclick=done;
  const comDesfazer=a=>avisar('Registrada: '+a.texto.slice(0,60),false,{rotulo:'Desfazer',fn:async()=>{try{await app.excluir(a.id);await re('hoje');avisar('Registro desfeito.')}catch(e){err(e)}}});
  const snap=()=>({texto:$('#tx').value,categoria:$('#ct').value,status:$('#st').value,docTipo:$('#dt').value,docNum:$('#dn').value,docsExtra:docsX,horaExec:$('#hx').value,horaFim:$('#hf').value,duracao:durAntes,local:$('#lo').value,pessoas:$('#pe').value,prioridade:$('#pr').value,obs:$('#ob').value,...($('#mr')?{motivoRet:$('#mr').value}:{})});
  snapAtual=comForm?snap:null;
  if($('#hf')){const mostrar=()=>{const i=$('#hx').value,f=$('#hf').value,n=i&&f?app.minutosEntre(i,f):null;
    $('#dur').textContent=f?(!i?'Informe o início.':n===null?'Confira: o término precisa ser depois do início.':'Duração: '+app.durTxt(n)+(f<i?' (passa da meia-noite)':'')):durAntes?'Duração já salva: '+(typeof durAntes==='number'?app.durTxt(durAntes):durAntes)+'.':''};
    $('#hx').addEventListener('input',mostrar);$('#hf').addEventListener('input',mostrar);mostrar()}
  m.querySelectorAll('[data-rs]').forEach(b=>acao(b,async()=>{try{const a=await app.confirmarRotina(dia,b.dataset.rs);await re('hoje');comDesfazer(a)}catch(e){err(e)}}));
  m.querySelectorAll('[data-rn]').forEach(b=>acao(b,async()=>{try{await app.dispensarRotina(dia,b.dataset.rn);await re('hoje')}catch(e){err(e)}}));
  m.querySelectorAll('[data-rt]').forEach(b=>acao(b,async()=>{try{const a=lst.find(x=>x.id===b.dataset.rt),op=OPREP(dia),r=await perguntar({titulo:'Repetir esta atividade',texto:a.texto+'\n\nEla aparece como sugestão nos dias escolhidos e só é registrada quando você confirmar.',ok:'Criar rotina',campos:[{id:'q',rotulo:'Quando',opcoes:Object.keys(op)}]});if(!r)return;await app.novaRotina({dias:op[r.q],categoria:a.categoria,texto:a.texto});cfg=await app.getConfig();avisar('Rotina criada. Para mudar ou remover, abra Ajustes.')}catch(e){err(e)}}));
  const agendar=()=>{
    if(edit){editBuf={id:edit,d:snap()};return}
    rascPend={dia,d:snap()};clearTimeout(rascTmr);
    rascTmr=setTimeout(async()=>{try{if(await gravarRascunho()&&$('#rs'))$('#rs').textContent='Rascunho salvo às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}catch(e){avisar('Rascunho não salvo: '+e.message,true)}},800);
  };
  if(comForm){
    if($('#mr'))$('#mr').oninput=agendar;
    ['#dn','#hx','#hf','#lo','#pe','#ob'].forEach(s=>$(s).oninput=agendar);['#ct','#st','#dt','#pr'].forEach(s=>$(s).onchange=agendar);
    const chips=()=>{$('#dchips').innerHTML=docsX.map((d,i)=>`<span class="chip">${esc(d.tipo+' '+d.num)}<button type="button" data-dc="${i}" aria-label="Tirar ${esc(d.tipo+' '+d.num)}">×</button></span>`).join('');$('#dchips').querySelectorAll('[data-dc]').forEach(b=>b.onclick=()=>{docsX=docsX.filter((_,i)=>i!==+b.dataset.dc);chips();agendar()})};
    chips();
    $('#dmais').onclick=()=>{const n=$('#dn').value.trim(),t=$('#dt').value;if(!n){avisar('Digite o número do documento antes de incluir mais um.',true);$('#dn').focus();return}if(!docsX.some(d=>d.tipo===t&&d.num===n))docsX=[...docsX,{tipo:t,num:n}];$('#dn').value='';chips();agendar();$('#dn').focus()};
    ligarSugestoes(agendar);ligarDitado(agendar);
    $('#aq').onclick=()=>$('#fq').click();$('#cam').onclick=()=>$('#fcam').click();
    for(const x of['#fq','#fcam'])$(x).onchange=ev=>{const l=[...ev.target.files];ev.target.value='';receber(l,edit&&!sealed?edit:null).catch(err)};
    acao($('#cop'),async()=>{const t=$('#tx').value.trim();if(!t){avisar('Escreva a atividade antes de copiar.',true);return}await navigator.clipboard.writeText('Revise a ortografia e a clareza do texto abaixo, sem mudar fatos, nomes, horários ou números. Devolva só o texto revisado.\n\n'+t);avisar('Texto copiado. Cole no Copilot, revise e traga de volta.')});
  }
  if($('#bauth'))acao($('#bauth'),async()=>{try{if(await hRef.requestPermission({mode:'readwrite'})==='granted'){await app.useDir(hRef);precisaAutorizar=false;alertaPasta=await app.verificarPasta();re('hoje')}else err(new Error('Permissão não concedida.'))}catch(e){err(e)}});
  acao($('#bsel'),async()=>{try{if(await confirmarSelagem(dia))await done()}catch(e){err(e)}});
  acao($('#bcp'),async()=>{try{if(lst.length&&!await perguntar({titulo:'Somar cópias a este dia?',texto:'O dia já tem atividades. As cópias serão somadas a elas.',ok:'Continuar'}))return;const c=await app.atividadesDiaAnterior(dia);if(!c){avisar('Não há dia anterior com registro.');return}copiaSel=c;await done()}catch(e){err(e)}});
  acao($('#bau'),async()=>{try{const v=await perguntar({titulo:'Marcar ausência em '+RT.brDate(dia)+'?',texto:'O dia é fechado na hora. Você pode desfazer por 10 minutos.',ok:'Marcar ausência',campos:[{id:'mot',rotulo:'Motivo',opcoes:AUS}]});if(!v)return;await app.ausencia(dia,v.mot);await done();avisar('Ausência marcada.',false,{rotulo:'Desfazer',fn:()=>desfazerFecho(dia)})}catch(e){err(e)}});
  if(prazo)setTimeout(()=>{if(atual==='hoje'&&!ocupado())re('hoje')},Math.max(1000,Date.parse(prazo.fim)-Date.now()+500));
  acao($('#bdes'),async()=>{if(await perguntar({titulo:prazo.dias.length>1?'Reabrir '+prazo.dias.length+' dias?':'Reabrir o dia?',texto:prazo.dias.length>1?'Os dias fechados juntos voltam a ficar abertos.':'O dia volta a aceitar registros e edições. O log guarda o fechamento e a reabertura.',ok:'Desfazer fechamento'}))await desfazerFecho(dia)});
  acao($('#bfer'),async()=>{try{await app.ausencia(dia,'Feriado');await done();avisar('Feriado marcado.',false,{rotulo:'Desfazer',fn:()=>desfazerFecho(dia)})}catch(e){err(e)}});
  acao($('#bprev'),async()=>{try{await app.retirarPrevisao([dia]);cfg=await app.getConfig();await re('hoje')}catch(e){err(e)}});
  acao($('#bpar'),async()=>{try{if(parc)await app.ausenciaParcial(dia,null);else{const v=await perguntar({titulo:'Ausência parcial em '+RT.brDate(dia),texto:'Para saídas no meio do expediente. As atividades do dia continuam valendo. No e-mail, motivo de saúde aparece só como justificada.',ok:'Salvar',campos:[{id:'motivo',rotulo:'Motivo',opcoes:AUS.filter(x=>x!=='Férias'&&x!=='Feriado'),valor:'Banco de horas'},{id:'de',rotulo:'Das',tipo:'time',obrigatorio:true},{id:'ate',rotulo:'Até',tipo:'time',obrigatorio:true}]});if(!v)return;await app.ausenciaParcial(dia,v)}await re('hoje')}catch(e){err(e)}});
  acao($('#bjor'),async()=>{try{const tem=(cfg.jornadaDia||{})[dia]!==undefined,v=await perguntar({titulo:'Jornada de '+RT.brDate(dia),texto:'Vale só para este dia. Deixe vazio se não houve jornada.'+(tem?' Escreva "padrão" para voltar à jornada normal.':''),ok:'Salvar',campos:[{id:'j',rotulo:'Jornada (exemplo: 08x17:30)',valor:jor}]});if(!v)return;await app.ajustarJornada(dia,/^padr/i.test(v.j.trim())?null:v.j);cfg=await app.getConfig();await re('hoje')}catch(e){err(e)}});
  m.querySelectorAll('[data-vs]').forEach(b=>acao(b,async()=>{const a=lst.find(x=>x.id===b.dataset.vs),l=await app.versoes(a.id),linha=x=>'<p class="pre">'+esc(x.texto)+'</p><p class="mut">'+esc([x.categoria,x.status,app.periodo(x),app.docsTxt(x).join(', '),app.complemento(x),x.obs&&'Observação: '+x.obs].filter(Boolean).join('. '))+'</p>';
    const d=document.createElement('dialog');d.className='dlg';d.setAttribute('aria-labelledby','vs-t');d.innerHTML='<form method="dialog"><h3 id="vs-t">Versões da atividade</h3><div class="legs"><b>Atual</b>'+linha(a)+l.slice().reverse().map(v=>'<b>Até '+esc(dh(v.ate))+'</b>'+linha(v.dados)).join('')+'</div><div class="row"><button>Fechar</button></div></form>';d.onclose=()=>d.remove();document.body.appendChild(d);d.showModal()}));
  acao($('#bauRem'),async()=>{try{await app.ausencia(dia,null);await done()}catch(e){err(e)}});
  acao($('#bem'),()=>go('email'));
  acao($('#cpOk'),async()=>{try{const ids=[...m.querySelectorAll('[data-cp]:checked')].map(x=>x.dataset.cp);if(!ids.length){avisar('Marque ao menos uma atividade.',true);return}const r=await app.copiarDiaAnterior(dia,ids);copiaSel=null;avisar('Copiadas '+r.copiadas+' atividade(s) de '+RT.brDate(r.origem)+(r.ignoradas?'. Ignoradas '+r.ignoradas+' (categoria ou tipo de documento que não existe mais).':'.'));await done()}catch(e){err(e)}});
  if($('#cpNo'))$('#cpNo').onclick=()=>{copiaSel=null;re('hoje')};
  acao($('#bcorr'),async()=>{try{const v=await perguntar({titulo:'Corrigir a ausência de '+RT.brDate(dia),texto:'O dia fechado não muda. A correção entra como atividade de hoje.',ok:'Registrar correção',campos:[{id:'mot',rotulo:'Motivo da correção (ex.: marcação feita por engano)',obrigatorio:true},{id:'txt',rotulo:'O que foi realizado neste dia',obrigatorio:true}]});if(!v)return;const a=await app.anularAusencia(dia,v.mot,v.txt);avisar('Correção registrada hoje ('+RT.brDate(a.diaRef)+').');await done()}catch(e){err(e)}});
  $('#bcar').onclick=()=>$('#fdia').click();m.querySelectorAll('.lista-mais button').forEach(b=>b.addEventListener('click',()=>{const d=b.closest('details');if(d)d.open=false}));
  $('#fdia').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    try{
      const o=JSON.parse(await f.text());
      if(!o||!/^\d{4}-\d{2}-\d{2}$/.test(o.dia))throw new Error('O arquivo não é um registro de dia válido.');
      if(!await perguntar({titulo:'Carregar o registro de '+RT.brDate(o.dia)+'?',texto:'Atividades: '+(o.atividades||[]).length+'\nFotos citadas (não são carregadas por aqui): '+(o.evidencias||[]).length+'\n\nO dia precisa estar vazio e ser posterior ao último dia fechado. Ele entra como aberto.',ok:'Carregar'}))return;
      const r=await app.carregarRegistroDia(o);
      dia=r.dia;largarEdicao();
      avisar('Registro de '+RT.brDate(r.dia)+' carregado: '+r.atividades+' atividade(s).'+(r.fotosNaoCarregadas?' '+r.fotosNaoCarregadas+' foto(s) não foram carregadas: elas estão na pasta de backup.':'')+' Confira e feche o dia quando estiver correto.');
      re('hoje');
    }catch(x){err(x instanceof SyntaxError?new Error('O arquivo não é um JSON válido.'):x)}finally{e.target.value=''}
  };
  acao($('#bjson'),async()=>{try{await baixarArquivo('registro-'+dia+'.json',await app.registroJsonDoDia(dia),'application/json')}catch(e){err(e)}});
  m.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{alvo=b.dataset.a;$('#fi').click()});
  m.querySelectorAll('[data-r]').forEach(b=>acao(b,async()=>{if(!await perguntar({titulo:'Remover esta evidência?',texto:'O arquivo é apagado do app e da pasta de backup. O log guarda só o registro da remoção.',ok:'Remover',perigo:true}))return;try{await app.removerEv(b.dataset.r);await done()}catch(e){err(e)}}));
  $('#fi').onchange=ev=>{const l=[...ev.target.files];ev.target.value='';receber(l,alvo).catch(err)};
  m.querySelectorAll('[data-ve]').forEach(b=>b.onclick=()=>{const l=lst.flatMap(a=>evm[a.id]);verEvidencia(l,l.findIndex(e=>e.id===b.dataset.ve),!sealed)});
  if(!comForm)return;
  acao($('#bg'),async()=>{
    const d=snap(),novo=!edit;
    try{
      if(novo){await gravarRascunho();const a=await app.criar({...d,diaRef:dia});await app.limparRascunho();if(filaAnexos.length){const l=filaAnexos;filaAnexos=[];await anexarEm(a.id,l);l.forEach(f=>f.url&&URL.revokeObjectURL(f.url))}}
      else if(sealed){const a=await app.retificar(edit,d);if(filaAnexos.length){const l=filaAnexos;filaAnexos=[];await anexarEm(a.id,l)}}
      else await app.editar(edit,d);
      await done();if($('#tx'))$('#tx').focus();
    }catch(e){err(e)}
  });
  $('#tx').onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();$('#bg').click()}};
};
const PST={todo:'A fazer',doing:'Em andamento',done:'Concluída no tarefas app'};
// ---- Tarefas-App no mesmo navegador: lê e grava direto no banco dele, só depois de escolhidas as categorias
let tarefasAqui=null,tarLido=0,tarErro='';
const canalTar=typeof BroadcastChannel==='function'?new BroadcastChannel('tarefas-app'):null;
const ligado=()=>Array.isArray(cfg.tarefasCats);
async function abrirTarefas(){
  if(!indexedDB.databases||!(await indexedDB.databases()).some(d=>d.name==='tarefas-app'))return null;
  let nova=false;
  const d=await new Promise((res,rej)=>{const r=indexedDB.open('tarefas-app');r.onupgradeneeded=()=>{nova=true;r.transaction.abort()};r.onsuccess=()=>res(r.result);r.onerror=()=>nova?res(null):rej(r.error);r.onblocked=()=>rej(new Error('O Tarefas-App está ocupado.'))});
  if(!d)return null;d.onversionchange=()=>d.close();
  if(!d.objectStoreNames.contains('tasks')||!d.objectStoreNames.contains('categories')){d.close();return null}
  return d;
}
async function ligarTarefas(forcar=false){
  if(modoSeguro||(!forcar&&Date.now()-tarLido<15000))return;tarLido=Date.now();
  let d=null;
  try{
    d=await abrirTarefas();tarefasAqui=!!d;tarErro='';if(!d||!ligado())return;
    const env=await app.paraEnviar();
    // Ler e gravar na mesma transação: nada que o Tarefas-App grave nesse meio tempo é perdido.
    const r=await new Promise((res,rej)=>{
      const t=d.transaction(['tasks','categories'],env.length?'readwrite':'readonly'),o={puts:[],feitos:[]};
      t.oncomplete=()=>res(o);t.onerror=t.onabort=()=>rej(t.error||new Error('Gravação interrompida no Tarefas-App.'));
      const a=t.objectStore('tasks').getAll(),b=t.objectStore('categories').getAll();
      b.onsuccess=()=>{try{o.tasks=a.result;o.categories=b.result;if(env.length){Object.assign(o,app.saidaTarefas(env,o.tasks,o.categories));o.puts.forEach(x=>t.objectStore('tasks').put(x))}}catch(e){t.abort();rej(e)}};
    });
    if(env.length)await app.confirmarSaida(env.filter(p=>r.feitos.includes(p.id)));
    if(r.puts.length&&canalTar)canalTar.postMessage('changed');
    const m=new Map(r.tasks.map(t=>[t.id,t]));r.puts.forEach(t=>m.set(t.id,t));
    await app.importarPendencias({app:'tarefas-app',schemaVersion:1,tasks:[...m.values()],categories:r.categories},'',true);
  }catch(e){tarErro=e.message}finally{if(d)d.close()}
}
if(canalTar)canalTar.onmessage=()=>{ligarTarefas(true).then(()=>{if((atual==='pend'||atual==='hoje')&&!ocupado())re(atual)}).catch(()=>{})};
async function catsTarefas(){
  const d=await abrirTarefas();if(!d)return null;
  try{return await new Promise((res,rej)=>{const t=d.transaction(['tasks','categories']),a=t.objectStore('tasks').getAll(),b=t.objectStore('categories').getAll();t.oncomplete=()=>{const n=new Map(b.result.map(c=>[c.id,c.name.trim()])),q=new Map([...n.values()].map(x=>[x,0]));for(const x of a.result)if(!x.deletedAt&&x.status!=='done'){const k=n.get(x.categoryId)||'';q.set(k,(q.get(k)||0)+1)}res([...q].sort((x,y)=>x[0].localeCompare(y[0],'pt-BR')))};t.onerror=()=>rej(t.error)})}finally{d.close()}
}
// Nada entra sem escolha: as tarefas da casa ficam fora do registro de trabalho e do e-mail.
async function comSegredo(f){
  let s;for(;;)try{return await f(s)}catch(e){
    if(e.name!=='PrecisaSenha')throw e;
    const v=await perguntar({titulo:'Backup protegido',texto:s?'Senha ou código incorreto. Tente de novo.':'Digite a senha do backup ou o código de recuperação.',ok:'Abrir',campos:[{id:'s',rotulo:'Senha ou código',tipo:'password',obrigatorio:true}]});
    if(!v)throw new Error('O backup não foi aberto.');s=v.s;
  }
}
async function escolherCats(){
  const l=await catsTarefas()||[...new Set((await app.pendenciasTodas()).map(p=>p.categoria||''))].map(x=>[x,null]),at=new Set(cfg.tarefasCats||[]);for(const x of at)if(!l.some(y=>y[0]===x))l.push([x,null]);
  const d=document.createElement('dialog');d.className='dlg';d.setAttribute('aria-labelledby','ct-t');
  d.innerHTML='<form method="dialog"><h3 id="ct-t">Quais categorias entram aqui?</h3><p>Só as tarefas destas categorias aparecem no registro e no e-mail. Deixe de fora as pessoais.</p><div class="legs">'+(l.map((x,i)=>'<label class="op"><input type="checkbox" data-c="'+i+'"'+(at.has(x[0])?' checked':'')+'> <span>'+(x[0]?esc(x[0]):'<i>Sem categoria</i>')+(x[1]!==null?' <span class="mut">'+x[1]+' em aberto</span>':'')+'</span></label>').join('')||'<p class="mut">Nenhuma categoria encontrada.</p>')+'</div><div class="row"><button value="ok" class="pri">Salvar</button><button value="" class="sec">Cancelar</button></div></form>';
  document.body.appendChild(d);d.showModal();
  const ok=await new Promise(r=>d.onclose=()=>r(d.returnValue==='ok')),sel=[...d.querySelectorAll('[data-c]:checked')].map(x=>l[+x.dataset.c][0]);d.remove();
  if(!ok)return false;cfg=await app.setConfig({tarefasCats:sel});await ligarTarefas(true);return true;
}
let fPend={t:'',c:'',o:'',s:''},vistaPend=(()=>{try{return localStorage.getItem('registro-trabalhos.pendVista')==='quadro'?'quadro':'lista'}catch(e){return'lista'}})();
const ORI={'':'Tarefas-App',registro:'criada aqui',atividade:'atividade não concluída'};
V.pend=async m=>{
  await ligarTarefas();
  const lst=await app.pendencias(),todas=await app.pendenciasTodas(),hoje=RT.dayKey(Date.now()),sem7=somaDias(hoje,7),envs=await app.paraEnviar();
  const baixas=todas.filter(p=>p.baixa&&!p.excluida).sort((a,b)=>(b.baixaEm||b.baixa).localeCompare(a.baixaEm||a.baixa)),la=todas.filter(p=>!p.excluida&&!p.baixa&&p.status==='done');
  const cats=[...new Set(lst.map(p=>p.categoria||''))].sort(),sit=p=>!p.prazo?'sem':p.prazo<hoje?'venc':p.prazo===hoje?'hoje':p.prazo<=sem7?'sete':'depois';
  const cartao=p=>`<article class="pd${sit(p)==='venc'?' venc':''}" data-p="${esc(p.id)}" data-f="${esc((p.titulo+' '+(p.docRef||'')).toLowerCase())}" data-fc="${esc(p.categoria||'')}" data-fo="${esc(p.origem||'tarefas')}" data-fs="${sit(p)}"><div class="pd-t">${esc(p.titulo)}</div><div class="meta">${[p.prazo?`<span class="${sit(p)==='venc'?'bad':sit(p)==='hoje'?'wa':''}">${sit(p)==='venc'?'Venceu em ':'Prazo '}${RT.brDate(p.prazo)}</span>`:'Sem prazo',p.alta&&'<b>Prioridade alta</b>',p.categoria&&esc(p.categoria),p.docRef&&'<b>'+esc(p.docRef)+'</b>',p.repete&&'repete',p.checklist&&p.checklist.length&&'checklist '+p.checklist.filter(x=>x.feito).length+'/'+p.checklist.length,p.fotos&&p.fotos.length&&p.fotos.length+' foto(s)',ORI[p.origem||''],p.sujo&&'<span class="wa">falta enviar ao Tarefas-App</span>'].filter(Boolean).join(', ')}</div>
    ${p.checklist&&p.checklist.length?`<details><summary>Ver checklist</summary><ul class="checklist">${p.checklist.map(x=>'<li>'+(x.feito?'☑':'☐')+' '+esc(x.titulo)+'</li>').join('')}</ul></details>`:''}
    <div class="acoes"><button data-b>Dar baixa</button><button data-mv="${p.status==='doing'?'todo':'doing'}">${p.status==='doing'?'Voltar para A fazer':'Iniciar'}</button>${p.origem?'<button data-ed>Editar</button><button data-ex>Excluir</button>':'<button data-doc>'+(p.docRef?'Trocar documento':'Vincular documento')+'</button>'}</div></article>`;
  const feita=p=>`<div class="rot"><span>${esc(p.titulo)}<br><span class="mut">${p.baixa?'Feito em '+RT.brDate(p.baixa):'Concluída no Tarefas-App'}${p.docRef?', '+esc(p.docRef):''}</span></span><span class="acoes">${p.baixa?`<button data-u="${esc(p.id)}">Desfazer baixa</button>`:`<button data-la="${esc(p.id)}">Registrar como atividade</button>`}</span></div>`;
  const bloco=(t,l)=>l.length?`<section class="grupo"><h3 class="tit">${t} <span class="mut" data-n>${l.length}</span></h3>${l.map(cartao).join('')}</section>`:'';
  const col=(t,s,l)=>`<section class="col" data-col="${s}"><h3 class="tit">${t} <span class="mut" data-n>${l.length}</span></h3>${l.map(cartao).join('')||'<p class="mut">Nada aqui.</p>'}</section>`;
  m.innerHTML=`<div class="row" style="margin-top:0"><h2 style="margin:0 auto 0 0">Pendências</h2><button id="pn" class="pri">Nova pendência</button></div>
  <section class="card filtros"><div><label for="ft">Buscar</label><input id="ft" type="search" value="${esc(fPend.t)}" placeholder="Título ou documento"></div><div><label for="fs">Prazo</label><select id="fs">${[['','Todos'],['venc','Vencidas'],['hoje','Vencem hoje'],['sete','Próximos 7 dias'],['depois','Depois'],['sem','Sem prazo']].map(([v,n])=>`<option value="${v}"${fPend.s===v?' selected':''}>${n}</option>`).join('')}</select></div><div><label for="fc">Categoria</label><select id="fc"><option value="">Todas</option>${cats.map(c=>`<option value="${esc(c||'-')}"${fPend.c===(c||'-')?' selected':''}>${esc(c||'Sem categoria')}</option>`).join('')}</select></div><div><label for="fo">Origem</label><select id="fo">${[['','Todas'],['tarefas','Tarefas-App'],['registro','Criadas aqui'],['atividade','Atividades não concluídas']].map(([v,n])=>`<option value="${v}"${fPend.o===v?' selected':''}>${n}</option>`).join('')}</select></div>
  <div class="vista" role="group" aria-label="Visualização"><button id="vl" class="b sec" aria-pressed="${vistaPend==='lista'}">Lista por prazo</button><button id="vq" class="b sec" aria-pressed="${vistaPend==='quadro'}">Quadro</button></div></section>
  <p id="pf-v" class="card mut" hidden>Nenhuma pendência com esses filtros.</p>
  ${vistaPend==='quadro'?`<div class="quadro">${col('A fazer','todo',lst.filter(p=>p.status==='todo'))}${col('Em andamento','doing',lst.filter(p=>p.status==='doing'))}<section class="col" data-col="done"><h3 class="tit">Concluídas <span class="mut">últimos 14 dias</span></h3>${baixas.filter(p=>p.baixa>=somaDias(hoje,-14)).slice(0,15).map(feita).join('')||'<p class="mut">Arraste para cá ou use Dar baixa.</p>'}</section></div>`
  :lst.length?bloco('Vencidas',lst.filter(p=>sit(p)==='venc'))+bloco('Vencem hoje',lst.filter(p=>sit(p)==='hoje'))+bloco('Próximos 7 dias',lst.filter(p=>sit(p)==='sete'))+bloco('Depois',lst.filter(p=>sit(p)==='depois'))+bloco('Sem prazo',lst.filter(p=>sit(p)==='sem')):'<p class="card mut">Nenhuma pendência em aberto. Crie uma, ou ligue o Tarefas-App logo abaixo.</p>'}
  ${la.length?`<section class="card"><h3 class="tit">Concluídas no Tarefas-App, sem registro aqui (${la.length})</h3><p class="mut">Já não entram no e-mail. Registre como atividade as que você quer comprovar.</p>${la.slice(0,30).map(feita).join('')}</section>`:''}
  ${vistaPend==='lista'&&baixas.length?`<section class="card"><details><summary>Com baixa (${baixas.length})</summary>${baixas.slice(0,60).map(feita).join('')}</details></section>`:''}
  <section class="card"><h3 class="tit">Ligação com o Tarefas-App</h3>
    ${tarefasAqui?(ligado()?`<p><b class="ok">Ligado.</b> Os dois apps se atualizam sozinhos neste navegador. Categorias: ${cfg.tarefasCats.map(x=>esc(x||'Sem categoria')).join(', ')||'nenhuma, só o que nasce aqui'}.</p>`:'<p>O Tarefas-App está neste navegador. Escolha quais categorias entram no registro para ligar os dois.</p>'):`<p>O Tarefas-App não foi aberto neste navegador${location.protocol==='file:'?', ou este é o arquivo .html':''}. Use os arquivos abaixo para levar e trazer.${ligado()?' Categorias: '+(cfg.tarefasCats.map(x=>esc(x||'Sem categoria')).join(', ')||'nenhuma')+'.':''}</p>`}${tarErro?`<p class="bad" role="alert">A última leitura falhou: ${esc(tarErro)}</p>`:''}
    <div class="row"><button id="pc"${tarefasAqui&&!ligado()?' class="pri"':' class="sec"'}>${ligado()?'Trocar categorias':'Escolher categorias'}</button>${ligado()?'<button id="pd" class="sec">Desligar</button>':''}</div>
    <details${tarefasAqui?'':' open'}><summary>Por arquivo</summary><label for="pf">Trazer: backup do Tarefas-App (JSON)</label><input type="file" id="pf" accept=".json,.txt,application/json,text/plain"><div class="row"><button id="pb">Importar</button></div><p class="mut" style="margin-bottom:0">Levar: ${envs.length?envs.length+' mudança(s) feitas aqui. No Tarefas-App, abra o arquivo em Importar backup.':'nenhuma mudança a enviar.'}</p>${envs.length?'<div class="row"><button id="pe" class="sec">Baixar mudanças para o Tarefas-App</button></div>':''}</details><p id="pr" class="mut" role="status"></p></section>`;
  const say=t=>{if($('#pr'))$('#pr').textContent=t},falha=e=>{say('Falha: '+e.message);avisar(e.message,true)},pega=b=>todas.find(x=>x.id===b.closest('[data-p]').dataset.p);
  const feito=async t=>{await ligarTarefas(true);await re('pend');if(t)avisar(t)};
  const filtrar=()=>{
    let v=0;const t=fPend.t.trim().toLowerCase();
    m.querySelectorAll('.pd').forEach(x=>{const d=x.dataset;x.hidden=!((!t||d.f.includes(t))&&(!fPend.s||d.fs===fPend.s)&&(!fPend.c||(d.fc||'-')===fPend.c)&&(!fPend.o||d.fo===fPend.o));if(!x.hidden)v++});
    m.querySelectorAll('.grupo,.col').forEach(g=>{const n=g.querySelectorAll('.pd:not([hidden])').length,c=g.querySelector('[data-n]');if(c)c.textContent=n;if(g.classList.contains('grupo'))g.hidden=!n});
    $('#pf-v').hidden=!!v||!lst.length;
  };
  [['#ft','t','oninput'],['#fs','s','onchange'],['#fc','c','onchange'],['#fo','o','onchange']].forEach(([s,k,e])=>{$(s)[e]=x=>{fPend[k]=x.target.value;filtrar()}});
  if(fPend.c&&!cats.some(c=>(c||'-')===fPend.c))fPend.c='';filtrar();
  const vista=v=>()=>{vistaPend=v;guardar('pendVista',v);re('pend')};$('#vl').onclick=vista('lista');$('#vq').onclick=vista('quadro');
  const form=async(p,ok)=>{const v=await perguntar({titulo:p?'Editar pendência':'Nova pendência',ok,campos:[{id:'titulo',rotulo:'O que falta fazer',valor:p?p.titulo:'',obrigatorio:true},{id:'prazo',rotulo:'Prazo (opcional)',tipo:'date',valor:p&&p.prazo||''},{id:'categoria',rotulo:'Categoria',opcoes:['Sem categoria',...cfg.categorias],valor:p&&p.categoria||'Sem categoria'},{id:'docRef',rotulo:'Documento (opcional)',valor:p&&p.docRef||'',dica:'RO 353'},{id:'alta',rotulo:'Prioridade',opcoes:['Normal','Alta'],valor:p&&p.alta?'Alta':'Normal'}]});return v&&{...v,alta:v.alta==='Alta'}};
  const darBaixa=async p=>{
    const pergunta=(!p.origem||p.noTarefas)&&p.status!=='done',v=await perguntar({titulo:p.status==='done'?'Registrar como atividade?':'Dar baixa?',texto:p.titulo+'\n\nVira uma atividade concluída no dia escolhido.',ok:p.status==='done'?'Registrar':'Dar baixa',campos:[{id:'d',rotulo:'Dia',tipo:'date',valor:hoje,obrigatorio:true},...(pergunta?[{id:'l',rotulo:'No Tarefas-App',opcoes:['Concluir também lá','Manter aberta lá']}]:[])]});
    if(!v)return;await app.baixar(p.id,v.d,pergunta&&v.l.startsWith('Concluir'));await feito('Baixa registrada como atividade concluída.');
  };
  const liga=(sel,f)=>m.querySelectorAll(sel).forEach(b=>acao(b,async()=>{try{await f(b)}catch(e){falha(e)}}));
  acao($('#pn'),async()=>{try{const v=await form(null,'Criar');if(!v)return;await app.criarPendencia(v);await feito('Pendência criada.')}catch(e){falha(e)}});
  liga('[data-b]',b=>darBaixa(pega(b)));liga('[data-la]',b=>darBaixa(todas.find(x=>x.id===b.dataset.la)));
  liga('[data-mv]',async b=>{await app.moverPendencia(pega(b).id,b.dataset.mv);await feito()});
  liga('[data-ed]',async b=>{const p=pega(b),v=await form(p,'Salvar');if(!v)return;await app.editarPendencia(p.id,v);await feito('Pendência alterada.')});
  liga('[data-ex]',async b=>{const p=pega(b);if(!await perguntar({titulo:'Excluir a pendência?',texto:p.titulo+(p.noTarefas?'\n\nNo Tarefas-App ela vai para a lixeira.':''),ok:'Excluir',perigo:true}))return;await app.excluirPendencia(p.id);await feito('Pendência excluída.')});
  liga('[data-doc]',async b=>{const p=pega(b),v=await perguntar({titulo:'Documento vinculado',texto:p.titulo,ok:'Salvar',campos:[{id:'d',rotulo:'Tipo e número (vazio desvincula)',valor:p.docRef||'',dica:'RO 353'}]});if(!v)return;await app.vincularPendencia(p.id,v.d);await feito()});
  liga('[data-u]',async b=>{const p=todas.find(x=>x.id===b.dataset.u),n=p&&p.atividadeId?(await app.evDe(p.atividadeId)).length:0;if(!await perguntar({titulo:'Desfazer a baixa?',texto:'A atividade criada pela baixa será apagada'+(n?', com '+n+' evidência(s)':'')+', e a pendência volta a ficar em aberto'+(p.eraLa?(p.repete?'. No Tarefas-App ela segue concluída, porque a próxima repetição já foi criada':', aqui e no Tarefas-App'):'')+'.',ok:'Desfazer',perigo:true}))return;await app.desfazerBaixa(b.dataset.u);await feito()});
  if(vistaPend==='quadro'){
    let arr=null;m.querySelectorAll('.pd').forEach(x=>{x.draggable=true;x.ondragstart=e=>{arr=todas.find(p=>p.id===x.dataset.p);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',arr.titulo)};x.ondragend=()=>{arr=null;m.querySelectorAll('.solta').forEach(y=>y.classList.remove('solta'))}});
    m.querySelectorAll('.col').forEach(c=>{c.ondragover=e=>{if(!arr)return;e.preventDefault();c.classList.add('solta')};c.ondragleave=e=>{if(!c.contains(e.relatedTarget))c.classList.remove('solta')};c.ondrop=async e=>{if(!arr)return;e.preventDefault();c.classList.remove('solta');const p=arr;arr=null;try{if(c.dataset.col==='done')await darBaixa(p);else if(p.status!==c.dataset.col){await app.moverPendencia(p.id,c.dataset.col);await feito()}}catch(x){falha(x)}}});
  }
  acao($('#pc'),async()=>{try{if(await escolherCats())await re('pend')}catch(e){falha(e)}});
  acao($('#pd'),async()=>{try{if(!await perguntar({titulo:'Desligar o Tarefas-App?',texto:'O que já está aqui continua. Os dois deixam de se atualizar neste navegador.',ok:'Desligar'}))return;cfg=await app.setConfig({tarefasCats:null});await re('pend')}catch(e){falha(e)}});
  acao($('#pe'),async()=>{try{const o=await app.pedidosTarefas();await baixarArquivo('mudancas-para-tarefas-'+hoje+'.json',JSON.stringify(o,null,1),'application/json');say('Arquivo baixado. No Tarefas-App, abra Ajustes, Importar backup e escolha este arquivo. As mudanças continuam marcadas aqui até você trazer um backup de lá.')}catch(e){falha(e)}});
  acao($('#pb'),async()=>{
    const f=$('#pf').files[0];if(!f){say('Escolha o arquivo JSON.');return}
    try{
      const txt=await f.text();let o;try{o=JSON.parse(txt)}catch(e){throw new Error('Arquivo não é JSON válido.')}
      const hash=await RT.sha256(txt),r=await app.importarPendencias(o,hash);
      await re('pend');
      say(`Importado: ${r.novas} nova(s), ${r.atualizadas} atualizada(s), ${r.inalteradas} sem mudança, ${r.excluidas} excluída(s) na origem${r.foraDoFiltro?', '+r.foraDoFiltro+' fora das categorias escolhidas':''}${r.erros.length?'. Ignoradas por erro: '+r.erros.length+' ('+r.erros.slice(0,3).join(' ')+')':''}.`);
    }catch(e){falha(e)}
  });
};
V.docs=async m=>{
  const d=await app.documentos(),pend=(await app.pendenciasTodas()).filter(p=>p.docRef&&!p.excluida);
  const abertos=new Set((await app.documentosAbertos()).map(x=>x.doc));
  const chaves=[...new Set([...Object.keys(d),...pend.map(p=>p.docRef)])].sort((x,y)=>(abertos.has(y)-abertos.has(x))||x.localeCompare(y));
  m.innerHTML=`<h2>Documentos</h2><p class="mut">Atividades e pendências vinculadas a cada RO, DC, requisição ou outro documento.</p>`+(chaves.map(k=>{
    const acts=d[k]||[],ps=pend.filter(p=>p.docRef===k);
    const linhas=[...acts.map(a=>({data:a.diaRef,html:`<td class="h">${RT.brDate(a.diaRef)}</td><td><span class="pre">${esc(a.texto)}</span></td><td class="mut">${esc(a.status)}</td><td>${a.status!=='Concluída'?`<button data-rt="${a.id}" data-dia="${a.diaRef}">Retificar</button>`:''}</td>`})),
      ...ps.map(p=>({data:p.baixa||p.prazo||'',html:`<td class="h">${p.baixa?RT.brDate(p.baixa):(p.prazo?'prazo '+RT.brDate(p.prazo):'')}</td><td>Pendência: ${esc(p.titulo)}</td><td class="mut">${p.baixa?'Feito '+RT.brDate(p.baixa).slice(0,5):'em aberto'}</td><td>${!p.baixa?`<button data-rp="${esc(p.id)}" data-doc="${esc(p.docRef||'')}">Retificar</button>`:''}</td>`}))]
      .sort((x,y)=>x.data<y.data?-1:x.data>y.data?1:0);
    return `<div class="card"><b>${esc(k)}</b><span class="badge ${abertos.has(k)?'bad':'ok'}">${abertos.has(k)?'Em acompanhamento':'Concluído'}</span> <span class="mut">· ${acts.length} atividade(s), ${ps.length} pendência(s)</span><table>${linhas.map(l=>'<tr>'+l.html+'</tr>').join('')}</table></div>`;
  }).join('')||'<p class="mut">Nenhum documento vinculado ainda.</p>');
  m.querySelectorAll('[data-rt]').forEach(b=>b.onclick=()=>{dia=b.dataset.dia;editBuf=null;edit=b.dataset.rt;go('hoje')});
  m.querySelectorAll('[data-rp]').forEach(b=>b.onclick=async()=>{
    const r=await perguntar({titulo:'Documento da pendência',texto:'Use TIPO e NÚMERO, como RO 353. Deixe vazio para desvincular.',ok:'Salvar',campos:[{id:'v',rotulo:'Documento',valor:b.dataset.doc||''}]});
    if(!r)return;
    try{await app.vincularPendencia(b.dataset.rp,r.v);re('docs')}catch(e){avisar(e.message,true)}
  });
};
// Batidas: no endereço publicado, o Registro de Ponto fica no mesmo navegador e é só lido. No arquivo .html, vêm do backup dele.
let pontoLido=0;
async function lerPonto(){
  if(Date.now()-pontoLido<60000||!indexedDB.databases)return;pontoLido=Date.now();
  try{
    if(!(await indexedDB.databases()).some(d=>d.name==='ponto-db'))return;
    const b=await new Promise((res,rej)=>{const r=indexedDB.open('ponto-db');r.onerror=()=>rej(r.error);r.onblocked=()=>rej(new Error('ocupado'));r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>d.close();if(!d.objectStoreNames.contains('batidas')){d.close();return res([])}const q=d.transaction('batidas').objectStore('batidas').getAll();q.onsuccess=()=>{d.close();res(q.result)};q.onerror=()=>{d.close();rej(q.error)}}});
    if(b.length)await app.gravarPonto(b,'navegador');
  }catch(e){}
}
const FMT=[['tabela','Tabela'],['categoria','Tabela por categoria'],['lista','Lista']],LIM_EMAIL=25*1048576;
let envioOp={dia:null};
V.email=async m=>{
  await lerPonto();
  const k=dia,r=await app.registroDoDia(k),hoje=RT.dayKey(Date.now());
  // As escolhas valem para este envio. Só o formato é lembrado para o próximo.
  if(envioOp.dia!==k){let f='tabela';try{f=localStorage.getItem('registro-trabalhos.formato')||f}catch(e){}envioOp={dia:k,formato:FMT.some(x=>x[0]===f)?f:'tabela',anexos:[],pendencias:true,semPend:[],miniaturas:false}}
  const op=envioOp;let corpo=null,erro='';
  if(r.sealed){try{corpo=await app.emailDoDia(k,op)}catch(e){erro=e.message}}
  const pt=await app.pontoDoDia(k),dt=iso=>new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),falta=[!cfg.nome&&'seu nome',!cfg.para.length&&'os destinatários'].filter(Boolean),peso=corpo?corpo.evidencias.filter(e=>op.anexos.includes(e.id)).reduce((t,e)=>t+e.tamanho*1.37,0):0;
  m.innerHTML=`<h2>E-mail e dossiês</h2>
  <section class="card env-topo"><label for="ed">Dia</label><input type="date" id="ed" value="${k}" max="${hoje}"><div>${r.sealed?`<b class="ok">Dia fechado</b> em ${esc(dt(r.sealed.at))}`:'<b class="wa">Dia aberto.</b> O e-mail é gerado depois do fechamento.'}${r.envio?`<br>Enviado em ${esc(dt(r.envio.enviadoEm))}${r.envio.anexos&&r.envio.anexos.length?', com '+r.envio.anexos.length+' anexo(s)':''}`:''}${r.dispensado?`<br>E-mail dispensado em ${esc(dt(r.dispensado.em))}.`:''}</div>${r.sealed?'':'<button id="es" class="b pri">Fechar o dia</button>'}<p id="em" class="bad" role="alert"></p></section>
  ${corpo&&falta.length?'<div class="card wa">Preencha '+falta.join(' e ')+' em Ajustes, Configurações, antes de enviar.</div>':''}
  ${corpo?`<div class="env"><section class="card"><h3 class="tit">Este envio</h3>
    <fieldset><legend>Formato</legend>${FMT.map(([v,n])=>`<label class="op"><input type="radio" name="fmt" value="${v}"${op.formato===v?' checked':''}> ${n}</label>`).join('')}</fieldset>
    <fieldset><legend>Incluir no corpo</legend><label class="op"><input type="checkbox" id="opP"${op.pendencias?' checked':''}> Tarefas a realizar</label>${op.pendencias&&corpo.pendencias.length?`<details class="esc-p"${op.pendAb?' open':''}><summary>Escolher (${corpo.pendencias.length-op.semPend.length} de ${corpo.pendencias.length})</summary>${corpo.pendencias.map((p,i)=>`<label class="op"><input type="checkbox" data-pe="${i}"${op.semPend.includes(i)?'':' checked'}> <span>${esc(p.titulo)}${p.prazo?' <span class="mut">prazo '+esc(p.prazo)+'</span>':''}</span></label>`).join('')}</details>`:''}${corpo.evidencias.length?`<label class="op"><input type="checkbox" id="opM"${op.miniaturas?' checked':''}> Miniaturas das evidências</label>`:''}</fieldset>
    ${corpo.evidencias.length?`<fieldset><legend>Anexos</legend>${corpo.evidencias.length>1?'<div class="row" style="margin:0"><button class="b sec" id="anT">Todos</button><button class="b sec" id="anN">Nenhum</button></div>':''}${corpo.evidencias.map(e=>`<label class="op"><input type="checkbox" data-an="${e.id}"${op.anexos.includes(e.id)?' checked':''}> <span>${esc(e.legenda)} <span class="mut">${esc(e.arquivo)}, ${app.tamTxt(e.tamanho)}</span></span></label>`).join('')}${peso>LIM_EMAIL?`<p class="wa">Os anexos somam cerca de ${app.tamTxt(peso)} no e-mail. O servidor da empresa pode recusar. Envie menos arquivos ou use um link do OneDrive.</p>`:''}</fieldset>`:''}
    <h3 class="tit" style="margin-top:16px">Levar para o Outlook</h3>
    <div class="env-ac"><button id="bEml" class="b pri">Baixar e-mail pronto (.eml)</button><button id="cc2" class="b sec">Copiar corpo</button><button id="ca2" class="b sec">Copiar assunto</button>${op.anexos.length?`<button id="bAn" class="b sec">Baixar ${op.anexos.length===1?'o anexo':'os '+op.anexos.length+' anexos'}</button>`:''}</div>
    <p id="cm2" class="mut" role="status">O arquivo .eml leva destinatários, assunto, corpo, miniaturas e anexos. Ao copiar, anexos e miniaturas não vão junto.</p>
    ${r.envio?'':'<button id="ee" class="b sec">Marcar como enviado</button>'+(r.dispensado?'<button id="eexig" class="b sec">Voltar a exigir o envio</button>':'<button id="edisp" class="b sec">Não vou enviar e-mail deste dia</button>')}</section>
  <section class="card env-pre"><dl><dt>Para</dt><dd>${esc(corpo.para.join('; '))||'não informado'}</dd><dt>Cc</dt><dd>${esc(corpo.cc.join('; '))||'ninguém'}</dd><dt>Assunto</dt><dd id="as">${esc(corpo.assunto)}</dd></dl><div class="folha" id="previa" tabindex="0" aria-label="Prévia do e-mail">${corpo.html}</div><details><summary>Ver como texto puro</summary><textarea readonly id="cb" aria-label="Corpo em texto puro" rows="16">${esc(corpo.texto)}</textarea></details></section></div>
  <section class="card"><h3 class="tit">Dossiês do dia</h3><div class="doss"><div><b>Para a SSP</b><p class="mut">Atividades, evidências com imagens e códigos de conferência. Sem batidas de ponto.</p><button id="ed2" class="b sec">Gerar dossiê da SSP</button></div><div><b>Pessoal</b><p class="mut">${pt?'Inclui as batidas ('+pt.batidas.map(b=>b.hora).join(', ')+')':'Sem batidas deste dia: traga-as em Ajustes, Backup'}, atividades fora do horário e motivo real das ausências. Guarde com você.</p><button id="ed3" class="b sec">Gerar dossiê pessoal</button></div></div><p class="mut">Na janela que abrir, escolha Salvar como PDF.</p></section>`:(erro?`<p class="bad">${esc(erro)}</p>`:'')}`;
  const say=t=>$('#em').textContent=t,falha=e=>{say('Falha: '+e.message);avisar(e.message,true)},redo=()=>re('email');
  $('#ed').onchange=e=>{const n=e.target.value||hoje;dia=n>hoje?hoje:n;copiaSel=null;largarEdicao();redo()};
  acao($('#es'),async()=>{try{if(await confirmarSelagem(k))await redo()}catch(e){falha(e)}});
  if(!corpo)return;
  // Refaz a tela sem perder o foco de quem usa teclado.
  const muda=async(f,sel)=>{f();await redo();const x=$(sel);if(x)x.focus({preventScroll:true})};
  m.querySelectorAll('[name=fmt]').forEach(x=>x.onchange=()=>muda(()=>{op.formato=x.value;guardar('formato',x.value)},'[name=fmt]:checked'));
  $('#opP').onchange=e=>muda(()=>{op.pendencias=e.target.checked},'#opP');
  if($('.esc-p'))$('.esc-p').ontoggle=e=>{op.pendAb=e.target.open};
  m.querySelectorAll('[data-pe]').forEach(x=>x.onchange=()=>{const i=+x.dataset.pe;muda(()=>{op.semPend=x.checked?op.semPend.filter(y=>y!==i):[...op.semPend,i]},'[data-pe="'+i+'"]')});
  if($('#opM'))$('#opM').onchange=e=>muda(()=>{op.miniaturas=e.target.checked},'#opM');
  m.querySelectorAll('[data-an]').forEach(x=>x.onchange=()=>muda(()=>{op.anexos=x.checked?[...op.anexos,x.dataset.an]:op.anexos.filter(i=>i!==x.dataset.an)},'[data-an="'+x.dataset.an+'"]'));
  if($('#anT')){$('#anT').onclick=()=>muda(()=>{op.anexos=corpo.evidencias.map(e=>e.id)},'#anT');$('#anN').onclick=()=>muda(()=>{op.anexos=[]},'#anN')}
  acao($('#ee'),async()=>{try{await app.marcarEnviado(k,op);await redo()}catch(e){falha(e)}});
  const doss=p=>async()=>{try{await imprimir((p?'dossie-pessoal-':'dossie-')+k,av=>app.dossie(k,(e,b)=>imagensDossie(e,b,av),p))}catch(e){falha(e)}};
  acao($('#ed2'),doss(false));acao($('#ed3'),doss(true));
  acao($('#bEml'),async()=>{try{const x=await app.eml(k,op);await baixarArquivo(x.nome,x.partes,'message/rfc822');$('#cm2').textContent='Arquivo '+x.nome+' baixado ('+app.tamTxt(x.tamanho)+'). Abra no Outlook, confira e envie. Depois, marque como enviado aqui.'}catch(e){falha(e)}});
  if($('#edisp'))acao($('#edisp'),async()=>{try{await app.dispensarEnvio(k);await re('email')}catch(e){falha(e)}});
  if($('#eexig'))acao($('#eexig'),async()=>{try{await app.dispensarEnvio(k,false);await re('email')}catch(e){falha(e)}});
  acao($('#bAn'),async()=>{try{for(const e of corpo.evidencias.filter(e=>op.anexos.includes(e.id))){const b=await app.conteudo(e.id);if(!b)throw new Error('Conteúdo de '+e.arquivo+' indisponível neste aparelho.');await baixarArquivo(e.arquivo,b,e.tipo||'application/octet-stream')}}catch(e){falha(e)}});
  acao($('#ca2'),async()=>{try{await navigator.clipboard.writeText(corpo.assunto);$('#cm2').textContent='Assunto copiado.'}catch(e){falha(e)}});
  acao($('#cc2'),async()=>{try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([corpo.semMini],{type:'text/html'}),'text/plain':new Blob([corpo.texto],{type:'text/plain'})})]);$('#cm2').textContent='Corpo copiado. Cole no Outlook'+(op.anexos.length?' e anexe os arquivos escolhidos':'')+'.'}catch(e){say('Falha na cópia formatada: '+e.name+'. Copie pelo texto puro.')}});
};
V.hist=async m=>{
  const tipos=[...new Set((await app.audit()).map(e=>e.type))].sort();
  m.innerHTML=`<h2>Histórico</h2><div class="card"><div class="row"><label>De <input type="date" id="fde" style="width:auto"></label><label>Até <input type="date" id="fate" style="width:auto"></label><label>Categoria <select id="fcat"><option value="">Todas</option>${cfg.categorias.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label></div>
  <div class="row"><label>Documento (ex.: RO 353) <input id="fdoc"></label><label>Texto <input id="ftx"></label><label><input type="checkbox" id="fret" style="width:auto"> só retroativos</label></div>
  <div class="row"><button id="fb">Buscar</button><button id="fcsv">Exportar CSV do filtro</button></div></div>
  <p id="fn" class="mut"></p><div class="card"><table id="fr"></table></div>
  <h2 style="font-size:16px">Log de auditoria</h2><div class="card"><div class="row"><label>Tipo <select id="lt"><option value="">Todos</option>${tipos.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label><button id="lb">Consultar</button></div><table id="lg"></table></div>`;
  const f=()=>({de:$('#fde').value,ate:$('#fate').value,categoria:$('#fcat').value,documento:$('#fdoc').value.trim(),texto:$('#ftx').value.trim(),retroativos:$('#fret').checked});
  const linha=a=>`<tr><td class="h">${RT.brDate(a.diaRef)}<br>${esc(app.horaDe(a)||hm(a.criadoEm))}</td><td>${esc(a.categoria)}<br><span class="mut">${esc(a.status)}</span></td><td><span class="pre">${esc(a.texto)}</span>${app.docsTxt(a).length?`<br><b>${esc(app.docsTxt(a).join(', '))}</b>`:''}${app.complemento(a)?`<br><span class="mut">${esc(app.complemento(a))}</span>`:''}</td><td>${a.selado?'<span class="ok">fechado</span>':'<span class="wa">aberto</span>'}${a.evidencias?' · '+a.evidencias+' evid.':''}${a.retroativo?' · retroativo':''}${a.retificaId?' · retificação':''}<br><button data-dq="${esc(a.id)}" aria-pressed="${!!dq[a.id]}">${dq[a.id]?'Retirar do relatório':'Destacar no relatório'}</button></td></tr>`;
  let dq={};const run=async()=>{dq=await app.destaques();const r=await app.buscar(f());$('#fn').textContent=r.length+' atividade(s) encontrada(s)'+(r.length>500?'; mostrando 500 (exporte o CSV para o restante)':'')+'.';$('#fr').innerHTML=r.slice(0,500).map(linha).join('')||'<tr><td class="mut">Nada encontrado.</td></tr>';$('#fr').querySelectorAll('[data-dq]').forEach(b=>acao(b,async()=>{const s=!dq[b.dataset.dq];await app.destacar(b.dataset.dq,s);dq=await app.destaques();b.setAttribute('aria-pressed',s);b.textContent=s?'Retirar do relatório':'Destacar no relatório'}))};
  acao($('#fb'),run);
  acao($('#fcsv'),async()=>{await baixarArquivo('registro-trabalhos-busca-'+RT.dayKey(Date.now())+'.csv',await app.exportarCsv(f()),'text/csv;charset=utf-8');$('#fn').textContent='CSV gerado com o filtro atual.'});
  $('#lb').onclick=async()=>{const r=await app.auditoria($('#lt').value||null);$('#lg').innerHTML=r.map(e=>`<tr><td>${e.n}</td><td class="h">${esc(dh(e.at))}</td><td>${esc(e.type)}</td><td class="h">${e.hash.slice(0,12)}</td></tr>`).join('')||'<tr><td class="mut">Sem eventos.</td></tr>'};
  await run();
};
let calMes=null;
V.cal=async m=>{
  const hoje=RT.dayKey(Date.now()),mes=calMes||dia.slice(0,7),[a,b]=mes.split('-').map(Number);
  const pri=mes+'-01',ult=mes+'-'+String(new Date(Date.UTC(a,b,0)).getUTCDate()).padStart(2,'0');
  const l=await app.situacaoDias(pri,ult),c=t=>l.filter(x=>x.sit===t).length,atr=await app.diasPendentes(),vazios=l.filter(x=>x.sit==='vazio'&&x.util&&!x.justificativa&&x.dia<hoje),falta=vazios.length;
  // Junta dias previstos do mesmo motivo quando não há mais de 4 dias entre eles.
  const prev=[];for(const k of Object.keys(cfg.agenda||{}).sort()){const u=prev[prev.length-1],mt=cfg.agenda[k];if(u&&u.m===mt&&k<=somaDias(u.d[u.d.length-1],4))u.d.push(k);else prev.push({m:mt,d:[k]})}
  const anda=n=>{const d=new Date(Date.UTC(a,b-1+n,1));calMes=d.toISOString().slice(0,7);re('cal')};
  const lista=(t,ks)=>ks.length?`<section class="card"><h3 class="tit">${t}</h3><div class="row">${ks.slice(0,30).map(k=>`<button class="sec dia-l" data-ab="${k}">${RT.brDate(k)}</button>`).join('')}</div>${ks.length>30?`<p class="mut">Mais ${ks.length-30} depois destes.</p>`:''}${t.startsWith('Fechados')?'<button class="b sec" id="cdisp">Não enviar e-mail destes dias</button>':''}</section>`:'';
  m.innerHTML=`<div class="nav-mes"><button class="redondo" id="mAnt" aria-label="Mês anterior">${ic('esq')}</button><h2>${MES[b-1][0].toUpperCase()+MES[b-1].slice(1)} de ${a}</h2><button class="redondo" id="mProx" aria-label="Próximo mês">${ic('dir')}</button>${mes!==hoje.slice(0,7)?'<button class="b sec" id="mHoje">Mês atual</button>':''}<button class="b" id="mPer">Marcar férias ou ausência</button></div>
  ${lista('Dias por fechar',atr.abertos)}${lista('Fechados sem envio marcado',atr.naoEnviados)}
  <div class="mes">${['seg','ter','qua','qui','sex','sáb','dom'].map(x=>`<div class="cab">${x}</div>`).join('')}${'<div></div>'.repeat((diaSem(pri)+6)%7)}${l.map(x=>cartaoDia(x,hoje,false)).join('')}</div>
  <div class="kpis" style="margin-top:16px"><div class="kpi"><b>${c('enviado')}</b><span>enviados</span></div><div class="kpi"><b>${c('fechado')}</b><span>fechados, sem envio</span></div><div class="kpi"><b>${c('aberto')}</b><span>abertos</span></div><div class="kpi"><b>${c('ausente')}</b><span>ausências</span></div><div class="kpi"><b>${falta}</b><span>dias úteis sem registro</span></div></div>
  ${falta?`<section class="card"><h3 class="tit">Dias de trabalho sem registro</h3><p class="mut">Justifique cada um. A justificativa fica com data e não altera dias fechados.</p>${vazios.map(x=>`<div class="rot"><span>${RT.brDate(x.dia)}, ${RT.weekday(x.dia).toLowerCase()}</span><span class="acoes"><button data-ju="${x.dia}">Justificar</button></span></div>`).join('')}</section>`:''}${l.some(x=>x.justificativa)?`<section class="card"><h3 class="tit">Justificados</h3>${l.filter(x=>x.justificativa).map(x=>`<div class="doc-l"><b>${RT.brDate(x.dia)}</b> ${esc(x.justificativa.texto)} <span class="mut">escrita em ${esc(dh(x.justificativa.em))}</span></div>`).join('')}</section>`:''}
  ${prev.length?`<section class="card"><h3 class="tit">Ausências previstas</h3>${prev.map((p,i)=>`<div class="rot"><span><b>${esc(p.m)}</b><br><span class="mut">${p.d.length>1?RT.brDate(p.d[0])+' a '+RT.brDate(p.d[p.d.length-1])+', '+p.d.length+' dias':RT.brDate(p.d[0])}</span></span><span class="acoes"><button data-rp="${i}">Retirar</button></span></div>`).join('')}</section>`:''}`;
  acao($('#mPer'),marcarPeriodo);
  if($('#cdisp'))acao($('#cdisp'),async()=>{const ks=atr.naoEnviados;if(!await perguntar({titulo:'Dispensar o e-mail de '+ks.length+' dia(s)?',texto:'De '+RT.brDate(ks[0])+' a '+RT.brDate(ks[ks.length-1])+'. Eles saem das pendências e continuam fechados, sem serem marcados como enviados. Dá para voltar atrás em cada dia.',ok:'Dispensar'}))return;for(const k of ks)await app.dispensarEnvio(k);await re('cal')});
  m.querySelectorAll('[data-ju]').forEach(x=>acao(x,async()=>{const v=await perguntar({titulo:'Justificar '+RT.brDate(x.dataset.ju),ok:'Salvar',campos:[{id:'t',rotulo:'Por que não há registro neste dia',obrigatorio:true}]});if(!v)return;await app.justificar(x.dataset.ju,v.t);cfg=await app.getConfig();await re('cal')}));
  m.querySelectorAll('[data-rp]').forEach(x=>acao(x,async()=>{const p=prev[+x.dataset.rp];if(!await perguntar({titulo:'Retirar a previsão de '+p.m+'?',texto:p.d.length+' dia(s) voltam a ficar livres.',ok:'Retirar'}))return;await app.retirarPrevisao(p.d);cfg=await app.getConfig();await re('cal')}));
  $('#mAnt').onclick=()=>anda(-1);$('#mProx').onclick=()=>anda(1);if($('#mHoje'))$('#mHoje').onclick=()=>{calMes=hoje.slice(0,7);re('cal')};
  ligarDias(m,'hoje');
  m.querySelectorAll('[data-ab]').forEach(x=>x.onclick=()=>{dia=x.dataset.ab;largarEdicao();go(atr.abertos.includes(dia)?'hoje':'email')});
};
V.busca=async m=>{
  const t=termoBusca||'',r=await app.buscarTudo(t);
  m.innerHTML=`<h2>Busca</h2><div class="card"><label for="bq">Termo</label><div class="row"><input id="bq" value="${esc(t)}" style="width:auto;flex:1"><button id="bqb">Buscar</button></div></div>
  <p class="mut">${r.atividades.length} atividade(s), ${r.pendencias.length} pendência(s), ${r.documentos.length} documento(s).</p>
  <div class="card"><b>Atividades</b><table>${r.atividades.map(a=>`<tr><td class="h">${RT.brDate(a.diaRef)}</td><td><span class="pre">${esc(a.texto)}</span></td><td>${esc(a.categoria)}</td><td>${esc(a.status)}</td></tr>`).join('')||'<tr><td class="mut">Nenhuma atividade.</td></tr>'}</table></div>
  <div class="card"><b>Pendências</b><table>${r.pendencias.map(p=>`<tr><td>${esc(p.titulo)}</td><td class="h">${esc(p.docRef||'')}</td><td>${p.baixa?'Feito '+RT.brDate(p.baixa):'em aberto'}</td></tr>`).join('')||'<tr><td class="mut">Nenhuma pendência.</td></tr>'}</table></div>
  <div class="card"><b>Documentos</b> ${r.documentos.map(d=>`<span class="badge ok">${esc(d)}</span>`).join(' ')||'<span class="mut">Nenhum.</span>'}</div>`;
  const pesquisar=()=>{termoBusca=$('#bq').value;re('busca')};
  $('#bqb').onclick=pesquisar;
  $('#bq').onkeydown=e=>{if(e.key==='Enter')pesquisar()};
};
V.guia=async m=>{
  m.innerHTML=`<h2>Guia de uso</h2>
  <section class="card"><h3 class="tit">Rotina do dia</h3>
  <ol>
    <li><b>Registrar:</b> escreva a atividade em Hoje ou use um atalho. Se registrar depois, informe a hora em que fez: ela vale para o pátio e para o e-mail, que também mostra a hora do registro.</li>
    <li><b>Rotinas:</b> use Repetir em uma atividade para que ela apareça nos dias certos. Só entra no registro quando você toca em Fiz.</li>
    <li><b>Evidências:</b> escolha, arraste, cole com Ctrl+V ou fotografe, e escreva a legenda. O original fica guardado sem alteração; no dossiê, cada página de PDF vira imagem.</li>
    <li><b>Pendências:</b> importe o backup do app de tarefas quando precisar. A baixa cria a atividade no dia, então dê baixa só depois de concluir.</li>
    <li><b>Fechar o dia:</b> confira o resumo e feche. Dá para desfazer por 10 minutos, antes de marcar o envio. Depois, só retificação, com motivo. Dias esquecidos são fechados juntos, em ordem.</li>
    <li><b>Proteção:</b> em Ajustes, configure o PIN e a senha do backup. Guarde o código de recuperação fora do aparelho.</li>
    <li><b>Aparelhos:</b> um é o principal e fecha os dias; os outros registram. Nada é trocado até você ligar.</li>
    <li><b>Ausências:</b> em Calendário, marque férias e folgas por período, inclusive futuras. Para saídas no meio do dia, use Mais, em Hoje.</li>
    <li><b>Enviar:</b> em E-mail, copie o corpo, cole no Outlook e marque como enviado.</li>
    <li><b>Relatórios:</b> escolha o período, marque as entregas relevantes e gere PDF, Excel, slides ou CSV. Em E-mails antigos ficam os envios de antes do app, só para consulta.</li>
  </ol></section>
  <section class="card"><h3 class="tit">O que o fechamento garante</h3>
  <p>Ao fechar, o app calcula um código a partir de tudo o que está no dia: textos, evidências, ausência e o e-mail. Cada dia também depende do anterior. Se algo for alterado depois, o código deixa de bater e a tela Conferência mostra o dia e o motivo.</p>
  <p>Ele prova que o conteúdo não mudou. Não prova, sozinho, a data perante terceiros: quem faz isso é o e-mail enviado, que fica datado no servidor.</p></section>
  <section class="card"><h3 class="tit">Cuidados</h3>
  <ul>
    <li>Gere o arquivo de backup pelo menos uma vez por semana, em Ajustes, Backup.</li>
    <li>Não limpe os dados do site no navegador sem antes baixar o backup.</li>
    <li>Marcar ausência fecha o dia na hora.</li>
  </ul></section>`;
};
V.selos=async m=>{
  const lista=(await app.verificarSelos()).reverse(),ruins=lista.filter(x=>!x.confiavel);
  m.innerHTML=`<h2>Conferência dos dias fechados</h2>
  <section class="card"><h3 class="tit ${ruins.length?'bad':'ok'}">${!lista.length?'Nenhum dia fechado ainda':ruins.length?ruins.length+' dia(s) mudaram depois do fechamento':'Tudo confere: '+lista.length+' dia(s) sem alteração'}</h3><p class="mut">O app refez agora a conta de cada dia, incluindo o conteúdo das evidências, e comparou com a do fechamento.</p></section>
  ${lista.length?`<div class="card"><table><tr><th>Dia</th><th>Resultado</th><th>O que aconteceu</th></tr>${lista.map(x=>`<tr><td class="h">${RT.brDate(x.dia)}</td><td><span class="badge ${x.confiavel?'ok':'bad'}" style="margin:0">${x.confiavel?'Confere':'Mudou'}</span></td><td>${esc(x.motivos.join('; ')||'Sem alteração')}<details><summary class="leve">Código</summary><code class="h" style="overflow-wrap:anywhere">${esc(x.selo)}</code></details></td></tr>`).join('')}</table></div>`:''}`;
};
let relOp={tipo:'mes',ref:RT.dayKey(Date.now()),ate:null,pessoal:false,lista:null};
const TIPOREL=[['semana','Semana'],['mes','Mês'],['semestre','Semestre'],['ano','Ano'],['livre','Período']];
V.rel=async m=>{
  const o=relOp,hoje=RT.dayKey(Date.now()),p=app.periodoDe(o.tipo,o.ref,o.ate||o.ref),r=await app.relatorio(p.de,p.ate,p.titulo,o.pessoal),lista=o.lista===null?o.tipo==='semana'||o.tipo==='mes':o.lista;
  const kpi=(v,l)=>`<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`,E=r.envio,D=r.dias,P=r.pendencias,mx=Math.max(1,...r.evolucao.map(x=>x.n)),aus=Object.entries(D.ausencias);
  const ent=(a,tira)=>`<div class="rot"><span><b>${esc(a.texto.length>220?a.texto.slice(0,219)+'…':a.texto)}</b><br><span class="mut">${RT.brDate(a.dia)}, ${esc(a.categoria)}${a.docs?', '+esc(a.docs):''}</span></span><span class="acoes"><button data-des="${esc(a.id)}" data-sim="${tira?'':1}">${tira?'Retirar':'Incluir'}</button></span></div>`;
  m.innerHTML=`<h2>Relatório</h2>
  <div class="tipos" role="group" aria-label="Tipo de período">${TIPOREL.map(([i,n])=>`<button type="button" class="b sec" data-tp="${i}" aria-pressed="${i===o.tipo}">${n}</button>`).join('')}</div>
  ${o.tipo==='livre'?`<div class="row"><label>De <input type="date" id="rde" value="${p.de}" style="width:auto"></label><label>Até <input type="date" id="rate" value="${p.ate}" style="width:auto"></label></div>`
  :`<div class="nav-mes"><button class="redondo" id="rAnt" aria-label="Período anterior">${ic('esq')}</button><h2 id="rTit">${esc(p.titulo)}</h2><button class="redondo" id="rProx" aria-label="Próximo período">${ic('dir')}</button>${hoje<p.de||hoje>p.ate?'<button class="b sec" id="rHoje">Período atual</button>':''}</div>`}
  <section class="card saidas"><h3 class="tit">Gerar arquivo</h3><div class="row"><button id="rpdf" class="pri">PDF</button><button id="rxls">Excel</button><button id="rppt">Slides</button><button id="rcsv">CSV</button></div>
  <label class="op"><input type="checkbox" id="rlis"${lista?' checked':''}> Incluir no PDF a lista de atividades</label>
  <label class="op"><input type="checkbox" id="rpes"${o.pessoal?' checked':''}> Relatório pessoal: batidas, motivo real das ausências e atividades fora do horário</label>
  <p class="mut">${o.pessoal?'<b>Este relatório é só seu.</b> Não envie ao setor.':'A observação interna e as batidas não entram.'}</p><p id="rn" class="mut" role="status"></p></section>
  <div class="kpis">${app.numerosDe(r).map(([v,t])=>kpi(v,t)).join('')}</div>
  <p class="mut">Período anterior, de ${r.anteriorTxt}: ${r.anterior} atividade(s). ${r.comTempo?'Tempo informado em '+r.comTempo+' de '+r.total+' atividades.':'Nenhuma atividade do período tem duração informada.'}</p>
  <section class="card"><h3 class="tit">Entregas relevantes</h3>${r.destaques.map(a=>ent(a,true)).join('')||'<p class="mut">Escolha o que merece destaque no relatório. A marca não altera dias fechados.</p>'}${r.sugestoes.length?`<details class="sug"${r.destaques.length?'':' open'}><summary>Sugestões (${r.sugestoes.length}): prioridade alta, documento ou mais de uma evidência</summary>${r.sugestoes.map(a=>ent(a,false)).join('')}</details>`:''}<p class="mut">Qualquer outra atividade pode ser incluída em Histórico.</p></section>
  <section class="card"><h3 class="tit">Atividades ${r.granTxt}</h3>${r.evolucao.length?`<div class="colunas" role="img" aria-label="${esc(r.evolucao.map(x=>x.rotulo+': '+x.n).join('; '))}">${r.evolucao.map(x=>`<div title="${esc(x.rotulo)}: ${x.n} atividade(s), ${x.concluidas} concluída(s)${x.min?', '+app.horasTxt(x.min)+' informadas':''}"><b>${x.n}</b><i style="height:${Math.round(x.n/mx*130)}px"></i><span>${esc(x.rotulo)}</span></div>`).join('')}</div>`:'<p class="mut">O período ainda não começou.</p>'}${r.antigos.itens?`<p class="mut">E-mails antigos no período: ${r.antigos.itens} item(ns) em ${r.antigos.dias} dia(s), contados à parte.</p>`:''}</section>
  <div class="duas"><section class="card"><h3 class="tit">Categorias</h3>${r.categorias.length?`<table><tr><th>Categoria</th><th>Atividades</th><th>Tempo</th></tr>${r.categorias.map(c=>`<tr><td>${esc(c.categoria)}<div class="trilho"><div style="width:${Math.round(c.n/r.categorias[0].n*100)}%"></div></div></td><td class="h">${c.n}</td><td class="h">${c.min?app.horasTxt(c.min):'<span class="mut">sem dado</span>'}</td></tr>`).join('')}</table>`:'<p class="mut">Sem atividades no período.</p>'}</section>
  <div><section class="card"><h3 class="tit">Pendências resolvidas</h3>${barras([['No prazo',P.noPrazo],['Depois do prazo',P.atrasadas],['Sem prazo',P.semPrazo]],P.resolvidas)}<p class="mut">${P.media!==null?'Tempo médio até resolver: '+String(P.media).replace('.',',')+' dia(s). ':''}Hoje: ${P.abertas} em aberto${P.vencidas?', '+P.vencidas+' vencida(s)':''}.</p></section>
  <section class="card"><h3 class="tit">Envio do e-mail após o dia</h3>${barras([['No mesmo dia',E.mesmo],['1 dia depois',E.um],['2 dias ou mais',E.mais],['Não enviado',E.nao]],0)}</section></div></div>
  <section class="card"><h3 class="tit">Dias e qualidade do registro</h3><div class="kpis">${kpi(D.semRegistro,'dias de trabalho sem registro')}${kpi(D.semEvidencia,'dias sem evidência')}${kpi(r.retroativos,'registradas depois do dia')}${kpi(r.retificacoes,'retificações')}</div>${aus.length?`<p>Ausências: ${esc(aus.map(([x,n])=>x+' ('+n+')').join(', '))}.</p>`:''}</section>
  ${o.pessoal?`<section class="card"><h3 class="tit">Ponto e horário</h3><p>${r.ponto?r.ponto.dias+' dia(s) com batidas, '+app.horasTxt(r.ponto.min)+' trabalhadas'+(r.ponto.incompletos?'. '+r.ponto.incompletos+' dia(s) com batidas incompletas ficaram fora da soma':'')+'.':'Sem batidas do período neste aparelho.'}</p><p>${r.fora.length} atividade(s) fora do horário.</p></section>`:''}`;
  const nome=(o.pessoal?'relatorio-pessoal-':'relatorio-')+p.de+'-a-'+p.ate,diz=t=>{const x=$('#rn');if(x)x.textContent=t};
  m.querySelectorAll('[data-tp]').forEach(b=>b.onclick=async()=>{if(b.dataset.tp==='livre'){o.ref=p.de;o.ate=p.ate}else if(o.tipo==='livre'||o.ref<p.de||o.ref>p.ate)o.ref=hoje>=p.de&&hoje<=p.ate?hoje:p.de;o.tipo=b.dataset.tp;o.lista=null;await re('rel');const f=$('[data-tp="'+o.tipo+'"]');if(f)f.focus({preventScroll:true})});
  if($('#rAnt')){$('#rAnt').onclick=()=>{o.ref=app.vizinho(o.tipo,o.ref,-1);re('rel')};$('#rProx').onclick=()=>{o.ref=app.vizinho(o.tipo,o.ref,1);re('rel')}}
  if($('#rHoje'))$('#rHoje').onclick=()=>{o.ref=hoje;re('rel')};
  if($('#rde')){const muda=()=>{const a=$('#rde').value,b=$('#rate').value;if(!a||!b)return;try{app.periodoDe('livre',a,b)}catch(e){diz(e.message);return}o.ref=a;o.ate=b;re('rel')};$('#rde').onchange=muda;$('#rate').onchange=muda}
  $('#rlis').onchange=e=>{o.lista=e.target.checked};$('#rpes').onchange=e=>{o.pessoal=e.target.checked;re('rel')};
  m.querySelectorAll('[data-des]').forEach(b=>acao(b,async()=>{await app.destacar(b.dataset.des,!!b.dataset.sim);await re('rel')}));
  acao($('#rpdf'),()=>imprimir(nome,()=>app.relatorioPdf(r,{lista:$('#rlis').checked})));
  acao($('#rxls'),async()=>{await baixarArquivo(nome+'.xlsx',await app.relatorioXlsx(r),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');diz('Planilha gerada, com gráficos.')});
  acao($('#rppt'),async()=>{await baixarArquivo(nome+'.pptx',await app.relatorioPptx(r),'application/vnd.openxmlformats-officedocument.presentationml.presentation');diz('Apresentação gerada.')});
  acao($('#rcsv'),async()=>{await baixarArquivo(nome+'.csv',await app.exportarCsv({de:p.de,ate:p.ate},true),'text/csv;charset=utf-8');diz('CSV gerado, sem a observação interna.')});
};
let buscaAnt='';
V.antigos=async m=>{
  const l=await app.antigos(),itens=l.reduce((t,x)=>t+x.itens.length,0);
  m.innerHTML=`<h2>E-mails antigos</h2>
  <section class="card"><h3 class="tit">${l.length?l.length+' dia(s) importado(s), '+itens+' atividade(s)':'Importar e-mails enviados antes do app'}</h3>
  <p>${l.length?'De '+RT.brDate(l[l.length-1].dia)+' a '+RT.brDate(l[0].dia)+'. ':''}Aceita e-mails salvos do Outlook (.msg ou .eml) e texto (.txt). Um arquivo com a conversa inteira também serve: o app separa cada dia.</p>
  <p class="mut">Fica como histórico de consulta: não tem fechamento e não se mistura aos registros. No relatório, é contado à parte. Com os aparelhos ligados, passa para os outros.</p>
  <div class="row"><button id="anIm">Escolher arquivos</button>${l.length?'<button id="anAp" class="sec">Apagar histórico importado</button>':''}</div><input type="file" id="anF" multiple accept=".msg,.eml,.txt" hidden><p id="anN" class="mut" role="status"></p></section><div id="anP"></div>
  ${l.length?`<label for="anB">Buscar nos e-mails antigos</label><input id="anB" type="search" value="${esc(buscaAnt)}" placeholder="Texto, documento ou data"><p id="anQ" class="mut" role="status"></p><div id="anL"></div>`:''}`;
  const item=i=>'<li><span class="pre">'+esc(i.texto)+'</span>'+(i.sub.length?'<ul>'+i.sub.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>':'')+'</li>';
  const sa=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const mostrar=()=>{
    const q=sa(buscaAnt.trim()),f=q?l.filter(x=>sa([RT.brDate(x.dia),x.assunto,...x.docs,...[...x.itens,...x.tarefas].flatMap(i=>[i.texto,...i.sub])].join(' ')).includes(q)):l;
    $('#anQ').textContent=f.length+' dia(s)'+(f.length>60?'; mostrando os 60 mais recentes. Use a busca para achar os demais.':'.');
    $('#anL').innerHTML=f.slice(0,60).map(x=>`<details class="card antigo"${q&&f.length<6?' open':''}><summary><b>${RT.brDate(x.dia)}</b>, ${esc(RT.weekday(x.dia).toLowerCase())} <span class="mut">${x.itens.length} atividade(s)${x.docs.length?', '+esc(x.docs.slice(0,4).join(', ')):''}</span>${x.conferir?' <span class="wa">Confira a data: o assunto não combina com ela</span>':''}</summary><p class="mut">${esc(x.assunto)}${x.enviadoEm?'. Enviado em '+esc(dh(x.enviadoEm)):''}</p><ul>${x.itens.map(item).join('')}</ul>${x.tarefas.length?'<b>Tarefas a realizar</b><ul>'+x.tarefas.map(item).join('')+'</ul>':''}</details>`).join('')};
  if($('#anB')){mostrar();$('#anB').oninput=e=>{buscaAnt=e.target.value;mostrar()}}
  $('#anIm').onclick=()=>$('#anF').click();
  $('#anF').onchange=async e=>{
    const fs=[...e.target.files];e.target.value='';if(!fs.length)return;$('#anN').textContent='Lendo '+fs.length+' arquivo(s)…';
    try{
      const a=[];for(const f of fs)a.push({nome:f.name,bytes:new Uint8Array(await f.arrayBuffer())});
      const r=await app.lerEmailsAntigos(a),d=r.dias,conf=d.filter(x=>x.conferir),rep=d.filter(x=>x.repetido);$('#anN').textContent='';
      $('#anP').innerHTML=`<section class="card"><h3 class="tit">${d.length?'Conferir antes de importar':'Nada para importar'}</h3>${d.length?`<p>${d.length} dia(s), de ${RT.brDate(d[0].dia)} a ${RT.brDate(d[d.length-1].dia)}, com ${d.reduce((t,x)=>t+x.itens.length,0)} atividade(s).</p>`:''}
      ${rep.length?`<p>${rep.length} dia(s) apareceram mais de uma vez. Veja os avisos, se houver conteúdo diferente.</p>`:''}${conf.length?`<p class="wa">Data a conferir, porque o assunto não combina com o dia da semana ou com o envio: ${conf.slice(0,12).map(x=>RT.brDate(x.dia)).join(', ')}${conf.length>12?' e mais '+(conf.length-12):''}.</p>`:''}
      ${r.ignorados.length?`<details><summary>${r.ignorados.length} aviso(s) de leitura</summary><ul>${r.ignorados.slice(0,50).map(x=>'<li>'+esc(x)+'</li>').join('')}</ul></details>`:''}
      ${d.length?`<details><summary>Ver os dias</summary><table>${d.map(x=>`<tr><td class="h">${RT.brDate(x.dia)}</td><td>${esc(x.itens[0].texto.slice(0,90))}</td><td class="h">${x.itens.length}</td></tr>`).join('')}</table></details><div class="row"><button id="anOk">Importar ${d.length} dia(s)</button><button id="anNo" class="sec">Cancelar</button></div>`:''}</section>`;
      if(!d.length)return;$('#anNo').onclick=()=>{$('#anP').innerHTML=''};
      acao($('#anOk'),async()=>{const c=await app.importarAntigos(d);await re('antigos');avisar(c.novos+' dia(s) importado(s)'+(c.trocados?', '+c.trocados+' atualizado(s)':'')+(c.iguais?', '+c.iguais+' já estavam aqui':'')+'.')});
    }catch(x){$('#anN').textContent='Não foi possível ler: '+x.message}
  };
  acao($('#anAp'),async()=>{if(!await perguntar({titulo:'Apagar o histórico importado?',texto:l.length+' dia(s) de e-mails antigos saem deste aparelho. Seus registros não mudam, e os outros aparelhos ligados mantêm a cópia deles. Para ter de volta, importe os arquivos de novo.',ok:'Apagar',perigo:true}))return;await app.apagarAntigos();buscaAnt='';await re('antigos')});
};

V.int=async m=>{
  const s=app.status(),say=t=>{if($('#pm'))$('#pm').textContent=t};
  const escolher=()=>{if(!window.showDirectoryPicker)throw new Error('Este navegador ou esta visualização não permite escolher pasta. Use o Chrome no computador, com o arquivo .html ou o endereço do app.');return showDirectoryPicker({mode:'readwrite'})};
  m.innerHTML=`<h2>Integridade e backup</h2><div class="card"><b>Pasta de backup:</b> ${s.pasta?esc(s.pasta):'<span class="bad">não autorizada</span>'}<br>Última gravação: ${s.ultima?esc(dh(s.ultima)):'sem gravação nesta sessão'} · Dias pendentes: ${s.pendentes.length}${s.erro?`<br><span class="bad">Erro: ${esc(s.erro)}</span>`:''}<br><span id="uso" class="mut"></span><div class="row"><button id="bp">Escolher pasta</button><button id="br">Reautorizar e sincronizar</button><button id="bf">Verificar pasta</button><button id="bdg">Diagnosticar pasta</button><button id="bt">Restaurar da pasta</button><button id="bx">Exportar JSON</button></div><p id="pm" class="mut"></p></div><div class="card"><b>Importar backup JSON</b><p class="mut">Só funciona em registro vazio. Use em um registro novo para trazer dados exportados deste ou de outro computador.</p><input type="file" id="ij" aria-label="Arquivo de backup" accept=".rtb,.json,application/json"><div class="row"><button id="bij">Importar</button></div><p id="im" class="mut"></p></div><div class="row"><button id="bv">Conferir tudo (log, dias fechados e evidências)</button></div><div id="iv"></div><div class="card"><b>Últimos eventos</b><table id="ev"></table></div>`;
  const redo=()=>re('int');
  {const g=await app.guarda();if(g.primeiro){const c=document.createElement('div');c.className='card'+(g.vencidos?' wa':'');c.innerHTML='<h3 class="tit">Tempo de guarda</h3><p>'+(g.vencidos?g.vencidos+' dia(s) têm mais de cinco anos (desde '+RT.brDate(g.primeiro)+'). Guarde um backup completo antes de decidir o que fazer. O app não apaga nada.':'Registros desde '+RT.brDate(g.primeiro)+'. O app avisa quando algum passar de cinco anos e nunca apaga sozinho.')+'</p>';m.appendChild(c)}}
  {const p=await app.pontoInfo(),c=document.createElement('div');c.className='card';c.innerHTML='<h3 class="tit">Batidas do Registro de Ponto</h3><p>'+(p?p.dias+' dia(s), de '+RT.brDate(p.ini)+' a '+RT.brDate(p.fim)+'. Lidas em '+esc(dh(p.em))+(p.fonte==='arquivo'?', do arquivo de backup.':', deste navegador.'):'Nenhuma batida neste aparelho.')+'</p><p class="mut">Se o Registro de Ponto for usado neste mesmo navegador, a leitura é automática. Senão, traga o arquivo de backup dele. Aqui ficam só data, hora e tipo, e nada disso vai para a pasta, o e-mail ou o dossiê da SSP.</p><label for="ipo">Backup do Registro de Ponto</label><input type="file" id="ipo" accept=".json,.txt,application/json,text/plain"><p id="ipm" class="mut" role="status"></p>';m.appendChild(c);
  $('#ipo').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const r=await app.importarPonto(await f.text());await redo();$('#ipm').textContent=r.dias+' dia(s) de batidas importados.'}catch(x){$('#ipm').textContent=x.message}}}
  if(navigator.storage&&navigator.storage.estimate)navigator.storage.estimate().then(e=>{if($('#uso')&&e.quota)$('#uso').textContent='Espaço usado neste navegador: '+app.tamTxt(e.usage)+' de '+app.tamTxt(e.quota)+'.'}).catch(()=>{});
  $('#bp').onclick=async()=>{try{const d=await escolher();const ok=await app.setDir(d);await store.put('config',{id:'pasta',handle:d});hRef=d;precisaAutorizar=false;await app.log('pasta.escolher',{ok});await redo()}catch(e){if(e.name!=='AbortError')say('Falha: '+e.message)}};
  $('#br').onclick=async()=>{try{if(!hRef)throw new Error('Escolha a pasta primeiro.');if(await hRef.requestPermission({mode:'readwrite'})!=='granted')throw new Error('Permissão negada.');await app.useDir(hRef);precisaAutorizar=false;await redo()}catch(e){say('Falha: '+e.message)}};
  $('#bdg').onclick=async()=>{say('Lendo a pasta...');try{const d=await app.diagnosticarPasta();say('Pasta "'+d.pasta+'": '+d.novoLayout+' dia(s) no formato AAAA/MM/DIA e '+d.antigoLayout+' dia(s) direto na raiz (formato antigo). Registros lidos: '+d.registrosLidos+'. Evidências encontradas: '+d.evidenciasEncontradas+', faltando: '+d.evidenciasFaltando+'.'+(d.problemas.length?' Problemas: '+d.problemas.join('; '):''))}catch(e){say('Falha: '+e.message)}};
  $('#bf').onclick=async()=>{try{const p=await app.verificarPasta(true);say(p.length?'DIVERGÊNCIAS: '+p.map(x=>x.dia+' '+x.problema).join('; '):'A pasta confere com o registro local.')}catch(e){say('Falha: '+e.message)}};
  $('#bt').onclick=async()=>{try{if(!await app.vazio())throw new Error('Este registro já tem dados. A restauração só funciona em registro vazio.');const d=await escolher();const r=await comSegredo(s=>app.restaurar(d,s));await store.put('config',{id:'pasta',handle:d});hRef=d;cfg=await app.getConfig();await redo();say('Restaurado: '+r.atividades+' atividades e '+r.evidencias+' evidências. Integridade: '+(r.integridade.ok?'OK':'FALHA')+(r.problemas.length?'. Problemas: '+r.problemas.join('; '):''))}catch(e){if(e.name!=='AbortError')say('Falha: '+e.message)}};
  acao($('#bx'),async()=>{
    const d=await app.exportarTudo(),falta=d.evidencias.filter(e=>e.semConteudo).map(e=>e.id);
    const cif=await app.temCifra();await baixarArquivo('registro-trabalhos-'+RT.dayKey(Date.now())+(cif?'.rtb':'.json'),await app.lacrar(JSON.stringify(d)),cif?'application/octet-stream':'application/json');
    await app.marcarBackup();await app.log('exportar.json',{atividades:d.atividades.length,evidenciasSemConteudo:falta.length});
    say('Backup gerado com '+d.atividades.length+' atividade(s) e '+d.evidencias.length+' evidência(s).'+(falta.length?' ATENÇÃO: o arquivo não leva o conteúdo de '+falta.join(', ')+', por ser grande demais ou não estar neste navegador. Confira na pasta de backup.':''));
  });
  const show=async(fotos=false)=>{
    const r=await app.verifyAll(fotos);
    if(!$('#iv'))return;
    $('#iv').innerHTML=`<div class="card ${r.ok?'ok':'bad'}"><b>${r.ok?'Íntegro':'FALHA de integridade'}</b><br>Log: ${r.audit.ok?r.audit.n+' eventos conferem':(r.audit.falta?r.audit.falta+' evento(s) apagado(s) no fim do log':'quebrado no evento '+(r.audit.at+1))}<br>Dias fechados: ${r.chain.ok?r.chain.n+' conferem':'quebrado no dia '+RT.brDate(r.chain.day)}<br>Evidências: ${!r.fotos?'não conferidas agora (use Verificar tudo)':r.fotos.length?esc(r.fotos.map(p=>p.id+' '+p.problema).join('; ')):'conteúdo confere'}</div>`;
    $('#ev').innerHTML=(await app.audit()).slice(-10).reverse().map(e=>`<tr><td>${e.n}</td><td>${esc(dh(e.at))}</td><td>${esc(e.type)}</td><td class="h">${e.hash.slice(0,12)}</td></tr>`).join('');
  };
  acao($('#bv'),async()=>{await app.log('integridade.verificar',{});await show(true)});
  acao($('#bij'),async()=>{
    const f=$('#ij').files[0];if(!f){$('#im').textContent='Escolha o arquivo JSON.';return}
    try{
      const cru=await f.text(),o=JSON.parse(await comSegredo(s=>app.abrirTexto(cru,s)));
      if(!o||typeof o!=='object')throw new Error('O arquivo não é um backup deste registro.');
      if(!await perguntar({titulo:'Importar este backup?',ok:'Importar',texto:'Gerado em: '+(o.geradoEm?dh(o.geradoEm):'data desconhecida')+'\n\nAtividades: '+(o.atividades||[]).length+'\nEvidências: '+(o.evidencias||[]).length+'\nDias fechados: '+(o.selos||[]).length+'\nPendências: '+(o.pendencias||[]).length}))return;
      const r=await app.importarTudo(o);
      cfg=await app.getConfig();await redo();
      $('#im').textContent='Importado: '+r.atividades+' atividade(s), '+r.evidencias+' evidência(s), '+r.selos+' dia(s) selado(s), '+r.pendencias+' pendência(s). Integridade conferida.'+(r.semConteudo.length?' Sem conteúdo no backup: '+r.semConteudo.join(', ')+'.':'');
    }catch(e){$('#im').textContent='Falha: '+(e instanceof SyntaxError?'o arquivo não é um JSON válido.':e.message)}
  });
  await show();
};
const avisoLigado=()=>{try{return localStorage.getItem('registro-trabalhos.aviso')==='sim'&&Notification.permission==='granted'}catch(e){return false}};
// Últimos 15 minutos do expediente e até 3 horas depois.
const perto=j=>{if(!j)return false;const t=minutos(new Date().toISOString()),f=faixa(j)[1];return t>=f-15&&t<f+180};
// Uma vez por dia, a partir do início da jornada (ou das 8h, sem jornada).
async function lembrarPend(){
  const h=RT.dayKey(Date.now()),j=app.jornadaPara(h,cfg);if(minutos(new Date().toISOString())<(j?faixa(j)[0]:480))return;
  try{if(localStorage.getItem('registro-trabalhos.pendAviso')===h)return}catch(e){return}
  await ligarTarefas();const l=(await app.pendencias()).filter(p=>p.prazo&&p.prazo<=h);if(!l.length)return;
  guardar('pendAviso',h);const v=l.filter(p=>p.prazo<h).length,n=l.length-v,t=[v&&(v===1?'1 pendência vencida':v+' pendências vencidas'),n&&(n===1?'1 vence hoje':n+' vencem hoje')].filter(Boolean).join(' e ')+'.';
  if(atual!=='hoje'&&atual!=='pend')avisar(t,false,{rotulo:'Ver',fn:()=>go('pend')});await notificar(t,'pendencias');
}
async function lembrar(){
  await lembrarPend();
  const h=RT.dayKey(Date.now());if(!perto(app.jornadaPara(h,cfg)))return;
  try{if(localStorage.getItem('registro-trabalhos.lembrado')===h)return}catch(e){return}
  const ap=await app.aparelho();if(ap&&!ap.principal)return;
  if(await store.get('days',h)||!(await app.listar(h)).length)return;
  guardar('lembrado',h);const t='O expediente está terminando. Feche o dia e envie o e-mail.';
  avisar(t,false,{rotulo:'Abrir Hoje',fn:()=>{dia=h;largarEdicao();go('hoje')}});if(atual==='hoje'&&!ocupado())re('hoje');
  await notificar(t,'fim-do-dia');
}
async function notificar(t,tag){
  if(avisoLigado())try{const r=navigator.serviceWorker&&await navigator.serviceWorker.getRegistration();if(r)await r.showNotification('Registro de Trabalhos',{body:t,icon:'icon-192.png',tag});else new Notification('Registro de Trabalhos',{body:t})}catch(e){}
}
const SIGLA=['dom','seg','ter','qua','qui','sex','sab'];
const diasTxt=d=>d.length===7?'todos':d.join()==='1,2,3,4,5'?'úteis':d.map(x=>DOW[x]).join(', ');
function lerRotinas(txt,cats,atuais){
  let max=atuais.reduce((m,x)=>Math.max(m,+x.id.slice(1)||0),0);const livres=[...atuais];
  return txt.split('\n').map(l=>l.trim()).filter(Boolean).map((l,i)=>{
    const p=l.split('|').map(x=>x.trim()),n='Rotina '+(i+1)+': ';
    if(p.length<3||!p.slice(2).join('|'))throw new Error(n+'use "dias | Categoria | texto".');
    const dias=[...new Set(p[0].split(/[,\s]+/).filter(Boolean).flatMap(d=>{const k=d.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(k==='todos')return[0,1,2,3,4,5,6];if(k==='uteis')return[1,2,3,4,5];const q=SIGLA.indexOf(k.slice(0,3));if(q<0)throw new Error(n+'dia desconhecido: '+d+'.');return[q]}))].sort();
    if(!cats.includes(p[1]))throw new Error(n+'a categoria "'+p[1]+'" não existe.');
    const texto=p.slice(2).join('|').trim(),j=livres.findIndex(r=>r.texto===texto);
    return{id:j>=0?livres.splice(j,1)[0].id:'R'+(++max),dias,categoria:p[1],texto};
  });
}
// ---- Troca com outros aparelhos: pela conta do Azure Den, se ligada lá e aqui, ou por arquivo cifrado
let ultTroca=0,erroTroca='',confirmarTroca=null,trocando=null;
const denTroca=()=>{try{return localStorage.getItem('azure-den.sync.trabalhos')==='1'}catch(e){return false}};
const caixa=async(modo,f)=>{const d=await new Promise((res,rej)=>{const r=indexedDB.open('trabalhos-den',1);r.onupgradeneeded=()=>r.result.createObjectStore('caixa',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{return await new Promise((res,rej)=>{const q=f(d.transaction('caixa',modo).objectStore('caixa'));q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}finally{d.close()}};
const trocar=(forcar=false)=>trocando||(trocando=trocarJa(forcar).finally(()=>{trocando=null}));
async function trocarJa(forcar){
  if(modoSeguro||(!forcar&&Date.now()-ultTroca<20000))return false;ultTroca=Date.now();
  const ap=await app.aparelho();if(!ap||!denTroca())return false;
  let mudou=false;erroTroca='';confirmarTroca=null;
  try{
    localStorage.setItem('trabalhos-aparelho',ap.uid);
    for(const x of(await caixa('readonly',c=>c.getAll())).filter(x=>x.id.startsWith('entrada:')&&x.visto!==x.sha)){
      let p;try{p=JSON.parse(x.texto)}catch(e){continue}
      const r=await app.mesclar(p);
      if(r.confirmar){confirmarTroca={p,dias:r.confirmar};continue}
      mudou=mudou||r.mudou;await caixa('readwrite',c=>c.put({...x,visto:x.sha}));
    }
    const p=await app.pacote(),at=await caixa('readonly',c=>c.get('saida'));
    if(!at||at.sha!==p.sha)await caixa('readwrite',c=>c.put({id:'saida',sha:p.sha,texto:JSON.stringify(p)}));
  }catch(e){erroTroca=e.message}
  if(mudou){cfg=await app.getConfig();if(!ocupado()&&!travado)re(atual)}
  return mudou;
}
setInterval(()=>trocar().catch(()=>{}),60000);document.addEventListener('visibilitychange',()=>trocar(true).catch(()=>{}));addEventListener('storage',e=>{if(e.key==='azure-den.sync.trabalhos')trocar(true).catch(()=>{})});
async function juntar(p){
  let r=await app.mesclar(p);
  if(r.confirmar){if(!await confirmarAlinhar(p.aparelho.nome,r.confirmar))return null;r=await app.mesclar(p,{confirmado:true})}
  cfg=await app.getConfig();return r;
}
const confirmarAlinhar=(nome,dias)=>perguntar({titulo:'Acompanhar os fechamentos de "'+nome+'"?',texto:'Este aparelho tem '+dias.length+' dia(s) fechado(s) que não existem no principal, de '+RT.brDate(dias[0])+' a '+RT.brDate(dias[dias.length-1])+'. Os fechamentos feitos aqui serão desfeitos. As atividades não se perdem: seguem para o principal.\n\nBaixe um backup deste aparelho antes de continuar.',ok:'Já tenho o backup, continuar',perigo:true});
const resumoTroca=r=>r.igual?'Esta cópia é deste mesmo aparelho.':!r.mudou?'Nada novo.':[[r.novas,'novo(s)'],[r.alteradas,'alterado(s)'],[r.apagadas,'apagado(s)'],[r.fechados,'dia(s) fechado(s)'],[r.reabertos,'dia(s) reaberto(s)'],[r.sobras,'para decidir'],[r.conflitos,'conflito(s)']].filter(x=>x[0]).map(x=>x.join(' ')).join(', ')+'.';
V.apar=async m=>{
  const ap=await app.aparelho(),out=await app.outrosAparelhos(),cf=await app.conflitos(),so=await app.sobras(),cif=await app.temCifra(),den=denTroca(),temDen=(()=>{try{return Object.keys(localStorage).some(k=>k.startsWith('azure-den.'))}catch(e){return false}})();
  const ver=(t,x)=>!x?'<i>Não existe</i>':t==='a'?`<p class="pre">${esc(x.texto)}</p><p class="mut">${esc([RT.brDate(x.diaRef)+(x.horaExec?' às '+x.horaExec:''),x.categoria,x.status,app.docsTxt(x).join(', '),x.obs&&'Observação: '+x.obs].filter(Boolean).join(', '))}</p>`:t==='e'?`<p>${esc(x.legenda||x.nome)}</p><p class="mut">${esc(x.nome)}</p>`:`<p>${esc(x.titulo)}</p><p class="mut">${esc([PST[x.status],x.prazo&&'prazo '+RT.brDate(x.prazo),x.baixa&&'baixa em '+RT.brDate(x.baixa),x.docRef,x.excluida&&'excluída'].filter(Boolean).join(', '))}</p>`;
  m.innerHTML=`<h2>Aparelhos</h2>
  ${!ap?`<section class="card"><h3 class="tit">Usar em mais de um aparelho</h3><p>Desligado. Nada sai deste aparelho.</p><p>Ao ligar, um aparelho é o <b>principal</b>: só ele fecha os dias, para existir uma única sequência de fechamentos. Os outros registram, editam e enviam o e-mail.</p><p>As fotos e os arquivos ficam no aparelho em que foram anexados. Os outros veem só a legenda.</p><div class="row"><button id="apL" class="pri">Ligar neste aparelho</button></div></section>`
  :`<section class="card"><h3 class="tit">${esc(ap.nome)}</h3><p>${ap.principal?'<b class="ok">Principal.</b> É aqui que os dias são fechados.':'<b>Secundário.</b> Os dias são fechados no principal.'}</p>${out.length?`<ul>${out.map(o=>`<li><b>${esc(o.nome)}</b>${o.principal?' (principal)':''}: última cópia de ${esc(dh(o.em))}</li>`).join('')}</ul>`:'<p class="mut">Nenhum outro aparelho recebido ainda.</p>'}${erroTroca?`<p class="bad" role="alert">${esc(erroTroca)}</p>`:''}<div class="row"><button id="apT" class="sec">${ap.principal?'Deixar de ser o principal':'Tornar este o principal'}</button><button id="apD" class="sec">Desligar neste aparelho</button></div></section>
  ${confirmarTroca?`<section class="card wa"><p>O principal "${esc(confirmarTroca.p.aparelho.nome)}" chegou, mas este aparelho tem ${confirmarTroca.dias.length} dia(s) fechado(s) que ele não conhece.</p><div class="row"><button id="apC">Resolver</button></div></section>`:''}
  <section class="card"><h3 class="tit">Pela conta do Azure Den</h3>${den?'<p><b class="ok">Ligada.</b> Os textos saem cifrados deste aparelho pela conta do Den. A troca acontece com o Den aberto.</p><div class="row"><button id="apN" class="sec">Trocar agora</button></div>':`<p>Desligada. ${temDen?'Para ligar, abra o Azure Den, Aparelhos, e marque Registro de Trabalhos na sincronização.':'Este navegador não tem o Azure Den. Use o arquivo abaixo.'}</p><p class="mut">Com ela ligada, o app deixa de ser só local. Confirme antes se a empresa permite guardar estes dados fora dela.</p>`}</section>
  <section class="card"><h3 class="tit">Por arquivo</h3><p>Leve o arquivo ao outro aparelho e junte lá. ${cif?'Ele sai cifrado com a senha do backup.':'Configure antes a senha em Proteção: a cópia só sai cifrada.'}</p><div class="row"><button id="apB" class="sec"${cif?'':' disabled'}>Baixar cópia deste aparelho</button></div><label for="apF">Juntar a cópia de outro aparelho</label><input type="file" id="apF" accept=".rtb,.json"></section>`}
  ${so.length?`<section class="card"><h3 class="tit">Chegaram depois do fechamento (${so.length})</h3><p class="mut">Dia fechado não muda. ${ap&&ap.principal?'Traga para hoje, com a data original no texto, ou descarte.':'A decisão é feita no aparelho principal.'}</p>${so.map(x=>`<div class="rot"><span>${ver('a',x.atividade)}<span class="mut">De ${esc(x.de)}${x.tipo==='edicao'?', versão diferente da fechada':x.tipo==='evidencia'?', evidência anexada depois':''}${(x.evs||[]).length?', '+x.evs.length+' evidência(s)':''}</span></span>${ap&&ap.principal?`<span class="acoes"><button data-st="${esc(x.id)}">Trazer para hoje</button><button data-sd="${esc(x.id)}">Descartar</button></span>`:''}</div>`).join('')}</section>`:''}
  ${cf.length?`<section class="card"><h3 class="tit">Alterados nos dois aparelhos (${cf.length})</h3><p class="mut">Escolha qual versão vale. A escolha segue para o outro aparelho.</p>${cf.map((c,i)=>`<div class="par"><div><b>Neste aparelho</b>${ver(c.tipo,c.meu)}<button class="b sec" data-cm="${i}">Ficar com esta</button></div><div><b>${esc(c.nome)}</b>${ver(c.tipo,c.outro)}<button class="b sec" data-co="${i}">Ficar com esta</button></div></div>`).join('')}</section>`:''}
  <p id="apM" class="mut" role="status"></p>`;
  const say=t=>{if($('#apM'))$('#apM').textContent=t},falha=e=>{say('Falha: '+e.message);avisar(e.message,true)},redo=()=>re('apar'),faz=(q,f)=>acao($(q),async()=>{try{await f()}catch(e){falha(e)}});
  faz('#apL',async()=>{const v=await perguntar({titulo:'Ligar este aparelho',texto:'Escolha um só principal. O indicado é o PC do trabalho, onde você fecha o dia.',ok:'Ligar',campos:[{id:'nome',rotulo:'Nome deste aparelho',obrigatorio:true,dica:'PC do trabalho'},{id:'p',rotulo:'Função',opcoes:['Principal: fecha os dias','Secundário: só registra']}]});if(!v)return;await app.ativarSync({nome:v.nome,principal:v.p.startsWith('Principal')});await trocar(true);await redo()});
  faz('#apT',async()=>{if(!await perguntar({titulo:ap.principal?'Deixar de ser o principal?':'Tornar este o principal?',texto:'Só um aparelho pode ser o principal. '+(ap.principal?'Depois, torne outro aparelho o principal.':'Antes, tire essa função do principal atual e espere a cópia dele chegar aqui.'),ok:'Continuar'}))return;await app.trocarPrincipal();await trocar(true);await redo()});
  faz('#apD',async()=>{if(!await perguntar({titulo:'Desligar neste aparelho?',texto:'Os registros continuam aqui, mas param de ser trocados. A última cópia cifrada continua na conta do Azure Den; desligue lá também.',ok:'Desligar',perigo:true}))return;await app.desativarSync();try{localStorage.removeItem('trabalhos-aparelho')}catch(e){}try{await caixa('readwrite',c=>c.clear())}catch(e){}await redo()});
  faz('#apC',async()=>{const c=confirmarTroca;if(!await confirmarAlinhar(c.p.aparelho.nome,c.dias))return;const r=await app.mesclar(c.p,{confirmado:true});cfg=await app.getConfig();await trocar(true);await redo();say(resumoTroca(r))});
  faz('#apN',async()=>{await trocar(true);await redo();say(erroTroca?'':'Cópia atualizada. O Azure Den leva ao outro aparelho quando estiver aberto.')});
  faz('#apB',async()=>{await baixarArquivo('copia-'+ap.nome.replace(/[^\p{L}\d]+/gu,'-')+'-'+RT.dayKey(Date.now())+'.rtb',await app.lacrar(JSON.stringify(await app.pacote())),'application/octet-stream');say('Cópia baixada.')});
  if($('#apF'))$('#apF').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const t=await f.text(),r=await juntar(JSON.parse(await comSegredo(s=>app.abrirTexto(t,s))));if(!r)return;await redo();say(resumoTroca(r))}catch(x){falha(x instanceof SyntaxError?new Error('O arquivo não é uma cópia de aparelho.'):x)}};
  const lista=(a,f)=>m.querySelectorAll('['+a+']').forEach(b=>acao(b,async()=>{try{await f(b);await trocar(true);await redo()}catch(e){falha(e)}}));
  lista('data-st',b=>app.resolverSobra(b.dataset.st,true));lista('data-sd',async b=>{if(await perguntar({titulo:'Descartar este registro?',texto:'Ele não entra no histórico e sai também do outro aparelho.',ok:'Descartar',perigo:true}))await app.resolverSobra(b.dataset.sd,false)});
  lista('data-cm',b=>{const c=cf[+b.dataset.cm];return app.resolverConflito(c.k,c.uid,'meu')});lista('data-co',b=>{const c=cf[+b.dataset.co];return app.resolverConflito(c.k,c.uid,'outro')});
};
// ---- Proteção
const mostrarCodigo=async c=>{while(!await perguntar({titulo:'Código de recuperação',texto:c+'\n\nAnote e guarde fora deste aparelho. Ele abre o registro se você esquecer o PIN e abre os backups se esquecer a senha. Não será mostrado de novo.',ok:'Já anotei'})){}};
V.prot=async m=>{
  const t=await app.travaInfo(),s=app.status();travaCfg=t;
  m.innerHTML=`<h2>Proteção</h2>${!t?`<section class="card"><h3 class="tit">PIN e senha do backup</h3><p>Ainda não configurados. Com eles:</p><ul><li>o app pede o PIN ao abrir e depois de 5 minutos sem uso;</li><li>os textos da pasta de backup ficam cifrados, inclusive motivos de ausência e observações internas;</li><li>o app grava um backup cifrado a cada fechamento e um completo por semana.</li></ul><div class="row"><button id="prC" class="pri">Configurar</button></div></section>`
  :`<section class="card"><h3 class="tit">Bloqueio por PIN</h3><label class="op"><input type="checkbox" id="prA"${t.ativa?' checked':''}> Pedir o PIN ao abrir e sem uso</label><label for="prM">Bloquear depois de</label><select id="prM" style="width:auto">${[1,5,15,30].map(x=>`<option value="${x}"${t.minutos===x?' selected':''}>${x} minuto${x>1?'s':''}</option>`).join('')}</select><div class="row"><button id="prB" class="pri"${t.ativa?'':' disabled'}>Bloquear agora</button><button id="prP" class="sec">Trocar o PIN</button></div></section>
  <section class="card"><h3 class="tit">Senha do backup</h3><p><b class="ok">Ligada.</b> Pasta e arquivos de backup saem cifrados (AES-256). As evidências ficam abertas na pasta, para você poder usá-las.</p><p class="mut">Quem perde a senha e o código não abre mais os backups. Trocar a senha gera um código novo; backups antigos seguem com a senha e o código antigos.</p><div class="row"><button id="prS" class="sec">Trocar senha e código</button><button id="prX" class="sec">Remover a proteção</button></div></section>`}
  <section class="card"><h3 class="tit">O que isto protege</h3><p>O PIN impede que alguém use o app no seu lugar. Ele não cifra o banco do navegador: quem tiver a sua conta do Windows e conhecimento técnico ainda pode lê-lo. Bloqueie também o computador ao sair.</p>${t&&!s.pasta?'<p class="wa">Sem pasta de backup escolhida, o backup automático não acontece. Escolha em Backup.</p>':''}</section><p id="prm" class="mut" role="status"></p>`;
  const falha=e=>avisar(e.message,true),faz=(q,f)=>acao($(q),async()=>{try{await f()}catch(e){falha(e)}});
  const config=async tit=>{const v=await perguntar({titulo:tit,texto:'A senha do backup precisa de pelo menos 10 caracteres. Use uma que você não usa em outro lugar.',ok:'Salvar',campos:[{id:'p',rotulo:'PIN, de 4 a 8 números',tipo:'password',obrigatorio:true},{id:'p2',rotulo:'Repita o PIN',tipo:'password',obrigatorio:true},{id:'s',rotulo:'Senha do backup',tipo:'password',obrigatorio:true},{id:'s2',rotulo:'Repita a senha',tipo:'password',obrigatorio:true}]});
    if(!v)return;if(v.p!==v.p2)throw new Error('Os PINs não são iguais.');if(v.s!==v.s2)throw new Error('As senhas não são iguais.');
    const c=await app.configurarProtecao({pin:v.p,senha:v.s});ultimoUso=Date.now();await mostrarCodigo(c);travaCfg=await app.travaInfo();app.backupSemanal().catch(()=>{});await re('prot')};
  const pede=async tit=>{const v=await perguntar({titulo:tit,ok:'Continuar',campos:[{id:'p',rotulo:'PIN atual',tipo:'password',obrigatorio:true}]});if(!v)return false;if(!await app.conferirPin(v.p))throw new Error('PIN incorreto.');return true};
  faz('#prC',()=>config('Configurar a proteção'));faz('#prS',async()=>{if(await pede('Trocar senha e código'))await config('Nova senha e novo PIN')});
  faz('#prP',async()=>{if(!await pede('Trocar o PIN'))return;const v=await perguntar({titulo:'PIN novo',ok:'Salvar',campos:[{id:'a',rotulo:'PIN novo, de 4 a 8 números',tipo:'password',obrigatorio:true},{id:'b',rotulo:'Repita',tipo:'password',obrigatorio:true}]});if(!v)return;if(v.a!==v.b)throw new Error('Os PINs não são iguais.');await app.trocarPin(v.a);avisar('PIN trocado.')});
  faz('#prX',async()=>{if(await pede('Remover a proteção')&&await perguntar({titulo:'Remover a proteção?',texto:'O app deixa de pedir o PIN, e os textos da pasta de backup voltam a ser gravados abertos.',ok:'Remover',perigo:true})){await app.removerProtecao();travaCfg=null;await re('prot')}});
  acao($('#prB'),async()=>{await gravarRascunho();bloquear()});
  const aj=async()=>{try{if(!$('#prA').checked&&!await pede('Desligar o bloqueio')){await re('prot');return}await app.ajustarTrava({ativa:$('#prA').checked,minutos:+$('#prM').value});await re('prot')}catch(e){falha(e);await re('prot')}};
  if($('#prA')){$('#prA').onchange=aj;$('#prM').onchange=async()=>{try{await app.ajustarTrava({ativa:t.ativa,minutos:+$('#prM').value});await re('prot')}catch(e){falha(e)}}}
};
V.cfg=async m=>{
  const j=c=>c.join('\n'),hojeK=RT.dayKey(Date.now()),jv=[...cfg.jornadas].filter(x=>x.desde<=hojeK).sort((a,b)=>a.desde<b.desde?1:-1)[0]||{dias:['','','','','','','']},jf=cfg.jornadas.filter(x=>x.desde>hojeK),sem=['dom','seg','ter','qua','qui','sex','sáb'];
  m.innerHTML=`<h2>Configurações</h2><div class="card"><label for="nm">Seu nome (vai no assunto do e-mail)</label><input id="nm" value="${esc(cfg.nome||'')}"><label for="p">Para (um e-mail por linha)</label><textarea id="p" rows="3">${esc(j(cfg.para))}</textarea><label for="c">Cc</label><textarea id="c" rows="2">${esc(j(cfg.cc))}</textarea><label for="ca">Categorias (uma por linha)</label><textarea id="ca" rows="6">${esc(j(cfg.categorias))}</textarea><label for="mSau">Saudação do e-mail</label><input id="mSau" value="${esc(cfg.modeloEmail.saudacao)}"><label for="mAb">Abertura do e-mail (use {quando} para a data)</label><input id="mAb" value="${esc(cfg.modeloEmail.abertura)}"><label for="mAss">Assinatura (última linha do e-mail)</label><input id="mAss" value="${esc(cfg.modeloEmail.assinatura)}"><label for="td">Tipos de documento (um por linha)</label><textarea id="td" rows="5">${esc(j(cfg.tiposDoc))}</textarea><label for="at">Atalhos (Categoria | texto, um por linha)</label><textarea id="at" rows="3">${esc(cfg.atalhos.map(t=>t.categoria+' | '+t.texto).join('\n'))}</textarea><label for="rot">Rotinas (dias | Categoria | texto, uma por linha)</label><p class="mut" style="margin:0 0 4px">Dias: seg, ter, qua, qui, sex, sáb, dom, úteis ou todos. Exemplo: seg, qua | Reunião | Reunião de alinhamento.</p><textarea id="rot" rows="3">${esc(cfg.rotinas.map(r=>diasTxt(r.dias)+' | '+r.categoria+' | '+r.texto).join('\n'))}</textarea>${Fala?'<label><input type="checkbox" id="dit"'+(ditadoLigado()?' checked':'')+'> Ditado por voz neste aparelho</label><p class="mut" style="margin:0">O Chrome envia o áudio ao Google para transcrever. Deixe desligado no PC do trabalho.</p>':''}<h3 class="tit" style="margin-top:18px">Jornada</h3><p class="mut" style="margin:0 0 4px">Uma por dia da semana, como 08x17:30. Vazio significa dia sem jornada. Dias antes da data de início não mudam.</p><div class="jor">${[1,2,3,4,5,6,0].map(d=>`<div><label for="jo${d}">${RT.weekday('2026-11-0'+(d+1))}</label><input id="jo${d}" value="${esc(jv.dias[d]||'')}"></div>`).join('')}<div><label for="jde">Vale a partir de</label><input type="date" id="jde" value="${RT.dayKey(Date.now())}"></div></div>${jf.map(x=>`<div class="rot"><span><b>A partir de ${RT.brDate(x.desde)}</b><br><span class="mut">${esc(x.dias.map((h,i)=>h&&sem[i]+' '+h).filter(Boolean).join(', ')||'sem jornada')}</span></span><span class="acoes"><button data-rj="${x.desde}">Retirar</button></span></div>`).join('')}${'Notification' in window?'<label><input type="checkbox" id="not"'+(avisoLigado()?' checked':'')+'> Avisos do sistema: pendências do dia e 15 minutos antes da saída</label><p class="mut" style="margin:0">Só funciona com o app aberto, mesmo em segundo plano.</p>':''}<div class="row"><button id="bs">Salvar configurações</button></div><p id="cm" class="mut"></p></div>`;
  const ls=v=>v.split('\n').map(s=>s.trim()).filter(Boolean);
  m.querySelectorAll('[data-rj]').forEach(x=>acao(x,async()=>{cfg=await app.retirarJornada(x.dataset.rj);await re('cfg')}));
  acao($('#bs'),async()=>{
    const jn=[0,1,2,3,4,5,6].map(d=>$('#jo'+d).value.trim()),mudou=JSON.stringify(jn)!==JSON.stringify(jv.dias.map(x=>x||''));
    if(jn.some(x=>x&&!/^([01]\d|2[0-3])(:[0-5]\d)?x([01]\d|2[0-3])(:[0-5]\d)?$/.test(x))||(mudou&&!$('#jde').value)){$('#cm').textContent='Jornada inválida. Use o formato 08x17 ou 08x17:30 e informe a data de início.';return}
    const cats=ls($('#ca').value),at=ls($('#at').value).map((l,i)=>{const[c,...t]=l.split('|');return{id:'T'+(i+1),categoria:c.trim(),texto:t.join('|').trim()}});
    if(!cats.length||at.some(t=>!t.texto||!cats.includes(t.categoria))){$('#cm').textContent='Atalhos: use "Categoria | texto" com uma categoria existente.';return}
    if(new Set(cats).size!==cats.length){$('#cm').textContent='Categorias: há nomes repetidos.';return}
    const mails=[...ls($('#p').value),...ls($('#c').value)],ruim=mails.find(x=>!/^[^\s@;,<>]+@[^\s@;,<>]+\.[^\s@;,<>]+$/.test(x));
    if(ruim){$('#cm').textContent='E-mail inválido: '+ruim+'. Use um endereço por linha.';return}
    const tipos=ls($('#td').value);if(!tipos.length||new Set(tipos).size!==tipos.length){$('#cm').textContent='Tipos de documento: informe ao menos um, sem repetição.';return}
    let rotinas;try{rotinas=lerRotinas($('#rot').value,cats,cfg.rotinas)}catch(e){$('#cm').textContent=e.message;return}
    if($('#dit'))guardar('ditado',$('#dit').checked?'sim':'nao');
    cfg=await app.setConfig({rotinas,nome:$('#nm').value.trim(),modeloEmail:{saudacao:$('#mSau').value.trim()||'Bom dia.',abertura:$('#mAb').value.trim()||'Segue atividades realizadas {quando}.',assinatura:$('#mAss').value.trim()||'At.'},tiposDoc:tipos,categorias:cats,atalhos:at,para:ls($('#p').value),cc:ls($('#c').value)});
    if(mudou)cfg=await app.salvarJornada($('#jde').value,jn);
    if($('#not')){if($('#not').checked&&Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted'){$('#not').checked=false;avisar('O navegador não permitiu avisos do sistema.',true)}guardar('aviso',$('#not').checked?'sim':'nao')}
    $('#cm').textContent='Configurações salvas.';
  });
};

const IC={
  hoje:'<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 11l1.6 1.6 2.6-2.9M8.5 16.5h7"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  pend:'<path d="M4 6.5l1.5 1.5L8 5.2M4 12.5L5.500 14 8 11.200M4 18.500L5.500 20 8 17.200M11.500 7H20M11.500 13H20M11.500 19H20"/>',
  email:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.500 7l8.500 6 8.500-6"/>',
  rel:'<path d="M4 20.500h16M7 17v-5M12 17V5M17 17V9"/>',
  ajustes:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  esq:'<path d="M14.500 5l-7 7 7 7"/>',dir:'<path d="M9.500 5l7 7-7 7"/>',menu:'<path d="M4 6.500h16M4 12h16M4 17.500h16"/>',
  sol:'<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300L7 7M17 17l1.700 1.700M18.700 5.300L17 7M7 17l-1.700 1.700"/>',
  lua:'<path d="M20 14.500A8.300 8.300 0 0 1 9.500 4a8.300 8.300 0 1 0 10.500 10.500z"/>'};
const ic=n=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">'+IC[n]+'</svg>';
// Seis telas; as que têm mais de um assunto mostram abas no topo.
const NAV=[
  {id:'hoje',nome:'Hoje',abas:[['hoje','Hoje']]},
  {id:'cal',nome:'Calendário',abas:[['cal','Calendário']]},
  {id:'pend',nome:'Pendências',abas:[['pend','Pendências'],['docs','Documentos']]},
  {id:'email',nome:'E-mail',abas:[['email','E-mail e dossiê']]},
  {id:'rel',nome:'Relatórios',abas:[['rel','Relatório'],['hist','Histórico'],['antigos','E-mails antigos']]},
  {id:'ajustes',nome:'Ajustes',abas:[['cfg','Configurações'],['int','Backup'],['prot','Proteção'],['apar','Aparelhos'],['selos','Conferência'],['guia','Guia']]}];
function marcarNav(id){
  const g=NAV.find(x=>x.abas.some(a=>a[0]===id));
  nav.querySelectorAll('button[data-id]').forEach(b=>g&&b.dataset.id===g.id?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  const el=$('#abas');
  if(!g||g.abas.length<2){el.innerHTML='';return}
  el.innerHTML=g.abas.map(([i,n])=>'<button type="button" data-aba="'+i+'"'+(i===id?' aria-current="page"':'')+'>'+n+'</button>').join('');
  el.querySelectorAll('button').forEach(b=>b.onclick=()=>go(b.dataset.aba));
}
// Uma tela por vez: a troca seguinte espera a atual terminar, e só a última pedida é desenhada.
let atual='',vez=0,filaTelas=Promise.resolve();
function go(id){
  const minha=++vez,outra=id!==atual;atual=id;
  marcarNav(id);
  return filaTelas=filaTelas.then(async()=>{
    if(minha!==vez)return;
    try{await gravarRascunho();await V[id](main);if(outra)scrollTo(0,0);resumirDen();trocar().catch(()=>{})}
    catch(e){main.innerHTML='<div class="card"><b class="bad">Erro ao abrir esta tela.</b><p>'+esc(e.message)+'</p><p class="mut">Recarregue a página. Se o problema continuar, me envie esta mensagem.</p></div>'}
  });
}
// Redesenha a tela só se ela ainda for a atual (a ação pode terminar depois de o usuário sair dela).
let tmrDen=0;
function resumirDen(){clearTimeout(tmrDen);tmrDen=setTimeout(async()=>{try{
  if(modoSeguro||!(localStorage.getItem('azure-den.resumo.ok')||'').split(' ').includes('trabalhos'))return;
  const d=await app.resumoDen(),k='azure-den.resumo.trabalhos';let s=JSON.stringify(d);while(s.length>1900&&d.lista.length){d.lista.pop();s=JSON.stringify(d)}
  if(!(localStorage.getItem(k)||'').endsWith(s+'}'))localStorage.setItem(k,'{"v":1,"em":'+Date.now()+',"dados":'+s+'}');
}catch(e){}},600)}
addEventListener('storage',e=>{if(e.key==='azure-den.resumo.ok')resumirDen()});
const re=id=>atual===id?go(id):Promise.resolve();
// O cursor parado no campo vazio, como fica depois de registrar, não conta como digitação.
const ocupado=()=>{const e=document.activeElement;return digitando()&&!(e&&e.id==='tx'&&!e.value.trim()&&!edit)};
const digitando=()=>{const e=document.activeElement;return!!document.querySelector('dialog[open]')||!!(e&&main.contains(e)&&/^(TEXTAREA|INPUT|SELECT)$/.test(e.tagName))};
// Virada do dia com a aba aberta: sem isto, as atividades da manhã entrariam no dia anterior.
function conferirVirada(){
  const h=RT.dayKey(Date.now());if(h===hojeVisto)return;
  const estava=dia===hojeVisto;hojeVisto=h;
  if(!estava||edit)return;
  if(rascPend)rascPend.dia=h;
  dia=h;copiaSel=null;avisar('Novo dia: os registros agora entram em '+RT.brDate(h)+'.');
  if(atual==='hoje'){const t=$('#tx');if(t&&t.value.trim()&&snapAtual)rascPend={dia:h,d:snapAtual()};go('hoje')}
}
setInterval(()=>{conferirVirada();lembrar().catch(()=>{})},30000);
addEventListener('focus',conferirVirada);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')gravarRascunho().catch(()=>{});else conferirVirada()});
addEventListener('pagehide',()=>{gravarRascunho().catch(()=>{})});
const guardar=(k,v)=>{try{localStorage.setItem('registro-trabalhos.'+k,v)}catch(e){}};
nav.setAttribute('aria-label','Telas');
nav.innerHTML='<h1><svg viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="18" width="13" height="9" rx="1.5" fill="#8dbcf2"/><rect x="17" y="18" width="13" height="9" rx="1.5" fill="#fff"/><rect x="9.500" y="7" width="13" height="9" rx="1.500" fill="#f07d13"/></svg><span>Registro de Trabalhos<small>v'+RT.VERSAO_APP+'</small></span></h1>'
  +NAV.map(g=>'<button type="button" data-id="'+g.id+'" title="'+g.nome+'">'+ic(g.id)+'<span>'+g.nome+'</span></button>').join('')
  +'<button type="button" class="fim" id="recolher" title="Recolher ou abrir o menu">'+ic('menu')+'<span>Recolher menu</span></button>';
nav.querySelectorAll('button[data-id]').forEach(b=>b.onclick=()=>go(NAV.find(g=>g.id===b.dataset.id).abas[0][0]));
$('#recolher').onclick=()=>guardar('menu',document.documentElement.classList.toggle('curto')?'curto':'largo');
const topo=$('#topo');
topo.innerHTML='<input id="busca-global" type="search" aria-label="Buscar em tudo" placeholder="Buscar atividade, pendência ou documento"><button type="button" class="redondo" id="tema"></button><button type="button" class="redondo so-movel" id="aj" aria-label="Ajustes">'+ic('ajustes')+'</button>';
$('#busca-global').onkeydown=e=>{if(e.key==='Enter'){termoBusca=e.target.value;go('busca')}};
$('#aj').onclick=()=>go('cfg');
const pintarTema=()=>{const e=document.documentElement.dataset.theme==='dark',b=$('#tema');b.innerHTML=ic(e?'sol':'lua');b.setAttribute('aria-label',e?'Usar tema claro':'Usar tema escuro');b.title=b.getAttribute('aria-label')};
$('#tema').onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;guardar('tema',t);pintarTema()};
pintarTema();
// Atalhos de teclado. As letras soltas só valem fora dos campos de texto.
const AJUDA='Ctrl+Enter: registrar\nAlt+N: nova atividade\nAlt+S: fechar o dia\nAlt+1 a Alt+6: trocar de tela\n[ e ]: dia anterior e dia seguinte, em Hoje\n/: buscar\n?: mostrar esta lista';
document.addEventListener('keydown',async e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey)return;
  if(e.altKey){
    const n='123456'.indexOf(e.key);
    if(n>=0&&e.key){e.preventDefault();go(NAV[n].abas[0][0]);return}
    const k=e.key.toLowerCase();
    if(k==='n'){e.preventDefault();largarEdicao();if(atual!=='hoje'||!$('#tx'))await go('hoje');if($('#tx'))$('#tx').focus()}
    else if(k==='s'){e.preventDefault();if(atual!=='hoje')await go('hoje');if($('#bsel'))$('#bsel').click();else avisar('Este dia já está fechado.')}
    return;
  }
  const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;
  if(e.key==='/'){e.preventDefault();$('#busca-global').focus()}
  else if(e.key==='?')perguntar({titulo:'Atalhos de teclado',texto:AJUDA,ok:'Entendi'});
  else if((e.key==='['||e.key===']')&&atual==='hoje'){const h=RT.dayKey(Date.now()),k=somaDias(dia,e.key==='['?-1:1);if(k<=h){await gravarRascunho();dia=k;copiaSel=null;largarEdicao();re('hoje')}}
});
// Menu Mais: fecha ao clicar fora ou com Esc.
document.addEventListener('click',e=>document.querySelectorAll('details.mais[open]').forEach(d=>{if(!d.contains(e.target))d.open=false}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('details.mais[open]').forEach(d=>{d.open=false})});
go('hoje');
// Trabalho pesado depois que a tela já está visível: migração das fotos antigas e verificação da pasta.
setTimeout(async()=>{
  try{const r=await store.get('config','pasta');if(r){hRef=r.handle;if(await r.handle.queryPermission({mode:'readwrite'})==='granted')pastaAutorizada=true;else precisaAutorizar=true}}catch(e){}
  try{await app.iniciar()}catch(e){}
  let mig=0;try{mig=await app.migrarEvidencias();if(mig)await app.log('evidencias.migrar',{quantidade:mig})}catch(e){}
  if(pastaAutorizada){
    try{await app.useDir(hRef);alertaPasta=await app.verificarPasta()}
    catch(e){alertaPasta=[{dia:'',problema:'verificação não concluída: '+e.message}]}
    app.backupSemanal().catch(()=>{});
  }
  // Não redesenha a tela enquanto a pessoa digita: mostra só o aviso.
  if(!digitando()){if(pastaAutorizada||precisaAutorizar||mig)re('hoje')}
  else if(alertaPasta.length)avisar('Pasta de backup: '+alertaPasta.map(x=>x.dia+' '+x.problema).join('; '),true);
  else if(precisaAutorizar)avisar('A pasta de backup precisa ser autorizada: abra Integridade e backup.');
},0);
})();
