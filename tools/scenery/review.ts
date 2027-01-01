import { t, lang } from '../../src/i18n';

export const review = (data: string) => `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t('Etappkontroll', 'Stage review')} · Rallysim</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:24px;max-width:1800px;background:#111917;color:#f0f3e9;font:16px/1.5 system-ui}
header,nav,footer,.line{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
h1,h2,p,figure{margin:0}h1{font-size:21px}h2{font-size:clamp(22px,3vw,34px);margin:18px 0 2px}
header{padding-bottom:18px;border-bottom:1px solid #425049;margin-bottom:18px}
select,a,button,input,textarea{font:inherit;background:#24332f;color:inherit;padding:9px 14px;border:1px solid #425049;border-radius:8px;text-decoration:none}
button,a,select{cursor:pointer}button:hover,a:hover{border-color:#d6fa82}.primary{background:#d6fa82;color:#122519;font-weight:650}
small,figcaption,#meta,#info{color:#b4c6bf;font-size:14px}figcaption{padding:9px 0}
#views{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(520px,100%),1fr));gap:16px;margin:12px 0}
img,.empty{width:100%;aspect-ratio:1200/610;object-fit:contain;background:#090e0d;display:block;border-radius:8px}
.empty{display:grid;place-content:center;text-align:center;padding:15px;background:#1a2522;gap:12px}
img{cursor:zoom-in}img.large{position:fixed;inset:0;height:100%;z-index:5;cursor:zoom-out}
#strip{display:flex;gap:5px;flex-wrap:wrap;margin:18px 0}#strip button{font-size:13px;padding:6px 9px}
.active{outline:2px solid #d6fa82}#strip .ref{color:#d6fa82}
textarea{flex:1;min-width:240px}footer{margin-top:16px}#summary{margin-left:auto}#info{margin-top:14px}
</style>
<header><h1>${t('Etappkontroll', 'Stage review')}</h1><small id="summary"></small><button id="save">${t('Exportera granskning', 'Export review')} ↓</button></header>
<nav><select id="stage" aria-label="${t('Etapp', 'Stage')}"></select><select id="filter" aria-label="${t('Urval', 'Filter')}"><option value="all">${t('Alla platser', 'All locations')}</option><option value="priority">${t('Kontrollera först', 'Check first')}</option><option value="ref">${t('Med foto', 'With photo')}</option><option value="missing">${t('Saknar foto', 'Missing photo')}</option><option value="issues">${t('Avvikelser', 'Issues')}</option></select>
<button id="prev" aria-label="${t('Föregående', 'Previous')}">←</button><button id="next" aria-label="${t('Nästa', 'Next')}">→</button><small id="pos"></small></nav>
<div id="strip"></div>
<main>
<h2 id="title"></h2><p id="meta"></p>
<div id="views"></div>
<div class="line"><a id="street" class="primary" target="_blank" rel="noopener">${t('Öppna Street View', 'Open Street View')} ↗</a><a id="game" target="_blank" rel="noopener">${t('Spelkamera', 'Game camera')} ↗</a>
<button id="load">${t('Visa eget foto', 'Show local photo')}</button><input id="file" type="file" accept="image/*" hidden></div>
<footer><select id="status" aria-label="${t('Bedömning', 'Assessment')}"><option value="">${t('Ej bedömd', 'Unreviewed')}</option><option>${t('Liknar fotot', 'Matches photo')}</option><option>${t('Avvikelse', 'Mismatch')}</option><option>${t('Fel kameravy', 'Wrong viewpoint')}</option><option>${t('Saknar täckning', 'No coverage')}</option></select>
<textarea rows="2" id="note" aria-label="${t('Anteckning', 'Notes')}" placeholder="${t('Största skillnaden, sida av vägen, fotodatum', 'Biggest difference, roadside, capture date')} …"></textarea></footer>
<p id="info"></p>
</main>
<script type="application/json" id="data">${data}</script>
<script>
const $=id=>document.getElementById(id);
const {rows,run,before,base,notes:initial}=JSON.parse($('data').textContent);
const labels={start:'Start',survey:'${t('Tidigare fotopunkt', 'Previous survey')}',finish:'${t('Inför mål', 'Finish approach')}',lake:'${t('Sjö', 'Lake')}',interval:'${t('Stickprov', 'Sample')}',forest:'${t('In i skogen', 'Entering forest')}',opening:'${t('Öppnare mark', 'Opening')}',power:'${t('Kraftledning', 'Power line')}',junction:'${t('Vägskäl', 'Junction')}',crest:'${t('Krön', 'Crest')}',dip:'${t('Svacka', 'Dip')}',straight:'${t('Raksträcka', 'Straight')}',field:'${t('Åker', 'Field')}',farm:'${t('Gård', 'Farm')}',bog:'${t('Myr', 'Bog')}',bridge:'${t('Bro', 'Bridge')}',railway:'${t('Järnväg', 'Railway')}',clearcut:'${t('Hygge', 'Clearcut')}',width:'${t('Breddändring', 'Width change')}',surface:'${t('Byte av underlag', 'Surface change')}'};
const key=r=>r.folder+'/'+r.at;
let list=[],index=0,notes=initial,local={};
const storage='scenery/'+location.pathname;
try{notes=JSON.parse(localStorage.getItem(storage)||'null')??initial}catch{}
for(const name of new Set(rows.map(r=>r.name))) $('stage').add(new Option(name,name));
function update(target){
 const f=$('filter').value;
 list=rows.filter(r=>r.name===$('stage').value && (f==='all'||(f==='priority'&&notes[key(r)]?.priority)||(f==='ref'&&(r.ref||local[key(r)]))||(f==='missing'&&!r.ref&&!local[key(r)])||(f==='issues'&&notes[key(r)]?.status==='${t('Avvikelse', 'Mismatch')}')));
 index=Math.max(0,list.findIndex(r=>key(r)===target));
 draw();
}
function summary(){
 $('summary').textContent=rows.length+' ${t('platser', 'locations')} · '+rows.filter(r=>r.ref||local[key(r)]).length+' ${t('med foto', 'with photo')} · '+Object.keys(notes).length+' ${t('med anteckning eller bedömning', 'with notes or assessment')}';
}
function draw(){
 summary();
 $('strip').replaceChildren();$('views').replaceChildren();
 $('pos').textContent=list.length?(index+1)+' / '+list.length:'${t('Inga träffar på etappen', 'No matching locations')}';
 document.querySelector('main').hidden=!list.length;
 if(!list.length)return;
 const r=list[index],id=key(r);
 try{history.replaceState(null,'','#'+id)}catch{}
 list.forEach((v,i)=>{
  const b=document.createElement('button');b.textContent=(notes[key(v)]?.priority?'★ ':'')+v.at+(notes[key(v)]?.status==='${t('Avvikelse', 'Mismatch')}'?' !':'');
  b.className=(i===index?'active ':'')+(v.ref||local[key(v)]?'ref':'');
  b.title=labels[v.reason];b.onclick=()=>{index=i;draw()};$('strip').append(b);
 });
 $('title').textContent=r.name+' · '+r.at+' m · '+labels[r.reason];
 $('meta').textContent='${t('Spelmodell', 'Game model')} · '+(r.surface==='asphalt'?'${t('Asfalt', 'Asphalt')}':r.surface==='gravel'?'${t('Grus', 'Gravel')}':r.surface)+' '+r.width.toLocaleString('${lang}')+' m · ${t('Krontäckning vänster', 'Crown cover left')} '+r.left+' %, ${t('höger', 'right')} '+r.right+' % · '+(r.season==='summer'?'${t('Sommar', 'Summer')}':'${t('Höst', 'Autumn')}')+' · '+r.fps+' fps (${t('stillbild', 'static view')}) · '+r.scale+' % ${t('renderingsskala', 'render scale')}'+(r.at!==r.cameraAt?' · ${t('Spelkamera', 'Game camera')} '+r.cameraAt+' m':'');
 function view(label,src){
  const fig=document.createElement('figure'),cap=document.createElement('figcaption');
  cap.textContent=label;fig.append(cap);
  if(src){const img=new Image();img.src=src;img.alt=label;img.onclick=()=>img.classList.toggle('large');fig.append(img)}
  else{const div=document.createElement('div');div.className='empty';div.textContent='${t('Referensfoto saknas. Öppna Street View och kontrollera plats och riktning.', 'Missing reference. Open Street View and check position and heading.')}';fig.append(div)}
  $('views').append(fig);
 }
 view('WebGPU · '+run,r.photo);
 if(r.before)view('${t('Tidigare', 'Previous')} · '+before,r.before);
 view('${t('Referens', 'Reference')} · '+id,local[id]||r.ref);
 $('street').href=r.street;$('game').href=base+r.game;
 $('note').value=notes[id]?.note||'';$('status').value=notes[id]?.status||'';
 $('info').textContent='${t('Piltangenter byter plats. Gröna avstånd har foto. Klicka på en bild för att förstora. Egna foton visas under sessionen. Exportera för att behålla bedömningarna. Krontäckning är modellens snitt 10, 20 och 30 m från mitten. Street View kan välja en annan väg. Kartdata © OpenStreetMap contributors (ODbL), höjder © Lantmäteriet.', 'Arrow keys change locations. Green distances have photos. Click an image to enlarge. Local photos last for this session. Export to keep reviews. Crown cover averages model values at 10, 20 and 30 m from the centre. Street View may select another road. Maps © OpenStreetMap contributors (ODbL), elevations © Lantmäteriet.')}';
}
function store(){
 const id=key(list[index]);
 const note=$('note').value,status=$('status').value;
 if(note||status||notes[id]?.priority) notes[id]={...notes[id],note,status};else delete notes[id];
 summary();
 try{localStorage.setItem(storage,JSON.stringify(notes))}catch{}
}
$('note').oninput=store;$('status').onchange=()=>{store();draw()};
$('load').onclick=()=>$('file').click();
$('file').onchange=()=>{const f=$('file').files[0];if(!f)return;const id=key(list[index]);if(local[id]) URL.revokeObjectURL(local[id]);local[id]=URL.createObjectURL(f);$('file').value='';draw()};
$('stage').onchange=$('filter').onchange=()=>update();
function move(d){if(list.length){index=(index+d+list.length)%list.length;draw()}}
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);
document.onkeydown=e=>{
 if(e.key==='Escape')document.querySelector('.large')?.classList.remove('large');
 if(!e.target.matches('textarea,input,select') && ['ArrowLeft','ArrowRight'].includes(e.key))move(e.key==='ArrowLeft'?-1:1);
};
$('save').onclick=()=>{
 const a=document.createElement('a');a.download=run+'-notes.json';a.href=URL.createObjectURL(new Blob([JSON.stringify({run,notes},null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
const target=location.hash.slice(1);
$('stage').value=rows.find(r=>key(r)===target)?.name||rows[0].name;
update(target);
</script>
</html>
`;
