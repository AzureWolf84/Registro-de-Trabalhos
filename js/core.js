const RT=(()=>{
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function sha256(d){return hex(await crypto.subtle.digest('SHA-256',typeof d==='string'?enc.encode(d):d))}
function canon(v){
  if(v===null||typeof v!=='object')return JSON.stringify(v);
  if(Array.isArray(v))return'['+v.map(canon).join(',')+']';
  return'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
}
const TZ='America/Sao_Paulo';
const dayKey=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
const WD=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const weekday=k=>WD[new Date(k+'T12:00:00Z').getUTCDay()];
const brDate=k=>{const[y,m,d]=k.split('-');return d+'/'+m+'/'+y};

// Cadeia de selos diários (cada selo cobre o selo anterior)
const sealOf=(prev,day,items,at)=>sha256(canon({prev:prev||'',day,items:[...items].sort(),at}));
async function verifyChain(seals){
  let prev='';
  for(let i=0;i<seals.length;i++){
    const s=seals[i];
    if(s.prev!==prev||s.seal!==await sealOf(prev,s.day,s.items,s.at))return{ok:false,at:i,day:s.day};
    prev=s.seal;
  }
  return{ok:true,n:seals.length};
}

// Log de auditoria encadeado (somente acréscimo)
async function auditEntry(prev,n,type,data,at){
  const body={n,type,data,at,prev:prev||''};
  return{...body,hash:await sha256(canon(body)),id:String(n).padStart(8,'0')};
}
async function verifyAudit(log){
  let prev='';
  for(let i=0;i<log.length;i++){
    const{hash,id,...body}=log[i];
    if(body.n!==i+1||body.prev!==prev||hash!==await sha256(canon(body)))return{ok:false,at:i};
    prev=hash;
  }
  return{ok:true,n:log.length};
}

// Armazenamento: memória (testes) e IndexedDB (app)
function memStore(){
  const d={};
  return{
    async put(s,o){(d[s]=d[s]||{})[o.id]=structuredClone(o)},
    async get(s,id){return d[s]&&d[s][id]?structuredClone(d[s][id]):undefined},
    async all(s){return Object.values(d[s]||{}).map(o=>structuredClone(o))},
    async del(s,id){if(d[s])delete d[s][id]},
    async keys(s){return Object.keys(d[s]||{})},
    async lote(ops){for(const[s,o,del] of ops){if(del)await this.del(s,del);else await this.put(s,o)}}
  };
}
function idbStore(name='registro-trabalhos'){
  // Banco principal sem número de versão: nunca exige atualização que possa ficar bloqueada por outra aba.
  // Conteúdo das fotos fica em banco separado, criado sem conflito com versões anteriores.
  const SP=['activities','evidences','documents','pendings','days','config','audit'];
  const SF=['evidenceBytes'];
  const abrir=(nome,stores)=>new Promise((res,rej)=>{
    const r=indexedDB.open(nome);
    r.onupgradeneeded=()=>stores.forEach(s=>{if(!r.result.objectStoreNames.contains(s))r.result.createObjectStore(s,{keyPath:'id'})});
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error||new Error('Não foi possível abrir o banco de dados do navegador.'));
    r.onblocked=()=>rej(new Error('O banco de dados está aberto em outra aba. Feche as outras abas do Registro de Trabalhos e recarregue esta página.'));
  });
  const req=(q)=>new Promise((res,rej)=>{q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});
  const escreve=(db,s,obj)=>new Promise((res,rej)=>{const t=db.transaction(s,'readwrite');t.objectStore(s).put(obj);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)});
  async function copiarFotosAntigas(principal,fotos){
    if(!principal.objectStoreNames.contains('evidenceBytes'))return;
    if(await req(fotos.transaction('evidenceBytes','readonly').objectStore('evidenceBytes').get('__copia__')))return;
    const ids=await req(principal.transaction('evidenceBytes','readonly').objectStore('evidenceBytes').getAllKeys());
    for(const id of ids){
      const rec=await req(principal.transaction('evidenceBytes','readonly').objectStore('evidenceBytes').get(id));
      if(rec)await escreve(fotos,'evidenceBytes',rec);
    }
    await escreve(fotos,'evidenceBytes',{id:'__copia__',em:new Date().toISOString()});
  }
  let pronto=null;
  const bancos=()=>pronto||(pronto=Promise.all([abrir(name,SP),abrir(name+'-fotos',SF)]).then(([principal,fotos])=>{
    copiarFotosAntigas(principal,fotos).catch(()=>{});
    return{principal,fotos};
  }));
  const tx=async(s,m,f)=>{
    const{principal,fotos}=await bancos();
    const d=s==='evidenceBytes'?fotos:principal;
    return new Promise((res,rej)=>{
      const t=d.transaction(s,m),q=f(t.objectStore(s));
      t.oncomplete=()=>res(q.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);
    });
  };
  return{put:(s,o)=>tx(s,'readwrite',x=>x.put(o)),get:async(s,id)=>{
    const r=await tx(s,'readonly',x=>x.get(id));
    if(r===undefined&&s==='evidenceBytes'){
      const{principal}=await bancos();
      if(principal.objectStoreNames.contains('evidenceBytes'))return new Promise((res,rej)=>{const t=principal.transaction('evidenceBytes','readonly');const q=t.objectStore('evidenceBytes').get(id);t.oncomplete=()=>res(q.result);t.onerror=()=>rej(t.error)});
    }
    return r;
  },
    all:s=>tx(s,'readonly',x=>x.getAll()),del:(s,id)=>tx(s,'readwrite',x=>x.delete(id)),keys:s=>tx(s,'readonly',x=>x.getAllKeys()),
    // Grava tudo ou nada: [[store,objeto]] ou [[store,null,idParaApagar]]. Não aceita o conteúdo das fotos (banco separado).
    async lote(ops){
      if(!ops.length)return;
      const{principal}=await bancos();
      return new Promise((res,rej)=>{
        const t=principal.transaction([...new Set(ops.map(o=>o[0]))],'readwrite');
        t.oncomplete=()=>res();t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);
        try{for(const[s,o,del] of ops){if(del)t.objectStore(s).delete(del);else t.objectStore(s).put(o)}}catch(e){t.abort();rej(e)}
      });
    },
    trava:name};
}
// Fila de execução: uma operação por vez, inclusive entre abas do mesmo navegador.
function criarTrava(nome){
  let fim=Promise.resolve();
  return f=>{
    const roda=()=>nome&&globalThis.navigator&&navigator.locks?navigator.locks.request('rt:'+nome,()=>f()):f();
    const p=fim.then(roda,roda);fim=p.catch(()=>{});return p;
  };
}

// ==== Arquivos de escritório sem biblioteca: ZIP, planilha com gráficos nativos e apresentação ====
const xmlE=v=>String(v==null?'':v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const TCRC=(()=>{const t=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[i]=c>>>0}return t})();
async function zipar(arqs){
  const enc=new TextEncoder(),loc=[],cen=[];let off=0;
  for(const[nome,txt]of arqs){
    const n=enc.encode(nome),u=typeof txt==='string'?enc.encode(txt):txt;let c=0xffffffff;for(const b of u)c=TCRC[(c^b)&255]^(c>>>8);c=(c^0xffffffff)>>>0;
    const z=new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const cab=central=>{const b=new DataView(new ArrayBuffer(central?46:30));let p=0;const w2=v=>{b.setUint16(p,v,true);p+=2},w4=v=>{b.setUint32(p,v,true);p+=4};w4(central?0x02014b50:0x04034b50);if(central)w2(20);w2(20);w2(0x0800);w2(8);w2(0);w2(0x21);w4(c);w4(z.length);w4(u.length);w2(n.length);w2(0);if(central){w2(0);w2(0);w2(0);w4(0);w4(off)}return new Uint8Array(b.buffer)};
    loc.push(cab(false),n,z);cen.push(cab(true),n);off+=30+n.length+z.length;
  }
  const tc=cen.reduce((s,x)=>s+x.length,0),f=new DataView(new ArrayBuffer(22));f.setUint32(0,0x06054b50,true);f.setUint16(8,arqs.length,true);f.setUint16(10,arqs.length,true);f.setUint32(12,tc,true);f.setUint32(16,off,true);
  const out=new Uint8Array(off+tc+22);let p=0;for(const x of[...loc,...cen,new Uint8Array(f.buffer)]){out.set(x,p);p+=x.length}return out;
}
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',NR='http://schemas.openxmlformats.org/officeDocument/2006/relationships',PR='http://schemas.openxmlformats.org/package/2006/relationships';
const rels=l=>XML+'<Relationships xmlns="'+PR+'">'+l.map(([id,t,alvo])=>'<Relationship Id="'+id+'" Type="'+NR+'/'+t+'" Target="'+alvo+'"/>').join('')+'</Relationships>';
const letra=n=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
// Estilos: 0 texto, 1 título, 2 cabeçalho, 3 texto com quebra, 4 porcentagem, 5 data, 6 horas, 7 observação
const E={titulo:1,cab:2,quebra:3,pct:4,data:5,horas:6,obs:7};
async function planilha(abas){
  const arq=[],tipos=[],wbR=[];let nG=0;
  const cel=(v,r,c)=>{
    const o=v&&typeof v==='object'?v:{v},ref=letra(c)+(r+1),s=o.s?' s="'+o.s+'"':'';
    if(o.v===null||o.v===undefined||o.v==='')return o.s?'<c r="'+ref+'"'+s+'/>':'';
    if(o.s===E.data)return'<c r="'+ref+'"'+s+'><v>'+Math.round(Date.parse(o.v+'T00:00:00Z')/864e5+25569)+'</v></c>';
    return typeof o.v==='number'?'<c r="'+ref+'"'+s+'><v>'+o.v+'</v></c>':'<c r="'+ref+'"'+s+' t="inlineStr"><is><t xml:space="preserve">'+xmlE(String(o.v).slice(0,32000))+'</t></is></c>';
  };
  abas.forEach((a,i)=>{
    const n=i+1,nome="'"+a.nome.replace(/'/g,"''")+"'";tipos.push(['/xl/worksheets/sheet'+n+'.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']);wbR.push(['rId'+n,'worksheet','worksheets/sheet'+n+'.xml']);
    const fixo=a.fixo?'<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="'+a.fixo+'" topLeftCell="A'+(a.fixo+1)+'" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>':'<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>';
    arq.push(['xl/worksheets/sheet'+n+'.xml',XML+'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+NR+'">'+'<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'+fixo+'<cols>'+a.larguras.map((w,c)=>'<col min="'+(c+1)+'" max="'+(c+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+a.linhas.map((l,r)=>'<row r="'+(r+1)+'">'+l.map((v,c)=>cel(v,r,c)).join('')+'</row>').join('')+'</sheetData>'+(a.filtro?'<autoFilter ref="'+a.filtro+'"/>':'')+'<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'+(a.graficos&&a.graficos.length?'<drawing r:id="rId1"/>':'')+'</worksheet>']);
    if(!a.graficos||!a.graficos.length)return;
    arq.push(['xl/worksheets/_rels/sheet'+n+'.xml.rels',rels([['rId1','drawing','../drawings/drawing'+n+'.xml']])]);tipos.push(['/xl/drawings/drawing'+n+'.xml','application/vnd.openxmlformats-officedocument.drawing+xml']);
    const D=[],dr=[];
    a.graficos.forEach((g,k)=>{
      nG++;dr.push(['rId'+(k+1),'chart','../charts/chart'+nG+'.xml']);tipos.push(['/xl/charts/chart'+nG+'.xml','application/vnd.openxmlformats-officedocument.drawingml.chart+xml']);
      const[c1,r1,c2,r2]=g.pos;D.push('<xdr:twoCellAnchor><xdr:from><xdr:col>'+c1+'</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+r1+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>'+c2+'</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+r2+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="'+(k+2)+'" name="Gráfico '+(k+1)+'" descr="'+xmlE(g.titulo)+'"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId'+(k+1)+'"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>');
      const faixa=c=>nome+'!$'+letra(c)+'$'+(g.de+1)+':$'+letra(c)+'$'+(g.ate+1),ls=a.linhas.slice(g.de,g.ate+1),val=v=>v&&typeof v==='object'?v.v:v,barra=g.tipo==='bar';
      const fmt='<a:defRPr sz="900"><a:solidFill><a:srgbClr val="4C5F77"/></a:solidFill></a:defRPr>',tx='<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>'+fmt+'</a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr>';
      arq.push(['xl/charts/chart'+nG+'.xml',XML+'<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+NR+'"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="pt-BR" sz="1200" b="1"/><a:t>'+xmlE(g.titulo)+'</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="'+(barra?'bar':'col')+'"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>'+xmlE(g.serie)+'</c:v></c:tx><c:spPr><a:solidFill><a:srgbClr val="12498C"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/><c:dLbls>'+tx+'<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls><c:cat><c:strRef><c:f>'+xmlE(faixa(g.cat))+'</c:f><c:strCache><c:ptCount val="'+ls.length+'"/>'+ls.map((l,q)=>'<c:pt idx="'+q+'"><c:v>'+xmlE(val(l[g.cat]))+'</c:v></c:pt>').join('')+'</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>'+xmlE(faixa(g.val))+'</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="'+ls.length+'"/>'+ls.map((l,q)=>'<c:pt idx="'+q+'"><c:v>'+(+val(l[g.val])||0)+'</c:v></c:pt>').join('')+'</c:numCache></c:numRef></c:val></c:ser><c:gapWidth val="50"/><c:axId val="1001"/><c:axId val="1002"/></c:barChart><c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="'+(barra?'maxMin':'minMax')+'"/></c:scaling><c:delete val="0"/><c:axPos val="'+(barra?'l':'b')+'"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>'+tx+'<c:crossAx val="1002"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:delete val="1"/><c:axPos val="'+(barra?'t':'l')+'"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/><c:crosses val="autoZero"/></c:valAx></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>']);
    });
    arq.push(['xl/drawings/drawing'+n+'.xml',XML+'<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+NR+'">'+D.join('')+'</xdr:wsDr>'],['xl/drawings/_rels/drawing'+n+'.xml.rels',rels(dr)]);
  });
  const N=abas.length+1;wbR.push(['rId'+N,'styles','styles.xml']);tipos.push(['/xl/workbook.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'],['/xl/styles.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml']);
  const xf=(num,font,fill,bord,al)=>'<xf numFmtId="'+num+'" fontId="'+font+'" fillId="'+fill+'" borderId="'+bord+'" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"'+(al==='left'?' horizontal="left"':al?' wrapText="1"':'')+'/></xf>';
  arq.push(['xl/workbook.xml',XML+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+NR+'"><sheets>'+abas.map((a,i)=>'<sheet name="'+xmlE(a.nome)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets>'+(abas.some(a=>a.filtro)?'<definedNames>'+abas.map((a,i)=>a.filtro?'<definedName name="_xlnm._FilterDatabase" localSheetId="'+i+'" hidden="1">\''+xmlE(a.nome)+"'!"+a.filtro.replace(/([A-Z]+)(\d+)/g,'$$$1$$$2')+'</definedName>':'').join('')+'</definedNames>':'')+'</workbook>'],['xl/_rels/workbook.xml.rels',rels(wbR)],
    ['xl/styles.xml',XML+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="[h]:mm"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FF0C2A52"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF4C5F77"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12498C"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD2DBE6"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">'+xf(0,0,0,0)+xf(0,1,0,0)+xf(0,2,2,0,1)+xf(0,0,0,0,1)+xf(9,0,0,0)+xf(164,0,0,0,'left')+xf(165,0,0,0)+xf(0,3,0,0)+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['_rels/.rels',rels([['rId1','officeDocument','xl/workbook.xml']])]);
  arq.unshift(['[Content_Types].xml',XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+tipos.map(([p,t])=>'<Override PartName="'+p+'" ContentType="'+t+'"/>').join('')+'</Types>']);
  return zipar(arq);
}
// Slides em 13,33 x 7,5 pol. Cada item: {t:'txt',x,y,w,h,txt,tam,cor,neg,al,anc} ou {t:'ret',x,y,w,h,cor}, em polegadas.
async function apresentacao(slides){
  const u=v=>Math.round(v*914400),A='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+NR+'" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"',raiz='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const cor=c=>'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>';
  const forma=(o,i)=>'<p:sp><p:nvSpPr><p:cNvPr id="'+(i+2)+'" name="'+xmlE(o.nome||(o.t==='ret'?'Forma ':'Texto ')+(i+1))+'"/><p:cNvSpPr'+(o.t==='txt'?' txBox="1"':'')+'/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+u(o.x)+'" y="'+u(o.y)+'"/><a:ext cx="'+u(o.w)+'" cy="'+u(o.h)+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'+(o.t==='ret'?cor(o.cor)+'<a:ln><a:noFill/></a:ln>':'<a:noFill/>')+'</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="'+(o.anc||'t')+'"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+(o.t==='ret'?'<a:p><a:endParaRPr lang="pt-BR"/></a:p>':String(o.txt).split('\n').map(l=>'<a:p><a:pPr algn="'+(o.al||'l')+'"/><a:r><a:rPr lang="pt-BR" sz="'+Math.round(o.tam*100)+'"'+(o.neg?' b="1"':'')+' dirty="0">'+cor(o.cor||'10233D')+'</a:rPr><a:t>'+xmlE(l)+'</a:t></a:r></a:p>').join(''))+'</p:txBody></p:sp>';
  const arq=[],n=slides.length,P='application/vnd.openxmlformats-officedocument.presentationml.';
  const tipos=[['/ppt/presentation.xml',P+'presentation.main+xml'],['/ppt/slideMasters/slideMaster1.xml',P+'slideMaster+xml'],['/ppt/slideLayouts/slideLayout1.xml',P+'slideLayout+xml'],['/ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml'],...slides.map((_,i)=>['/ppt/slides/slide'+(i+1)+'.xml',P+'slide+xml'])];
  arq.push(['[Content_Types].xml',XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+tipos.map(([p,t])=>'<Override PartName="'+p+'" ContentType="'+t+'"/>').join('')+'</Types>'],['_rels/.rels',rels([['rId1','officeDocument','ppt/presentation.xml']])],
    ['ppt/presentation.xml',XML+'<p:presentation '+A+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+slides.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+3)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
    ['ppt/_rels/presentation.xml.rels',rels([['rId1','slideMaster','slideMasters/slideMaster1.xml'],['rId2','theme','theme/theme1.xml'],...slides.map((_,i)=>['rId'+(i+3),'slide','slides/slide'+(i+1)+'.xml'])])],
    ['ppt/slideMasters/slideMaster1.xml',XML+'<p:sldMaster '+A+'><p:cSld><p:bg><p:bgPr>'+cor('FFFFFF')+'<a:effectLst/></p:bgPr></p:bg><p:spTree>'+raiz+'</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels',rels([['rId1','slideLayout','../slideLayouts/slideLayout1.xml'],['rId2','theme','../theme/theme1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml',XML+'<p:sldLayout '+A+' type="blank" preserve="1"><p:cSld name="Em branco"><p:spTree>'+raiz+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'],['ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels([['rId1','slideMaster','../slideMasters/slideMaster1.xml']])],
    ['ppt/theme/theme1.xml',XML+'<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Registro"><a:themeElements><a:clrScheme name="Registro">'+[['dk1','10233D'],['lt1','FFFFFF'],['dk2','0C2A52'],['lt2','EDF1F6'],['accent1','12498C'],['accent2','F07D13'],['accent3','17734A'],['accent4','8DBCF2'],['accent5','8A4B00'],['accent6','4C5F77'],['hlink','12498C'],['folHlink','4C5F77']].map(([k,v])=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>').join('')+'</a:clrScheme><a:fontScheme name="Registro"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Registro"><a:fillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)+'</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>']);
  slides.forEach((s,i)=>arq.push(['ppt/slides/slide'+(i+1)+'.xml',XML+'<p:sld '+A+'><p:cSld>'+(s.fundo?'<p:bg><p:bgPr>'+cor(s.fundo)+'<a:effectLst/></p:bgPr></p:bg>':'')+'<p:spTree>'+raiz+s.itens.map(forma).join('')+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'],['ppt/slides/_rels/slide'+(i+1)+'.xml.rels',rels([['rId1','slideLayout','../slideLayouts/slideLayout1.xml']])]));
  return zipar(arq);
}
// ==== Leitura de e-mails antigos: .msg do Outlook (arquivo composto), .eml e texto ====
function lerMsg(u){
  const d=new DataView(u.buffer,u.byteOffset,u.byteLength),FIM=0xfffffffa,ruim=()=>{throw new Error('Arquivo .msg inválido ou incompleto.')};
  if(u.length<512||d.getUint32(0)!==0xd0cf11e0||d.getUint32(4)!==0xa1b11ae1)ruim();
  const sz=1<<d.getUint16(30,true),mz=1<<d.getUint16(32,true),g=o=>o+4<=u.length?d.getUint32(o,true):ruim(),corte=g(56);
  const difat=[];for(let i=0;i<109;i++)difat.push(g(76+4*i));
  for(let s=g(68),k=g(72);k-->0&&s<FIM;){const o=(s+1)*sz;for(let i=0;i<sz/4-1;i++)difat.push(g(o+4*i));s=g(o+sz-4)}
  const fat=[];for(const f of difat.filter(x=>x<FIM).slice(0,g(44)))for(let i=0;i<sz/4;i++)fat.push(g((f+1)*sz+4*i));
  const juntar=l=>{const o=new Uint8Array(l.reduce((s,x)=>s+x.length,0));let p=0;for(const x of l){o.set(x,p);p+=x.length}return o};
  const cadeia=(s,tab,ler)=>{const l=[],v=new Set();while(s<FIM&&!v.has(s)){v.add(s);l.push(ler(s));s=tab[s]===undefined?FIM:tab[s]}return juntar(l)},setor=s=>u.subarray((s+1)*sz,(s+2)*sz);
  const dir=cadeia(g(48),fat,setor),dd=new DataView(dir.buffer),ent=[];
  for(let i=0;i+128<=dir.length;i+=128){const n=dd.getUint16(i+64,true);ent.push({nome:new TextDecoder('utf-16le').decode(dir.subarray(i,i+Math.max(0,n-2))),esq:dd.getUint32(i+68,true),dir:dd.getUint32(i+72,true),filho:dd.getUint32(i+76,true),ini:dd.getUint32(i+116,true),tam:dd.getUint32(i+120,true)})}
  if(!ent.length)ruim();
  const mini=cadeia(ent[0].ini,fat,setor),mb=cadeia(g(60),fat,setor),md=new DataView(mb.buffer),mf=[];for(let i=0;i+4<=mb.length;i+=4)mf.push(md.getUint32(i,true));
  const raiz=new Map(),pilha=[ent[0].filho],vis=new Set();while(pilha.length){const i=pilha.pop();if(i>=ent.length||vis.has(i))continue;vis.add(i);const e=ent[i];raiz.set(e.nome.toUpperCase(),e);pilha.push(e.esq,e.dir)}
  const ler=e=>(e.tam<corte?cadeia(e.ini,mf,s=>mini.subarray(s*mz,(s+1)*mz)):cadeia(e.ini,fat,setor)).slice(0,e.tam);
  const prop=id=>{const w=raiz.get('__SUBSTG1.0_'+id+'001F'),a=raiz.get('__SUBSTG1.0_'+id+'001E');return w?new TextDecoder('utf-16le').decode(ler(w)):a?new TextDecoder('windows-1252').decode(ler(a)):''};
  let corpo=prop('1000');if(!corpo.trim()){const h=raiz.get('__SUBSTG1.0_10130102');if(h)corpo=semHtml(new TextDecoder(/charset=["']?utf-8/i.test(new TextDecoder('latin1').decode(ler(h).slice(0,2000)))?'utf-8':'windows-1252').decode(ler(h)))}
  let enviado=null;const pr=raiz.get('__PROPERTIES_VERSION1.0');if(pr){const b=ler(pr),v=new DataView(b.buffer);for(let i=32;i+16<=b.length;i+=16)if([0x00390040,0x0e060040].includes(v.getUint32(i,true))){const t=Number(v.getBigUint64(i+8,true)/10000n)-11644473600000;if(t>0&&(!enviado||v.getUint32(i,true)===0x00390040))enviado=new Date(t).toISOString()}}
  return{assunto:prop('0037'),corpo,enviado};
}
// Texto de arquivo: Unicode com marca, UTF-8 ou, se não for UTF-8 válido, o ANSI do Windows.
function texto8(u){
  if(u[0]===255&&u[1]===254)return new TextDecoder('utf-16le').decode(u);if(u[0]===254&&u[1]===255)return new TextDecoder('utf-16be').decode(u);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(u)}catch(e){return new TextDecoder('windows-1252').decode(u)}
}
const semHtml=h=>h.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi,'').replace(/\r?\n/g,' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi,'\n').replace(/<li[^>]*>/gi,'- ').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Math.min(+n,0x10ffff))).replace(/&amp;/g,'&');
function lerEml(u){
  const lat=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return s},dec=(s,cs)=>{const b=Uint8Array.from(s,c=>c.charCodeAt(0)&255);try{return new TextDecoder(cs||'utf-8').decode(b)}catch(e){return new TextDecoder('windows-1252').decode(b)}};
  const palavra=s=>s.replace(/\?=\s+=\?/g,'?==?').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,(_,c,e,t)=>{try{return dec(e.toLowerCase()==='b'?atob(t):t.replace(/_/g,' ').replace(/=([0-9a-f]{2})/gi,(_2,x)=>String.fromCharCode(parseInt(x,16))),c)}catch(x){return t}});
  const parte=s=>{const i=s.search(/\r?\n\r?\n/),cab=(i<0?s:s.slice(0,i)).replace(/\r?\n[ \t]+/g,' '),corpo=i<0?'':s.slice(i).replace(/^\r?\n\r?\n/,''),h=n=>{const m=new RegExp('^'+n+':[ \\t]*(.*)$','im').exec(cab);return m?m[1].trim():''};return{h,corpo}};
  const texto=(s,n=0)=>{const p=parte(s),ct=p.h('Content-Type')||'text/plain',b=/boundary="?([^";]+)"?/i.exec(ct);if(/attachment/i.test(p.h('Content-Disposition')))return null;
    if(/^multipart\//i.test(ct)&&b&&n<8){const ps=p.corpo.split('--'+b[1]).slice(1,-1).map(x=>texto(x.replace(/^\r?\n/,''),n+1)).filter(Boolean);return ps.find(x=>!x.html)||ps[0]||null}
    if(!/^text\/(plain|html)/i.test(ct))return null;const cte=p.h('Content-Transfer-Encoding').toLowerCase(),cs=(/charset="?([^";]+)"?/i.exec(ct)||[])[1];let c=p.corpo;
    if(cte==='base64')try{c=atob(c.replace(/[^A-Za-z0-9+/=]/g,''))}catch(e){return null}else if(cte==='quoted-printable')c=c.replace(/=\r?\n/g,'').replace(/=([0-9a-f]{2})/gi,(_,x)=>String.fromCharCode(parseInt(x,16)));
    c=dec(c,cs);const html=/html/i.test(ct);return{html,t:html?semHtml(c):c}};
  const s=lat(u),p=parte(s),t=texto(s),q=Date.parse(p.h('Date'));if(!p.h('Subject')&&!p.h('From'))throw new Error('Arquivo .eml inválido.');
  return{assunto:palavra(/[\x80-\xff]/.test(p.h('Subject'))?texto8(Uint8Array.from(p.h('Subject'),c=>c.charCodeAt(0))):p.h('Subject')),corpo:t?t.t:'',enviado:isNaN(q)?null:new Date(q).toISOString()};
}
const MESX=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const SEMX=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
// Assunto no padrão "Trabalhos Realizados - Nome - 08x17 - 06/11/2026 - Sexta". Ano com 2 ou 3 dígitos é erro de digitação conhecido.
function lerAssunto(s){
  const m=/trabalhos?\s+realizados?/i.test(s)&&/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/.exec(s.replace(/\d{1,2}(:\d\d)?\s*x\s*\d{1,2}(:\d\d)?/gi,' '));if(!m)return null;
  let a=m[3];a=a.length===4?a:'20'+a.slice(-2);const k=a+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if(isNaN(Date.parse(k+'T12:00:00Z'))||new Date(k+'T12:00:00Z').toISOString().slice(0,10)!==k)return null;
  const j=/(\d{1,2}(?::\d\d)?)\s*x\s*(\d{1,2}(?::\d\d)?)/i.exec(s),w=SEMX.findIndex(x=>new RegExp(x.slice(0,3)+'\\S*\\s*$','i').test(s.trim()));
  return{dia:k,jornada:j?j[1].padStart(2,'0')+'x'+j[2].padStart(2,'0'):'',semanaErrada:w>=0&&w!==new Date(k+'T12:00:00Z').getUTCDay()};
}
// Uma conversa encadeada traz vários dias: cada "De: / Enviada em: / Assunto:" começa um e-mail.
function separarEmails({assunto,corpo,enviado}){
  const t=corpo.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' '),re=/^[ >]*\*?(?:De|From):\*?[^\n]*\n(?:[ >]*\n)?(?:[^\n]*\n){0,8}?[ >]*\*?(?:Assunto|Subject):\*?[ \t]*([^\n]*)/gim,l=[];let m;
  const cab=[];while((m=re.exec(t)))cab.push({i:m.index,f:m.index+m[0].length,assunto:m[1].trim(),cab:m[0]});
  l.push({assunto,enviado,corpo:t.slice(0,cab.length?cab[0].i:undefined)});
  cab.forEach((c,i)=>{const e=/(?:Enviad[ao](?: em)?|Sent|Data|Date):\*?\s*([^\n]*)/i.exec(c.cab),x=e&&/(\d{1,2})(?:º)?\s+de\s+([a-zç]+)\s+de\s+(\d{4})\D*(\d{1,2}):(\d{2})/i.exec(e[1]),y=e&&!x&&/(\d{1,2})\/(\d{1,2})\/(\d{4})\D*(\d{1,2}):(\d{2})/.exec(e[1]);let q=null;
    if(x||y){const mes=x?MESX.indexOf(x[2].toLowerCase())+1:+y[2],z=x||y;if(mes)q=z[3]+'-'+String(mes).padStart(2,'0')+'-'+z[1].padStart(2,'0')+'T'+z[4].padStart(2,'0')+':'+z[5]+':00-03:00'}
    l.push({assunto:c.assunto,enviado:q&&!isNaN(Date.parse(q))?new Date(q).toISOString():null,corpo:t.slice(c.f,cab[i+1]?cab[i+1].i:undefined)})});
  return l;
}
function lerCorpoAntigo(c){
  const itens=[],tarefas=[];let alvo=itens,ult=null;
  for(const cru of c.split('\n')){
    const l=cru.replace(/^[ >\t]+/,'').trimEnd();if(!l)continue;
    if(/^tarefas?\s+(a|à)\s+(realizar|fazer)/i.test(l)){alvo=tarefas;ult=null;continue}
    if(/^(at\.?|att\.?|atenciosamente|abs\.?|grato)[.,]?\s*$/i.test(l))break;
    if(!/[\p{L}\d]/u.test(l))continue; // linha de traços
    // O marcador "o" do Outlook vem com tabulação; com um espaço só, é o artigo "o" de uma frase.
    const b=/^[-–—•·]\s*(.+)$/.exec(l),s=/^(?:[*▪§]\s*|o(?:\t|\s{2,}))(.+)$/.exec(l);
    if(b){ult={texto:b[1].trim(),sub:[]};alvo.push(ult)}else if(s&&ult)ult.sub.push(s[1].trim());
    else if(s){ult={texto:s[1].trim(),sub:[]};alvo.push(ult)}
    else if(ult)ult.texto+=' '+l.trim();
    else if(!/^(bom dia|boa tarde|boa noite|ol[aá]|prezad|segue|sra?\.?\s)/i.test(l)&&!/^[^\s]+( [^\s]+){0,3}[,:]$/.test(l)){alvo.push({texto:l.trim(),sub:[],solta:true})}
  }
  return{itens,tarefas};
}

const VERSAO_APP='2.1.4';
const DEF={id:'main',nome:'',
  para:[],
  cc:[],
  jornada:{sexta:'08x17',demais:'08x17:30'},
  categorias:['Verificação CCOS','Reunião','Relatório','Requisição','Arquivamento e documental','Treinamento','Comunicação e conversa','Impressão e material','Apoio operacional','Ausência','Outros'],
  tiposDoc:['RO','DC','Requisição','POP','Outro'],
  modeloEmail:{saudacao:'Bom dia.',abertura:'Segue atividades realizadas {quando}.',assinatura:'At.'},
  atalhos:[{id:'T1',categoria:'Verificação CCOS',texto:'Ida no CCOS para verificação das novidades.'},{id:'T2',categoria:'Reunião',texto:'Participação em reunião operacional via Teams.'}]};

function makeApp(store,now=()=>Date.now()){
  const audit=async()=>(await store.all('audit')).sort((a,b)=>a.n-b.n);
  const travaOp=criarTrava(store.trava&&store.trava+':op'),travaLog=criarTrava(store.trava&&store.trava+':log');
  const log=(type,data)=>travaLog(()=>logar(type,data));
  async function logar(type,data){
    const cab=await store.get('config','audit-cabeca');
    let last=cab?{n:cab.n,hash:cab.hash}:null;
    if(!last){const all=await audit(),l=all[all.length-1];last=l?{n:l.n,hash:l.hash}:{n:0,hash:''}}
    const e=await auditEntry(last.hash,last.n+1,type,data||{},new Date(now()).toISOString());
    await store.lote([['audit',e],['config',{id:'audit-cabeca',n:e.n,hash:e.hash}]]);return e;
  }
  async function getConfig(){
    let c=await store.get('config','main');
    if(!c){c=structuredClone(DEF);await store.put('config',c);await log('config.init',{})}
    else if(!c.atalhos){c.atalhos=structuredClone(DEF.atalhos);await store.put('config',c);await log('config.migrar',{para:'E2'})}
    if(c.nome===undefined){c.nome=DEF.nome;await store.put('config',c)}
    if(!Array.isArray(c.jornadas)){
      const j=c.jornada||DEF.jornada;c.jornadas=[{desde:'0000-00-00',dias:['',j.demais,j.demais,j.demais,j.demais,j.sexta,'']}];
      await store.put('config',c);
    }
    for(const x of['agenda','justificativas','jornadaDia'])if(!c[x]||typeof c[x]!=='object')c[x]={};
    if(!Array.isArray(c.rotinas)){c.rotinas=[];await store.put('config',c)}
    if(!c.tiposDoc){c.tiposDoc=structuredClone(DEF.tiposDoc);await store.put('config',c);await log('config.migrar',{para:'tiposDoc'})}
    if(!c.modeloEmail){c.modeloEmail=structuredClone(DEF.modeloEmail);await store.put('config',c)}
    return c;
  }
  async function setConfig(p){
    const c={...await getConfig(),...p,id:'main'};
    await store.put('config',c);await log('config.update',{campos:Object.keys(p).sort()});return c;
  }
  const JOR=/^([01]\d|2[0-3])(:[0-5]\d)?x([01]\d|2[0-3])(:[0-5]\d)?$/;
  const semana=k=>new Date(k+'T12:00:00Z').getUTCDay();
  // Ajuste do dia > tabela vigente na data > '' (sem jornada). Mudar a tabela nunca altera dias anteriores à vigência.
  function jornadaPara(k,c){
    if(c.jornadaDia&&c.jornadaDia[k]!==undefined)return c.jornadaDia[k];
    const t=(c.jornadas||[]).filter(j=>j.desde<=k).sort((a,b)=>a.desde<b.desde?1:-1)[0];
    return t?t.dias[semana(k)]||'':'';
  }
  // ---- Feriados: nacionais (Leis 662/1949, 6.802/1980, 9.093/1995 e 14.759/2023), SP (Lei 9.497/1997) e Santos (Decreto 11.111/2025)
  function pascoa(a){const g=a%19,c=Math.floor(a/100),h=(c-Math.floor(c/4)-Math.floor((8*c+13)/25)+19*g+15)%30,i=h-Math.floor(h/28)*(1-Math.floor(29/(h+1))*Math.floor((21-g)/11)),j=(a+Math.floor(a/4)+i+2-c+Math.floor(c/4))%7,l=i-j,m=3+Math.floor((l+40)/44);return Date.UTC(a,m-1,l+28-31*Math.floor(m/4),12)}
  const fers=new Map();
  function feriado(k){
    const a=+k.slice(0,4);
    if(!fers.has(a)){
      const p=pascoa(a),m=n=>new Date(p+n*864e5).toISOString().slice(0,10),f={'01-01':'Confraternização Universal','01-26':'Aniversário de Santos','04-21':'Tiradentes','05-01':'Dia do Trabalho','07-09':'Revolução Constitucionalista','09-07':'Independência','09-08':'Nossa Senhora do Monte Serrat','10-12':'Nossa Senhora Aparecida','11-02':'Finados','11-15':'Proclamação da República','12-25':'Natal'};
      if(a>=2024)f['11-20']='Consciência Negra';
      const o={};for(const x in f)o[a+'-'+x]=f[x];o[m(-2)]='Paixão de Cristo';o[m(60)]='Corpus Christi';fers.set(a,o);
    }
    return fers.get(a)[k]||null;
  }
  async function conferirLog(){
    const{l,cab}=await travaLog(async()=>({l:await audit(),cab:await store.get('config','audit-cabeca')}));
    const a=await verifyAudit(l),u=l[l.length-1];
    // Eventos apagados no fim do log não quebram a cadeia; a cabeça gravada à parte denuncia a falta.
    if(a.ok&&cab&&(!u||u.n!==cab.n||u.hash!==cab.hash))return{ok:false,at:l.length,falta:Math.max(0,cab.n-l.length)};
    return a;
  }
  // Recalcula o hash do conteúdo de cada evidência. Lê uma por vez para não carregar tudo na memória.
  async function conferirFotos(dia){
    const p=[],ap=await store.get('config','aparelho'),uid=ap&&ap.uid;
    for(const e of(await store.all('evidences')).filter(x=>!dia||x.diaRef===dia)){
      const b=await store.get('evidenceBytes',e.id);
      if(!b||!b.bytes){if(!e.ap||e.ap===uid)p.push({id:e.id,dia:e.diaRef,problema:'conteúdo ausente'})}
      else if(await sha256(b.bytes)!==e.hash)p.push({id:e.id,dia:e.diaRef,problema:'conteúdo alterado'});
    }
    return p;
  }
  async function verifyAll(comFotos=false){
    const a=await conferirLog();
    const seals=(await store.all('days')).sort((x,y)=>x.day<y.day?-1:1);
    const c0=await verifyChain(seals),ctx=await contextoItens();
    let div=null;
    for(const s of seals){if(JSON.stringify(await itensDoDia(s.day,s.items,ctx))!==JSON.stringify(s.items)){div=s.day;break}}
    const c=c0.ok&&div?{ok:false,day:div}:c0,fotos=comFotos?await conferirFotos():null;
    return{audit:a,chain:c,fotos,ok:a.ok&&c.ok&&!(fotos&&fotos.length)};
  }
  const STATUS=['Concluída','Em andamento','Aguardando'],DOCS=['RO','DC','Requisição','POP','Outro'];
  // Fora do aparelho principal, a numeração usa a faixa do aparelho (milhões), que nunca repete a de outro.
  async function nextId(p='A'){
    const ap=await store.get('config','aparelho'),b=ap&&ap.bloco||0,c=b?p+b:p,s=(await store.get('config','seq'))||{id:'seq'};let id;
    do{s[c]=(s[c]||0)+1;id=p+String(b*1e6+s[c]).padStart(6,'0')}while(await store.get(p==='A'?'activities':'evidences',id));
    await store.put('config',s);return id;
  }
  async function checkOpen(k){
    if(await store.get('days',k))throw new Error('Dia '+brDate(k)+' fechado: use retificação.');
    const u=await ultimoSelado();
    if(u&&k<u)throw new Error('Dia '+brDate(k)+' é anterior ao último dia fechado ('+brDate(u)+'): use retificação.');
  }
  const PRIOR=['Baixa','Normal','Alta'];
  const HORA=/^([01]\d|2[0-3]):[0-5]\d$/;
  // Documentos: o primeiro fica em docTipo/docNum, como sempre; os demais, em docsExtra.
  const docsDe=a=>[...(a.docNum?[{tipo:a.docTipo,num:a.docNum}]:[]),...(Array.isArray(a.docsExtra)?a.docsExtra:[])];
  const docsTxt=a=>docsDe(a).map(d=>d.tipo+' '+d.num);
  // "45", "1h", "1h30" ou "1:30" em minutos.
  function lerDuracao(v){
    if(v===undefined||v===null||v==='')return undefined;
    const t=String(v).trim().toLowerCase().replace(/\s+/g,'').replace(/min(utos)?$/,'');
    let r=/^(\d{1,4})$/.exec(t),m=r?+r[1]:null;
    if(m===null){r=/^(\d{1,2})(?:h|:)(\d{1,2})?$/.exec(t);if(r&&+(r[2]||0)<60)m=r[1]*60+ +(r[2]||0)}
    if(m===null||m<1||m>1440)throw new Error('Duração inválida. Use minutos (45) ou horas (1h30).');
    return m;
  }
  const durTxt=m=>m<60?m+' min':Math.floor(m/60)+'h'+(m%60?String(m%60).padStart(2,'0'):'');
  // Término menor que o início só vale como virada de meia-noite até 12 horas; acima disso é erro de digitação.
  function minutosEntre(ini,fim){
    const min=t=>+t.slice(0,2)*60+ +t.slice(3,5),x=min(fim)-min(ini);
    return x>0?x:x<0&&x+1440<=720?x+1440:null;
  }
  // Campos opcionais só existem quando preenchidos: registros antigos mantêm o mesmo conteúdo e o mesmo código.
  function opcionais(d,cfg,orig){
    const o={},curto=(v,n,rot)=>{const t=String(v||'').trim().replace(/\s+/g,' ');if(t.length>n)throw new Error(rot+' acima de '+n+' caracteres.');return t||undefined};
    if(d.horaExec){if(!HORA.test(d.horaExec))throw new Error('Hora de execução inválida.');o.horaExec=d.horaExec}
    if(d.horaFim){
      if(!HORA.test(d.horaFim))throw new Error('Hora de término inválida.');
      if(!o.horaExec)throw new Error('Informe o horário de início para calcular a duração.');
      const m=minutosEntre(o.horaExec,d.horaFim);
      if(m===null)throw new Error('Confira os horários: o término precisa ser depois do início.');
      o.duracao=m;
    }else o.duracao=lerDuracao(d.duracao);
    o.local=curto(d.local,80,'Local');o.pessoas=curto(d.pessoas,200,'Pessoas');
    if(d.prioridade&&d.prioridade!=='Normal'){if(!PRIOR.includes(d.prioridade))throw new Error('Prioridade inválida.');o.prioridade=d.prioridade}
    const obs=String(d.obs||'').trim();if(obs.length>1000)throw new Error('Observação acima de 1000 caracteres.');o.obs=obs||undefined;
    const antes=orig?docsDe(orig).map(x=>x.tipo):[];
    const ex=(d.docsExtra||[]).map(x=>({tipo:x.tipo,num:String(x.num||'').trim()})).filter(x=>x.num);
    for(const x of ex)if(!cfg.tiposDoc.includes(x.tipo)&&!antes.includes(x.tipo))throw new Error('Tipo de documento inválido.');
    if(ex.length>10)throw new Error('Limite de 11 documentos por atividade.');
    o.docsExtra=ex.length?ex:undefined;
    return o;
  }
  const semVazios=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined));
  // Hora que representa a atividade: a de execução; sem ela, a do registro, se foi feito no próprio dia.
  const horaDe=a=>a.horaExec||(a.retroativo?null:hora(a.criadoEm));
  const porHora=(x,y)=>{const a=horaDe(x)||'99:99',b=horaDe(y)||'99:99';return a!==b?(a<b?-1:1):byTime(x,y)};
  const emOrdem=async k=>(await listar(k)).sort(porHora);
  async function clean(d,cfg,orig){
    const texto=String(d.texto||'').trim();
    if(!texto)throw new Error('Descreva a atividade.');
    if(texto.length>1000)throw new Error('Texto acima de 1000 caracteres.');
    if(!cfg.categorias.includes(d.categoria)&&!(orig&&orig.categoria===d.categoria))throw new Error('Categoria inválida.');
    if(!STATUS.includes(d.status))throw new Error('Status inválido.');
    const n=String(d.docNum||'').trim();
    if(n&&!cfg.tiposDoc.includes(d.docTipo)&&!(orig&&orig.docTipo===d.docTipo))throw new Error('Tipo de documento inválido.');
    const op=opcionais(d,cfg,orig);let tipo=n?d.docTipo:'',num=n;
    if(!num&&op.docsExtra){const p=op.docsExtra.shift();tipo=p.tipo;num=p.num;if(!op.docsExtra.length)op.docsExtra=undefined}
    return{texto,categoria:d.categoria,status:d.status,docTipo:tipo,docNum:num,...op};
  }
  // Altera a configuração e registra no log o evento próprio da mudança.
  async function mudarCfg(f,evento,dados){const c=await getConfig();for(const x of['agenda','justificativas','jornadaDia'])c[x]={...(c[x]||{})};f(c);await store.put('config',c);await log(evento,dados);return c}
  function conferirHora(d,ref){
    if(d.horaExec&&ref===dayKey(now())&&d.horaExec>hora(new Date(now()).toISOString()))throw new Error('A hora de execução ainda não chegou. Confira o horário.');
  }
  async function criar(d){
    const cfg=await getConfig(),t0=now(),hoje=dayKey(t0),ref=d.diaRef||hoje;
    if(ref>hoje)throw new Error('Data futura não permitida.');
    await checkOpen(ref);
    if(await store.get('config','ausencia-'+ref))throw new Error('O dia '+brDate(ref)+' está marcado como ausência. Remova a ausência antes de registrar atividades.');
    conferirHora(d,ref);
    const a=semVazios({...await clean(d,cfg),id:await nextId(),diaRef:ref,criadoEm:new Date(t0).toISOString(),retroativo:hoje>ref,rotinaId:d.rotinaId||undefined});
    const prev=cfg.agenda&&cfg.agenda[ref];if(prev)await mudarCfg(c=>{delete c.agenda[ref]},'dia.previsao',{dia:ref,motivo:null});
    await store.put('activities',a);await log('atividade.criar',{id:a.id,diaRef:ref,retroativo:a.retroativo});await mark(ref);return a;
  }
  async function editar(id,p){
    const a=await store.get('activities',id);if(!a)throw new Error('Atividade inexistente.');
    await checkOpen(a.diaRef);
    conferirHora({...a,...p},a.diaRef);
    const n=semVazios({...a,...await clean({...a,...p},await getConfig(),a)});
    const campos=[...new Set([...Object.keys(n),...Object.keys(a)])].filter(k=>JSON.stringify(n[k])!==JSON.stringify(a[k])).sort();
    if(!campos.length)return a;
    // Cada edição guarda a versão anterior inteira; "edicoes" entra na atividade e as versões entram no fechamento do dia.
    n.edicoes=(a.edicoes||0)+1;
    const v=(await store.get('config','versoes-'+id))||{id:'versoes-'+id,atividade:id,dia:a.diaRef,lista:[]};
    await store.lote([['activities',n],['config',{...v,lista:[...v.lista,{ate:new Date(now()).toISOString(),dados:a}]}]]);
    await log('atividade.editar',{id,campos,antes:await sha256(canon(a))});await mark(a.diaRef);return n;
  }
  // Pendência volta a ficar em aberto. Tarefa repetida não é reaberta lá: a próxima ocorrência já existe.
  function semBaixa(p){
    const n={...p,baixa:null,baixaEm:null,atividadeId:null,atualizadoEm:new Date(now()).toISOString()};
    if(p.eraLa&&!p.repete){n.status=p.eraLa;n.sujo=true;n.reaberta=true}
    delete n.eraLa;if(n.origem&&!n.noTarefas)n.sujo=true;return n;
  }
  async function excluir(id){
    const a=await store.get('activities',id);if(!a)throw new Error('Atividade inexistente.');
    await checkOpen(a.diaRef);
    // Atividade criada por baixa: a pendência volta a ficar em aberto, para não sumir das duas listas.
    const reabertas=(await store.all('pendings')).filter(p=>p.atividadeId===id);
    const evid=await apagarAtividade(a,reabertas.map(p=>['pendings',semBaixa(p)]));
    await log('atividade.excluir',{id,evidencias:evid.map(e=>({id:e.id,hash:e.hash})),reabertas:reabertas.map(p=>p.id)});await mark(a.diaRef);
    return{reabertas:reabertas.length,evidencias:evid.length};
  }
  async function apagarAtividade(a,extra=[]){
    const evid=await evDe(a.id);
    await store.lote([['activities',null,a.id],['config',null,'versoes-'+a.id],...evid.map(e=>['evidences',null,e.id]),...extra]);
    await apagarConteudo(evid);
    return evid;
  }
  const byTime=(x,y)=>x.criadoEm<y.criadoEm?-1:1;
  const listar=async k=>(await store.all('activities')).filter(a=>a.diaRef===k).sort(byTime);
  async function documentos(){
    const m={};
    (await store.all('activities')).sort(byTime).forEach(a=>new Set(docsTxt(a)).forEach(k=>(m[k]=m[k]||[]).push(a)));
    return m;
  }
  // ---- Etapa 4: pendências importadas do tarefas-app
  // "Ordem de Serviço 12" -> tipo "Ordem de Serviço", número "12"; vence o tipo mais longo.
  function separarDoc(ref,tipos){
    const s=String(ref||'').trim().replace(/\s+/g,' ');
    for(const t of[...tipos].sort((a,b)=>b.length-a.length)){
      if(semAcento(s).startsWith(semAcento(t)+' ')){
        const num=s.split(' ').slice(t.trim().split(/\s+/).length).join(' ');
        if(num)return{tipo:t,num};
      }
    }
    return null;
  }
  const PSTAT=['todo','doing','done'];
  const isDia=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
  function validarImport(o){
    const fatal=m=>({ok:false,erro:m});
    if(!o||typeof o!=='object'||Array.isArray(o))return fatal('O arquivo não é um JSON de backup válido.');
    if(o.app!=='tarefas-app')return fatal('O arquivo não é um backup do tarefas-app.');
    if(!Number.isInteger(o.schemaVersion)||o.schemaVersion<1)return fatal('Versão do backup inválida.');
    if(o.schemaVersion>1)return fatal('Backup de versão mais nova (v'+o.schemaVersion+'). Este registro lê a v1.');
    if(!Array.isArray(o.tasks))return fatal('Lista de tarefas ausente.');
    if(o.tasks.length>50000)return fatal('Lista acima do limite de 50.000 tarefas.');
    const cats=new Map((Array.isArray(o.categories)?o.categories:[]).filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string').map(c=>[c.id,c.name.trim()]));
    const items=[],erros=[],vistos=new Set(),fotosPorTarefa={};
    for(const f of (Array.isArray(o.photos)?o.photos:[])){if(f&&f.taskId&&typeof f.data==='string'){(fotosPorTarefa[f.taskId]=fotosPorTarefa[f.taskId]||[]).push({id:String(f.id),mime:f.mime||'image/jpeg',desc:f.desc||'',createdAt:f.createdAt||null,data:f.data})}}
    o.tasks.forEach((t,i)=>{
      const w='Tarefa '+(i+1)+': ';
      if(!t||typeof t!=='object'||typeof t.id!=='string'||!t.id||t.id.length>100){erros.push(w+'id ausente ou inválido.');return}
      if(vistos.has(t.id)){erros.push(w+'id repetido no arquivo.');return}
      vistos.add(t.id);
      if(typeof t.title!=='string'||!t.title.trim()){erros.push(w+'título ausente.');return}
      if(!PSTAT.includes(t.status)){erros.push(w+'status desconhecido.');return}
      if(t.dueDate!==null&&t.dueDate!==undefined&&!isDia(t.dueDate)){erros.push(w+'prazo inválido.');return}
      items.push({id:t.id,titulo:t.title.trim(),prazo:t.dueDate||null,status:t.status,categoria:(t.categoryId&&cats.get(t.categoryId))||null,excluida:!!t.deletedAt,alta:t.priority>=3,repete:!!t.recurrence,checklist:(Array.isArray(t.subtasks)?t.subtasks:[]).filter(x=>x&&typeof x.id==='string').map(x=>({id:x.id,titulo:String(x.title||'').trim(),feito:!!x.done||t.status==='done'})),fotos:fotosPorTarefa[t.id]||[]});
    });
    return{ok:true,items,erros,total:o.tasks.length,exportadoEm:typeof o.exportedAt==='string'?o.exportedAt:null};
  }
  // direto = lido do banco do Tarefas-App neste navegador: sem arquivo, sem fotos e sem registro no log quando nada muda.
  async function importarPendencias(o,hash,direto=false){
    const r=validarImport(o);
    if(!r.ok){await log('pendencias.rejeitar',{erro:r.erro.slice(0,120)});throw new Error(r.erro)}
    const ref=await store.get('config','origem-pend');
    if(!direto&&ref&&r.exportadoEm&&r.exportadoEm<ref.exportadoEm){
      await log('pendencias.rejeitar',{erro:'backup mais antigo'});
      throw new Error('Este backup é mais antigo que o último importado ('+ref.exportadoEm.replace('T',' ').slice(0,16)+' UTC). Exporte de novo no Tarefas-App.');
    }
    const cats=(await getConfig()).tarefasCats,todas=new Map((await store.all('pendings')).map(p=>[p.id,p]));
    const agora=new Date(now()).toISOString(),c={novas:0,atualizadas:0,inalteradas:0,excluidas:0,foraDoFiltro:0,concluidasNaOrigem:0},ops=[];
    for(const it of r.items){
      const cur=todas.get(it.id),dentro=!Array.isArray(cats)||(cur&&cur.origem)||cats.includes(it.categoria||'');
      if(!dentro&&!it.excluida){c.foraDoFiltro++;if(cur&&!cur.excluida&&!cur.baixa){ops.push(['pendings',{...cur,excluida:true,atualizadoEm:agora}]);c.atualizadas++}continue}
      if(it.excluida){
        if(cur&&!cur.excluida){ops.push(['pendings',{...cur,excluida:true,sujo:undefined,atualizadoEm:agora}]);c.atualizadas++}
        else c.excluidas++;
        continue;
      }
      if(!cur){
        // Tarefa concluída lá há muito tempo não interessa ao registro.
        if(direto&&it.status==='done'){c.concluidasNaOrigem++;continue}
        ops.push(['pendings',{id:it.id,titulo:it.titulo,prazo:it.prazo,status:it.status,categoria:it.categoria,checklist:it.checklist,fotos:direto?[]:await guardarFotos(it.fotos),excluida:false,importadoEm:agora,atualizadoEm:agora,baixa:null,baixaEm:null,...(it.alta?{alta:true}:{}),...(it.repete?{repete:true}:{})}]);
        c.novas++;if(it.status==='done')c.concluidasNaOrigem++;continue;
      }
      const n={...cur,titulo:it.titulo,prazo:it.prazo,status:it.status,categoria:it.categoria||(cur.origem?cur.categoria:null),excluida:false,checklist:it.checklist,fotos:direto?cur.fotos||[]:await guardarFotos(it.fotos),noTarefas:true};
      if(it.alta)n.alta=true;else delete n.alta;if(it.repete)n.repete=true;else delete n.repete;
      if(cur.excluir)n.excluida=true;
      if(cur.sujo){
        // A mudança feita aqui vale até chegar lá. Concluir lá vence, salvo se foi reaberta aqui.
        const chegou=it.status===cur.status&&(!cur.origem||(it.titulo===cur.titulo&&it.prazo===cur.prazo))&&!cur.excluir;
        if(chegou||(it.status==='done'&&!cur.reaberta))for(const x of['sujo','reaberta','excluir'])delete n[x];
        else{n.status=cur.status;if(cur.origem){n.titulo=cur.titulo;n.prazo=cur.prazo}}
      }
      if(['titulo','prazo','status','categoria','excluida','alta','repete','sujo'].some(k=>n[k]!==cur[k])||JSON.stringify(n.checklist)!==JSON.stringify(cur.checklist)||JSON.stringify(n.fotos)!==JSON.stringify(cur.fotos)){n.atualizadoEm=agora;ops.push(['pendings',n]);c.atualizadas++}
      else c.inalteradas++;
    }
    if(ops.length)await store.lote(ops);
    if(!direto&&r.exportadoEm)await store.put('config',{id:'origem-pend',exportadoEm:r.exportadoEm});
    if(!direto||ops.length)await log('pendencias.importar',{...c,arquivoHash:hash,total:r.total,invalidas:r.erros.length,...(direto?{direto:true}:{})});
    if(!direto||ops.length)await flush();
    return{...c,total:r.total,erros:r.erros};
  }
  // Concluída no Tarefas-App sai das abertas e do e-mail; ainda pode ser registrada aqui como atividade.
  const pendente=p=>!p.excluida&&!p.baixa&&p.status!=='done';
  const prazoKey=p=>p.prazo||'9999-12-31';
  // ---- Pendências criadas aqui
  const novoId=()=>globalThis.crypto.randomUUID();
  function limparPend(d,cfg){
    const titulo=String(d.titulo||'').trim().replace(/\s+/g,' ');if(!titulo)throw new Error('Escreva a pendência.');
    if(titulo.length>200)throw new Error('Use no máximo 200 caracteres na pendência.');
    const prazo=d.prazo||null;if(prazo&&!isDia(prazo))throw new Error('Prazo inválido.');
    let docRef=null;if(String(d.docRef||'').trim()){const x=separarDoc(String(d.docRef).trim().replace(/\s+/g,' '),cfg.tiposDoc);if(!x)throw new Error('Use o formato TIPO NÚMERO no documento, como RO 353 (tipos: '+cfg.tiposDoc.join(', ')+').');docRef=x.tipo+' '+x.num}
    return{titulo,prazo,docRef,categoria:cfg.categorias.includes(d.categoria)?d.categoria:null,alta:d.alta?true:undefined};
  }
  async function criarPendencia(d,origem='registro',extra={}){
    const cfg=await getConfig(),t=new Date(now()).toISOString();
    const p=semVazios({...limparPend(d,cfg),...extra,id:novoId(),status:d.status==='doing'?'doing':'todo',checklist:[],fotos:[],excluida:false,importadoEm:t,atualizadoEm:t,origem,sujo:true});
    for(const k of['prazo','docRef','categoria','baixa','baixaEm'])if(p[k]===undefined)p[k]=null;
    await store.put('pendings',p);await log('pendencia.criar',{id:p.id,origem});await flush();return p;
  }
  async function mudarPend(id,f,evento){
    const p=await store.get('pendings',id);if(!p||p.excluida)throw new Error('Pendência inexistente.');
    if(p.baixa)throw new Error('Já tem baixa em '+brDate(p.baixa)+'.');
    const n={...p};f(n);n.atualizadoEm=new Date(now()).toISOString();for(const k in n)if(n[k]===undefined)delete n[k];
    await store.put('pendings',n);await log(evento,{id});await flush();return n;
  }
  const soDaqui=p=>{if(!p.origem)throw new Error('Esta pendência nasceu no Tarefas-App: altere lá.')};
  const editarPendencia=async(id,d)=>{const cfg=await getConfig();return mudarPend(id,p=>{soDaqui(p);Object.assign(p,limparPend(d,cfg));p.sujo=true},'pendencia.editar')};
  const moverPendencia=(id,status)=>{if(!['todo','doing'].includes(status))throw new Error('Situação inválida.');return mudarPend(id,p=>{if(p.status===status)return;if(p.status==='done')p.reaberta=true;p.status=status;p.sujo=true},'pendencia.mover')};
  const excluirPendencia=id=>mudarPend(id,p=>{soDaqui(p);p.excluida=true;if(p.noTarefas){p.excluir=true;p.sujo=true}else delete p.sujo},'pendencia.excluir');
  // Ao fechar o dia, cada atividade não concluída vira pendência, uma vez só e sem repetir título já em aberto.
  async function pendenciasDoDia(k){
    const todas=await store.all('pendings'),abertas=new Set(todas.filter(pendente).map(p=>semAcento(p.titulo)));
    for(const a of await listar(k)){
      if(a.status==='Concluída'||todas.some(p=>p.atividadeOrigem===a.id))continue;
      const titulo=a.texto.replace(/\s+/g,' ').trim(),t=titulo.length>200?titulo.slice(0,197)+'...':titulo;if(abertas.has(semAcento(t)))continue;
      abertas.add(semAcento(t));await criarPendencia({titulo:t,categoria:a.categoria,status:a.status==='Em andamento'?'doing':'todo',docRef:docsTxt(a)[0]||'',alta:a.prioridade==='Alta'},'atividade',{atividadeOrigem:a.id,diaOrigem:k});
    }
  }
  // ---- Ida para o Tarefas-App. "saidaTarefas" é pura: a tela a usa dentro da transação do banco dele.
  const somaD=(k,n)=>new Date(Date.parse(k+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
  // Próxima ocorrência: mesma regra do Tarefas-App (conta a partir da maior data entre a conclusão e o prazo).
  function proximaData(r,C,P){
    const B=C>P?C:P,md=(y,m,d)=>y+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0');
    if(r.type==='daily')return somaD(B,1);if(r.type==='interval')return somaD(B,r.n);
    if(r.type==='weekly')for(let i=1;i<=7;i++){const x=somaD(B,i);if(r.weekdays.includes(semana(x)))return x}
    let[y,m]=B.split('-').map(Number);
    for(let k=0;k<30;k++){const c=r.type==='monthly'?md(y,m,r.monthDay):md(y,r.month,r.day);if(c>B)return c;if(r.type==='monthly'){if(++m>12){m=1;y++}}else y++}
    return null;
  }
  function saidaTarefas(pend,tasks,cats){
    const agora=new Date(now()).toISOString(),hoje=dayKey(now()),por=new Map(tasks.map(t=>[t.id,t])),puts=[],feitos=[];
    const conclui=(t,p)=>({...t,status:'done',completedAt:p.baixaEm||agora,completedDate:p.baixa||hoje,updatedAt:agora});
    for(const p of pend){
      if(!p.sujo)continue;const t=por.get(p.id);
      if(!t){
        feitos.push(p.id);if(p.excluida||p.excluir||p.noTarefas)continue;
        const c=p.categoria&&cats.find(x=>semAcento(x.name)===semAcento(p.categoria)),n={id:p.id,title:p.titulo,local:'',notes:p.docRef||'',priority:p.alta?3:2,status:p.status,dueDate:p.prazo||null,dueTime:null,categoryId:c?c.id:null,tags:['registro'],subtasks:[],recurrence:null,seriesId:null,noteId:null,archivedAt:null,completedAt:null,completedDate:null,deletedAt:null,order:now(),createdAt:p.importadoEm,updatedAt:agora};
        puts.push(p.status==='done'?conclui(n,p):n);continue;
      }
      feitos.push(p.id);if(t.deletedAt)continue;
      if(p.excluir){puts.push({...t,deletedAt:agora,updatedAt:agora});continue}
      let n={...t};
      if(p.origem){n.title=p.titulo;n.dueDate=p.prazo||null;if(!n.dueDate){n.dueTime=null;if(n.recurrence){n.dueDate=t.dueDate;n.dueTime=t.dueTime}}}
      if(p.status==='done'&&t.status!=='done'){
        n=conclui(n,p);
        const irmao=t.seriesId&&tasks.some(x=>x.seriesId===t.seriesId&&x.id!==t.id&&!x.deletedAt&&x.status!=='done');
        if(t.recurrence&&t.dueDate&&!irmao)puts.push({...t,id:novoId(),status:'todo',dueDate:proximaData(t.recurrence,n.completedDate,t.dueDate),subtasks:(t.subtasks||[]).map(x=>({id:novoId(),title:x.title,done:false})),archivedAt:null,order:now(),createdAt:agora,updatedAt:agora,completedAt:null,completedDate:null,deletedAt:null});
      }else if(p.status!=='done'&&t.status!==p.status&&!(t.status==='done'&&t.recurrence)){n.status=p.status;n.completedAt=n.completedDate=n.archivedAt=null}
      if(JSON.stringify(n)!==JSON.stringify(t)){n.updatedAt=agora;puts.push(n)}
    }
    return{puts,feitos};
  }
  // "enviadas" traz a versão lida antes do envio: se a pendência mudou nesse meio tempo, continua marcada para enviar.
  async function confirmarSaida(enviadas){
    const ops=[];for(const e of enviadas){const p=await store.get('pendings',e.id);if(!p||p.atualizadoEm!==e.atualizadoEm)continue;const n={...p,noTarefas:true};delete n.sujo;delete n.reaberta;delete n.excluir;ops.push(['pendings',n])}
    if(ops.length){await store.lote(ops);await log('pendencias.enviar',{total:ops.length})}
    return ops.length;
  }
  const paraEnviar=async()=>(await store.all('pendings')).filter(p=>p.sujo);
  // Arquivo de pedidos, para quando os dois apps não estão no mesmo navegador. O Tarefas-App aplica cada um com as regras dele.
  async function pedidosTarefas(){
    const l=await paraEnviar();if(!l.length)throw new Error('Não há mudança para levar ao Tarefas-App.');
    await log('pendencias.arquivo',{total:l.length});
    return{app:'registro-trabalhos',tipo:'pedidos',versao:1,geradoEm:new Date(now()).toISOString(),pedidos:l.filter(p=>p.noTarefas||p.origem&&!p.excluida||!p.origem).map(p=>({id:p.id,excluir:!!p.excluir,nova:!!p.origem&&!p.noTarefas,daqui:!!p.origem,titulo:p.titulo,prazo:p.prazo||null,status:p.status,reaberta:!!p.reaberta,concluidaEm:p.status==='done'?p.baixa||dayKey(now()):null,categoria:p.categoria||null,documento:p.docRef||null,alta:!!p.alta}))};
  }
  // ---- Resumo para o Azure Den: números, situação do dia e as cinco pendências mais próximas
  async function resumoDen(){
    const s=await lerSituacoes(),h=s.hoje,x=s.de(h),pe=await pendencias(),at=await diasPendentes(),pz={};
    for(const p of pe)if(p.prazo&&p.prazo<=somaD(h,7)){const k=p.prazo<h?'antes':p.prazo;pz[k]=(pz[k]||0)+1}
    return{dia:h,n:x.n,sit:x.sit,abertos:at.abertos.length,semEnvio:at.naoEnviados.length+(x.sit==='fechado'&&x.n?1:0),pend:pz,lista:pe.filter(p=>p.prazo&&p.prazo<=somaD(h,7)).slice(0,5).map(p=>[p.prazo,p.titulo.slice(0,60)])};
  }
  async function pendencias(){return(await store.all('pendings')).filter(pendente).sort((a,b)=>prazoKey(a)<prazoKey(b)?-1:prazoKey(a)>prazoKey(b)?1:a.titulo.localeCompare(b.titulo,'pt-BR'))}
  async function pendenciasTodas(){return store.all('pendings')}
  async function baixar(id,dia,concluirLa=false){
    const p=await store.get('pendings',id);
    if(!p)throw new Error('Pendência inexistente.');
    if(p.excluida)throw new Error('Tarefa excluída na origem: não há baixa a registrar.');
    if(p.baixa)throw new Error('Já tem baixa em '+brDate(p.baixa)+'.');
    const d=dia||dayKey(now());
    if(!isDia(d))throw new Error('Data inválida.');
    if(d>dayKey(now()))throw new Error('Baixa futura não permitida.');
    await checkOpen(d);
    // A baixa registra a tarefa como atividade concluída no dia da baixa.
    const cfg=await getConfig();
    const categoria=p.categoria&&cfg.categorias.includes(p.categoria)?p.categoria:(cfg.categorias.includes('Outros')?'Outros':cfg.categorias[0]);
    const doc=separarDoc(p.docRef,cfg.tiposDoc)||{tipo:'',num:''};
    const ativ=await criar({texto:p.titulo,categoria,status:'Concluída',docTipo:doc.tipo,docNum:doc.num,diaRef:d});
    const n={...p,baixa:d,baixaEm:new Date(now()).toISOString(),atividadeId:ativ.id,atualizadoEm:new Date(now()).toISOString()};
    if(concluirLa&&p.status!=='done')Object.assign(n,{status:'done',sujo:true,eraLa:p.status});else if(p.origem&&!p.noTarefas&&!concluirLa)delete n.sujo;
    await store.put('pendings',n);await log('pendencia.baixar',{id,dia:d,atividade:ativ.id});await flush();return n;
  }
  async function desfazerBaixa(id){
    const p=await store.get('pendings',id);
    if(!p||!p.baixa)throw new Error('Pendência sem baixa.');
    await checkOpen(p.baixa);
    const n=semBaixa(p);
    const a=p.atividadeId&&await store.get('activities',p.atividadeId);
    const evid=a?await apagarAtividade(a,[['pendings',n]]):[];
    if(!a)await store.put('pendings',n);
    await log('pendencia.desfazer',{id,dia:p.baixa,atividade:a?a.id:null,evidencias:evid.map(e=>({id:e.id,hash:e.hash}))});await mark(p.baixa);return n;
  }
  // ---- Etapa 5: selagem, retificação, e-mail e dossiê
  const escH=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dataHora=iso=>new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const AUS=['Feriado','Férias','Folga','Banco de horas','Compensação de horas','Atestado médico','Atestado de acompanhante','Declaração de comparecimento','Curso ou treinamento externo','Outro'];
  // Motivos ligados à saúde: fora do app aparecem só como ausência justificada (LGPD, art. 5º, II).
  const RESERVADO=new Set(['Atestado médico','Atestado de acompanhante','Declaração de comparecimento']);
  const motivoPublico=m=>RESERVADO.has(m)?'Ausência justificada':m;
  async function ultimoSelado(){const d=await store.all('days');return d.length?d.map(x=>x.day).sort().pop():null}
  const porDia=l=>{const m=new Map();for(const x of l){if(!m.has(x.diaRef))m.set(x.diaRef,[]);m.get(x.diaRef).push(x)}return m};
  const contextoItens=async()=>({atv:porDia(await store.all('activities')),evi:porDia(await store.all('evidences'))});
  // Selos a partir da v1.5 também cobrem a ausência e o retrato do e-mail. "modelo" é a lista de itens de um selo
  // existente: selos antigos, sem esses itens, continuam conferindo pela regra em que foram feitos.
  async function itensDoDia(k,modelo,ctx){
    ctx=ctx||await contextoItens();
    const hs=[],cobre=p=>!modelo||modelo.some(i=>i.startsWith(p));
    for(const a of ctx.atv.get(k)||[])hs.push(await sha256(canon(a)));
    for(const e of ctx.evi.get(k)||[]){hs.push(e.hash);if(e.legenda&&cobre('legenda:'))hs.push('legenda:'+await sha256(canon({id:e.id,atividade:e.atividade,nome:e.nome,legenda:e.legenda})))}
    for(const[p,id] of[['ausencia:','ausencia-'+k],['retrato:','retrato-'+k],['parcial:','parcial-'+k]]){
      if(!cobre(p))continue;
      const o=await store.get('config',id);if(o)hs.push(p+await sha256(canon(o)));
    }
    if(cobre('versoes:'))for(const a of ctx.atv.get(k)||[])if(a.edicoes){const o=await store.get('config','versoes-'+a.id);hs.push('versoes:'+(o?await sha256(canon(o)):'ausente'))}
    return hs.sort();
  }
  // Retrato: pendências e baixas como estavam na selagem, para o e-mail não mudar depois.
  async function tirarRetrato(k){
    const bai=(await store.all('pendings')).filter(p=>p.baixa===k&&!p.excluida&&!p.atividadeId);
    await store.put('config',{id:'retrato-'+k,dia:k,pendencias:(await pendencias()).map(p=>({titulo:p.titulo,prazo:p.prazo||null,status:p.status})),baixas:bai.map(p=>({titulo:p.titulo,baixa:p.baixa}))});
  }
  async function diasAbertos(){
    const sel=new Set((await store.all('days')).map(d=>d.day)),primeiro={};
    for(const a of await store.all('activities')){
      if(sel.has(a.diaRef))continue;
      if(!primeiro[a.diaRef]||a.criadoEm<primeiro[a.diaRef])primeiro[a.diaRef]=a.criadoEm;
    }
    const lim=now()-864e5;
    return Object.keys(primeiro).filter(k=>Date.parse(primeiro[k])<lim).sort();
  }
  async function selar(k,lote){
    const hoje=dayKey(now()),ap=await store.get('config','aparelho');
    if(ap&&!ap.principal)throw new Error('Este aparelho não fecha dias. Feche no aparelho principal.');
    if(!isDia(k))throw new Error('Data inválida.');
    if(k>hoje)throw new Error('Não é possível fechar dia futuro.');
    if(await store.get('days',k))throw new Error('Dia já fechado.');
    const u=await ultimoSelado();
    if(u&&k<u)throw new Error('Dia '+brDate(k)+' é anterior ao último dia fechado ('+brDate(u)+'): use retificação.');
    const n=(await store.all('activities')).filter(x=>x.diaRef===k).length;
    if(!n&&!(await store.get('config','ausencia-'+k)))throw new Error('Registre uma atividade ou a ausência antes de fechar.');
    const selados=new Set((await store.all('days')).map(d=>d.day));
    const pendAnt=[...new Set([...(await store.all('activities')).map(x=>x.diaRef),...(await store.all('config')).filter(c=>String(c.id).startsWith('ausencia-')).map(c=>c.dia),...Object.keys((await getConfig()).agenda)])].filter(x=>x<k&&(!u||x>u)&&!selados.has(x)).sort();
    if(pendAnt.length)throw new Error('Feche o dia '+brDate(pendAnt[0])+' antes: dias anteriores abertos ficariam travados para sempre.');
    await pendenciasDoDia(k);
    await tirarRetrato(k);
    const items=await itensDoDia(k),prev=u?(await store.get('days',u)).seal:'',at=new Date(now()).toISOString();
    const seal=await sealOf(prev,k,items,at);
    await store.put('days',{id:k,day:k,items,at,prev,seal,...(lote?{lote}:{})});
    await log('dia.selar',{dia:k,itens:items.length,seal:seal.slice(0,16)});
    await mark(k);return seal;
  }
  // ---- Fechamento em sequência: do dia aberto mais antigo até k, num passo só
  async function planoFechamento(k){
    const cfg=await getConfig(),s=await lerSituacoes(),u=await ultimoSelado(),dias=[],vazios=[];
    const ini=u?maisDias(u,1):s.comRegistro.concat(Object.keys(cfg.agenda)).filter(x=>x<=k).sort()[0]||k;
    for(let d=ini;d<=k;d=maisDias(d,1)){
      const x=s.de(d);
      if(x.n||x.sit==='ausente'||(x.sit==='previsto'))dias.push({dia:d,atividades:x.n,motivo:x.n?null:x.motivo});
      else if(d<k&&x.util&&!x.justificativa)vazios.push(d);
    }
    return{dias,vazios:vazios.slice(-60)};
  }
  async function fecharAte(k,just={}){
    if(!isDia(k)||k>dayKey(now()))throw new Error('Não é possível fechar dia futuro.');
    const p=await planoFechamento(k);
    if(!p.dias.length||p.dias[p.dias.length-1].dia!==k)throw new Error('Registre uma atividade ou a ausência antes de fechar.');
    for(const d of p.vazios)if(String(just[d]||'').trim())await justificar(d,just[d]);
    const lote=new Date(now()).toISOString(),feitos=[];
    for(const d of p.dias){
      const cfg=await getConfig(),m=cfg.agenda[d.dia];
      if(m){
        if(!d.atividades&&!await store.get('config','ausencia-'+d.dia)){await store.put('config',{id:'ausencia-'+d.dia,dia:d.dia,motivo:m,prevista:true});await log('dia.ausencia',{dia:d.dia,motivo:m,prevista:true})}
        await mudarCfg(c=>{delete c.agenda[d.dia]},'dia.previsao',{dia:d.dia,motivo:null,cumprida:!d.atividades});
      }
      await selar(d.dia,lote);feitos.push(d.dia);
    }
    try{await backupNaPasta(false)}catch(e){await log('backup.falha',{erro:String(e.message).slice(0,120)})}
    return feitos;
  }
  const PRAZO=10*60000;
  // Até quando o último fechamento pode ser desfeito; null quando não pode mais.
  async function prazoDesfazer(k){
    const d=await store.get('days',k);if(!d||k!==await ultimoSelado())return null;
    const fim=Date.parse(d.at)+PRAZO;if(now()>=fim)return null;
    const grupo=(await store.all('days')).filter(x=>x.day===k||(d.lote&&x.lote===d.lote)).map(x=>x.day).sort();
    for(const g of grupo)if(await store.get('config','envio-'+g))return null;
    return{fim:new Date(fim).toISOString(),dias:grupo};
  }
  async function desfazerFechamento(k){
    const p=await prazoDesfazer(k);
    if(!p)throw new Error('O fechamento só pode ser desfeito por 10 minutos, no último dia fechado e antes de marcar o envio.');
    const set=new Set(p.dias),ids=new Set((await store.all('activities')).filter(a=>set.has(a.diaRef)).map(a=>a.id));
    if((await store.all('activities')).some(a=>a.retificaId&&ids.has(a.retificaId)&&!set.has(a.diaRef)))throw new Error('Já existe retificação de um registro deste fechamento. Ele não pode mais ser desfeito.');
    for(const d of p.dias)if(await store.get('config','ausencia-anulada-'+d))throw new Error('A ausência de '+brDate(d)+' já foi corrigida. O fechamento não pode mais ser desfeito.');
    const ops=[],cods=[],volta={};
    for(const d of[...p.dias].reverse()){
      const x=await store.get('days',d);cods.push(x.seal.slice(0,16));
      ops.push(['days',null,d],['config',null,'retrato-'+d]);
      const au=await store.get('config','ausencia-'+d);if(au){ops.push(['config',null,'ausencia-'+d]);if(au.prevista)volta[d]=au.motivo}
    }
    // As pendências que o fechamento criou saem junto, se ninguém mexeu nelas.
    for(const q of await store.all('pendings'))if(q.origem==='atividade'&&set.has(q.diaOrigem)&&!q.baixa&&!q.excluida&&q.atualizadoEm===q.importadoEm){
      if(!q.noTarefas)ops.push(['pendings',null,q.id]);
      else{const n={...q,excluida:true,excluir:true,sujo:true};delete n.atividadeOrigem;ops.push(['pendings',n])}
    }
    await store.lote(ops);await log('dia.reabrir',{dias:p.dias,selos:cods});
    if(Object.keys(volta).length)await mudarCfg(c=>Object.assign(c.agenda,volta),'dia.previsao',{dias:Object.keys(volta).length,restaurada:true});
    for(const d of p.dias)st.pend.add(d);await fila();await flush();return p.dias;
  }
  // ---- Dia de trabalho sem registro: justificativa com data, sem reabrir nada
  async function justificar(k,texto){
    const t=String(texto||'').trim();if(!isDia(k)||k>=dayKey(now()))throw new Error('Só dias passados podem ser justificados.');
    if(t.length>300)throw new Error('Justificativa acima de 300 caracteres.');
    if((await listar(k)).length||await store.get('config','ausencia-'+k))throw new Error('O dia '+brDate(k)+' já tem registro.');
    if(!t)throw new Error('Escreva a justificativa.');
    await mudarCfg(c=>{c.justificativas[k]={texto:t,em:new Date(now()).toISOString()}},'dia.justificar',{dia:k,hash:await sha256(t)});await flush();
  }
  // ---- Ausências previstas: férias por período, inclusive datas futuras. Só viram ausência quando você fecha.
  async function preverAusencia(de,ate,motivo,todos=false){
    if(!isDia(de)||!isDia(ate)||ate<de)throw new Error('Período inválido: confira as datas.');
    if(!AUS.includes(motivo))throw new Error('Motivo de ausência inválido.');
    if(diffDias(de,ate)>365)throw new Error('Período acima de um ano.');
    const cfg=await getConfig(),u=await ultimoSelado(),s=await lerSituacoes(),ok=[],fora=[];
    for(let d=de;d<=ate;d=maisDias(d,1)){
      const x=s.de(d);
      if(!todos&&!(jornadaPara(d,cfg)&&!feriado(d)))continue;
      if((u&&d<=u)||x.n||x.sit==='ausente')fora.push(d);else ok.push(d);
    }
    if(!ok.length)throw new Error(fora.length?'Nenhum dia livre no período: eles já têm registro ou são anteriores ao último dia fechado.':'O período não tem dia de trabalho.');
    await mudarCfg(c=>ok.forEach(d=>{c.agenda[d]=motivo}),'dia.previsao',{de,ate,motivo,dias:ok.length});await flush();
    return{dias:ok,fora};
  }
  async function retirarPrevisao(dias){await mudarCfg(c=>dias.forEach(d=>{delete c.agenda[d]}),'dia.previsao',{dias:dias.length,motivo:null});await flush()}
  async function ausenciaParcial(k,p){
    await checkOpen(k);if(k>dayKey(now()))throw new Error('Data futura não permitida.');
    if(p===null){await store.del('config','parcial-'+k);await log('dia.parcial',{dia:k,motivo:null});await mark(k);return}
    if(!AUS.includes(p.motivo))throw new Error('Motivo de ausência inválido.');
    if(!HORA.test(p.de)||!HORA.test(p.ate)||p.ate<=p.de)throw new Error('Confira o horário da ausência: o fim precisa ser depois do início.');
    if(await store.get('config','ausencia-'+k))throw new Error('O dia já está marcado como ausência inteira.');
    await store.put('config',{id:'parcial-'+k,dia:k,motivo:p.motivo,de:p.de,ate:p.ate});await log('dia.parcial',{dia:k,motivo:p.motivo});await mark(k);
  }
  async function ajustarJornada(k,j){
    if(!isDia(k))throw new Error('Data inválida.');await checkOpen(k);
    const t=String(j||'').trim();if(t&&!JOR.test(t))throw new Error('Jornada inválida. Use o formato 08x17 ou 08x17:30.');
    await mudarCfg(c=>{if(j===null)delete c.jornadaDia[k];else c.jornadaDia[k]=t},'dia.jornada',{dia:k,jornada:j===null?null:t});await flush();
  }
  async function salvarJornada(desde,dias){
    if(!isDia(desde)&&desde!=='0000-00-00')throw new Error('Informe a data em que a jornada começa a valer.');
    if(!Array.isArray(dias)||dias.length!==7||dias.some(x=>x&&!JOR.test(x)))throw new Error('Jornada inválida. Use o formato 08x17 ou 08x17:30, ou deixe vazio no dia sem jornada.');
    const c=await getConfig();return setConfig({jornadas:[...c.jornadas.filter(x=>x.desde!==desde),{desde,dias}].sort((a,b)=>a.desde<b.desde?-1:1)});
  }
  async function retirarJornada(desde){
    if(!isDia(desde)||desde<=dayKey(now()))throw new Error('Só uma jornada que ainda não começou pode ser retirada.');
    return setConfig({jornadas:(await getConfig()).jornadas.filter(x=>x.desde!==desde)});
  }
  async function retificar(origemId,d){
    const motivoRet=String(d.motivoRet||'').trim();if(!motivoRet)throw new Error('Escreva o motivo da retificação.');
    if(motivoRet.length>300)throw new Error('Motivo acima de 300 caracteres.');
    const o=await store.get('activities',origemId);
    if(!o)throw new Error('Atividade inexistente.');
    if(!(await store.get('days',o.diaRef)))throw new Error('Retificação só se aplica a registro fechado. Em dia aberto, use editar.');
    const hoje=dayKey(now());
    if(await store.get('days',hoje))throw new Error('Hoje já está fechado: a retificação entra no próximo dia aberto.');
    const a=semVazios({...await clean(d,await getConfig(),o),id:await nextId(),diaRef:hoje,criadoEm:new Date(now()).toISOString(),retroativo:false,retificaId:origemId,motivoRet});
    await store.put('activities',a);await log('atividade.retificar',{id:a.id,origem:origemId});await mark(hoje);return a;
  }
  async function ausencia(k,motivo){
    if(!isDia(k))throw new Error('Data inválida.');
    if(motivo!==null&&!AUS.includes(motivo))throw new Error('Motivo de ausência inválido.');
    if(k>dayKey(now()))throw new Error('Data futura não permitida.');
    await checkOpen(k);
    if(motivo===null){
      const c=await getConfig();if(c.agenda[k])await mudarCfg(x=>{delete x.agenda[k]},'dia.previsao',{dia:k,motivo:null});
      await store.del('config','ausencia-'+k);
      await log('dia.ausencia',{dia:k,motivo:null});await mark(k);return;
    }
    if((await listar(k)).length)throw new Error('Dia com atividades não pode ser marcado como ausência.');
    const antes=await store.get('config','ausencia-'+k);
    await store.put('config',{id:'ausencia-'+k,dia:k,motivo});
    let seal;
    try{
      const antes2=(await planoFechamento(k)).dias.filter(d=>d.dia<k);
      if(antes2.length&&antes2.every(d=>!d.atividades)){await fecharAte(k);seal=(await store.get('days',k)).seal}else seal=await selar(k);
    }catch(e){
      // A marcação e a selagem valem juntas: se o dia não pôde ser selado, a marcação é desfeita.
      if(!await store.get('days',k)){if(antes)await store.put('config',antes);else await store.del('config','ausencia-'+k)}
      throw e;
    }
    await log('dia.ausencia',{dia:k,motivo});
    if((await getConfig()).agenda[k])await mudarCfg(x=>{delete x.agenda[k]},'dia.previsao',{dia:k,motivo:null,cumprida:true});
    return seal;
  }
  async function marcarEnviado(k,op){
    if(!(await store.get('days',k)))throw new Error('Feche o dia antes de marcar como enviado.');
    const o=op?await emailDoDia(k,op):null,an=new Set(op&&op.anexos||[]);
    // Guarda o que o app gerou para o envio, e não o que foi mudado depois no Outlook.
    await store.put('config',{id:'envio-'+k,dia:k,enviadoEm:new Date(now()).toISOString(),...(o?{formato:o.formato,texto:o.texto,anexos:o.evidencias.filter(e=>an.has(e.id)).map(e=>e.arquivo)}:{})});
    await log('dia.enviado',{dia:k});await mark(k);
  }
  async function dispensarEnvio(k,sim=true){
    const d=await store.get('days',k);if(!d)throw new Error('Feche o dia antes.');
    if(sim&&await store.get('config','envio-'+k))throw new Error('O e-mail deste dia já está marcado como enviado.');
    await store.put('config',{id:'semenvio-'+k,dia:k,selo:sim?d.seal:null,em:new Date(now()).toISOString()});
    await log('dia.semenvio',{dia:k,dispensado:!!sim});await mark(k);
  }
  async function registroDoDia(k){
    const sealed=await store.get('days',k);
    const acts=await listar(k);
    const ev=(await store.all('evidences')).filter(e=>e.diaRef===k).sort(byTime);
    const aus=(await store.get('config','ausencia-'+k))||null;
    const envio=(await store.get('config','envio-'+k))||null;
    const bai=(await store.all('pendings')).filter(p=>p.baixa===k);
    const sd=await store.get('config','semenvio-'+k),dispensado=sealed&&!envio&&sd&&sd.selo===sealed.seal?sd:null;
    return{dia:k,sealed:sealed||null,acts,ev,aus,envio,dispensado,bai,cfg:await getConfig()};
  }
  // "08:12" ou "08:12 às 08:40", quando há duração.
  function periodo(a){
    const h=horaDe(a);if(!h)return'';
    if(!a.duracao||!a.horaExec)return h;
    const f=(+h.slice(0,2)*60+ +h.slice(3)+a.duracao)%1440;
    return h+' às '+String(Math.floor(f/60)).padStart(2,'0')+':'+String(f%60).padStart(2,'0');
  }
  // Local, pessoas, duração sem horário e prioridade alta. A observação interna nunca entra aqui.
  const complemento=a=>[a.local&&'Local: '+a.local,a.pessoas&&'Com: '+a.pessoas,a.duracao&&!a.horaExec&&'Duração: '+durTxt(a.duracao),a.prioridade==='Alta'&&'Prioridade alta'].filter(Boolean).join('. ');
  async function montarCorpo(k){
    const r=await registroDoDia(k);
    if(!r.sealed)throw new Error('Feche o dia antes de gerar o e-mail.');
    const hoje=dayKey(now()),ontem=dayKey(now()-864e5);
    const quando=k===hoje?'na data de hoje':k===ontem?'na data de ontem':'em '+brDate(k);
    const atividades=[];
    const anulada=await store.get('config','ausencia-anulada-'+k);const motivoAus=r.aus&&!r.acts.length&&!anulada?motivoPublico(r.aus.motivo):null;const par=await store.get('config','parcial-'+k);
    if(!motivoAus)for(const a of [...r.acts].sort(porHora)){
      let retif=null;
      if(a.retificaId){const o=await store.get('activities',a.retificaId);retif=o?brDate(o.diaRef).slice(0,5):'dia anterior';if(a.motivoRet)retif+=': '+a.motivoRet}
      atividades.push({hora:periodo(a),registro:(a.retroativo?dataHora(a.criadoEm).slice(0,5)+' ':'')+hora(a.criadoEm),retro:a.retroativo?dataHora(a.criadoEm).slice(0,5):'',texto:a.texto,comp:complemento(a),doc:docsTxt(a).join(', '),situacao:a.status,retif,categoria:a.categoria,id:a.id});
    }
    const foto=await store.get('config','retrato-'+k),pend=foto?foto.pendencias:await pendencias();
    const mod=r.cfg.modeloEmail||{saudacao:'Bom dia.',abertura:'Segue atividades realizadas {quando}.',assinatura:'At.'};
    return{quando,saudacao:mod.saudacao,abertura:mod.abertura.replace('{quando}',quando),assinatura:mod.assinatura,assunto:'Trabalhos Realizados - '+(r.cfg.nome?r.cfg.nome+' - ':'')+(jornadaPara(k,r.cfg)?jornadaPara(k,r.cfg)+' - ':'')+brDate(k)+' - '+weekday(k),
      para:r.cfg.para,cc:r.cfg.cc,parcial:par?par.de+' às '+par.ate+', '+(RESERVADO.has(par.motivo)?'justificada':par.motivo.toLowerCase()):'',ausencia:motivoAus,anulada:!!anulada,atividades,
      baixas:(foto?foto.baixas:r.bai.filter(p=>!p.atividadeId)).map(p=>({titulo:p.titulo,feito:brDate(p.baixa).slice(0,5)})),
      pendencias:pend.map(p=>({titulo:p.titulo+(p.status==='done'?' (concluída, aguardando baixa)':''),prazo:p.prazo?brDate(p.prazo).slice(0,5):''})),
      evidencias:r.ev.map(e=>({id:e.id,atividade:e.atividade,legenda:e.legenda||e.nome,arquivo:e.nome,tipo:e.tipo,tamanho:e.tamanho}))};
  }
  const diaAus=m=>m==='Ausência justificada'?'Ausência justificada neste dia.':'Dia de ausência: '+m+'.';
  const plural=(n,um,muitos)=>n+' '+(n===1?um:muitos);
  // Uma linha para quem só lê o começo do e-mail.
  function resumoCorpo(c){
    if(c.ausencia||!c.atividades.length)return'';
    const n=x=>c.atividades.filter(a=>a.situacao===x).length,abertas=[[n('Em andamento'),'em andamento'],[n('Aguardando'),'aguardando']].filter(x=>x[0]).map(x=>x[0]+' '+x[1]),feitas=n('Concluída');
    return'Resumo: '+[plural(c.atividades.length,'atividade','atividades')+(abertas.length?' ('+[feitas&&plural(feitas,'concluída','concluídas'),...abertas].filter(Boolean).join(', ')+')':c.atividades.length===1?' concluída':', todas concluídas'),
      c.baixas.length&&plural(c.baixas.length,'pendência baixada','pendências baixadas'),c.evidencias.length&&plural(c.evidencias.length,'evidência','evidências'),c.comPend&&c.pendencias.length&&plural(c.pendencias.length,'tarefa a realizar','tarefas a realizar')].filter(Boolean).join(', ')+'.';
  }
  const marcas=a=>(a.retif?' (retificação do registro de '+a.retif+')':'')+(a.retro?' (registrado depois, em '+a.retro+')':'');
  const naLista=a=>(a.hora?a.hora+' - ':'')+a.texto+marcas(a)+(a.comp?'\n'+a.comp+'.':'')+(a.hora&&a.hora.slice(0,5)!==a.registro&&!a.retro?'\nRegistrada às '+a.registro+'.':'');
  function cauda(c){
    const L=[];
    if(c.parcial)L.push('Ausência parcial: '+c.parcial+'.','');
    for(const b of c.baixas)L.push('- Baixa: '+b.titulo+' (Feito '+b.feito+')');
    if(c.comPend){
      L.push('','Tarefas a Realizar:');
      if(!c.pendencias.length)L.push('- Nenhuma.');
      for(const p of c.pendencias)L.push('- '+p.titulo+(p.prazo?' (prazo '+p.prazo+')':''));
    }
    if(c.evidencias.length){L.push('','Evidências:');for(const e of c.evidencias)L.push('- '+e.legenda+' ('+e.arquivo+(c.anexos.has(e.id)?', em anexo':'')+')')}
    L.push('',c.assinatura);
    return L;
  }
  function textoLista(c){
    const L=[c.saudacao,'',c.abertura,'',...(c.resumo?[c.resumo,'']:[])];
    if(c.ausencia)L.push(diaAus(c.ausencia));else if(c.anulada)L.push('Ausência registrada neste dia foi anulada por correção.');
    else{
      c.atividades.forEach((a,i)=>{
        if(i)L.push('');
        L.push('- '+naLista(a));
        if(a.doc)L.push('* '+a.doc+(a.situacao!=='Concluída'?' ('+a.situacao.toLowerCase()+')':''));
      });
      if(c.atividades.length&&c.baixas.length)L.push('');
    }
    return L.concat(c.parcial?['']:[]).concat(cauda(c)).join('\n');
  }
  // Ordem das categorias: a da primeira atividade de cada uma.
  const grupos=c=>{const m=new Map();for(const a of c.atividades){if(!m.has(a.categoria))m.set(a.categoria,[]);m.get(a.categoria).push(a)}return[...m]};
  function textoTabela(c,porCat){
    const L=[c.saudacao,'',c.abertura,'',...(c.resumo?[c.resumo,'']:[])];
    if(c.ausencia)L.push(diaAus(c.ausencia));else if(c.anulada)L.push('Ausência registrada neste dia foi anulada por correção.');
    else{
      L.push(['Nº','Horário','Atividade','Documento','Situação','Registrado'].join('\t'));
      let i=0;const li=a=>L.push([++i,a.hora,(a.texto+marcas(a)+(a.comp?' / '+a.comp:'')).replace(/[\n\t]+/g,' / '),a.doc,a.situacao,a.registro].join('\t'));
      if(porCat)for(const[g,l]of grupos(c)){L.push(g+' ('+l.length+')');l.forEach(li)}else c.atividades.forEach(li);
    }
    return L.concat(c.atividades.length||c.ausencia?['']:[]).concat(cauda(c)).join('\n');
  }
  function htmlCorpo(c,formato,fonteMini=null){
    const mins=a=>!fonteMini?'':c.evidencias.filter(e=>e.atividade===a.id).map(e=>{const u=fonteMini(e);return u?'<img src="'+escH(u)+'" alt="'+escH(e.legenda)+'" title="'+escH(e.legenda)+'" width="120" style="margin:4px 6px 0 0;border:1px solid #808080;vertical-align:top">':''}).join('');
    const F='font-family:Calibri,Arial,sans-serif;font-size:11pt';
    const p=(s,extra='')=>'<p style="margin:0 0 8pt 0;'+F+';'+extra+'">'+escH(s).replace(/\n/g,'<br>')+'</p>';
    let H=p(c.saudacao)+p(c.abertura)+(c.resumo?p(c.resumo,'font-weight:bold'):'');
    if(c.ausencia)H+=p(diaAus(c.ausencia));else if(c.anulada)H+=p('Ausência registrada neste dia foi anulada por correção.');
    else if(formato!=='lista'){
      const td='style="border:1px solid #808080;padding:4px 6px;vertical-align:top;'+F+'"';
      const th='style="border:1px solid #808080;padding:4px 6px;background:#D9E2F3;text-align:left;font-weight:bold;'+F+'"';
      H+='<table style="border-collapse:collapse;width:100%"><tr>'+['Nº','Horário','Atividade','Documento','Situação','Registrado'].map(x=>'<td '+th+'>'+x+'</td>').join('')+'</tr>';
      let i=-1;const li=a=>{i++;H+='<tr><td '+td+'>'+(i+1)+'</td><td '+td+'>'+escH(a.hora)+'</td><td '+td+'>'+escH(a.texto).replace(/\n/g,'<br>')+(marcas(a)?'<br><i>'+escH(marcas(a).trim())+'</i>':'')+(a.comp?'<br><i>'+escH(a.comp)+'</i>':'')+(mins(a)?'<br>'+mins(a):'')+'</td><td '+td+'>'+escH(a.doc)+'</td><td '+td+'>'+escH(a.situacao)+'</td><td '+td+'>'+escH(a.registro)+'</td></tr>'};
      if(formato==='categoria')for(const[g,l]of grupos(c)){H+='<tr><td colspan="6" style="border:1px solid #808080;padding:4px 6px;background:#F2F2F2;font-weight:bold;'+F+'">'+escH(g)+' ('+l.length+')</td></tr>';l.forEach(li)}else c.atividades.forEach(li);
      H+='</table><p style="margin:0 0 8pt 0"></p>';
    }else{
      c.atividades.forEach((a,i)=>{
        H+=p('- '+naLista(a),'margin-bottom:'+(a.doc?'2':'8')+'pt;');
        if(a.doc)H+=p('* '+a.doc+(a.situacao!=='Concluída'?' ('+a.situacao.toLowerCase()+')':''),'margin-bottom:8pt;');
        if(mins(a))H+='<p style="margin:0 0 8pt 0">'+mins(a)+'</p>';
      });
    }
    for(const l of cauda(c))if(l)H+=p(l,/^- /.test(l)?'margin-bottom:2pt':/:$/.test(l)?'margin-top:8pt;margin-bottom:2pt;font-weight:bold':l===c.assinatura?'margin-top:10pt':'');
    return H;
  }
  // op: {formato: 'tabela'|'categoria'|'lista', anexos: [ids], pendencias: bool, miniaturas: bool}
  async function prepararCorpo(k,op){
    const o=typeof op==='string'?{formato:op}:op||{},c=await montarCorpo(k);
    c.comPend=o.pendencias!==false;c.anexos=new Set(o.anexos||[]);c.todasPend=c.pendencias;{const f=new Set(o.semPend||[]);c.pendencias=c.pendencias.filter((_,i)=>!f.has(i))}c.resumo=resumoCorpo(c);
    return{c,formato:['tabela','categoria','lista'].includes(o.formato)?o.formato:'lista',miniaturas:!!o.miniaturas};
  }
  const corpoTexto=(c,f)=>f==='lista'?textoLista(c):textoTabela(c,f==='categoria');
  async function emailDoDia(k,op='lista'){
    const{c,formato,miniaturas}=await prepararCorpo(k,op),us=new Map();
    if(miniaturas)for(const e of c.evidencias){const b=await miniatura(e.id);if(b)us.set(e.id,'data:image/jpeg;base64,'+b64(b))}
    return{assunto:c.assunto,para:c.para,cc:c.cc,formato,texto:corpoTexto(c,formato),html:htmlCorpo(c,formato,miniaturas?e=>us.get(e.id):null),semMini:htmlCorpo(c,formato),evidencias:c.evidencias,pendencias:c.todasPend};
  }
  // ---- Arquivo .eml: rascunho que o Outlook abre pronto para enviar, com anexos e miniaturas
  function b64(u){u=new Uint8Array(u);let r='';for(let i=0;i<u.length;i+=24573)r+=btoa(String.fromCharCode.apply(null,u.subarray(i,i+24573)));return r}
  const u8t=t=>new TextEncoder().encode(t),dobrar=t=>t.replace(/.{76}(?=.)/g,'$&\r\n');
  // Cabeçalho com acento (RFC 2047): blocos de até 45 bytes, sem partir um caractere.
  function cabecalho(t){
    t=String(t).replace(/[\r\n]+/g,' ');if(/^[\x20-\x7e]*$/.test(t)&&t.length<70)return t;
    const out=[];let a='';for(const ch of t){if(u8t(a+ch).length>45){out.push(a);a=''}a+=ch}out.push(a);
    return out.map(x=>'=?UTF-8?B?'+b64(u8t(x))+'?=').join('\r\n ');
  }
  // Nome simples vai direto; com acento, no padrão RFC 2231. O Content-Type repete o nome em RFC 2047 para o Outlook antigo.
  const simples=n=>/^[\x20-\x7e]*$/.test(n)&&!/["\\]/.test(n)&&n.length<70,nomeArq=n=>simples(n)?'filename="'+n+'"':"filename*=UTF-8''"+encodeURIComponent(n).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16).toUpperCase());
  const nomeTipo=n=>';\r\n name="'+(simples(n)?n:cabecalho(n))+'"';
  const endereco=l=>l.map(x=>String(x).replace(/[\r\n]+/g,' ').trim()).filter(Boolean).join(',\r\n ');
  async function eml(k,op={}){
    const{c,formato,miniaturas}=await prepararCorpo(k,op),N='\r\n',id=(await sha256(k+now())).slice(0,20),B=x=>'=_'+x+'_'+id,minis=[],anexos=[],faltam=[];
    if(miniaturas)for(const e of c.evidencias){const b=await miniatura(e.id);if(b)minis.push([e,b])}
    for(const e of c.evidencias)if(c.anexos.has(e.id)){const b=await conteudo(e.id);if(b&&await sha256(b)===(await store.get('evidences',e.id)).hash)anexos.push([e,b]);else faltam.push(e.arquivo)}
    if(faltam.length)throw new Error('O conteúdo de '+faltam.join(', ')+' não está disponível ou íntegro neste aparelho. Desmarque para continuar.');
    const cid=e=>e.id+'.'+id+'@registro',tem=new Set(minis.map(x=>x[0].id)),P=[];
    const corpo=(tipo,t)=>'Content-Type: '+tipo+'; charset=utf-8'+N+'Content-Transfer-Encoding: base64'+N+N+dobrar(b64(u8t(t)))+N;
    P.push('X-Unsent: 1'+N+(c.para.length?'To: '+endereco(c.para)+N:'')+(c.cc.length?'Cc: '+endereco(c.cc)+N:'')+'Subject: '+cabecalho(c.assunto)+N+'MIME-Version: 1.0'+N+'Content-Type: multipart/mixed; boundary="'+B('M')+'"'+N+N);
    P.push('--'+B('M')+N+'Content-Type: multipart/related; type="multipart/alternative"; boundary="'+B('R')+'"'+N+N+'--'+B('R')+N+'Content-Type: multipart/alternative; boundary="'+B('A')+'"'+N+N);
    P.push('--'+B('A')+N+corpo('text/plain',corpoTexto(c,formato).replace(/\n/g,N))+'--'+B('A')+N+corpo('text/html','<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"></head><body>'+htmlCorpo(c,formato,e=>tem.has(e.id)?'cid:'+cid(e):null)+'</body></html>')+'--'+B('A')+'--'+N);
    for(const[e,b]of minis)P.push('--'+B('R')+N+'Content-Type: image/jpeg'+N+'Content-Transfer-Encoding: base64'+N+'Content-ID: <'+cid(e)+'>'+N+'Content-Disposition: inline; '+nomeArq(e.id+'.jpg')+N+N,dobrar(b64(b)),N);
    P.push('--'+B('R')+'--'+N);
    for(const[e,b]of anexos)P.push('--'+B('M')+N+'Content-Type: '+(/^[\w.+-]+\/[\w.+-]+$/.test(e.tipo)?e.tipo:'application/octet-stream')+nomeTipo(e.arquivo)+N+'Content-Transfer-Encoding: base64'+N+'Content-Disposition: attachment; '+nomeArq(e.arquivo)+N+N,dobrar(b64(b)),N);
    P.push('--'+B('M')+'--'+N);
    return{nome:'trabalhos-'+k+'.eml',partes:P,tamanho:P.reduce((s,x)=>s+x.length,0)};
  }
  // ---- Batidas do Registro de Ponto: só data, hora e tipo, guardadas neste aparelho. Ficam fora da pasta, do JSON, do e-mail e do dossiê da SSP.
  const PT=['entrada','saida_intervalo','retorno_intervalo','saida'],PTN={entrada:'Entrada',saida_intervalo:'Saída para o intervalo',retorno_intervalo:'Retorno do intervalo',saida:'Saída'};
  async function gravarPonto(lista,fonte){
    const dias={};let ini='9999',fim='';
    for(const b of lista){
      if(!b||!isDia(b.data)||!PT.includes(b.tipo)||!HORA.test(String(b.hora||'').slice(0,5)))continue;
      (dias[b.data]=dias[b.data]||[]).push({tipo:b.tipo,hora:String(b.hora).slice(0,5)});if(b.data<ini)ini=b.data;if(b.data>fim)fim=b.data;
    }
    if(!fim)throw new Error('Nenhuma batida encontrada.');
    for(const d in dias)dias[d].sort((x,y)=>PT.indexOf(x.tipo)-PT.indexOf(y.tipo));
    const at=(await store.get('config','ponto'))||{dias:{}},novo={};
    // A fonte manda no período que ela cobre; fora dele, fica o que já havia.
    for(const d in at.dias)if(d<ini||d>fim)novo[d]=at.dias[d];
    Object.assign(novo,dias);await store.put('config',{id:'ponto',dias:novo,fonte,em:new Date(now()).toISOString()});
    return{dias:Object.keys(dias).length,ini,fim};
  }
  async function importarPonto(txt){
    let e;try{e=JSON.parse(txt)}catch(x){throw new Error('O arquivo não é um backup do Registro de Ponto.')}
    if(!e||e.formato!=='ponto-backup'||typeof e.dados!=='string')throw new Error('O arquivo não é um backup do Registro de Ponto.');
    if(await sha256(e.dados)!==e.sha256)throw new Error('O backup do Registro de Ponto está corrompido: o código de conferência não bate.');
    const d=JSON.parse(e.dados);if(!Array.isArray(d.batidas))throw new Error('O backup não tem batidas.');
    const r=await gravarPonto(d.batidas,'arquivo');await log('ponto.importar',{dias:r.dias,de:r.ini,ate:r.fim});return r;
  }
  async function pontoDoDia(k){
    const p=await store.get('config','ponto'),l=p&&p.dias[k]||[];if(!l.length)return null;
    // Batida menor que a anterior passou da meia-noite.
    let u=-1;const m=l.map(b=>{let t=+b.hora.slice(0,2)*60+ +b.hora.slice(3);while(t<u)t+=1440;u=t;return{...b,min:t}}),h=t=>m.find(b=>b.tipo===t),e=h('entrada'),s=h('saida'),a=h('saida_intervalo'),r=h('retorno_intervalo');
    return{batidas:m.map(b=>({...b,nome:PTN[b.tipo]})),ini:e?e.min:null,fim:s?s.min:null,trabalhado:e&&s&&!a===!r?s.min-e.min-(a?r.min-a.min:0):null,em:p.em};
  }
  const pontoInfo=async()=>{const p=await store.get('config','ponto');if(!p)return null;const d=Object.keys(p.dias).sort();return{dias:d.length,ini:d[0],fim:d[d.length-1],fonte:p.fonte,em:p.em}};
  // Só com hora de execução informada: a hora do registro não prova quando o trabalho foi feito.
  function foraDoHorario(a,c){
    if(!a.horaExec)return null;
    const j=jornadaPara(a.diaRef,c);if(!j)return'dia sem jornada';
    const mi=x=>{const[h,m]=x.split(':');return h*60+ +(m||0)},[x,y]=j.split('x').map(mi),i=mi(a.horaExec),f=i+(a.duracao||0);
    if(y<=x)return null;
    const p=[i<x&&'antes da entrada',f>y&&'depois da saída'].filter(Boolean);return p.length?p.join(' e '):null;
  }
  const tamTxt=n=>n<1024?n+' B':n<1048576?Math.round(n/1024)+' KB':(n/1048576).toFixed(1).replace('.',',')+' MB';
  // "imagens(evidência, conteúdo)" vem da interface e devolve {mini, paginas, total} em data: URI. PDF vira uma imagem por página.
  async function dossie(k,imagens=null,pessoal=false){
    const pub=m=>pessoal?m:motivoPublico(m);
    const r=await registroDoDia(k);
    if(!r.sealed)throw new Error('Dossiê só para dia fechado.');
    const integ=await verifyAll(),fotos=new Map((await conferirFotos(k)).map(p=>[p.id,p.problema]));
    const anul=await store.get('config','ausencia-anulada-'+k);
    const retBy={};
    for(const x of await store.all('activities'))if(x.retificaId)retBy[x.retificaId]=x.id;
    const H=[];
    H.push('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>'+(pessoal?'Dossiê pessoal ':'Dossiê ')+escH(brDate(k))+'</title><style>body{font:12px/1.4 Arial,sans-serif;color:#111;margin:20px}h1{font-size:17px}h2{font-size:14px;margin-top:18px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px;vertical-align:top;text-align:left}.h{font-family:Consolas,monospace;font-size:10px;word-break:break-all}img{border:1px solid #999}.mini{max-width:110px;max-height:90px;display:block;margin:0 0 2px}td figure{margin:0 0 8px}td figcaption{font-size:11px}.pag{page-break-before:always;break-before:page}.pag img,.foto img{display:block;max-width:100%;max-height:235mm;margin:6px auto 0}.foto{break-inside:avoid;margin:0 0 18px}.foto img{max-height:150mm;margin-left:0}@media print{@page{margin:12mm}thead{display:table-header-group}tr{break-inside:avoid}}</style></head><body>');
    H.push('<h1>'+(pessoal?'Dossiê pessoal de trabalho':'Dossiê de registro de trabalhos')+' · '+escH(brDate(k))+' ('+escH(weekday(k))+')</h1>');
    H.push('<p>Jornada: '+escH(jornadaPara(k,r.cfg)||'sem jornada')+' · Fechado em '+escH(dataHora(r.sealed.at))+'</p>');
    H.push('<p>Integridade do sistema (log de auditoria, cadeia de selos e evidências do dia): '+(integ.ok&&!fotos.size?'confere':'<b>FALHA</b>')+'</p>');
    H.push('<p class="h">Selo do dia: '+escH(r.sealed.seal)+'</p>');
    if(r.aus)H.push('<p>'+escH(diaAus(pub(r.aus.motivo)))+(anul?' <b>Ausência anulada por correção em '+escH(brDate(anul.correcaoEm))+'.</b> Motivo: '+escH(anul.motivoCorrecao)+'.':'')+'</p>');
    const vis=new Map();
    if(imagens)for(const e of r.ev){const b=await conteudo(e.id);if(b&&!fotos.has(e.id))try{vis.set(e.id,await imagens(e,b))}catch(x){vis.set(e.id,{paginas:[],erro:x.message})}}
    const parc=await store.get('config','parcial-'+k);if(parc)H.push('<p>Ausência parcial: '+escH(parc.de+' às '+parc.ate+', '+(!pessoal&&RESERVADO.has(parc.motivo)?'justificada':parc.motivo.toLowerCase()))+'.</p>');
    if(pessoal){
      const pt=await pontoDoDia(k),fora=r.acts.filter(a=>foraDoHorario(a,r.cfg));
      H.push('<p><b>Documento pessoal.</b> Contém batidas de ponto e motivos de ausência. Não faz parte do envio diário.</p><h2>Batidas de ponto</h2>');
      if(pt)H.push('<table><tr>'+pt.batidas.map(b=>'<th>'+escH(b.nome)+'</th>').join('')+'<th>Trabalhado</th></tr><tr>'+pt.batidas.map(b=>'<td>'+escH(b.hora)+'</td>').join('')+'<td>'+(pt.trabalhado===null?'batidas incompletas':durTxt(pt.trabalhado))+'</td></tr></table><p>Fonte: Registro de Ponto, lido em '+escH(dataHora(pt.em))+'. As batidas são informativas e não fazem parte do código do dia.</p>');
      else H.push('<p>Sem batidas deste dia neste aparelho.</p>');
      H.push('<h2>Fora do horário</h2>'+(fora.length?'<ul>'+fora.map(a=>'<li>'+escH(periodo(a)+' - '+a.texto)+' ('+escH(foraDoHorario(a,r.cfg))+')</li>').join('')+'</ul>':'<p>Nenhuma atividade com hora de execução fora da jornada.</p>'));
      if(r.envio)H.push('<p>E-mail marcado como enviado em '+escH(dataHora(r.envio.enviadoEm))+(r.envio.anexos&&r.envio.anexos.length?', com anexos: '+escH(r.envio.anexos.join(', ')):'')+'.</p>');
    }
    H.push('<h2>Atividades</h2><table><tr><th>Execução</th><th>Registrado</th><th>Categoria</th><th>Status</th><th>Atividade</th><th>Documento</th><th>Evidências</th></tr>');
    for(const a of [...r.acts].sort(porHora)){
      const ev=r.ev.filter(e=>e.atividade===a.id).map(e=>{const v=vis.get(e.id);return'<figure>'+(v&&v.mini?'<img class="mini" src="'+escH(v.mini)+'" alt="">':'')+'<figcaption><b>'+escH(e.id)+'</b> '+escH(e.legenda||e.nome)+'</figcaption></figure>'}).join('');
      let t='<span style="white-space:pre-wrap">'+escH(a.texto)+'</span>';
      if(a.retificaId){const o=await store.get('activities',a.retificaId);t+='<br><i>Retificação do registro '+escH(a.retificaId)+(o?' ('+escH(brDate(o.diaRef))+')':'')+(a.motivoRet?'. Motivo: '+escH(a.motivoRet):'')+'</i>'}
      if(a.edicoes)t+='<br><i>Editada '+a.edicoes+' vez(es) antes do fechamento</i>';
      if(retBy[a.id])t+='<br><i>Retificado pelo registro '+escH(retBy[a.id])+'</i>';
      if(complemento(a))t+='<br><i>'+escH(complemento(a))+'</i>';
      H.push('<tr><td>'+escH(periodo(a))+'</td><td>'+escH(dataHora(a.criadoEm))+(a.retroativo?'<br>retroativo':'')+'</td><td>'+escH(a.categoria)+'</td><td>'+escH(a.status)+'</td><td>'+t+'</td><td>'+escH(docsTxt(a).join(', '))+'</td><td>'+ev+'</td></tr>');
    }
    H.push('</table>');
    if(r.bai.length){H.push('<h2>Pendências baixadas</h2><ul>');for(const p of r.bai)H.push('<li>'+escH(p.titulo)+' (Feito '+escH(brDate(p.baixa).slice(0,5))+')</li>');H.push('</ul>')}
    if(r.ev.length){
      H.push('<h2>Evidências</h2><table><tr><th>Nº</th><th>Legenda</th><th>Arquivo</th><th>Tamanho</th><th>Anexada em</th><th>SHA-256 do arquivo original</th></tr>');
      for(const e of r.ev)H.push('<tr><td>'+escH(e.id)+'</td><td>'+escH(e.legenda||'')+(fotos.has(e.id)?'<br><b>FALHA: '+escH(fotos.get(e.id))+'</b>':'')+'</td><td>'+escH(e.nome)+'</td><td>'+tamTxt(e.tamanho)+'</td><td>'+escH(dataHora(e.criadoEm))+(e.tirada?'<br>Foto tirada em '+escH(e.tirada):'')+'</td><td class="h">'+escH(e.hash)+'</td></tr>');
      H.push('</table>');
      if(imagens){
        H.push('<h2 class="pag" style="page-break-before:always">Anexo fotográfico</h2><p>Imagens reduzidas para este documento. O arquivo original fica preservado sem alteração, com o código SHA-256 da tabela acima.</p>');
        for(const e of r.ev){
          const v=vis.get(e.id)||{paginas:[]},cab='<b>'+escH(e.id)+'</b> '+escH(e.legenda||e.nome);
          if(!v.paginas.length){H.push('<p>'+cab+'<br><i>'+(fotos.has(e.id)?'Conteúdo indisponível.':!vis.has(e.id)&&e.apNome?'Arquivo guardado em outro aparelho ('+escH(e.apNome)+').':v.erro?'Não foi possível mostrar o arquivo: '+escH(v.erro):'Arquivo sem visualização ('+escH(e.nome)+'), disponível no original.')+'</i></p>');continue}
          v.paginas.forEach((p,i)=>H.push(e.tipo==='application/pdf'?'<div class="pag"><p>'+cab+', página '+(i+1)+' de '+v.paginas.length+'</p><img src="'+escH(p)+'" alt=""></div>':'<div class="foto"><p>'+cab+(e.tipo.startsWith('video/')?' (quadro do vídeo)':'')+'</p><img src="'+escH(p)+'" alt=""></div>'));
        }
      }
    }
    H.push('<p class="h">Conferir um arquivo: Get-FileHash -Algorithm SHA256 &lt;arquivo&gt; (comparar com o valor acima)</p>');
    H.push('<p class="h">Gerado em '+escH(dataHora(now()))+' · Registro de Trabalho v'+VERSAO_APP+'</p></body></html>');
    return H.join('');
  }
  // ---- Etapa 6: busca, indicadores, CSV, relatório e log
  const semAcento=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const hora=iso=>new Date(iso).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
  async function buscar(f={}){
    const acts=await store.all('activities'),sel=new Set((await store.all('days')).map(d=>d.day));
    const evc={};for(const e of await store.all('evidences'))evc[e.atividade]=(evc[e.atividade]||0)+1;
    const q=semAcento((f.texto||'').trim()),doc=semAcento((f.documento||'').trim());
    return acts.filter(a=>(!f.de||a.diaRef>=f.de)&&(!f.ate||a.diaRef<=f.ate)&&(!f.categoria||a.categoria===f.categoria)&&(!doc||docsTxt(a).some(x=>semAcento(x).includes(doc)))&&(!q||semAcento(a.texto).includes(q)||(f.geral&&semAcento([a.categoria,...docsTxt(a),a.local||'',a.pessoas||'',a.obs||''].join(' ')).includes(q)))&&(!f.retroativos||a.retroativo))
      .map(a=>({...a,selado:sel.has(a.diaRef),evidencias:evc[a.id]||0}))
      .sort((x,y)=>x.diaRef!==y.diaRef?(x.diaRef<y.diaRef?1:-1):(x.criadoEm<y.criadoEm?-1:1));
  }
  const maisDias=(k,n)=>new Date(Date.parse(k+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
  const diffDias=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/864e5);
  async function exportarCsv(f={},semObs=false){
    const rows=await buscar(f);
    const sanit=v=>{let s=v==null?'':String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[";\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
    const L=['dia;registrado_em;categoria;status;atividade;tipo_documento;numero_documento;evidencias;retroativo;retificacao_de;selado;hora_execucao;duracao_min;local;pessoas;prioridade;outros_documentos;observacao_interna'];
    for(const a of rows)L.push([a.diaRef,dataHora(a.criadoEm),a.categoria,a.status,a.texto,a.docTipo||'',a.docNum||'',a.evidencias,a.retroativo?'sim':'não',a.retificaId||'',a.selado?'sim':'não',a.horaExec||'',a.duracao||'',a.local||'',a.pessoas||'',a.prioridade||'Normal',(a.docsExtra||[]).map(d=>d.tipo+' '+d.num).join(', '),...(semObs?[]:[a.obs||''])].map(sanit).join(';'));
    if(semObs)L[0]=L[0].replace(';observacao_interna','');
    await log('exportar.csv',{linhas:rows.length,filtro:Object.keys(f).filter(k=>f[k]).sort()});
    return '\ufeff'+L.join('\r\n')+'\r\n';
  }
  async function auditoria(tipo){
    const all=(await store.all('audit')).sort((a,b)=>b.n-a.n);
    return(tipo?all.filter(e=>e.type===tipo):all).slice(0,200);
  }
  // ---- v1.1: rascunho, resumo de selagem, cópia do dia anterior, documentos em aberto, vínculo pendência-documento
  async function getRascunho(dia){const r=await store.get('config','rascunho');return r&&r.dia===dia?r:null}
  async function salvarRascunho(dia,d){await store.put('config',{...d,id:'rascunho',dia,texto:String(d.texto||''),docNum:d.docNum||'',atualizadoEm:new Date(now()).toISOString()})}
  async function limparRascunho(){await store.del('config','rascunho')}
  async function resumoSelo(k){
    const r=await registroDoDia(k),abertas=(await pendencias()).length;
    const emAndamento=r.acts.filter(a=>a.status!=='Concluída').length,avisos=[];
    if(emAndamento)avisos.push(emAndamento+' atividade(s) não concluída(s)');
    if(r.acts.length&&!r.ev.length)avisos.push('nenhuma evidência anexada');
    if(abertas)avisos.push(abertas+' pendência(s) em aberto (não entram no selo)');
    return{dia:k,atividades:r.acts.length,evidencias:r.ev.length,ausencia:r.aus?r.aus.motivo:null,baixas:r.bai.length,pendenciasAbertas:abertas,avisos};
  }
  // ---- Fotos de pendências importadas (conteúdo na área de fotos; registro guarda só o índice)
  async function guardarFotos(fotos){
    const metas=[];
    for(const f of fotos||[]){
      const id='FT-'+f.id;
      if(!(await store.get('evidenceBytes',id))){
        let bytes;try{bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))}catch(e){continue}
        await store.put('evidenceBytes',{id,bytes});
      }
      metas.push({id,mime:f.mime||'image/jpeg',desc:f.desc||'',createdAt:f.createdAt||null});
    }
    return metas;
  }
  // ---- Cópia do dia anterior com seleção
  async function atividadesDiaAnterior(k){
    const todas=await store.all('activities');
    const anteriores=[...new Set(todas.map(a=>a.diaRef).filter(x=>x<k))].sort();
    if(!anteriores.length)return null;
    const ant=anteriores[anteriores.length-1];
    const atividades=todas.filter(a=>a.diaRef===ant&&!a.retificaId).sort(byTime)
      .map(a=>({id:a.id,hora:hora(a.criadoEm),texto:a.texto,categoria:a.categoria,status:a.status,docTipo:a.docTipo,docNum:a.docNum,docsTxt:docsTxt(a)}));
    return{origem:ant,atividades};
  }
  async function copiarDiaAnterior(k,ids){
    if(k>dayKey(now()))throw new Error('Data futura não permitida.');
    await checkOpen(k);
    const origemInfo=await atividadesDiaAnterior(k);
    if(!origemInfo)throw new Error('Não há dia anterior com registro.');
    const ant=origemInfo.origem;
    const todas=await store.all('activities');
    const origem=todas.filter(a=>a.diaRef===ant&&!a.retificaId&&(!ids||ids.includes(a.id))).sort(byTime);
    let copiadas=0,ignoradas=0;
    for(const a of origem){
      try{await criar({texto:a.texto,categoria:a.categoria,status:a.status,docTipo:a.docTipo,docNum:a.docNum,docsExtra:a.docsExtra,local:a.local,pessoas:a.pessoas,prioridade:a.prioridade,diaRef:k});copiadas++}
      catch(e){ignoradas++}
    }
    await log('atividade.copiar',{origem:ant,destino:k,copiadas,ignoradas});
    return{origem:ant,copiadas,ignoradas};
  }
  // ---- Conferência dos selos: recalcula cada dia e informa se é confiável
  async function verificarSelos(){
    const dias=(await store.all('days')).sort((x,y)=>x.day<y.day?-1:1);
    const out=[],ctx=await contextoItens(),ruins=new Map();let prev='';
    for(const p of await conferirFotos())ruins.set(p.dia,[...(ruins.get(p.dia)||[]),p.id+': '+p.problema]);
    for(const s of dias){
      const motivos=[];
      if(JSON.stringify(await itensDoDia(s.day,s.items,ctx))!==JSON.stringify(s.items))motivos.push('o conteúdo do dia mudou depois do fechamento');
      if(ruins.has(s.day))motivos.push('evidência com problema ('+ruins.get(s.day).join(', ')+')');
      if((s.prev||'')!==prev)motivos.push('o selo não encadeia no dia anterior (dia removido ou alterado)');
      if(await sealOf(s.prev||'',s.day,s.items,s.at)!==s.seal)motivos.push('o valor do selo não confere');
      out.push({dia:s.day,selo:s.seal,selado:s.at,confiavel:motivos.length===0,motivos});
      prev=s.seal;
    }
    return out;
  }
  async function documentosAbertos(){
    const acts=await store.all('activities'),pend=await store.all('pendings'),info={};
    for(const a of acts)for(const key of new Set(docsTxt(a))){
      const cur=info[key],ord=[a.diaRef,a.criadoEm,a.id].join('|');
      if(!cur||ord>cur.ord)
        info[key]={doc:key,ord,ultimaData:a.diaRef,criadoEm:a.criadoEm,ultimoTexto:a.texto,ultimoStatus:a.status,pendencias:(cur?cur.pendencias:0)};
    }
    for(const p of pend.filter(p=>p.docRef&&pendente(p))){
      const key=p.docRef;
      info[key]=info[key]||{doc:key,ord:'',ultimaData:null,criadoEm:'',ultimoTexto:'',ultimoStatus:null,pendencias:0};
      info[key].pendencias++;
    }
    return Object.values(info).filter(x=>x.pendencias>0||(x.ultimoStatus&&x.ultimoStatus!=='Concluída'))
      .sort((x,y)=>(y.ultimaData||'').localeCompare(x.ultimaData||''));
  }
  async function vincularPendencia(id,doc){
    const p=await store.get('pendings',id);
    if(!p)throw new Error('Pendência inexistente.');
    const s=String(doc||'').trim().replace(/\s+/g,' ');
    let val=null;
    if(s){
      const tipos=(await getConfig()).tiposDoc,d=separarDoc(s,tipos);
      if(!d)throw new Error('Use o formato TIPO NÚMERO, como RO 353 (tipos: '+tipos.join(', ')+').');
      val=d.tipo+' '+d.num;
    }
    await store.put('pendings',{...p,docRef:val,atualizadoEm:new Date(now()).toISOString()});
    await log('pendencia.vincular',{id,vinculada:!!val});await flush();return val;
  }
  // ---- Importação de backup JSON (exportado pelo próprio app)
  async function vazio(){
    // Vazio = sem dados do usuário. Eventos do log local (abrir, verificar, configurar) não contam como dado.
    for(const x of['activities','days','pendings','evidences'])if((await store.keys(x)).length)return false;
    return!(await store.keys('config')).some(id=>String(id).startsWith('ausencia-'));
  }
  const maiorSeq=(letra,registros,eventos)=>{
    let m=0;const re=new RegExp('^'+letra+'(\\d+)$'),v=id=>{const r=re.exec(String(id||''));if(r&&+r[1]<1e9)m=Math.max(m,+r[1])};
    registros.forEach(x=>v(x.id));eventos.forEach(e=>{const d=e.data||{};v(d.id);v(d.atividade)});return m;
  };
  function validarDados({atividades,evidencias,selos,pendencias,auditoria,extras}){
    const falha=m=>{throw new Error(m+' Nada foi importado.')},ids=new Set();
    for(const a of atividades){
      if(!a||!/^A\d{6,}$/.test(a.id)||!isDia(a.diaRef)||typeof a.texto!=='string'||!STATUS.includes(a.status)||isNaN(Date.parse(a.criadoEm)))falha('Atividade inválida no arquivo ('+String(a&&a.id).slice(0,20)+').');
      if((a.horaExec&&!HORA.test(a.horaExec))||(a.duracao!==undefined&&!(Number.isInteger(a.duracao)&&a.duracao>0&&a.duracao<=1440))||(a.docsExtra!==undefined&&!(Array.isArray(a.docsExtra)&&a.docsExtra.every(x=>x&&typeof x.tipo==='string'&&typeof x.num==='string'))))falha('Campos inválidos na atividade '+a.id+'.');
      if(ids.has(a.id))falha('Atividade repetida no arquivo: '+a.id+'.');ids.add(a.id);
    }
    for(const e of evidencias)if(!e||!/^V\d{6,}$/.test(e.id)||!isDia(e.diaRef)||!TIPOS.includes(e.tipo)||(e.legenda!==undefined&&typeof e.legenda!=='string')||!/^[0-9a-f]{64}$/.test(e.hash))falha('Evidência inválida no arquivo ('+String(e&&e.id).slice(0,20)+').');
    for(const s of selos)if(!s||!isDia(s.day)||s.id!==s.day||!Array.isArray(s.items)||typeof s.seal!=='string')falha('Selo inválido no arquivo.');
    for(const p of pendencias)if(!p||typeof p.id!=='string'||typeof p.titulo!=='string'||(p.prazo&&!isDia(p.prazo))||(p.baixa&&!isDia(p.baixa))||!PSTAT.includes(p.status))falha('Pendência inválida no arquivo.');
    for(const e of auditoria)if(!e||typeof e.id!=='string'||!Number.isInteger(e.n)||typeof e.type!=='string'||typeof e.at!=='string'||typeof e.hash!=='string')falha('Evento de auditoria inválido no arquivo.');
    for(const x of extras)if(!x||!/^((ausencia|ausencia-anulada|envio|semenvio|retrato|parcial)-\d{4}-\d{2}-\d{2}|versoes-A\d{6,})$/.test(x.id))falha('Marcação de dia inválida no arquivo.');
  }
  const configValida=c=>c&&typeof c==='object'&&Array.isArray(c.para)&&Array.isArray(c.cc)&&Array.isArray(c.categorias)&&c.categorias.length&&c.jornada?{...c,id:'main',jornadas:Array.isArray(c.jornadas)&&c.jornadas.every(j=>j&&typeof j.desde==='string'&&Array.isArray(j.dias))?c.jornadas:undefined,rotinas:Array.isArray(c.rotinas)?c.rotinas:undefined}:null;
  const marcasOk=l=>Object.fromEntries(l.filter(k=>/^A\d{6,}$/.test(k)).map(k=>[k,true]));
  const itensOk=l=>Array.isArray(l)&&l.every(i=>i&&typeof i.texto==='string'&&Array.isArray(i.sub)&&i.sub.every(y=>typeof y==='string'));
  const antigosOk=l=>(Array.isArray(l)?l:[]).filter(x=>x&&x.tipo==='antigo'&&isDia(x.dia)&&x.id==='antigo-'+x.dia&&itensOk(x.itens)&&itensOk(x.tarefas)&&typeof x.assunto==='string'&&Array.isArray(x.docs)&&x.docs.every(i=>typeof i==='string')&&(!x.enviadoEm||!isNaN(Date.parse(x.enviadoEm))));
  async function importarTudo(o){
    if(!o||typeof o!=='object'||Array.isArray(o)||o.versao!==1)throw new Error('O arquivo não é um backup versão 1 deste registro.');
    for(const k of['atividades','evidencias','selos','pendencias','auditoria'])if(!Array.isArray(o[k]))throw new Error('Campo ausente no backup: '+k+'.');
    if(!await vazio())throw new Error('Importação só é permitida em registro vazio. Use este recurso em um registro novo.');
    const extras=[...(o.ausencias||[]),...(o.envios||[]),...(o.semEnvio||[]),...(o.retratos||[]),...(o.parciais||[]),...(o.versoesEdicao||[])];
    validarDados({atividades:o.atividades,evidencias:o.evidencias,selos:o.selos,pendencias:o.pendencias,auditoria:o.auditoria,extras});
    const dec=(b,m)=>{try{return Uint8Array.from(atob(b||''),c=>c.charCodeAt(0))}catch(x){throw new Error(m)}};
    const bytes=new Map(),semConteudo=[];
    for(const e of o.evidencias){
      if(e.semConteudo){semConteudo.push(e.id);continue}
      const b=dec(e.base64,'Evidência '+e.id+': conteúdo corrompido. Nada foi importado.');
      if(await sha256(b)!==e.hash)throw new Error('Evidência '+e.id+': o hash não confere com o conteúdo. Nada foi importado.');
      bytes.set(e.id,b);
    }
    const fotosP=(o.pendenciasFotos||[]).map(f=>({id:String(f.id),bytes:dec(f.base64,'Foto de pendência corrompida. Nada foi importado.')}));
    const cfgNova=configValida(o.config);
    const ops=[...o.atividades.map(a=>['activities',a]),...o.evidencias.map(({base64,semConteudo:_s,grande:_g,...m})=>['evidences',{...m,gravada:false}]),
      ...o.selos.map(x=>['days',x]),...o.pendencias.map(x=>['pendings',x]),...extras.map(x=>['config',x]),...o.auditoria.map(x=>['audit',x])];
    ops.push(...antigosOk(o.antigos).map(x=>['documents',x]));if(o.destaques&&typeof o.destaques==='object')ops.push(['config',{id:'destaques',m:marcasOk(Object.keys(o.destaques))}]);
    if(o.origemPendencias)ops.push(['config',{...o.origemPendencias,id:'origem-pend'}]);
    // Confere tudo em memória antes de gravar qualquer coisa.
    const ensaio=memStore();await ensaio.lote(ops);
    const r=await makeApp(ensaio,now).verifyAll();
    if(!r.ok)throw new Error('Backup inconsistente: '+(r.audit.ok?'selos':'log de auditoria')+' não conferem. Nada foi importado.');
    const locais=await audit();
    for(const[id,b] of bytes)await store.put('evidenceBytes',{id,bytes:b});
    for(const f of fotosP)await store.put('evidenceBytes',f);
    if(cfgNova)ops.push(['config',cfgNova]);
    ops.push(['config',{id:'seq',A:maiorSeq('A',o.atividades,o.auditoria),V:maiorSeq('V',o.evidencias,o.auditoria)}]);
    await store.lote([...locais.map(e=>['audit',null,e.id]),['config',null,'audit-cabeca'],...ops]);
    (await todosOsDias()).forEach(d=>st.pend.add(d));
    await fila();
    await log('backup.importar',{atividades:o.atividades.length,evidencias:o.evidencias.length,selos:o.selos.length,pendencias:o.pendencias.length,geradoEm:o.geradoEm||null,eventosLocaisDescartados:locais.length});
    await flush();
    return{atividades:o.atividades.length,evidencias:o.evidencias.length,selos:o.selos.length,pendencias:o.pendencias.length,semConteudo};
  }
  // ---- Migração: mover o conteúdo das fotos para a área própria (uma vez, na abertura)
  async function migrarEvidencias(){
    let n=0;
    for(const id of await store.keys('evidences')){
      const e=await store.get('evidences',id);
      if(e&&e.bytes){
        await store.put('evidenceBytes',{id:e.id,bytes:e.bytes});
        const{bytes:_b,...meta}=e;await store.put('evidences',meta);n++;
      }
    }
    return n;
  }
  // ---- Registro JSON de um dia (mesmo conteúdo gravado na pasta, legível)
  async function registroJsonDoDia(k){
    const rec=await dayRecord(k);
    const selo=(await store.get('days',k))||null;
    await log('dia.exportar',{dia:k});
    return JSON.stringify({...rec,selo},null,2);
  }
  // ---- Carregar o registro de um dia (JSON gerado por "Baixar registro JSON")
  async function carregarRegistroDia(o){
    const erro=m=>{throw new Error(m)};
    if(!o||typeof o!=='object'||!isDia(o.dia))erro('O arquivo não é um registro de dia válido.');
    if(!Array.isArray(o.atividades))erro('Lista de atividades ausente no arquivo.');
    const k=o.dia,cfg=await getConfig(),hoje=dayKey(now());
    if(k>hoje)erro('Data futura não permitida.');
    const u=await ultimoSelado();
    if(u&&k<=u)erro('O dia '+brDate(k)+' não é posterior ao último dia fechado ('+brDate(u)+'). Carregar aqui quebraria a ordem dos selos.');
    const existentes=await store.all('activities');
    if(existentes.some(a=>a.diaRef===k))erro('O dia '+brDate(k)+' já tem atividades neste registro. Carregue apenas em um dia vazio.');
    const ids=new Set(existentes.map(a=>a.id));
    for(const a of o.atividades){
      if(!a||typeof a.id!=='string'||!/^A\d{6,}$/.test(a.id)||isNaN(Date.parse(a.criadoEm))||(a.horaExec&&!HORA.test(a.horaExec))||(a.docsExtra!==undefined&&!Array.isArray(a.docsExtra)))erro('Identificador de atividade inválido.');
      if(ids.has(a.id))erro('A atividade '+a.id+' já existe neste registro.');
      if(a.diaRef!==k)erro('Há atividade de outro dia dentro do arquivo.');
      if(!cfg.categorias.includes(a.categoria))erro('Categoria desconhecida: '+a.categoria+'. Inclua-a em Configurações.');
      if(!STATUS.includes(a.status))erro('Situação desconhecida: '+a.status+'.');
      if(a.docNum&&!cfg.tiposDoc.includes(a.docTipo))erro('Tipo de documento desconhecido: '+a.docTipo+'. Inclua-o em Configurações.');
      if(typeof a.texto!=='string'||!a.texto.trim())erro('Atividade '+a.id+' sem texto.');
    }
    if(o.atividades.length===0&&!o.ausencia)erro('O arquivo não tem atividades nem ausência.');
    const seq=(await store.get('config','seq'))||{id:'seq'};
    for(const a of o.atividades){await store.put('activities',a);if(+a.id.slice(1)<1e9)seq.A=Math.max(seq.A||0,+a.id.slice(1))}
    await store.put('config',seq);
    if(o.atividades.length===0&&o.ausencia)await store.put('config',{...o.ausencia,id:'ausencia-'+k});
    if(o.envio)await store.put('config',{...o.envio,id:'envio-'+k});
    if(o.semEnvio)await store.put('config',{...o.semEnvio,id:'semenvio-'+k});
    const fotos=(o.evidencias||[]).length;
    await log('dia.carregar',{dia:k,atividades:o.atividades.length,fotosNaoCarregadas:fotos});
    st.pend.add(k);await fila();await flush();
    return{dia:k,atividades:o.atividades.length,fotosNaoCarregadas:fotos,envio:!!o.envio};
  }
  // ---- Correção de ausência selada: registra o que foi feito no dia atual, sem alterar o dia selado
  async function anularAusencia(k,motivo,texto){
    if(!String(motivo||'').trim())throw new Error('Informe o motivo da correção.');
    if(!String(texto||'').trim())throw new Error('Informe o que foi realizado no lugar da ausência.');
    const aus=await store.get('config','ausencia-'+k);
    if(!aus)throw new Error('O dia não está marcado como ausência.');
    if(!(await store.get('days',k)))throw new Error('A correção só se aplica a uma ausência já selada.');
    if(await store.get('config','ausencia-anulada-'+k))throw new Error('Esta ausência já foi corrigida.');
    const hoje=dayKey(now());
    if(await store.get('days',hoje))throw new Error('Hoje já está fechado: a correção entra no próximo dia aberto.');
    const cfg=await getConfig();
    const a=await criar({texto:'Correção da ausência de '+brDate(k)+' ('+String(motivo).trim()+'): '+String(texto).trim(),categoria:cfg.categorias.includes('Outros')?'Outros':cfg.categorias[0],status:'Concluída',diaRef:hoje});
    await store.put('config',{id:'ausencia-anulada-'+k,dia:k,motivoAusencia:aus.motivo,motivoCorrecao:String(motivo).trim(),correcaoEm:hoje,anuladaEm:new Date(now()).toISOString()});
    await log('dia.ausencia.anular',{dia:k,atividade:a.id});await mark(hoje);return a;
  }
  // ---- Último backup JSON (lembrete na abertura)
  async function marcarBackup(){await store.put('config',{id:'backup-ultimo',em:new Date(now()).toISOString()})}
  async function ultimoBackup(){const r=await store.get('config','backup-ultimo');return r?r.em:null}
  // ---- Busca global: atividades, pendências e documentos
  async function buscarTudo(termo){
    const t=String(termo||'').trim();
    if(!t)return{atividades:[],pendencias:[],documentos:[]};
    const q=semAcento(t);
    const atividades=(await buscar({texto:t,geral:true})).slice(0,200);
    const pendencias=(await store.all('pendings')).filter(p=>!p.excluida&&(semAcento(p.titulo).includes(q)||semAcento(p.docRef||'').includes(q))).slice(0,100);
    const docs=new Set(Object.keys(await documentos()));
    for(const p of pendencias)if(p.docRef)docs.add(p.docRef);
    const documentosEncontrados=[...docs].filter(k=>semAcento(k).includes(q)).sort();
    return{atividades,pendencias,documentos:documentosEncontrados};
  }
  // ---- Configuração de envio: consulta do e-mail marcado como enviado (usado no Hoje)
  async function envioDoDia(k){return(await store.get('config','envio-'+k))||null}
  // ---- Busca global e envio: Hoje
  // (ver V.busca na interface)
  // ---- Etapa 3: evidências e pasta
  // O tipo vem da extensão: o Windows não informa o de .msg, e o navegador erra em alguns do Office.
  const FORMATOS={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',
    doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',
    msg:'application/vnd.ms-outlook',eml:'message/rfc822',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'};
  const TIPOS=[...new Set(Object.values(FORMATOS))];
  const tipoDe=(nome,mime)=>{const x=/\.([a-z0-9]{1,8})$/i.exec(String(nome||''));return x?FORMATOS[x[1].toLowerCase()]||null:TIPOS.includes(mime)?mime:null};
  const LEG=t=>{const l=String(t||'').trim().replace(/\s+/g,' ');if(!l)throw new Error('Escreva a legenda da evidência.');if(l.length>200)throw new Error('Legenda acima de 200 caracteres.');return l};
  const safe=n=>String(n).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9._-]+/g,'_').slice(-60)||'arquivo';
  const dp=k=>k.slice(0,4)+'/'+k.slice(5,7)+'/'+k,evPath=e=>dp(e.diaRef)+'/evidencias/'+e.id+'_'+safe(e.nome);
  const evDe=async id=>(await store.all('evidences')).filter(e=>e.atividade===id).sort(byTime);
  async function anexar(atId,f){
    const a=await store.get('activities',atId);if(!a)throw new Error('Atividade inexistente.');
    await checkOpen(a.diaRef);
    const tipo=tipoDe(f.nome,f.tipo),legenda=LEG(f.legenda);
    if(!tipo)throw new Error('Tipo de arquivo não aceito. Use foto, PDF, Word, Excel, CSV, e-mail (.msg, .eml) ou vídeo (MP4, WebM, MOV).');
    if(!f.bytes||!f.bytes.length)throw new Error('Arquivo vazio.');
    const e={id:await nextId('V'),atividade:atId,diaRef:a.diaRef,nome:String(f.nome||'arquivo'),legenda,tipo,tamanho:f.bytes.length,hash:await sha256(f.bytes),criadoEm:new Date(now()).toISOString(),...(f.tirada?{tirada:String(f.tirada).slice(0,20)}:{}),bytes:f.bytes,gravada:false};
    await store.put('evidenceBytes',{id:e.id,bytes:e.bytes});if(f.mini)await store.put('evidenceBytes',{id:'TH-'+e.id,bytes:f.mini});const{bytes:_b,...meta}=e;await store.put('evidences',meta);await log('evidencia.anexar',{id:e.id,atividade:atId,hash:e.hash});await mark(a.diaRef);return e;
  }
  async function removerEv(id){
    const e=await store.get('evidences',id);if(!e)throw new Error('Evidência inexistente.');
    await checkOpen(e.diaRef);await store.del('evidences',id);await apagarConteudo([e]);await log('evidencia.remover',{id,hash:e.hash});await mark(e.diaRef);
  }
  async function editarLegenda(id,t){
    const e=await store.get('evidences',id);if(!e)throw new Error('Evidência inexistente.');
    await checkOpen(e.diaRef);const legenda=LEG(t);if(legenda===e.legenda)return e;
    const n={...e,legenda};await store.put('evidences',n);await log('evidencia.legenda',{id});await mark(e.diaRef);return n;
  }
  // Miniaturas são derivadas do original: não entram no log, no backup nem no código do dia.
  const miniatura=async id=>{const r=await store.get('evidenceBytes','TH-'+id);return r?r.bytes:null};
  const guardarMiniatura=(id,bytes)=>store.put('evidenceBytes',{id:'TH-'+id,bytes});
  const conteudo=async id=>{const r=await store.get('evidenceBytes',id);return r&&r.bytes||null};
  // Apaga o conteúdo do app e agenda a remoção da cópia na pasta, que acontece na próxima gravação.
  async function apagarConteudo(evid){
    if(!evid.length)return;
    for(const e of evid){await store.del('evidenceBytes',e.id);await store.del('evidenceBytes','TH-'+e.id)}
    const f=(await store.get('config','apagar-pasta'))||{id:'apagar-pasta',caminhos:[]};
    await store.put('config',{...f,caminhos:[...new Set([...f.caminhos,...evid.map(evPath)])]});
  }
  async function limparPasta(){
    const f=await store.get('config','apagar-pasta');if(!f||!f.caminhos.length)return;
    const vivos=new Set((await store.all('evidences')).map(evPath));
    for(const c of f.caminhos){
      if(vivos.has(c))continue;
      try{const ps=c.split('/'),n=ps.pop();let d=dir;for(const x of ps)d=await d.getDirectoryHandle(x);await d.removeEntry(n)}catch(e){if(e.name!=='NotFoundError')throw e}
    }
    await store.del('config','apagar-pasta');
  }
  let dir=null;const st={pend:new Set(),ultima:null,erro:null};
  const fila=()=>store.put('config',{id:'fila',dias:[...st.pend].sort()});
  async function iniciar(){
    const f=await store.get('config','fila');(f?f.dias:[]).forEach(d=>st.pend.add(d));
    // Uma vez: até a v1.4 os dias de ausência não eram gravados na pasta.
    if(!await store.get('config','ajuste-150')){
      for(const c of await store.all('config'))if(String(c.id).startsWith('ausencia-')&&c.dia)st.pend.add(c.dia);
      await fila();await store.put('config',{id:'ajuste-150',em:new Date(now()).toISOString()});
    }
  }
  async function mark(k){st.pend.add(k);await fila();await flush()}
  async function wf(root,path,data){
    const ps=path.split('/'),n=ps.pop();let d=root;
    for(const x of ps)d=await d.getDirectoryHandle(x,{create:true});
    const w=await(await d.getFileHandle(n,{create:true})).createWritable();await w.write(data);await w.close();
  }
  async function rd(root,path){
    const ps=path.split('/'),n=ps.pop();let d=root;
    for(const x of ps)d=await d.getDirectoryHandle(x);
    return(await d.getFileHandle(n)).getFile();
  }
  const u8=async f=>new Uint8Array(await f.arrayBuffer());
  const opc=async id=>(await store.get('config',id))||undefined;
  async function todosOsDias(){
    const d=new Set();
    for(const x of['activities','evidences'])for(const a of await store.all(x))d.add(a.diaRef);
    for(const s of await store.all('days'))d.add(s.day);
    for(const c of await store.all('config'))if(/^(ausencia|envio|semenvio|retrato|parcial)-/.test(String(c.id))&&c.dia)d.add(c.dia);
    return d;
  }
  async function versoesDoDia(k){const o=[];for(const a of await listar(k))if(a.edicoes){const v=await store.get('config','versoes-'+a.id);if(v)o.push(v)}return o.length?o:undefined}
  async function dayRecord(k){
    const ev=(await store.all('evidences')).filter(e=>e.diaRef===k).sort(byTime);
    return{dia:k,atividades:await listar(k),evidencias:ev.map(e=>{const{bytes,gravada,...m}=e;return{...m,arquivo:evPath(e)}}),ausencia:(await store.get('config','ausencia-'+k))||null,envio:(await store.get('config','envio-'+k))||null,semEnvio:await opc('semenvio-'+k),anulacao:await opc('ausencia-anulada-'+k),retrato:await opc('retrato-'+k),parcial:await opc('parcial-'+k),versoes:await versoesDoDia(k)};
  }
  async function syncDay(k){
    const txt=await lacrar(canon(await dayRecord(k)));
    await wf(dir,dp(k)+'/registro.json',txt);
    if(await sha256(await(await rd(dir,dp(k)+'/registro.json')).text())!==await sha256(txt))throw new Error('Releitura divergente em '+k);
    for(const e of(await store.all('evidences')).filter(x=>x.diaRef===k&&!x.gravada)){
      const bb=await store.get('evidenceBytes',e.id);if(!bb||!bb.bytes)continue;await wf(dir,evPath(e),bb.bytes);
      if(await sha256(await u8(await rd(dir,evPath(e))))!==e.hash)throw new Error('Releitura divergente da evidência '+e.id);
      e.gravada=true;await store.put('evidences',e);
    }
  }
  async function flush(){
    if(!dir)return false;
    try{
      await limparPasta();
      for(const k of[...st.pend].sort()){await syncDay(k);st.pend.delete(k)}
      await wf(dir,'config.json',await lacrar(canon(await getConfig())));
      await wf(dir,'auditoria.log',await lacrar((await audit()).map(canon).join('\n')));
      await wf(dir,'selos.json',await lacrar(canon((await store.all('days')).sort((x,y)=>x.day<y.day?-1:1))));
      await wf(dir,'pendencias.json',await lacrar(canon(await store.all('pendings'))));
      const an=await antigos(),de8=await destaques();if(an.length||Object.keys(de8).length||await dir.getFileHandle('historico-antigo.json').then(()=>true,()=>false))await wf(dir,'historico-antigo.json',await lacrar(canon({antigos:an,destaques:de8})));
      for(const pp of await store.all('pendings'))for(const f of pp.fotos||[]){const mk='pfoto-'+f.id;if(await store.get('config',mk))continue;const bb=await store.get('evidenceBytes',f.id);if(!bb)continue;await wf(dir,'fotos-pendencias/'+f.id.replace(/[^A-Za-z0-9-]/g,'_')+'.bin',bb.bytes);await store.put('config',{id:mk,em:new Date(now()).toISOString()})}
      st.ultima=new Date(now()).toISOString();st.erro=null;await fila();return true;
    }catch(e){st.erro=e.message;await fila();await log('backup.falha',{erro:e.message.slice(0,120)});return false}
  }
  // Uma pasta só pode receber a continuação do mesmo registro: nunca gravar por cima de backup alheio ou mais novo.
  async function conferirPasta(h){
    let txt;
    try{txt=await abrirTexto(await(await rd(h,'auditoria.log')).text())}catch(e){
      if(e&&e.name==='PrecisaSenha')throw new Error('Esta pasta tem um backup protegido com outra senha. Nada foi gravado nela. Escolha outra pasta ou restaure esse backup em um registro vazio.');
      if(e&&e.name==='NotFoundError'){
        try{await h.getFileHandle('selos.json')}catch(x){return}
      }
      throw new Error('A pasta tem um backup que não pôde ser lido. Nada foi gravado nela. Escolha outra pasta.');
    }
    const L=txt.split('\n').filter(Boolean);if(!L.length)return;
    let ult;try{ult=JSON.parse(L[L.length-1])}catch(e){throw new Error('O log da pasta está ilegível. Nada foi gravado nela. Escolha outra pasta.')}
    const meu=(await audit()).find(x=>x.n===ult.n);
    if(meu&&meu.hash===ult.hash)return;
    throw new Error('Esta pasta guarda o backup de outro registro, ou uma versão mais nova deste. Nada foi gravado nela. Para trazer esses dados, use "Restaurar da pasta" em um registro vazio; para começar outro backup, escolha uma pasta vazia.');
  }
  const useDir=async h=>{await conferirPasta(h);dir=h;return flush()};
  async function setDir(h){
    await conferirPasta(h);
    for(const e of await store.all('evidences')){e.gravada=false;await store.put('evidences',e)}
    for(const pp of await store.all('pendings'))for(const f of pp.fotos||[])await store.del('config','pfoto-'+f.id);
    (await todosOsDias()).forEach(d=>st.pend.add(d));
    await fila();return useDir(h);
  }
  const status=()=>({pasta:dir?(dir.name||'pasta'):null,pendentes:[...st.pend].sort(),ultima:st.ultima,erro:st.erro});
  // ---- Leitura da pasta: aceita o formato atual (AAAA/MM/DIA) e o formato antigo (DIA direto na raiz)
  async function achaDias(root){
    const mapa=new Map(),itens=async d=>{const o=[];for await(const x of d.entries())o.push(x);return o};
    const diaRe=/^\d{4}-\d{2}-\d{2}$/;
    for(const[n,hd] of await itens(root)){
      if(hd.kind!=='directory')continue;
      if(/^\d{4}$/.test(n)){
        for(const[,mh] of await itens(hd)){
          if(mh.kind!=='directory')continue;
          for(const[dk,dh] of await itens(mh))if(dh.kind==='directory'&&diaRe.test(dk))mapa.set(dk,{handle:dh,layout:'novo'});
        }
      }else if(diaRe.test(n)&&!mapa.has(n))mapa.set(n,{handle:hd,layout:'antigo'});
    }
    return mapa;
  }
  async function evidenciaNaPasta(root,dayHandle,m){
    const caminho=m.arquivo||evPath(m);
    try{return await rd(root,caminho)}catch(e){}
    if(dayHandle){try{const pasta=await dayHandle.getDirectoryHandle('evidencias');return await(await pasta.getFileHandle(caminho.split('/').pop())).getFile()}catch(e){}}
    return null;
  }
  async function diagnosticarPasta(){
    if(!dir)throw new Error('Pasta não autorizada.');
    const mapa=await achaDias(dir),probs=[];
    let novo=0,antigo=0,reg=0,evE=0,evF=0;
    for(const[dk,{handle,layout}] of mapa){
      if(layout==='novo')novo++;else antigo++;
      try{JSON.parse(await abrirTexto(await(await(await handle.getFileHandle('registro.json')).getFile()).text()));reg++}catch(e){probs.push(dk+': registro.json ausente ou ilegível')}
    }
    for(const e of await store.all('evidences')){
      if(!e.gravada)continue;
      const dh=mapa.get(e.diaRef)?mapa.get(e.diaRef).handle:null;
      if(await evidenciaNaPasta(dir,dh,e))evE++;else evF++;
    }
    return{pasta:dir.name,novoLayout:novo,antigoLayout:antigo,registrosLidos:reg,evidenciasEncontradas:evE,evidenciasFaltando:evF,problemas:probs.slice(0,10)};
  }
  async function verificarPasta(completa=false){
    if(!dir)throw new Error('Pasta não autorizada.');
    const p=[],mapa=await achaDias(dir);
    for(const k of[...new Set((await store.all('activities')).map(a=>a.diaRef))].sort()){
      if(st.pend.has(k))continue;
      try{if(await sha256(canon(await dayRecord(k)))!==await sha256(await abrirTexto(await(await(await mapa.get(k).handle.getFileHandle('registro.json')).getFile()).text())))p.push({dia:k,problema:'registro.json difere do registro local'})}
      catch(e){p.push({dia:k,problema:'registro.json ausente ou ilegível'})}
    }
    for(const e of await store.all('evidences')){
      if(!e.gravada||st.pend.has(e.diaRef))continue;
      const vf=await store.get('config','verif-'+e.id);
      if(!completa&&vf&&now()-Date.parse(vf.em)<30*864e5)continue;
      try{const f=await evidenciaNaPasta(dir,mapa.get(e.diaRef)?mapa.get(e.diaRef).handle:null,e);if(!f)throw new Error('ausente');if(await sha256(await u8(f))!==e.hash)p.push({dia:e.diaRef,problema:'evidência '+e.id+' alterada na pasta'});else await store.put('config',{id:'verif-'+e.id,em:new Date(now()).toISOString()})}
      catch(x){p.push({dia:e.diaRef,problema:'evidência '+e.id+' ausente na pasta'})}
    }
    await log('pasta.verificar',{divergencias:p.length});return p;
  }
  async function restaurar(root,segredo){
    if(!await vazio())throw new Error('Restauração só em armazenamento vazio.');
    const r={atividades:0,evidencias:0,problemas:[]};
    const txt=async(d,n)=>abrirTexto(await(await(await d.getFileHandle(n)).getFile()).text(),segredo);
    // Pasta protegida: pede a senha antes de ler o resto.
    try{await txt(root,'selos.json')}catch(e){if(e.name==='PrecisaSenha')throw e}
    const le=async(n,padrao)=>{try{return JSON.parse(await txt(root,n))}catch(e){r.problemas.push(n+' ausente ou ilegível');return padrao}};
    const mapa=await achaDias(root),atividades=[],evidencias=[],extras=[],bytes=new Map();
    for(const[dk,{handle:dh}] of mapa){
      let rec;try{rec=JSON.parse(await txt(dh,'registro.json'))}catch(e){r.problemas.push(dk+': registro.json ilegível');continue}
      atividades.push(...(rec.atividades||[]));
      for(const x of[rec.ausencia,rec.envio,rec.anulacao,rec.retrato,rec.parcial,...(rec.versoes||[])])if(x)extras.push(x);
      for(const m of rec.evidencias||[]){
        const{arquivo,...e}=m;let b=null;
        try{b=await u8(await evidenciaNaPasta(root,dh,m))}catch(x){r.problemas.push(m.id+': arquivo ausente')}
        if(b&&await sha256(b)!==m.hash){r.problemas.push(m.id+': hash não confere');b=null}
        // O índice da evidência volta mesmo sem o arquivo: o selo do dia depende dele e a falta fica visível.
        evidencias.push({...e,gravada:!!b});if(b)bytes.set(e.id,b);
      }
    }
    const lista=x=>Array.isArray(x)?x:[];
    const cfgNova=configValida(await le('config.json',null)),selos=lista(await le('selos.json',[])),pend=lista(await le('pendencias.json',[]));
    let auditoria=[];
    try{auditoria=(await txt(root,'auditoria.log')).split('\n').filter(Boolean).map(l=>JSON.parse(l))}catch(e){auditoria=[];r.problemas.push('auditoria.log ausente ou ilegível')}
    if(!atividades.length&&!selos.length&&!pend.length&&!extras.length)throw new Error('Nenhum registro encontrado nesta pasta. Confira se escolheu a pasta de backup (a que contém selos.json).');
    validarDados({atividades,evidencias,selos,pendencias:pend,auditoria,extras});
    for(const[id,b] of bytes)await store.put('evidenceBytes',{id,bytes:b});
    for(const pp of pend)for(const f of pp.fotos||[]){try{const arq=await rd(root,'fotos-pendencias/'+f.id.replace(/[^A-Za-z0-9-]/g,'_')+'.bin');await store.put('evidenceBytes',{id:f.id,bytes:await u8(arq)})}catch(e){r.problemas.push('foto '+f.id+' da pendência ausente')}}
    const ops=[...(await audit()).map(e=>['audit',null,e.id]),['config',null,'audit-cabeca'],
      ...atividades.map(x=>['activities',x]),...evidencias.map(x=>['evidences',x]),...selos.map(x=>['days',x]),...pend.map(x=>['pendings',x]),...extras.map(x=>['config',x]),...auditoria.map(x=>['audit',x]),
      ['config',{id:'seq',A:maiorSeq('A',atividades,auditoria),V:maiorSeq('V',evidencias,auditoria)}]];
    if(cfgNova)ops.push(['config',cfgNova]);
    try{const h=JSON.parse(await txt(root,'historico-antigo.json'));ops.push(...antigosOk(h.antigos).map(x=>['documents',x]));if(h.destaques)ops.push(['config',{id:'destaques',m:marcasOk(Object.keys(h.destaques))}])}catch(e){}
    await store.lote(ops);dir=root;
    r.atividades=atividades.length;r.evidencias=bytes.size;
    await log('pasta.restaurar',{atividades:r.atividades,evidencias:r.evidencias,problemas:r.problemas.length});
    r.integridade=await verifyAll();return r;
  }
  async function exportarTudo(mb=250){
    const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
    // Um arquivo JSON não passa de ~500 MB no navegador. Do menor para o maior, o que não couber fica só na pasta.
    let livre=mb*1024*1024;const cabe=new Set();
    for(const e of(await store.all('evidences')).sort((a,b)=>a.tamanho-b.tamanho))if(mb&&e.tamanho<=livre){cabe.add(e.id);livre-=e.tamanho}
    return{versao:1,versaoApp:VERSAO_APP,geradoEm:new Date(now()).toISOString(),config:await getConfig(),atividades:await store.all('activities'),
      evidencias:await Promise.all((await store.all('evidences')).map(async e=>{if(!cabe.has(e.id))return{...e,base64:null,semConteudo:true,grande:true};const r=await store.get('evidenceBytes',e.id);return r&&r.bytes?{...e,base64:b64(r.bytes)}:{...e,base64:null,semConteudo:true}})),selos:await store.all('days'),pendencias:await store.all('pendings'),auditoria:await audit(),
      pendenciasFotos:await Promise.all((await store.all('pendings')).flatMap(p=>(p.fotos||[]).map(f=>f.id)).map(async id=>{const r=await store.get('evidenceBytes',id);return r?{id,base64:b64(r.bytes)}:null})).then(a=>a.filter(Boolean)),
      ausencias:(await store.all('config')).filter(c=>String(c.id).startsWith('ausencia-')),
      envios:(await store.all('config')).filter(c=>String(c.id).startsWith('envio-')),semEnvio:(await store.all('config')).filter(c=>String(c.id).startsWith('semenvio-')),
      parciais:(await store.all('config')).filter(c=>String(c.id).startsWith('parcial-')),versoesEdicao:(await store.all('config')).filter(c=>String(c.id).startsWith('versoes-')),
      retratos:(await store.all('config')).filter(c=>String(c.id).startsWith('retrato-')),
      origemPendencias:(await store.get('config','origem-pend'))||null,antigos:await antigos(),destaques:await destaques()};
  }
  // Tudo que grava passa por uma fila única; as funções internas chamam umas às outras sem a fila, então não há impasse.
  const S=f=>(...a)=>travaOp(()=>f(...a));
  const seguro=Object.fromEntries(Object.entries({setConfig,criar,editar,excluir,anexar,removerEv,iniciar,useDir,setDir,flush,restaurar,importarTudo,migrarEvidencias,registroJsonDoDia,carregarRegistroDia,anularAusencia,marcarBackup,importarPendencias,baixar,desfazerBaixa,selar,retificar,ausencia,marcarEnviado,dispensarEnvio,salvarRascunho,limparRascunho,copiarDiaAnterior,vincularPendencia,confirmarRotina,dispensarRotina,salvarRotinas,novaRotina,editarLegenda,fecharAte,desfazerFechamento,justificar,preverAusencia,retirarPrevisao,ausenciaParcial,ajustarJornada,salvarJornada,retirarJornada,importarPonto,gravarPonto,criarPendencia,editarPendencia,moverPendencia,excluirPendencia,confirmarSaida,configurarProtecao,removerProtecao,backupSemanal,ativarSync,desativarSync,trocarPrincipal,mesclar,resolverConflito,resolverSobra,destacar,importarAntigos,apagarAntigos}).map(([k,f])=>[k,S(f)]));
  // ---- Sugestões: textos já usados, do mais frequente ao menos; locais e pessoas para completar
  async function vocabulario(){
    const m=new Map(),loc=new Map(),pes=new Map(),soma=(x,v)=>{if(v)x.set(v,(x.get(v)||0)+1)};
    for(const a of(await store.all('activities')).sort(byTime)){
      if(!a.retificaId&&a.texto.length<=300){const k=semAcento(a.texto).replace(/[\s.]+$/,''),c=m.get(k)||{n:0};m.set(k,{chave:k,n:c.n+1,texto:a.texto,categoria:a.categoria,em:a.criadoEm})}
      soma(loc,a.local);String(a.pessoas||'').split(/[,;]/).forEach(p=>soma(pes,p.trim()));
    }
    const ord=x=>[...x].sort((a,b)=>b[1]-a[1]).map(e=>e[0]).slice(0,100);
    return{textos:[...m.values()].sort((a,b)=>b.n-a.n||(a.em<b.em?1:-1)),locais:ord(loc),pessoas:ord(pes)};
  }
  function sugerir(voc,termo){
    const p=semAcento(termo).trim().split(/\s+/).filter(Boolean);
    if(p.join('').length<3)return[];
    return voc.textos.filter(t=>t.chave!==semAcento(termo).trim()&&p.every(x=>t.chave.includes(x))).slice(0,5);
  }
  const rotinaValida=(r,cfg)=>r&&typeof r.id==='string'&&typeof r.texto==='string'&&r.texto.trim()&&cfg.categorias.includes(r.categoria)&&Array.isArray(r.dias)&&r.dias.length;
  // Rotinas do dia que ainda não viraram atividade nem foram dispensadas. Nada é criado sem confirmação.
  async function rotinasDoDia(k){
    if(await store.get('days',k)||await store.get('config','ausencia-'+k))return[];
    const cfg=await getConfig(),d=new Date(k+'T12:00:00Z').getUTCDay(),feitas=new Set((await listar(k)).map(a=>a.rotinaId).filter(Boolean)),fora=new Set(((await store.get('config','rotinas-'+k))||{ids:[]}).ids);
    return cfg.rotinas.filter(r=>rotinaValida(r,cfg)&&r.dias.includes(d)&&!feitas.has(r.id)&&!fora.has(r.id));
  }
  async function confirmarRotina(k,id){
    const r=(await rotinasDoDia(k)).find(x=>x.id===id);if(!r)throw new Error('Esta rotina já foi tratada neste dia.');
    return criar({texto:r.texto,categoria:r.categoria,status:'Concluída',diaRef:k,rotinaId:id});
  }
  async function dispensarRotina(k,id){
    const c=(await store.get('config','rotinas-'+k))||{id:'rotinas-'+k,ids:[]};
    if(!c.ids.includes(id)){c.ids.push(id);await store.put('config',c)}
  }
  async function salvarRotinas(l){
    const cfg=await getConfig(),n=l.map(r=>({id:r.id,dias:[...new Set(r.dias)].sort(),categoria:r.categoria,texto:String(r.texto).trim()}));
    for(const r of n)if(!rotinaValida(r,cfg)||r.texto.length>1000||r.dias.some(d=>!(d>=0&&d<=6)))throw new Error('Rotina inválida: confira os dias, a categoria e o texto.');
    return setConfig({rotinas:n});
  }
  async function novaRotina(r){
    const cfg=await getConfig(),max=cfg.rotinas.reduce((m,x)=>Math.max(m,+String(x.id).slice(1)||0),0),id='R'+(max+1);
    await salvarRotinas([...cfg.rotinas,{...r,id}]);return id;
  }
  // ---- Situação de cada dia (faixa da semana, calendário e indicadores)
  async function lerSituacoes(){
    const n=new Map(),selos=new Map((await store.all('days')).map(d=>[d.day,d.seal])),fechados=new Set(selos.keys()),sem=new Map(),enviados=new Set(),aus=new Map(),anul=new Set(),par=new Map(),cfg=await getConfig();
    for(const a of await store.all('activities'))n.set(a.diaRef,(n.get(a.diaRef)||0)+1);
    for(const x of await store.all('config')){
      const id=String(x.id);
      if(id.startsWith('semenvio-'))sem.set(x.dia,x.selo);
      else if(id.startsWith('envio-'))enviados.add(x.dia);
      else if(id.startsWith('ausencia-anulada-'))anul.add(x.dia);
      else if(id.startsWith('ausencia-'))aus.set(x.dia,x.motivo);
      else if(id.startsWith('parcial-'))par.set(x.dia,x);
    }
    const hoje=dayKey(now()),inicio=[...n.keys(),...aus.keys()].sort()[0];
    const de=k=>{
      const q=n.get(k)||0,f=fechados.has(k),prev=!q&&!f&&!aus.get(k)?cfg.agenda[k]:null,motivo=aus.get(k)||prev||null,fer=feriado(k),util=!!jornadaPara(k,cfg)&&!fer&&!!inicio&&k>=inicio,justificativa=cfg.justificativas[k]||null;
      const sit=prev?'previsto':motivo&&!q?'ausente':enviados.has(k)?'enviado':f?(sem.get(k)===selos.get(k)?'dispensado':'fechado'):q?'aberto':k>hoje?'futuro':'vazio';
      return{dia:k,n:q,sit,motivo,corrigida:anul.has(k),util,feriado:fer,parcial:par.get(k)||null,justificativa,atraso:(sit==='aberto'||sit==='previsto')&&k<hoje};
    };
    return{de,comRegistro:[...new Set([...n.keys(),...aus.keys(),...Object.keys(cfg.agenda)])].sort(),hoje};
  }
  async function situacaoDias(ini,fim){
    const s=await lerSituacoes(),out=[];
    for(let t=Date.parse(ini+'T12:00:00Z');t<=Date.parse(fim+'T12:00:00Z');t+=864e5)out.push(s.de(new Date(t).toISOString().slice(0,10)));
    return out;
  }
  // Dias passados com atividade que ainda não foram fechados, ou fechados sem envio marcado.
  async function diasPendentes(){
    const s=await lerSituacoes(),l=s.comRegistro.map(s.de);
    return{abertos:l.filter(x=>x.atraso&&x.sit!=='previsto').map(x=>x.dia),naoEnviados:l.filter(x=>x.sit==='fechado'&&x.n&&x.dia<s.hoje).map(x=>x.dia)};
  }
  // ==== Proteção: PIN de abertura, senha do backup e código de recuperação ====
  const ITER=600000,rnd=n=>globalThis.crypto.getRandomValues(new Uint8Array(n)),sub=()=>globalThis.crypto.subtle,deB64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0)),txt8=t=>new TextEncoder().encode(t);
  const derivar=async(seg,salt,iter)=>new Uint8Array(await sub().deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:iter},await sub().importKey('raw',txt8(seg),'PBKDF2',false,['deriveBits']),256));
  const chaveAes=(raw,usos=['encrypt','decrypt'])=>sub().importKey('raw',raw,'AES-GCM',false,usos);
  const normCod=c=>String(c||'').toUpperCase().replace(/O/g,'0').replace(/[IL]/g,'1').replace(/[^0-9A-Z]/g,'');
  function novoCodigo(){const A='0123456789ABCDEFGHJKMNPQRSTVWXYZ';return[...rnd(20)].map((b,i)=>(i&&i%4===0?'-':'')+A[b&31]).join('')}
  const provar=async seg=>{const salt=rnd(16);return{salt:b64(salt),iter:ITER,prova:await sha256(await derivar(seg,salt,ITER))}};
  const confere=async(seg,p)=>await sha256(await derivar(seg,deB64(p.salt),p.iter))===p.prova;
  async function embrulhar(dek,seg){const salt=rnd(16),iv=rnd(12);return{salt:b64(salt),iter:ITER,iv:b64(iv),chave:b64(new Uint8Array(await sub().encrypt({name:'AES-GCM',iv},await chaveAes(await derivar(seg,salt,ITER)),dek)))}}
  const passarPor=async(u,F)=>new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new F('gzip'))).arrayBuffer());
  const PIN=/^\d{4,8}$/;
  function conferirSenha(s){s=String(s||'');if(s.length<10)throw new Error('A senha do backup precisa de pelo menos 10 caracteres.');return s}
  // Uma chave aleatória cifra os arquivos. Ela viaja no próprio arquivo, trancada pela senha e pelo código.
  // Neste aparelho fica guardada sem poder ser exportada, para o backup automático não pedir a senha.
  async function configurarProtecao({pin,senha}){
    if(!PIN.test(pin||''))throw new Error('O PIN precisa ter de 4 a 8 números.');conferirSenha(senha);
    const codigo=novoCodigo(),dek=rnd(32),chaves={senha:await embrulhar(dek,senha),codigo:await embrulhar(dek,normCod(codigo))};
    const trava={id:'trava',ativa:true,minutos:5,pin:await provar(pin),codigo:await provar(normCod(codigo)),erros:0,ate:0};
    await store.put('config',{id:'chave-backup',chaves,chave:await chaveAes(dek)});await store.put('config',trava);
    await log('protecao.configurar',{});(await todosOsDias()).forEach(d=>st.pend.add(d));await fila();await flush();return codigo;
  }
  const travaInfo=async()=>{const t=await store.get('config','trava');return t?{ativa:t.ativa,minutos:t.minutos,espera:Math.max(0,t.ate-now())}:null};
  // Cinco erros abrem uma espera de 30 segundos, que dobra a cada novo erro.
  async function tentar(campo,seg){
    const t=await store.get('config','trava');if(!t)return true;
    if(t.ate>now())throw new Error('Muitas tentativas. Aguarde '+Math.ceil((t.ate-now())/1000)+' segundos.');
    const ok=await confere(seg,t[campo]),erros=ok?0:t.erros+1;
    await store.put('config',{...t,erros,ate:erros>=5?now()+Math.min(3600,30*2**(erros-5))*1000:0});
    if(!ok&&erros>=5)await log('trava.bloquear',{erros});return ok;
  }
  const conferirPin=pin=>tentar('pin',String(pin||''));
  async function trocarPin(novo,codigo){
    if(!PIN.test(novo||''))throw new Error('O PIN precisa ter de 4 a 8 números.');
    if(codigo!==undefined&&!await tentar('codigo',normCod(codigo)))throw new Error('Código de recuperação incorreto.');
    const t=await store.get('config','trava');await store.put('config',{...t,pin:await provar(novo),erros:0,ate:0});await log('trava.pin',{porCodigo:codigo!==undefined});
  }
  async function ajustarTrava(p){const t=await store.get('config','trava');if(!t)throw new Error('Configure a proteção primeiro.');await store.put('config',{...t,ativa:!!p.ativa,minutos:[1,5,15,30].includes(p.minutos)?p.minutos:t.minutos});await log('trava.ajustar',{ativa:!!p.ativa})}
  async function removerProtecao(){await store.lote([['config',null,'trava'],['config',null,'chave-backup']]);await log('protecao.remover',{});(await todosOsDias()).forEach(d=>st.pend.add(d));await fila();await flush()}
  const CAB='{"app":"registro-trabalhos","tipo":"cifrado"';
  const temCifra=async()=>!!await store.get('config','chave-backup'),ehCifrado=t=>typeof t==='string'&&t.startsWith(CAB);
  async function lacrar(t){
    const k=await store.get('config','chave-backup');if(!k)return t;
    const iv=rnd(12),d=await sub().encrypt({name:'AES-GCM',iv},k.chave,await passarPor(txt8(t),CompressionStream));
    return CAB+',"versao":1,"chaves":'+JSON.stringify(k.chaves)+',"iv":"'+b64(iv)+'","dados":"'+b64(new Uint8Array(d))+'"}';
  }
  const abertas=new Map();
  async function abrirTexto(t,segredo){
    if(!ehCifrado(t))return t;
    let o;try{o=JSON.parse(t)}catch(e){throw new Error('Arquivo cifrado incompleto ou danificado.')}
    const ler=async k=>new TextDecoder().decode(await passarPor(new Uint8Array(await sub().decrypt({name:'AES-GCM',iv:deB64(o.iv)},k,deB64(o.dados))),DecompressionStream)),id=o.chaves.senha.salt;
    const minha=await store.get('config','chave-backup');
    if(minha&&minha.chaves.senha.salt===id)return ler(minha.chave);
    if(abertas.has(id))return ler(abertas.get(id));
    if(segredo)for(const[w,s]of[[o.chaves.senha,segredo],[o.chaves.codigo,normCod(segredo)]])try{
      const k=await chaveAes(new Uint8Array(await sub().decrypt({name:'AES-GCM',iv:deB64(w.iv)},await chaveAes(await derivar(s,deB64(w.salt),w.iter)),deB64(w.chave))));
      const r=await ler(k);abertas.set(id,k);return r;
    }catch(e){if(e.name!=='OperationError')throw e}
    const e=new Error(segredo?'Senha ou código incorreto.':'Este backup é protegido por senha.');e.name='PrecisaSenha';throw e;
  }
  // ---- Backup automático na pasta: leve a cada fechamento, completo uma vez por semana
  async function backupNaPasta(completo){
    if(!dir||!await temCifra())return false;
    const nome=(completo?'completo-':'dia-')+dayKey(now())+'.rtb';
    await wf(dir,'backups/'+nome,await lacrar(JSON.stringify(await exportarTudo(completo?80:0))));
    // Só os arquivos criados aqui são apagados: ficam os 30 últimos leves e os 8 últimos completos.
    const d=await dir.getDirectoryHandle('backups'),l=[];for await(const[n]of d.entries())if(/^(dia|completo)-\d{4}-\d{2}-\d{2}\.rtb$/.test(n))l.push(n);
    for(const[p,q]of[['dia-',30],['completo-',8]])for(const n of l.filter(x=>x.startsWith(p)).sort().reverse().slice(q))await d.removeEntry(n);
    if(completo){await store.put('config',{id:'backup-completo',em:new Date(now()).toISOString()});await marcarBackup()}
    return nome;
  }
  async function backupSemanal(){
    if(!dir||!await temCifra()||await vazio())return false;
    const u=await store.get('config','backup-completo');if(u&&now()-Date.parse(u.em)<7*864e5)return false;
    return backupNaPasta(true);
  }
  // Registros com mais de cinco anos: o app só avisa, nunca apaga.
  async function guarda(){
    const h=dayKey(now()),lim=(+h.slice(0,4)-5)+h.slice(4),d=[...await todosOsDias()].sort(),v=d.filter(x=>x<lim);
    return{primeiro:d[0]||null,vencidos:v.length,limite:lim};
  }

  // ==== Aparelhos: junta registros de mais de um aparelho ====
  // Um aparelho é o principal e só ele fecha dias, para existir uma única sequência de códigos.
  const h16=async o=>(await sha256(canon(o))).slice(0,16),aparelho=async()=>(await store.get('config','aparelho'))||null;
  const CFG_S=['nome','para','cc','categorias','tiposDoc','atalhos','rotinas','modeloEmail','jornadas'],CFG_M=['agenda','justificativas','jornadaDia'];
  const EXTRA=/^(ausencia|ausencia-anulada|envio|semenvio|retrato|parcial)-\d{4}-\d{2}-\d{2}$/;
  async function ativarSync({nome,principal}){
    nome=String(nome||'').trim().slice(0,40);if(!nome)throw new Error('Dê um nome a este aparelho.');
    const a=await aparelho();if(a)throw new Error('Este aparelho já está ligado.');
    // Fora do principal, os números novos saem de uma faixa própria, para nunca repetir os do outro.
    const r=new DataView(rnd(4).buffer).getUint32(0),n={id:'aparelho',uid:[...rnd(6)].map(x=>x.toString(16).padStart(2,'0')).join(''),nome,principal:!!principal,bloco:principal?0:1000+r%9000};
    await store.put('config',n);await log('sync.ativar',{aparelho:n.uid,principal:n.principal});return n;
  }
  async function desativarSync(){
    const ops=[['config',null,'aparelho'],['config',null,'sync-conflitos'],['config',null,'sync-resolvidos']];
    for(const k of await store.keys('config'))if(/^sync-base-/.test(String(k)))ops.push(['config',null,k]);
    await store.lote(ops);await log('sync.desativar',{});
  }
  async function trocarPrincipal(){const a=await aparelho();if(!a)throw new Error('Ligue os aparelhos primeiro.');await store.put('config',{...a,principal:!a.principal,bloco:a.bloco||(a.principal?1000+new DataView(rnd(4).buffer).getUint32(0)%9000:0),alinhado:true});await log('sync.principal',{principal:!a.principal})}
  // Só os campos que importam: datas internas e marcas deste aparelho não contam como diferença.
  const vistaPend=p=>({id:p.id,titulo:p.titulo,prazo:p.prazo||null,status:p.status,categoria:p.categoria||null,docRef:p.docRef||null,baixa:p.baixa||null,atividadeId:p.atividadeId||null,excluida:!!p.excluida,alta:!!p.alta,origem:p.origem||null,lista:(p.checklist||[]).map(x=>[x.titulo,!!x.feito])});
  const vistaEv=e=>({id:e.id,atividade:e.atividade,dia:e.diaRef,legenda:e.legenda||'',hash:e.hash});
  async function estado(){
    const cf=await store.all('config'),c=await getConfig(),C=new Map();
    for(const k of CFG_S)if(c[k]!==undefined)C.set(k,c[k]);
    for(const k of CFG_M)for(const x in c[k]||{})C.set(k+':'+x,c[k][x]);
    const m=(l,k='id')=>new Map(l.map(x=>[x[k],x]));
    return{A:m(await store.all('activities')),V:new Map(cf.filter(x=>/^versoes-/.test(x.id)).map(x=>[x.atividade,x])),E:m(await store.all('evidences')),P:m(await store.all('pendings')),D:m(await store.all('days')),X:m(cf.filter(x=>EXTRA.test(x.id))),S:m(cf.filter(x=>/^sobra-/.test(x.id))),C,N:m(await antigos()),Q:new Map(Object.entries(await destaques()))};
  }
  async function hashes(s){
    const H=new Map();
    for(const[id,a]of s.A)H.set('a:'+id,await h16({a,v:s.V.get(id)||null}));
    for(const[id,e]of s.E)H.set('e:'+id,await h16(vistaEv(e)));
    for(const[id,p]of s.P)H.set('p:'+id,await h16(vistaPend(p)));
    for(const[id,x]of s.X)H.set('x:'+id,await h16(x));
    for(const[k,v]of s.C)H.set('c:'+k,await h16(v));
    // O nome do arquivo de origem e o aviso de repetido não contam como diferença.
    for(const[id,{arquivo,repetido,...x}]of s.N)H.set('n:'+id,await h16(x));
    for(const id of s.Q.keys())H.set('q:'+id,'1');
    return H;
  }
  // Pacote deste aparelho: textos e índices. O conteúdo das evidências nunca vai.
  async function pacote(){
    const ap=await aparelho();if(!ap)throw new Error('Ligue os aparelhos primeiro.');
    const s=await estado(),H=await hashes(s),mudei={},lim=({gravada,...e})=>({...e,ap:e.ap||ap.uid,apNome:e.apNome||ap.nome}),v=[...s.V.values()];
    for(const c of await store.all('config'))if(/^sync-base-/.test(c.id)){const m={};for(const k in c.m)if(H.get(k)!==c.m[k])m[k]=c.m[k];mudei[c.id.slice(10)]=m}
    const d={principal:ap.principal,mudei,atividades:[...s.A.values()],versoes:v,evidencias:[...s.E.values()].map(lim),selos:[...s.D.values()],pendencias:[...s.P.values()].map(({fotos,...p})=>({...p,fotos:[]})),extras:[...s.X.values()],ajustes:[...s.C],sobras:[...s.S.values()].map(x=>({...x,evs:(x.evs||[]).map(lim)})),antigos:[...s.N.values()],destaques:[...s.Q.keys()].sort(),
      resolvidos:((await store.get('config','sync-resolvidos'))||{m:{}}).m,resolvidas:((await store.get('config','sync-resolvidas'))||{m:{}}).m};
    return{app:'registro-trabalhos',tipo:'aparelho',versao:1,aparelho:{uid:ap.uid,nome:ap.nome},geradoEm:new Date(now()).toISOString(),sha:await sha256(canon(d)),dados:d};
  }
  async function conferirPacote(p){
    if(!p||p.app!=='registro-trabalhos'||p.tipo!=='aparelho')throw new Error('O arquivo não é uma cópia de aparelho.');
    if(p.versao!==1)throw new Error('A cópia veio de uma versão mais nova. Atualize este app.');
    const d=p.dados;if(!d||await sha256(canon(d))!==p.sha||!p.aparelho||!/^[0-9a-f]{12}$/.test(p.aparelho.uid))throw new Error('Cópia de aparelho danificada.');
    for(const k of['atividades','versoes','evidencias','selos','pendencias','extras','ajustes','sobras'])if(!Array.isArray(d[k]))throw new Error('Cópia de aparelho incompleta.');
    if(d.extras.some(x=>!x||!EXTRA.test(x.id))||d.versoes.some(x=>!x||x.id!=='versoes-'+x.atividade||!Array.isArray(x.lista))||d.sobras.some(x=>!x||!/^sobra-A\d{6,}-[0-9a-f]{16}$/.test(x.id)||!x.atividade)||d.ajustes.some(x=>!Array.isArray(x)||!(CFG_S.includes(x[0])||CFG_M.includes(String(x[0]).split(':')[0]))))throw new Error('Cópia de aparelho com dados inválidos.');
    validarDados({atividades:[...d.atividades,...d.sobras.filter(x=>!d.atividades.some(a=>a.id===x.atividade.id)).map(x=>x.atividade).filter((a,i,l)=>l.findIndex(y=>y.id===a.id)===i)],evidencias:d.evidencias,selos:d.selos,pendencias:d.pendencias,auditoria:[],extras:[...d.extras,...d.versoes]});
    if(d.antigos!==undefined&&(!Array.isArray(d.antigos)||antigosOk(d.antigos).length!==d.antigos.length||!Array.isArray(d.destaques)||Object.keys(marcasOk(d.destaques)).length!==new Set(d.destaques).size))throw new Error('Cópia de aparelho com histórico inválido.');
    if(!await cadeiaOk(d.atividades,d.evidencias,d.selos,[...d.extras,...d.versoes]))throw new Error('Os dias fechados do outro aparelho não conferem. Nada foi juntado.');
    return d;
  }
  async function cadeiaOk(atividades,evidencias,selos,extras){
    if(!selos.length)return true;
    const m=memStore();await m.lote([...atividades.map(x=>['activities',x]),...evidencias.map(x=>['evidences',x]),...selos.map(x=>['days',x]),...extras.map(x=>['config',x])]);
    return(await makeApp(m,now).verifyAll()).chain.ok;
  }
  async function mesclar(p,op={}){
    const d=await conferirPacote(p),ap=await aparelho();if(!ap)throw new Error('Ligue os aparelhos primeiro.');
    const de=p.aparelho;if(de.uid===ap.uid)return{igual:true};
    if(ap.principal&&d.principal)throw new Error('Há dois aparelhos principais: este e "'+de.nome+'". Só um pode fechar dias. Troque em um deles.');
    const B=((await store.get('config','sync-base-'+de.uid))||{m:{}}).m,s=await estado(),antes=await estado(),r={novas:0,alteradas:0,apagadas:0,fechados:0,reabertos:0,sobras:0,conflitos:0},mover=[],apagarBytes=[];
    const T={A:new Map(d.atividades.map(x=>[x.id,x])),V:new Map(d.versoes.map(x=>[x.atividade,x])),E:new Map(d.evidencias.map(x=>[x.id,x])),P:new Map(d.pendencias.map(x=>[x.id,x])),D:new Map(d.selos.map(x=>[x.id,x])),X:new Map(d.extras.map(x=>[x.id,x])),C:new Map(d.ajustes),S:new Map(),N:new Map((d.antigos||[]).map(x=>[x.id,x])),Q:new Map((d.destaques||[]).map(k=>[k,true]))};
    const resolvidas=((await store.get('config','sync-resolvidas'))||{m:{}}).m,meusRes=((await store.get('config','sync-resolvidos'))||{m:{}}).m,pular=new Set();
    // 1. Mesmo número em registros diferentes, de antes de ligar: o aparelho que não é principal renumera o dele.
    for(const[id,t]of T.A){const l=s.A.get(id);if(!l||l.criadoEm===t.criadoEm)continue;
      if(ap.principal){pular.add('a:'+id);pular.add('q:'+id);for(const e of T.E.values())if(e.atividade===id)pular.add('e:'+e.id);continue}
      const n=await nextId('A');s.A.delete(id);s.A.set(n,{...l,id:n});if(s.Q.delete(id))s.Q.set(n,true);const v=s.V.get(id);if(v){s.V.delete(id);s.V.set(n,{...v,id:'versoes-'+n,atividade:n})}
      for(const e of s.E.values())if(e.atividade===id)s.E.set(e.id,{...e,atividade:n});
      for(const q of s.P.values())if(q.atividadeId===id||q.atividadeOrigem===id)s.P.set(q.id,{...q,...(q.atividadeId===id?{atividadeId:n}:{}),...(q.atividadeOrigem===id?{atividadeOrigem:n}:{})});
      for(const a of s.A.values())if(a.retificaId===id)s.A.set(a.id,{...a,retificaId:n});
    }
    for(const[id,t]of T.E){const l=s.E.get(id);if(!l||l.hash===t.hash&&l.criadoEm===t.criadoEm)continue;
      if(ap.principal){pular.add('e:'+id);continue}
      const n=await nextId('V');s.E.delete(id);s.E.set(n,{...l,id:n,gravada:false});mover.push([id,n]);
    }
    const H0=await hashes(s);
    const sobra=async(a,v,evs,tipo)=>{const id='sobra-'+a.id+'-'+await h16(a);if(resolvidas[id]!==undefined||s.S.has(id))return;s.S.set(id,{id,atividade:a,evs,tipo,de:ap.principal?de.nome:ap.nome,em:new Date(now()).toISOString()});r.sobras++};
    // 2. Dias fechados: quem não é principal acompanha a sequência do principal.
    if(d.principal){
      const fora=[...s.D.values()].filter(x=>{const t=T.D.get(x.id);return!t||t.seal!==x.seal});
      if(fora.length&&!ap.alinhado&&!op.confirmado)return{confirmar:fora.map(x=>x.day).sort()};
      for(const x of fora){s.D.delete(x.id);s.X.delete('retrato-'+x.day);r.reabertos++}
      for(const x of[...T.D.values()].sort((a,b)=>a.day<b.day?-1:1)){
        if(s.D.has(x.id))continue;const k=x.day;
        for(const a of[...s.A.values()].filter(a=>a.diaRef===k)){
          const t=T.A.get(a.id),evs=[...s.E.values()].filter(e=>e.atividade===a.id&&!T.E.has(e.id));
          // O principal já conhecia e tirou: não volta como sobra.
          if(!t&&B['a:'+a.id]&&H0.get('a:'+a.id)===B['a:'+a.id]){s.A.delete(a.id);s.V.delete(a.id)}
          else if(!t||t.diaRef!==k){await sobra(a,s.V.get(a.id),evs,'nova');s.A.delete(a.id);s.V.delete(a.id)}
          else if(H0.get('a:'+a.id)!==await h16({a:t,v:T.V.get(a.id)||null})&&H0.get('a:'+a.id)!==B['a:'+a.id])await sobra(a,null,evs,'edicao');
          else if(evs.length)await sobra(a,null,evs,'evidencia');
        }
        for(const e of[...s.E.values()])if(e.diaRef===k&&!T.E.has(e.id))s.E.delete(e.id);
        for(const a of T.A.values())if(a.diaRef===k){s.A.set(a.id,a);if(T.V.has(a.id))s.V.set(a.id,T.V.get(a.id));else s.V.delete(a.id)}
        for(const e of T.E.values())if(e.diaRef===k){const l=s.E.get(e.id);s.E.set(e.id,l?{...e,gravada:l.gravada,...(l.ap?{}:{ap:undefined,apNome:undefined})}:e)}
        for(const q of['ausencia-','retrato-','parcial-']){if(T.X.has(q+k))s.X.set(q+k,T.X.get(q+k));else s.X.delete(q+k)}
        s.D.set(x.id,x);r.fechados++;
      }
    }
    const ult=[...s.D.keys()].sort().pop()||'';
    if(d.principal)for(const a of[...s.A.values()])if(a.diaRef<=ult&&!s.D.has(a.diaRef)&&!T.A.has(a.id)){
      const evs=[...s.E.values()].filter(e=>e.atividade===a.id);if(!(B['a:'+a.id]&&H0.get('a:'+a.id)===B['a:'+a.id]))await sobra(a,null,evs,'nova');
      s.A.delete(a.id);s.V.delete(a.id);evs.forEach(e=>s.E.delete(e.id));
    }
    // 3. Comparação de três pontas: o daqui, o de lá e o último estado em que os dois concordaram.
    const HL=await hashes(s),HT=await hashes(T),base={},conf=[],delesobre=(d.mudei&&typeof d.mudei==='object'&&d.mudei[ap.uid])||{},preferido=d.principal||(!ap.principal&&de.uid>ap.uid);
    for(const k of new Set([...HT.keys(),...Object.keys(B),...Object.keys(delesobre)])){
      if(pular.has(k))continue;
      const t=k[0],id=k.slice(2),L=HL.get(k),R=HT.get(k),b=B[k],M={a:'A',e:'E',p:'P',x:'X',c:'C',n:'N',q:'Q'}[t];
      // Aparelho em versão anterior à 2.1 não manda estes dois: a falta não quer dizer que apagou.
      if((t==='n'||t==='q')&&d.antigos===undefined){if(b!==undefined)base[k]=b;continue}
      const guardar=()=>{if(R)base[k]=R};
      const usar=()=>{
        const v=T[M].get(id);
        if(t==='a'){s.A.set(id,v);if(T.V.has(id))s.V.set(id,T.V.get(id));else s.V.delete(id)}
        else if(t==='p'){const l=s.P.get(id)||{};s.P.set(id,{...l,...v,fotos:l.fotos||[]})}
        else s[M].set(id,v);
        r[L?'alteradas':'novas']++;guardar();
      };
      const diaDe=t==='a'?(T.A.get(id)||s.A.get(id)||{}).diaRef:t==='e'?(T.E.get(id)||s.E.get(id)||{}).diaRef:t==='x'&&/^(ausencia-\d|retrato|parcial)/.test(id)?id.slice(-10):null;
      if(diaDe&&diaDe<=ult){
        // Dia fechado não muda. O que chegou depois do fechamento espera uma decisão no principal.
        if(ap.principal&&t==='a'&&R&&R!==L&&R!==b)await sobra(T.A.get(id),null,[...T.E.values()].filter(e=>e.atividade===id&&!s.E.has(e.id)),L?'edicao':'nova');
        guardar();continue;
      }
      if(L===R){guardar();if(t==='p'){const l=s.P.get(id),q=T.P.get(id);if(l&&l.sujo&&!q.sujo&&q.noTarefas){const n={...l,noTarefas:true};delete n.sujo;delete n.reaberta;delete n.excluir;s.P.set(id,n)}}continue}
      if(!R){
        // Apagar o histórico importado vale só para o aparelho onde foi apagado.
        if(t==='n')continue;
        if(t==='q'){if(L!==undefined&&(L===b||delesobre[k]===L)){s.Q.delete(id);r.alteradas++}continue}
        if(L!==undefined&&(L===b||delesobre[k]===L)){
          if(t==='a'){s.A.delete(id);s.V.delete(id)}else if(t==='e'){s.E.delete(id);apagarBytes.push(id)}else s[M].delete(id);
          r.apagadas++;
        }
        continue;
      }
      if(L===undefined){if(b===undefined||R!==b)usar();else guardar();continue}
      // Mesmo dia importado de arquivos diferentes: fica o envio mais recente nos dois aparelhos.
      if(t==='n'){const x=T.N.get(id).enviadoEm||'',y=s.N.get(id).enviadoEm||'';if(x>y||(x===y&&R>L))usar();else guardar();continue}
      // Quem mudou depois de ver o valor do outro vence. Se os dois mudaram assim, vale o do principal.
      const ele=delesobre[k]===L,eu=R===b;
      if(ele&&(!eu||preferido)){usar();continue}
      if(eu){guardar();continue}
      if(b===L||(d.resolvidos||{})[k]===L){usar();continue}
      if(meusRes[k]===R){guardar();continue}
      if(t==='c'||t==='x'){if(d.principal)usar();else guardar();continue}
      conf.push({k,uid:de.uid,nome:de.nome,tipo:t,meu:t==='a'?s.A.get(id):s[M].get(id),outro:T[M].get(id),outraVersao:t==='a'?T.V.get(id)||null:undefined,hash:R});if(b!==undefined)base[k]=b;
    }
    if(r.apagadas>20&&!op.confirmado)throw new Error('O outro aparelho apagou '+r.apagadas+' registros de uma vez. Por segurança, nada foi juntado. Confira se ele foi limpo ou restaurado.');
    // 4. Sobras: do outro para o principal; do principal volta a decisão.
    if(ap.principal)for(const x of d.sobras)if(resolvidas[x.id]===undefined&&!s.S.has(x.id)){s.S.set(x.id,x);r.sobras++}
    if(d.principal)for(const[id,x]of[...s.S])if((d.resolvidas||{})[id]!==undefined){s.S.delete(id);if(d.resolvidas[id]===null)for(const e of x.evs||[])if(!s.E.has(e.id))apagarBytes.push(e.id)}
    for(const e of[...s.E.values()])if(!s.A.has(e.atividade)){s.E.delete(e.id)}
    if(!await cadeiaOk([...s.A.values()],[...s.E.values()],[...s.D.values()],[...s.X.values(),...s.V.values()]))throw new Error('A junção deixaria um dia fechado sem conferir. Nada foi alterado.');
    // 5. Grava só o que mudou, de uma vez.
    const ops=[],dias=new Set(),dif=(st1,a,b2)=>{for(const[k,v]of b2)if(!a.has(k)||canon(a.get(k))!==canon(v)){ops.push([st1,v]);if(v.diaRef||v.dia||v.day)dias.add(v.diaRef||v.dia||v.day)}for(const[k,v]of a)if(!b2.has(k)){ops.push([st1,null,v.id]);if(v.diaRef||v.dia||v.day)dias.add(v.diaRef||v.dia||v.day)}};
    dif('activities',antes.A,s.A);dif('evidences',antes.E,s.E);dif('pendings',antes.P,s.P);dif('days',antes.D,s.D);dif('config',antes.X,s.X);dif('config',antes.V,s.V);dif('config',antes.S,s.S);
    for(const[id,x]of s.N)if(antes.N.get(id)!==x&&canon(antes.N.get(id)||null)!==canon(x))ops.push(['documents',x]);
    if([...antes.Q.keys()].sort().join()!==[...s.Q.keys()].sort().join())ops.push(['config',{id:'destaques',m:marcasOk([...s.Q.keys()])}]);
    if(canon([...antes.C].sort())!==canon([...s.C].sort())){const c=await getConfig();for(const k of CFG_M)c[k]={};for(const[k,v]of s.C){const[m,...x]=k.split(':');if(CFG_M.includes(m))c[m][x.join(':')]=v;else c[k]=v}ops.push(['config',c])}
    const velhos=((await store.get('config','sync-conflitos'))||{lista:[]}).lista.filter(x=>x.uid!==de.uid);r.conflitos=conf.length;
    const mudou=ops.length;
    for(const[a,b2]of mover)for(const p2 of['','TH-']){const x=await store.get('evidenceBytes',p2+a);if(x)await store.put('evidenceBytes',{...x,id:p2+b2})}
    ops.push(['config',{id:'sync-conflitos',lista:[...velhos,...conf]}],['config',{id:'sync-base-'+de.uid,nome:de.nome,em:p.geradoEm,visto:p.sha,principal:!!d.principal,m:base}]);
    if(d.principal&&!ap.alinhado)ops.push(['config',{...ap,alinhado:true}]);
    await store.lote(ops);
    for(const[a]of mover){await store.del('evidenceBytes',a);await store.del('evidenceBytes','TH-'+a)}
    for(const id of apagarBytes){await store.del('evidenceBytes',id);await store.del('evidenceBytes','TH-'+id)}
    if(mudou){await log('sync.receber',{de:de.uid,...r});for(const k of dias)if(isDia(k))st.pend.add(k);await fila();await flush()}
    return{...r,mudou:!!mudou};
  }
  const conflitos=async()=>((await store.get('config','sync-conflitos'))||{lista:[]}).lista;
  async function resolverConflito(k,uid,qual){
    const l=await conflitos(),c=l.find(x=>x.k===k&&x.uid===uid);if(!c)throw new Error('Este conflito já foi resolvido.');
    const ops=[['config',{id:'sync-conflitos',lista:l.filter(x=>x!==c)}]],id=k.slice(2);let dia=null;
    if(qual==='outro'){
      if(c.tipo==='a'){await checkOpen(c.outro.diaRef);dia=c.outro.diaRef;ops.push(['activities',c.outro],c.outraVersao?['config',c.outraVersao]:['config',null,'versoes-'+id])}
      else if(c.tipo==='e'){const l2=await store.get('evidences',id)||{};ops.push(['evidences',{...c.outro,gravada:l2.gravada}]);dia=c.outro.diaRef}
      else{const l2=await store.get('pendings',id)||{};ops.push(['pendings',{...l2,...c.outro,fotos:l2.fotos||[]}])}
    }else{const x=(await store.get('config','sync-resolvidos'))||{id:'sync-resolvidos',m:{}};x.m[k]=c.hash;ops.push(['config',x])}
    const b=(await store.get('config','sync-base-'+uid))||{id:'sync-base-'+uid,m:{}};b.m[k]=c.hash;ops.push(['config',b]);
    await store.lote(ops);await log('sync.resolver',{item:k,escolha:qual});if(dia)await mark(dia);
  }
  const sobras=async()=>(await store.all('config')).filter(x=>/^sobra-/.test(x.id)).sort((a,b)=>byTime(a.atividade,b.atividade));
  // Chegou depois do fechamento: entra hoje, com a data original no texto, ou é descartada. Só no principal.
  async function resolverSobra(id,trazer){
    const ap=await aparelho(),x=await store.get('config',id);if(!x)throw new Error('Este registro já foi resolvido.');
    if(!ap||!ap.principal)throw new Error('Decida no aparelho principal.');
    let novo=null;
    if(trazer){
      const a=x.atividade,cfg=await getConfig(),h=horaDe(a),pre=(x.tipo==='edicao'?'Versão do outro aparelho, de ':'Em ')+brDate(a.diaRef).slice(0,5)+(h?' às '+h:'')+': ';
      const{id:_i,criadoEm,diaRef,horaExec,edicoes,retificaId,motivoRet,rotinaId,...c}=a;
      const n=await criar({...c,texto:pre+a.texto,diaRef:dayKey(now()),categoria:cfg.categorias.includes(a.categoria)?a.categoria:cfg.categorias.includes('Outros')?'Outros':cfg.categorias[0]});novo=n.id;
      for(const e of x.evs||[])await store.put('evidences',{...e,atividade:n.id,diaRef:n.diaRef,gravada:false});
    }
    const m=(await store.get('config','sync-resolvidas'))||{id:'sync-resolvidas',m:{}};m.m[id]=novo;
    await store.lote([['config',m],['config',null,id]]);await log('sync.sobra',{item:id,nova:novo});if(novo)await mark(dayKey(now()));return novo;
  }
  async function outrosAparelhos(){return(await store.all('config')).filter(x=>/^sync-base-/.test(x.id)).map(x=>({uid:x.id.slice(10),nome:x.nome,em:x.em,visto:x.visto,principal:x.principal}))}
  // ==== Relatórios por período ====
  const curto=k=>k.slice(8)+'/'+k.slice(5,7),MA=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'],MN=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const ultimoDia=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate(),segunda=k=>somaD(k,-((semana(k)+6)%7));
  // tipo: semana, mes, semestre, ano ou livre. "ref" é um dia dentro do período.
  function periodoDe(tipo,ref,ate){
    if(!isDia(ref))throw new Error('Data inválida.');const a=ref.slice(0,4),m=ref.slice(0,7);
    if(tipo==='semana'){const i=segunda(ref);return{de:i,ate:somaD(i,6),titulo:'Semana de '+curto(i)+' a '+brDate(somaD(i,6))}}
    if(tipo==='mes')return{de:m+'-01',ate:m+'-'+ultimoDia(m),titulo:MN[+m.slice(5)-1]+' de '+a};
    if(tipo==='semestre'){const p=+m.slice(5)<7;return{de:a+(p?'-01-01':'-07-01'),ate:a+(p?'-06-30':'-12-31'),titulo:(p?'1º':'2º')+' semestre de '+a}}
    if(tipo==='ano')return{de:a+'-01-01',ate:a+'-12-31',titulo:'Ano de '+a};
    if(!isDia(ate)||ate<ref)throw new Error('Período inválido: confira as datas.');if(diffDias(ref,ate)>1830)throw new Error('Período acima de cinco anos.');
    return{de:ref,ate,titulo:brDate(ref)+' a '+brDate(ate)};
  }
  const vizinho=(tipo,ref,n)=>{const p=periodoDe(tipo,ref);if(tipo==='semana')return somaD(p.de,7*n);const d=new Date(p.de+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n*({mes:1,semestre:6,ano:12}[tipo]));return d.toISOString().slice(0,10)};
  const destaques=async()=>((await store.get('config','destaques'))||{m:{}}).m;
  // A marca fica fora da atividade: dá para destacar um registro de dia fechado sem mudar o que foi fechado.
  async function destacar(id,sim){if(!await store.get('activities',id))throw new Error('Atividade inexistente.');const m=await destaques();if(sim)m[id]=true;else delete m[id];await store.put('config',{id:'destaques',m});await flush()}
  async function relatorio(de,ate,titulo,pessoal=false){
    const no=k=>k>=de&&k<=ate,cfg=await getConfig(),s=await lerSituacoes(),rows=(await buscar({de,ate})).sort((x,y)=>x.diaRef!==y.diaRef?(x.diaRef<y.diaRef?-1:1):porHora(x,y)),des=await destaques(),hoje=s.hoje;
    const r={de,ate,titulo,pessoal,nome:cfg.nome||'',total:rows.length,status:{'Concluída':0,'Em andamento':0,'Aguardando':0},min:0,comTempo:0,evidencias:0,retroativos:0,retificacoes:0},cat=new Map(),porMes=diffDias(de,ate)>62,porDia=diffDias(de,ate)<10,b=new Map(),chave=k=>porMes?k.slice(0,7):porDia?k:segunda(k);r.granTxt=porMes?'por mês':porDia?'por dia':'por semana';r.granCab=porMes?'Mês':porDia?'Dia':'Semana';
    for(let k=de;k<=ate&&k<=hoje;k=somaD(k,porMes?28:porDia?1:7)){b.set(chave(k),null)}if(ate<=hoje||hoje>=de)b.set(chave(ate<hoje?ate:hoje),null);
    for(const k of[...b.keys()])b.set(k,{n:0,concluidas:0,min:0,evidencias:0,antigos:0});
    const bal=k=>{const c=chave(k);if(!b.has(c))b.set(c,{n:0,concluidas:0,min:0,evidencias:0,antigos:0});return b.get(c)};
    for(const a of rows){
      const x=bal(a.diaRef),c=cat.get(a.categoria)||{categoria:a.categoria,n:0,min:0,comTempo:0};
      r.status[a.status]=(r.status[a.status]||0)+1;x.n++;c.n++;if(a.status==='Concluída')x.concluidas++;x.evidencias+=a.evidencias;r.evidencias+=a.evidencias;
      if(a.duracao){r.min+=a.duracao;r.comTempo++;x.min+=a.duracao;c.min+=a.duracao;c.comTempo++}
      if(a.retroativo)r.retroativos++;if(a.retificaId)r.retificacoes++;cat.set(a.categoria,c);
    }
    r.categorias=[...cat.values()].sort((x,y)=>y.n-x.n||x.categoria.localeCompare(y.categoria,'pt-BR'));
    // E-mails antigos: contados à parte, nunca somados aos registros do app.
    const ant=(await store.all('documents')).filter(x=>x.tipo==='antigo'&&no(x.dia));for(const x of ant)bal(x.dia).antigos+=x.itens.length;
    r.antigos={dias:ant.length,itens:ant.reduce((t,x)=>t+x.itens.length,0)};
    r.evolucao=[...b].sort((x,y)=>x[0]<y[0]?-1:1).map(([k,v])=>({rotulo:porMes?MA[+k.slice(5,7)-1]+'/'+k.slice(2,4):porDia?SEMX[semana(k)].slice(0,3)+' '+curto(k):curto(k<de?de:k)+' a '+curto(somaD(k,6)>ate?ate:somaD(k,6)),...v}));
    const d=r.dias={registro:0,fechados:0,enviados:0,semRegistro:0,justificados:0,feriados:0,ausencias:{}};
    for(let k=de;k<=ate&&k<=hoje;k=somaD(k,1)){const x=s.de(k);if(x.n)d.registro++;if(x.sit==='fechado'||x.sit==='enviado'||x.sit==='dispensado')d.fechados++;if(x.sit==='enviado')d.enviados++;if(x.feriado&&semana(k)%6)d.feriados++;
      if(x.sit==='ausente'){if(x.corrigida)continue;const m=pessoal?x.motivo:motivoPublico(x.motivo);d.ausencias[m]=(d.ausencias[m]||0)+1}else if(x.sit==='vazio'&&x.util&&k<hoje){if(x.justificativa)d.justificados++;else d.semRegistro++}}
    r.envio={mesmo:0,um:0,mais:0,nao:0};const comEv=new Set(rows.filter(a=>a.evidencias).map(a=>a.diaRef));d.semEvidencia=new Set(rows.map(a=>a.diaRef)).size-comEv.size;
    const envs=new Map((await store.all('config')).filter(x=>String(x.id).startsWith('envio-')).map(x=>[x.dia,x.enviadoEm]));
    const sel=new Map((await store.all('days')).map(d=>[d.day,d.seal])),disp=new Set((await store.all('config')).filter(x=>String(x.id).startsWith('semenvio-')&&x.selo===sel.get(x.dia)&&!envs.has(x.dia)).map(x=>x.dia));
    for(const k of new Set(rows.filter(a=>a.selado&&!disp.has(a.diaRef)).map(a=>a.diaRef))){const e=envs.get(k),g=e?diffDias(k,dayKey(Date.parse(e))):null;r.envio[g===null?'nao':g<1?'mesmo':g===1?'um':'mais']++}
    // Resolvida continua contada mesmo se depois for apagada no Tarefas-App.
    const pn=await store.all('pendings'),bx=pn.filter(p=>p.baixa&&no(p.baixa)),cp=bx.filter(p=>p.prazo),ab=pn.filter(pendente),criada=p=>dayKey(Date.parse(p.importadoEm)),vida=bx.filter(p=>p.importadoEm&&criada(p)<=p.baixa).map(p=>diffDias(criada(p),p.baixa));
    r.pendencias={resolvidas:bx.length,noPrazo:cp.filter(p=>p.baixa<=p.prazo).length,atrasadas:cp.filter(p=>p.baixa>p.prazo).length,semPrazo:bx.length-cp.length,abertas:ab.length,vencidas:ab.filter(p=>p.prazo&&p.prazo<hoje).length,media:vida.length?Math.round(vida.reduce((a,x)=>a+x,0)/vida.length*10)/10:null,lista:bx.sort((x,y)=>x.baixa<y.baixa?-1:1).map(p=>({titulo:p.titulo,prazo:p.prazo||null,baixa:p.baixa,doc:p.docRef||'',ok:p.prazo?p.baixa<=p.prazo:null}))};
    const docs=new Map();for(const a of rows)for(const x of docsTxt(a))docs.set(x,(docs.get(x)||0)+1);r.documentos=[...docs].sort((x,y)=>y[1]-x[1]);
    const vista=a=>({id:a.id,dia:a.diaRef,hora:periodo(a),registro:dataHora(a.criadoEm),texto:a.texto,categoria:a.categoria,status:a.status,docs:docsTxt(a).join(', '),comp:complemento(a),min:a.duracao||null,evidencias:a.evidencias,retroativo:!!a.retroativo,retifica:!!a.retificaId,fechado:a.selado,destaque:!!des[a.id],fora:pessoal?foraDoHorario(a,cfg):null});
    r.linhas=rows.map(vista);r.destaques=r.linhas.filter(a=>a.destaque);
    // Sugestões: prioridade alta, documento oficial ou mais de uma evidência. Só entram se forem escolhidas.
    r.sugestoes=rows.filter(a=>!des[a.id]&&a.status==='Concluída'&&(a.prioridade==='Alta'||docsTxt(a).length||a.evidencias>1)).slice(-12).reverse().map(vista);
    if(pessoal){
      r.fora=r.linhas.filter(a=>a.fora);const p={dias:0,min:0,incompletos:0};
      for(let k=de;k<=ate&&k<=hoje;k=somaD(k,1)){const x=await pontoDoDia(k);if(!x)continue;p.dias++;if(x.trabalhado===null)p.incompletos++;else p.min+=x.trabalhado}r.ponto=p.dias?p:null;
    }
    // Meses inteiros são comparados com a mesma quantidade de meses inteiros antes deles.
    const ad=somaD(de,-1),inteiro=de.endsWith('-01')&&ate===ate.slice(0,8)+ultimoDia(ate.slice(0,7)),nm=(+ate.slice(0,4)-+de.slice(0,4))*12+(+ate.slice(5,7)-+de.slice(5,7))+1,ini=new Date(Date.UTC(+de.slice(0,4),+de.slice(5,7)-1-nm,1)).toISOString().slice(0,10),ai=inteiro?ini:somaD(de,-diffDias(de,ate)-1);
    r.anterior=(await store.all('activities')).filter(a=>a.diaRef>=ai&&a.diaRef<=ad).length;r.anteriorTxt=curto(ai)+' a '+curto(ad);
    return r;
  }
  const horasTxt=m=>Math.floor(m/60)+'h'+String(m%60).padStart(2,'0');
  function numerosDe(r){
    return[[r.total,r.total===1?'atividade':'atividades'],[r.total?Math.round(r.status['Concluída']/r.total*100)+'%':'0%','concluídas'],[r.dias.fechados+' de '+r.dias.registro,'dias com registro fechados'],[r.pendencias.resolvidas,'pendências resolvidas'],[r.evidencias,'evidências anexadas'],[r.min?horasTxt(r.min):'sem dado','tempo informado']];
  }
  const notaTempo=r=>r.comTempo?'Tempo informado em '+r.comTempo+' de '+r.total+' atividades. O total real é maior ou igual a este.':'Nenhuma atividade do período tem duração informada.';
  function relatorioPdf(r,op={}){
    const max=Math.max(1,...r.evolucao.map(x=>x.n)),L=700/Math.max(1,r.evolucao.length),li=(t,f,cab)=>'<table><thead><tr>'+cab.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+(t.map(f).join('')||'<tr><td colspan="'+cab.length+'">Nada no período.</td></tr>')+'</tbody></table>',td=(...c)=>'<tr>'+c.map(x=>'<td>'+x+'</td>').join('')+'</tr>',cm=Math.max(1,...r.categorias.map(c=>c.n));
    const H=['<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório '+escH(r.titulo)+'</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:12px/1.45 Calibri,Arial,sans-serif;color:#10233d;margin:24px;max-width:900px}h1{font-size:24px;margin:0;color:#0c2a52}h2{font-size:16px;margin:22px 0 6px;color:#0c2a52;break-after:avoid}.sub{color:#4c5f77;margin:2px 0 14px}table{border-collapse:collapse;width:100%}th{background:#12498c;color:#fff;text-align:left;padding:5px 6px}td{border-bottom:1px solid #d2dbe6;padding:5px 6px;vertical-align:top}.n{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 18px}.n div{border-top:3px solid #12498c;padding-top:6px}.n b{display:block;font-size:22px;line-height:1.1}.n span{color:#4c5f77}.b{height:12px;background:#12498c}.mut{color:#4c5f77}svg text{font:11px Calibri,Arial,sans-serif;fill:#4c5f77}tr,svg,.n{break-inside:avoid}@media print{@page{margin:13mm}thead{display:table-header-group}body{margin:0}}</style></head><body>'];
    H.push('<h1>'+(r.pessoal?'Relatório pessoal de trabalhos':'Relatório de trabalhos')+'</h1><p class="sub">'+escH(r.titulo)+(r.nome?', '+escH(r.nome):'')+'</p>');
    if(r.pessoal)H.push('<p><b>Documento pessoal.</b> Contém batidas, motivos de ausência e atividades fora do horário.</p>');
    H.push('<div class="n">'+numerosDe(r).map(([v,t])=>'<div><b>'+escH(v)+'</b><span>'+escH(t)+'</span></div>').join('')+'</div><p class="mut">Período anterior, de '+escH(r.anteriorTxt)+': '+r.anterior+' atividades. '+escH(notaTempo(r))+'</p>');
    if(r.destaques.length)H.push('<h2>Entregas relevantes</h2>'+li(r.destaques,a=>td(escH(brDate(a.dia)),'<b>'+escH(a.texto).replace(/\n/g,'<br>')+'</b>'+(a.comp?'<br>'+escH(a.comp):''),escH(a.categoria),escH(a.docs)),['Dia','Entrega','Categoria','Documento']));
    H.push('<h2>Evolução '+r.granTxt+'</h2><svg viewBox="0 0 700 170" width="100%" role="img" aria-label="Atividades '+r.granTxt+'">'+r.evolucao.map((x,i)=>{const h=Math.round(x.n/max*120),w=Math.min(60,L*.62),cx=L*i+L/2;return'<rect x="'+(cx-w/2).toFixed(1)+'" y="'+(140-h)+'" width="'+w.toFixed(1)+'" height="'+h+'" fill="#12498c"/><text x="'+cx.toFixed(1)+'" y="'+(134-h)+'" text-anchor="middle">'+x.n+'</text><text x="'+cx.toFixed(1)+'" y="156" text-anchor="middle"'+(r.evolucao.length>14?' style="font-size:8px"':'')+'>'+escH(x.rotulo)+'</text>'}).join('')+'<line x1="0" y1="140.5" x2="700" y2="140.5" stroke="#d2dbe6"/></svg>');
    H.push(li(r.evolucao,x=>td(escH(x.rotulo),x.n,x.concluidas,x.min?horasTxt(x.min):'',x.evidencias,...(r.antigos.itens?[x.antigos]:[])),['Período','Atividades','Concluídas','Tempo informado','Evidências',...(r.antigos.itens?['Itens de e-mails antigos']:[])]));
    H.push('<h2>Categorias</h2>'+li(r.categorias,c=>td(escH(c.categoria),'<div class="b" style="width:'+Math.max(2,Math.round(c.n/cm*180))+'px"></div>',c.n,r.total?Math.round(c.n/r.total*100)+'%':'',c.min?horasTxt(c.min):'sem dado'),['Categoria','','Atividades','Parte','Tempo informado']));
    const P=r.pendencias;H.push('<h2>Pendências</h2><p>'+P.resolvidas+' resolvida(s): '+P.noPrazo+' no prazo, '+P.atrasadas+' depois do prazo e '+P.semPrazo+' sem prazo definido.'+(P.media!==null?' Tempo médio até resolver: '+String(P.media).replace('.',',')+' dia(s).':'')+' Hoje há '+P.abertas+' em aberto'+(P.vencidas?', '+P.vencidas+' vencida(s)':'')+'.</p>');
    if(P.lista.length)H.push(li(P.lista,p=>td(escH(p.titulo),escH(p.doc),p.prazo?brDate(p.prazo):'sem prazo',brDate(p.baixa),p.ok===null?'':p.ok?'No prazo':'Depois do prazo'),['Pendência','Documento','Prazo','Resolvida em','']));
    const D=r.dias,au=Object.entries(D.ausencias);H.push('<h2>Dias</h2><p>'+D.registro+' com registro, '+D.fechados+' fechados e '+D.enviados+' com e-mail enviado. '+D.feriados+' feriado(s) em dia de semana.'+(au.length?' Ausências: '+escH(au.map(([m,n])=>m+' ('+n+')').join(', '))+'.':'')+(D.justificados?' '+D.justificados+' sem registro, com justificativa.':'')+(D.semRegistro?' '+D.semRegistro+' dia(s) de trabalho sem registro.':'')+'</p>');
    if(r.documentos.length)H.push('<h2>Documentos citados</h2><p>'+escH(r.documentos.slice(0,40).map(([x,n])=>x+(n>1?' ('+n+')':'')).join(', '))+(r.documentos.length>40?' e mais '+(r.documentos.length-40):'')+'.</p>');
    if(r.pessoal){
      H.push('<h2>Ponto e horário</h2><p>'+(r.ponto?r.ponto.dias+' dia(s) com batidas, '+horasTxt(r.ponto.min)+' trabalhadas'+(r.ponto.incompletos?' e '+r.ponto.incompletos+' dia(s) com batidas incompletas, fora da soma':'')+'.':'Sem batidas do período neste aparelho.')+'</p>');
      H.push(li(r.fora,a=>td(escH(brDate(a.dia)),escH(a.hora),escH(a.texto),escH(a.fora)),['Dia','Horário','Atividade fora do horário','Situação']));
    }
    if(op.lista!==false)H.push('<h2>Atividades</h2>'+li(r.linhas,a=>td(escH(brDate(a.dia)),escH(a.hora),escH(a.texto).replace(/\n/g,'<br>')+(a.comp?'<br><span class="mut">'+escH(a.comp)+'</span>':'')+(a.retroativo?'<br><span class="mut">Registrada depois, em '+escH(a.registro)+'</span>':'')+(a.retifica?'<br><span class="mut">Retificação</span>':''),escH(a.categoria),escH(a.docs),escH(a.status)+(a.fechado?'':', dia aberto')),['Dia','Hora','Atividade','Categoria','Documento','Situação']));
    if(r.antigos.itens)H.push('<p class="mut">Os e-mails antigos ('+r.antigos.dias+' dia(s), '+r.antigos.itens+' item(ns)) são histórico importado. Não têm fechamento e não entram nos totais.</p>');
    H.push('<p class="mut">Gerado em '+escH(dataHora(now()))+' pelo Registro de Trabalhos '+VERSAO_APP+'.</p></body></html>');return H.join('');
  }
  async function relatorioXlsx(r){
    const c=(v,s)=>({v,s}),cab=l=>l.map(x=>c(x,E.cab)),ho=m=>m?c(m/1440,E.horas):'',P=r.pendencias,n=r.evolucao.length,k=r.categorias.length;
    const abas=[{nome:'Resumo',larguras:[50,14],linhas:[[c(r.pessoal?'Relatório pessoal de trabalhos':'Relatório de trabalhos',E.titulo)],[c(r.titulo+(r.nome?', '+r.nome:''),E.obs)],[],cab(['Indicador','Valor']),
      ['Atividades',r.total],['Concluídas',r.status['Concluída']],['Em andamento',r.status['Em andamento']],['Aguardando',r.status['Aguardando']],['Parte concluída',c(r.total?r.status['Concluída']/r.total:0,E.pct)],['Tempo informado',c(r.min/1440,E.horas)],['Atividades com tempo informado',r.comTempo],['Evidências anexadas',r.evidencias],['Dias com registro',r.dias.registro],['Dias fechados',r.dias.fechados],['Dias com e-mail enviado',r.dias.enviados],['Dias de trabalho sem registro',r.dias.semRegistro],['Registradas depois do dia',r.retroativos],['Retificações',r.retificacoes],['Pendências resolvidas',P.resolvidas],['Resolvidas no prazo',P.noPrazo],['Resolvidas depois do prazo',P.atrasadas],['Pendências em aberto hoje',P.abertas],['Atividades no período anterior ('+r.anteriorTxt+')',r.anterior],...Object.entries(r.dias.ausencias).map(([m,x])=>['Ausência: '+m,x]),...(r.ponto?[['Horas trabalhadas pelas batidas',c(r.ponto.min/1440,E.horas)],['Dias com batidas incompletas',r.ponto.incompletos]]:[]),[],[c(notaTempo(r),E.obs)]]}];
    const ant=r.antigos.itens?1:0;
    abas.push({nome:'Evolução',larguras:[20,13,13,17,13,...(ant?[24]:[])],fixo:1,linhas:[cab([r.granCab,'Atividades','Concluídas','Tempo informado','Evidências',...(ant?['Itens de e-mails antigos']:[])]),...r.evolucao.map(x=>[x.rotulo,x.n,x.concluidas,ho(x.min),x.evidencias,...(ant?[x.antigos]:[])])],graficos:n?[{tipo:'col',titulo:'Atividades '+r.granTxt,serie:'Atividades',cat:0,val:1,de:1,ate:n,pos:[7,1,17,20]}]:[]});
    abas.push({nome:'Categorias',larguras:[34,13,10,17,24],fixo:1,linhas:[cab(['Categoria','Atividades','Parte','Tempo informado','Atividades com tempo','Horas (número)']),...r.categorias.map(x=>[x.categoria,x.n,c(r.total?x.n/r.total:0,E.pct),ho(x.min),x.comTempo,Math.round(x.min/6)/10])],graficos:k?[{tipo:'bar',titulo:'Atividades por categoria',serie:'Atividades',cat:0,val:1,de:1,ate:k,pos:[7,1,17,Math.max(12,k+6)]},...(r.min?[{tipo:'bar',titulo:'Horas informadas por categoria',serie:'Horas',cat:0,val:5,de:1,ate:k,pos:[7,Math.max(12,k+6)+1,17,2*Math.max(12,k+6)+1]}]:[])]:[]});
    if(r.destaques.length)abas.push({nome:'Entregas',larguras:[12,80,26,22],fixo:1,linhas:[cab(['Dia','Entrega','Categoria','Documento']),...r.destaques.map(a=>[c(a.dia,E.data),c(a.texto,E.quebra),a.categoria,a.docs])]});
    abas.push({nome:'Pendências',larguras:[70,18,12,14,18],fixo:1,linhas:[cab(['Pendência resolvida','Documento','Prazo','Resolvida em','Situação']),...P.lista.map(p=>[c(p.titulo,E.quebra),p.doc,p.prazo?c(p.prazo,E.data):'',c(p.baixa,E.data),p.ok===null?'Sem prazo':p.ok?'No prazo':'Depois do prazo'])]});
    const L=['Dia','Hora','Atividade','Categoria','Situação','Documento','Tempo','Complemento','Evidências','Registrada em','Dia fechado',...(r.pessoal?['Fora do horário']:[])];
    abas.push({nome:'Atividades',larguras:[12,16,80,24,14,20,9,34,11,18,12,20],fixo:1,filtro:'A1:'+letra(L.length-1)+(r.linhas.length+1),linhas:[cab(L),...r.linhas.map(a=>[c(a.dia,E.data),a.hora,c(a.texto,E.quebra),a.categoria,a.status,a.docs,ho(a.min),c(a.comp,E.quebra),a.evidencias,a.registro,a.fechado?'sim':'não',...(r.pessoal?[a.fora||'']:[])])]});
    return planilha(abas);
  }
  async function relatorioPptx(r){
    const AZ='12498C',MAR='0C2A52',LAR='F07D13',CZ='4C5F77',T=(x,y,w,h,txt,tam,o={})=>({t:'txt',x,y,w,h,txt,tam,...o}),Q=(x,y,w,h,cor)=>({t:'ret',x,y,w,h,cor}),S=[],cort=(t,n)=>t.length>n?t.slice(0,n-1).trimEnd()+'…':t;
    const base=(tit,its)=>S.push({itens:[T(.7,.5,11.9,.8,tit,30,{neg:1,cor:MAR,nome:'Título'}),...its,T(.7,6.98,9,.3,r.titulo,12,{cor:CZ}),T(11.6,6.98,1,.3,String(S.length+1),12,{cor:CZ,al:'r'})]});
    S.push({fundo:MAR,itens:[Q(.7,2.55,.12,1.9,LAR),T(1.1,2.45,11,1,r.pessoal?'Relatório pessoal de trabalhos':'Relatório de trabalhos',42,{neg:1,cor:'FFFFFF',nome:'Título'}),T(1.1,3.5,11,.6,r.titulo,24,{cor:'D6E3F3'}),...(r.nome?[T(1.1,4.1,11,.5,r.nome,18,{cor:'D6E3F3'})]:[])]});
    base(r.total===1?'1 atividade no período':r.total+' atividades no período',[...numerosDe(r).flatMap(([v,t],i)=>{const x=.7+(i%3)*4.05,y=1.75+Math.floor(i/3)*2.2;return[Q(x,y,3.7,.05,AZ),T(x,y+.2,3.7,.85,String(v),40,{neg:1,cor:MAR}),T(x,y+1.05,3.7,.45,t,20,{cor:CZ})]}),T(.7,6.25,11.9,.5,'No período anterior, de '+r.anteriorTxt+': '+r.anterior+' atividades. '+notaTempo(r),14,{cor:CZ})]);
    const ev=r.evolucao.length>24?r.evolucao.slice(-24):r.evolucao,mx=Math.max(1,...ev.map(x=>x.n)),L=11.9/Math.max(1,ev.length),pico=ev.reduce((a,x)=>x.n>a.n?x:a,ev[0]||{n:0,rotulo:''});
    if(ev.length>1&&r.total)base('Pico em '+pico.rotulo+', com '+pico.n+' atividades',[...ev.flatMap((x,i)=>{const h=x.n/mx*4,w=Math.min(1,L*.62),cx=.7+L*i+L/2;return[...(x.n?[Q(cx-w/2,6.1-h,w,h,x===pico?LAR:AZ)]:[]),T(cx-L/2,6.1-h-.36,L,.32,String(x.n),16,{neg:1,al:'ctr'}),T(cx-L/2,6.2,L,.5,x.rotulo,ev.length>12?10:14,{cor:CZ,al:'ctr'})]}),Q(.7,6.1,11.9,.02,'D2DBE6')]);
    const cs=r.categorias.slice(0,8),cm=Math.max(1,...cs.map(x=>x.n)),resto=r.categorias.slice(8).reduce((t,x)=>t+x.n,0);
    if(cs.length)base(cs[0].categoria+(cs.length>1?' lidera, com ':' reúne ')+Math.round(cs[0].n/r.total*100)+'% das atividades',[...cs.flatMap((x,i)=>{const y=1.65+i*.62;return[T(.7,y,3.7,.42,cort(x.categoria,32),18,{anc:'ctr'}),Q(4.6,y+.04,Math.max(.05,x.n/cm*5.2),.34,i?AZ:LAR),T(4.75+x.n/cm*5.2,y,2.8,.42,x.n+(x.min?', '+horasTxt(x.min)+' informadas':''),16,{neg:1,anc:'ctr'})]}),...(resto?[T(.7,6.55,11.9,.35,'Outras '+(r.categorias.length-8)+' categorias somam '+resto+'.',13,{cor:CZ})]:[])]);
    for(let i=0;i<r.destaques.length;i+=5)base('Entregas relevantes'+(r.destaques.length>5?' ('+(i/5+1)+' de '+Math.ceil(r.destaques.length/5)+')':''),r.destaques.slice(i,i+5).flatMap((a,j)=>{const y=1.65+j*1.02;return[T(.7,y+.02,1.5,.4,curto(a.dia),18,{neg:1,cor:AZ}),T(2.2,y,10.4,.6,cort(a.texto.replace(/\s+/g,' '),150),18),T(2.2,y+.6,10.4,.3,[a.categoria,a.docs].filter(Boolean).join(', '),14,{cor:CZ})]}));
    const P=r.pendencias,cp=P.noPrazo+P.atrasadas;if(P.resolvidas||P.abertas)base(cp?Math.round(P.noPrazo/cp*100)+'% das pendências com prazo foram resolvidas em dia':P.resolvidas+' pendências resolvidas',[[P.noPrazo,'no prazo'],[P.atrasadas,'depois do prazo'],[P.semPrazo,'sem prazo definido'],[P.abertas,'em aberto hoje'+(P.vencidas?', '+P.vencidas+' vencidas':'')]].flatMap(([v,t],i)=>[Q(.7+i*3.05,2,2.75,.05,i===1&&v?LAR:AZ),T(.7+i*3.05,2.2,2.75,.9,String(v),44,{neg:1,cor:MAR}),T(.7+i*3.05,3.1,2.75,.8,t,20,{cor:CZ})]).concat(P.media!==null?[T(.7,4.6,11.9,.5,'Tempo médio até resolver: '+String(P.media).replace('.',',')+' dia(s).',18)]:[]));
    return apresentacao(S);
  }
  // ==== E-mails antigos: histórico separado, só para consulta ====
  async function lerEmailsAntigos(arquivos){
    const cand=new Map(),por=new Map(),mudar=[],ign=[],igual=(a,b)=>canon([a.itens,a.tarefas])===canon([b.itens,b.tarefas]),rec=(a,b)=>(a.enviadoEm||'')<(b.enviadoEm||'')?1:-1,env=x=>x.enviadoEm?dayKey(Date.parse(x.enviadoEm)):null;
    for(const f of arquivos){
      let l;try{
        const u=f.bytes;if(u[0]===0xd0&&u[1]===0xcf)l=separarEmails(lerMsg(u));
        else{const t=texto8(u);l=separarEmails(/\.eml$/i.test(f.nome)&&/^(received|from|to|subject|mime-version|date|x-[\w-]+|message-id|return-path|content-type|cc|thread-[\w]+):/im.test(t.slice(0,4000))?lerEml(u):{assunto:'',enviado:null,corpo:t})}
      }catch(e){ign.push(f.nome+': '+e.message);continue}
      let n=0;for(const e of l){
        const as=e.assunto||'',a=lerAssunto(as);
        if(!a){if(/trabalhos?\s+realizados?/i.test(as)){n++;ign.push('"'+as.slice(0,90)+'": a data do assunto não existe ou não foi reconhecida')}continue}
        const c=lerCorpoAntigo(e.corpo),marcado=c.itens.some(i=>!i.solta);n++;
        // Resposta de outra pessoa ("Ok, obrigada") tem o mesmo assunto, mas não é o registro do dia.
        if(!c.itens.length||(!marcado&&/^\s*(res|re|enc|fw|fwd)\s*:/i.test(as))){if(!c.itens.length)ign.push(brDate(a.dia)+': e-mail sem atividades reconhecidas');continue}
        const docs=[...new Set([...e.corpo.matchAll(/\b(RO|DC|POP)\s*(?:n[º°o.]*\s*)?(\d[\d./-]*\d|\d)/gi)].map(m=>m[1].toUpperCase()+' '+m[2]))];
        if(!cand.has(a.dia))cand.set(a.dia,[]);
        cand.get(a.dia).push({id:'antigo-'+a.dia,tipo:'antigo',dia:a.dia,jornada:a.jornada,assunto:as,enviadoEm:e.enviado,itens:c.itens,tarefas:c.tarefas,docs,arquivo:f.nome,...(a.semanaErrada?{conferir:true}:{})});
      }
      if(!n)ign.push(f.nome+': nenhum e-mail com o assunto "Trabalhos Realizados" e data');
    }
    for(const[dia,todos]of cand){
      const m=todos.filter(x=>x.itens.some(i=>!i.solta)),l=[];for(const x of(m.length?m:todos).sort(rec))if(!l.some(y=>igual(x,y)))l.push(x);
      const fica=l.find(x=>env(x)===dia)||l[0];por.set(dia,todos.length>1?{...fica,repetido:true}:fica);
      // Conteúdo diferente com a mesma data: se foi enviado em outro dia, a data do assunto não foi trocada.
      for(const x of l)if(x!==fica){if(env(x)&&env(x)!==dia)mudar.push(x);else ign.push(brDate(dia)+': há outro e-mail com conteúdo diferente no mesmo dia. Ficou o mais recente')}
    }
    for(const x of mudar){const k=env(x),v=por.get(k);if(!v)por.set(k,{...x,id:'antigo-'+k,dia:k,conferir:true});else if(!igual(v,x))ign.push('Enviado em '+brDate(k)+' com o assunto de '+brDate(x.dia)+': os dois dias já têm e-mail. Não foi aproveitado')}
    return{dias:[...por.values()].sort((a,b)=>a.dia<b.dia?-1:1),ignorados:ign};
  }
  async function importarAntigos(dias){
    const tem=new Map((await store.all('documents')).map(x=>[x.id,x])),c={novos:0,trocados:0,iguais:0},ops=[];
    for(const x of dias){const v=tem.get(x.id);if(v&&canon({...v,arquivo:0})===canon({...x,arquivo:0})){c.iguais++;continue}if(v&&(v.enviadoEm||'')>(x.enviadoEm||'')){c.iguais++;continue}c[v?'trocados':'novos']++;ops.push(['documents',x])}
    if(ops.length){await store.lote(ops);await log('antigos.importar',{...c});await flush()}return c;
  }
  const antigos=async()=>(await store.all('documents')).filter(x=>x.tipo==='antigo').sort((a,b)=>a.dia<b.dia?1:-1);
  async function apagarAntigos(){const l=await antigos();await store.lote(l.map(x=>['documents',null,x.id]));await log('antigos.apagar',{total:l.length});await flush();return l.length}
  const versoes=async id=>((await store.get('config','versoes-'+id))||{lista:[]}).lista;
  return{store,log,audit,configurarProtecao,travaInfo,conferirPin,trocarPin,ajustarTrava,removerProtecao,temCifra,ehCifrado,lacrar,abrirTexto,backupNaPasta,backupSemanal,guarda,aparelho,ativarSync,desativarSync,trocarPrincipal,pacote,mesclar,conflitos,resolverConflito,sobras,resolverSobra,outrosAparelhos,criarPendencia,editarPendencia,moverPendencia,excluirPendencia,saidaTarefas,confirmarSaida,paraEnviar,pedidosTarefas,proximaData,resumoDen,eml,importarPonto,gravarPonto,pontoDoDia,pontoInfo,foraDoHorario,getConfig,setConfig,AUS,feriado,motivoPublico,planoFechamento,fecharAte,prazoDesfazer,desfazerFechamento,justificar,preverAusencia,retirarPrevisao,ausenciaParcial,ajustarJornada,salvarJornada,retirarJornada,versoes,FORMATOS,tipoDe,tamTxt,miniatura,guardarMiniatura,conteudo,editarLegenda,vocabulario,sugerir,rotinasDoDia,confirmarRotina,dispensarRotina,salvarRotinas,novaRotina,emOrdem,horaDe,periodo,complemento,docsDe,docsTxt,durTxt,minutosEntre,PRIOR,situacaoDias,diasPendentes,conferirFotos,jornadaPara,verifyAll,criar,editar,excluir,listar,documentos,STATUS,DOCS,
    anexar,removerEv,evDe,iniciar,useDir,setDir,flush,status,verificarPasta,restaurar,exportarTudo,importarTudo,vazio,migrarEvidencias,diagnosticarPasta,registroJsonDoDia,carregarRegistroDia,anularAusencia,marcarBackup,ultimoBackup,buscarTudo,envioDoDia,importarPendencias,pendencias,pendenciasTodas,baixar,desfazerBaixa,selar,retificar,ausencia,marcarEnviado,dispensarEnvio,registroDoDia,emailDoDia,dossie,diasAbertos,itensDoDia,ultimoSelado,atividadesDiaAnterior,verificarSelos,buscar,exportarCsv,relatorioPdf,relatorio,relatorioXlsx,relatorioPptx,periodoDe,vizinho,destacar,destaques,numerosDe,horasTxt,lerEmailsAntigos,importarAntigos,antigos,apagarAntigos,auditoria,getRascunho,salvarRascunho,limparRascunho,resumoSelo,copiarDiaAnterior,documentosAbertos,vincularPendencia,...seguro};
}
return{lerMsg,lerEml,separarEmails,lerAssunto,lerCorpoAntigo,sha256,canon,dayKey,weekday,brDate,sealOf,verifyChain,auditEntry,verifyAudit,memStore,idbStore,makeApp,DEF,VERSAO_APP};
})();
