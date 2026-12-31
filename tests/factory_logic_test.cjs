// Tests the actual inline application script with a small in-memory DOM/storage harness.
// This does not substitute for a real browser layout or external AI test.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../factory.html'),'utf8');
const code=html.split('<script>')[1].split('</script>')[0];
const storage=new Map(), downloads=[];
function createApp({denyStorage=false}={}){
 const ids=new Map(),events={};
 class E{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.checked=false;this.dataset={};this.style={};this.attrs={};this.listeners={};this.classList={toggle(){}};this.files=[]}
 append(...arr){this.children.push(...arr)}
 replaceChildren(...arr){this.children=arr}
 addEventListener(n,fn){(this.listeners[n]??=[]).push(fn)}
 emit(n){for(const f of this.listeners[n]||[])f({target:this});return this['on'+n]?.({target:this})}
 click(){return this.onclick?.()}
 setAttribute(n,v){this.attrs[n]=v}
 remove(){}
 focus(){}
 select(){}
 scrollIntoView(){}
 getContext(){return new Proxy({canvas:this,getTransform:()=>({a:1}),measureText:s=>({width:s.length*12})},{get:(o,k)=>k in o?o[k]:(()=>{})})}
 toBlob(fn){fn(new Blob(['mock PNG'],{type:'image/png'}))}
 }
 for(const m of html.replace(/<script>[\s\S]*?<\/script>/, '').matchAll(/<([a-z][\w-]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){
  const e=new E(m[1]);e.id=m[3];const attrs=m[2];e.hidden=/\bhidden(?:\s|$)/.test(attrs);e.disabled=/\bdisabled(?:\s|$)/.test(attrs);e.value=attrs.match(/\bvalue="([^"]*)"/)?.[1]||'';ids.set(e.id,e)
 }
 const get=id=>{const e=ids.get(id);assert(e,'missing id '+id);return e};
 get('question-count').value='10';
 const flat=e=>e.children.flatMap(x=>[x,...flat(x)]);
 const query=s=>s==='#tiles input:checked'?flat(get('tiles')).filter(x=>x.tagName==='input'&&x.checked):s==='#tiles input'?flat(get('tiles')).filter(x=>x.tagName==='input'):s==='#edit-list button'?flat(get('edit-list')).filter(x=>x.tagName==='button'):[];
 const document={getElementById:get,createElement:t=>new E(t),querySelectorAll:query,body:new E('body'),addEventListener:(n,f)=>events[n]=f};
 const url={createObjectURL:b=>{downloads.push(b);return 'blob:test'},revokeObjectURL(){}};
 let copied='';
 class ImageMock{constructor(){this.naturalWidth=192;this.naturalHeight=192}set src(v){this.onload?.()}}
 const ctx=vm.createContext({document,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(denyStorage)throw Error("storage unavailable");storage.set(k,v)}},location:{pathname:'/factory.html'},window:{open(){}},navigator:{clipboard:{writeText:async s=>{copied=s}}},confirm:()=>true,Blob,URL:url,setTimeout:()=>0,console,atob,Uint8Array,TextEncoder,TextDecoder,DecompressionStream,Response,Image:ImageMock});
 vm.runInContext(code,ctx);events.DOMContentLoaded();
 const run=s=>vm.runInContext(s,ctx);
 const fill=(id,v)=>{get(id).value=v;get(id).emit('input')};
 const check=(id)=>{const e=query('#tiles input').find(x=>x.value===id);e.checked=true;e.emit('change')};
 return {get,run,fill,check,query,get copied(){return copied}};
}
(async()=>{
 let a=createApp(),{get,run,fill,check}=a;
 assert.equal(a.query('#tiles input').length,10);
 fill('lesson','المجلس الأول');fill('source','SOURCE_ONE');
 check('homework');fill('question-count','5');get('generate').click();
 assert.match(get('prompt').value,/العدد الإجمالي: 5/);assert.match(get('prompt').value,/صفحات المتن غير مرفقة/);assert.match(get('prompt').value,/جدول الشواهد/);assert.match(get('status').textContent,/لم تُرفقي صفحة المتن/);run('matnFiles.push({name:"MATN_PAGE.png",size:1})');get('generate').click();assert.match(get('prompt').value,/أرفقتُ صفحات المتن لهذا الباب: MATN_PAGE.png/);get('review').click();assert.match(get('prompt').value,/أنت مراجِع مستقل/);assert.match(get('prompt').value,/MATN_PAGE.png/);assert.match(get('prompt').value,/5 سؤالًا بالضبط/);assert.match(get('prompt').value,/SOURCE_ONE/);get('download').click();run('matnFiles.length=0');get('generate').click();
 assert.match(get('prompt').value,/3 اختيار من متعدد بجواب واحد، 1 صح أو خطأ، 1 بإجابتين/);
 assert.equal(run('archive.length'),1);
 fill('lesson','المجلس الثاني');fill('source','SOURCE_TWO');get('archive-save').click();
 fill('lesson','المجلس الثالث');fill('source','SOURCE_THREE');get('archive-save').click();
 get('mode-exam').click();assert.equal(get('tiles').hidden,true);
 get('generate').click();assert.equal(get('copy').disabled,true);
 run('selectedLessons=new Set([archive[0].id,archive[2].id]);renderArchive()');
 fill('question-count','5');get('generate').click();
 const prompt=get('prompt').value;
 assert(prompt.includes('SOURCE_ONE')&&prompt.includes('SOURCE_THREE')&&!prompt.includes('SOURCE_TWO'));
 assert.match(prompt,/المجلس الأول: 3 سؤال/);assert.match(prompt,/المجلس الثالث: 2 سؤال/);
 assert.match(prompt,/نص تيليغرام للطالبات منفصل بلا حلول/);
 get('download').click();assert.equal(await downloads.at(-1).text(),prompt);
 await get('copy').click();assert.equal(a.copied,prompt);
 fill('question-count','custom');fill('custom-count','1');get('generate').click();assert(get('copy').disabled);
 fill('custom-count','101');get('generate').click();assert(get('copy').disabled);
 fill('custom-count','13');get('generate').click();assert.match(get('prompt').value,/العدد الإجمالي: 13/);
 fill('course','دورة أخرى');assert.equal(run('examLessons().length'),0);get('generate').click();assert(get('copy').disabled);
 fill('course','شرح منظومة عبيد ربّه');get('exam-all').click();assert.equal(run('examLessons().length'),3);
 get('archive-export').click();const backup=await downloads.at(-1).text();assert.equal(JSON.parse(backup).lessons.length,3);
 a=createApp();({get,run,fill,check}=a);assert.equal(run('archive.length'),3);
 get('mode-exam').click();get('exam-all').click();fill('question-count','10');get('generate').click();assert.match(get('prompt').value,/المجلس الأول: 4 سؤال/);
 get('mode-lesson').click();fill('lesson','مجلس مستقل');fill('source','OTHER_SOURCE');get('all').click();assert.equal(get('count').textContent,'10 من 10');
 get('generate').click();assert.match(get('prompt').value,/iraab_council_6.json/);assert.match(get('prompt').value,/قيود صيغة دُربة الإعراب/);assert.match(get('prompt').value,/بنية ملف لوحة الملخص/);assert.equal(run('validateBoard(\'{"council":"x","verses":[{"sadr":"a","ajz":"b","benefit":"c"}]}\').error'),undefined);assert.match(run('validateBoard(\'{"council":"x"}\').error'),/verses/);assert(!get('prompt').value.includes('مرفق ملف التطبيق الحالي'));assert.equal(run('validateIraabModel(IRAAB_REFERENCE)'),'');assert.match(run('validateIraabModel("x")'),/ليس JSON/);assert.match(get('prompt').value,/ملخص المجلس فارغ/);assert(!get('prompt').value.includes('خطة الاختبار'));
 get('mode-exam').click();get('exam-all').click();fill('question-count','10');await get('mobile-copy').click();assert.match(get('prompt').value,/العدد الإجمالي: 10/);
 storage.delete('naafiya-lesson-archive-v1');a=createApp();({get,run}=a);
 get('archive-file').files=[{text:async()=>backup}];await get('archive-file').emit('change');assert.equal(run('archive.length'),3);
 get('archive-file').files=[{text:async()=>'{}'}];await get('archive-file').emit('change');assert.match(get('archive-status').textContent,/غير صالح/);assert.equal(run('archive.length'),3);
 get('archive-bulk-files').files=[{name:'مجلس جديد.txt',text:async()=>'NEW_CONTENT'},{name:'مجلس جديد.txt',text:async()=>'DUPLICATE'},{name:'فارغ.txt',text:async()=>''}];await get('archive-bulk-files').emit('change');assert.equal(run('archive.length'),4);assert.equal(run('archive.at(-1).text'),'NEW_CONTENT');
 const old=run('JSON.parse(JSON.stringify(commands))');delete old.exam;
 get('backup-file').files=[{text:async()=>JSON.stringify({version:3,commands:old})}];await get('backup-file').emit('change');assert.match(get('edit-status').textContent,/تم استيراد/);assert(run('commands.exam.length')>0);
 for(let n=1;n<=100;n++){const d=run('distribution('+n+')');assert.equal(d.reduce((a,b)=>a+b,0),n);assert(d.every(x=>x>=0))}
 // The factory must use the exact heading accepted by the unmodified bot,
 // including when an old saved/customized instruction is loaded or restored.
 const practiceKey='naafiya-content-factory-v3';
 const previous=run('JSON.parse(JSON.stringify(commands))');
 previous.practice=previous.practice.replace('الجواب الصحيح |','الجواب الصحيح (رقم) |')+'\nCUSTOM_PRACTICE';
 const untouched=previous.homework;
 storage.set(practiceKey,JSON.stringify(previous));
 a=createApp();({get,run,fill,check}=a);
 assert(!run('commands.practice').includes('الجواب الصحيح (رقم)'));
 assert(run('commands.practice').includes('CUSTOM_PRACTICE'));
 assert.equal(run('commands.homework'),untouched);
 assert(!JSON.parse(storage.get(practiceKey)).practice.includes('الجواب الصحيح (رقم)'));
 fill('source','SOURCE_PRACTICE');fill('lesson','المجلس الثامن');check('practice');
 get('generate').click();
 assert.match(get('prompt').value,/الجواب الصحيح \| التعليل المختصر/);
 assert.match(get('prompt').value,/قالب استيراد بوت التدريبات/);
 assert(!get('prompt').value.includes('الجواب الصحيح (رقم)'));
 get('review').click();assert.match(get('prompt').value,/قالب استيراد بوت التدريبات/);
 assert(!get('prompt').value.includes('الجواب الصحيح (رقم)'));
 get('backup-file').files=[{text:async()=>JSON.stringify({version:4,commands:previous})}];
 await get('backup-file').emit('change');
 assert(!run('commands.practice').includes('الجواب الصحيح (رقم)'));
 assert(run('commands.practice').includes('CUSTOM_PRACTICE'));
 const good=run('(()=>{const R=reporter();checkPractice(R,[{name:"التدريبات",rows:[PRACTICE_HEADERS]},{name:"مفتاح التدريبات",rows:[["رقم السؤال","رقم الجواب الصحيح","نص الجواب الصحيح"]]}]);return R.items})()');
 assert(good.some(x=>x.level==='ok'&&x.msg.includes('أعمدة التدريبات مطابقة لقالب البوت')));
 const bad=run('(()=>{const R=reporter(),h=[...PRACTICE_HEADERS];h[7]="الجواب الصحيح (رقم)";checkPractice(R,[{name:"التدريبات",rows:[h]},{name:"مفتاح التدريبات",rows:[["رقم السؤال","رقم الجواب الصحيح","نص الجواب الصحيح"]]}]);return R.items})()');
 assert(bad.some(x=>x.level==='err'&&x.msg.includes('احذفي (رقم)')));
 // A saved legacy reference must stay usable, but a newly produced output
 // must contain three distinct, structurally complete sentences.
 a=createApp();({get,run,fill,check}=a);
 fill('lesson','المجلس الثامن');fill('source','SOURCE_IRAAB');check('iraab');get('generate').click();
 assert.match(get('prompt').value,/3 جمل قرآنية كاملة مختلفة على الأقل/);
 assert.match(get('prompt').value,/مثال بنيوي فقط/);
 assert.match(get('prompt').value,/لا تسلّم ملفًا ناقصًا/);
 get('review').click();assert.match(get('prompt').value,/3 جمل قرآنية كاملة مختلفة على الأقل/);
 assert.equal(run('validateIraabModel(IRAAB_REFERENCE)'),'');
 const baseIraab=JSON.parse(run('IRAAB_REFERENCE'));delete baseIraab.sentences;
 baseIraab.verses=baseIraab.verses.filter(v=>v.kind!=='sentence');
 const inspectIraab=d=>run('(()=>{const R=reporter();checkIraab(R,'+JSON.stringify(JSON.stringify(d))+');return R.items})()');
 const error=(d,part)=>assert(inspectIraab(d).some(i=>i.level==='err'&&i.msg.includes(part)),part);
 error(baseIraab,'المطلوب 3 جمل كاملة');
 const fixture=JSON.parse(JSON.stringify(baseIraab));
 fixture.sentences=[];
 for(let j=1;j<=3;j++){
  const id=fixture.n+'-test-verse-'+j;
  fixture.verses.push({id,kind:'sentence',ref:'مرجع اختباري '+j,tokens:[{t:'لفظة اختبار '+j},{t:'لفظة ثانية'}],words:{}});
  fixture.sentences.push({id:fixture.n+'-test-sentence-'+j,v:id,start:0,end:1,training:{difficulty:j,skills:['مهارة اختبار']},parsing:{'0':'إعراب أول اختباري','1':'إعراب ثان اختباري'}});
 }
 const ok=inspectIraab(fixture);
 assert(ok.some(i=>i.level==='ok'&&i.msg.includes('اجتازت 3 جمل كاملة')));
 assert(!ok.some(i=>i.level==='err'),JSON.stringify(ok));
 const mutate=(fn,expected)=>{const d=JSON.parse(JSON.stringify(fixture));fn(d);error(d,expected)};
 mutate(d=>d.sentences.pop(),'المطلوب 3 جمل كاملة');
 mutate(d=>delete d.sentences[1].parsing['1'],'لا إعراب كامل للفظة');
 mutate(d=>d.sentences[0].v='missing','معرّف الآية v غير موجود');
 mutate(d=>d.sentences[0].end=999,'فهارس start/end');
 mutate(d=>d.sentences[0].training.difficulty=4,'training غير صالح');
 mutate(d=>d.sentences[0].parsing['9']='خارج المقطع','parsing[9]');
 mutate(d=>d.sentences[1].v=d.sentences[0].v,'تكرار مقطع الجملة');
 mutate(d=>d.sentences[1].id=d.sentences[0].id,'معرّفات مكررة');
 if(process.argv[3]){
  const actual=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
  error(actual,'المطلوب 3 جمل كاملة');
  error(actual,'آية new فيها');
  console.log('Actual council: missing sentences and invalid kind=new detected as errors.');
 }
 // Paired JSON and Telegram outputs are part of the same iraab selection.
 a=createApp();({get,run,fill,check}=a);
 fill('source','SOURCE_IRAAB');fill('lesson','المجلس الثامن');check('iraab');get('generate').click();
 assert.match(get('prompt').value,/مخرج دُربة الإعراب النصي لتيليغرام/);
 assert.match(get('prompt').value,/iraab_council_<رقم المجلس>_telegram.txt/);
 assert(!get('prompt').value.includes('يقتصر التسليم على ملف JSON'));
 get('review').click();assert.match(get('prompt').value,/مخرج دُربة الإعراب النصي لتيليغرام/);
 const sample=JSON.stringify(fixture);
 const local=run('formatIraabTelegram(JSON.parse('+JSON.stringify(sample)+'),"شرح منظومة عبيد ربّه")');
 assert.match(local,/🔹 \*\*لفظة اختبار 1:\*\*/);
 assert.equal((local.match(/📌 \*\*موضع الشاهد:/g)||[]).length,3);
 assert.equal(run('guessCheckType("iraab_council_8_telegram.txt","")'),'iraab_text');
 assert.equal(run('guessCheckType("واجب.txt","السؤال 1:")'),'telegram');
 const compare=(text)=>run('compareIraabTelegram(iraabSentenceData(JSON.parse('+JSON.stringify(sample)+')),parseIraabTelegram('+JSON.stringify(text)+'))');
 assert.equal(compare(local).length,0);
 assert(compare(local.replace('إعراب أول اختباري','تغيير غير مطابق')).length>0);
 const report=run('(()=>{const R=reporter();checkIraabTelegram(R,'+JSON.stringify(local)+');return R.items})()');
 assert(!report.some(i=>i.level==='err'),JSON.stringify(report));
 const packed=await run('checkOne({name:"iraab_test.json",text:async()=>'+JSON.stringify(sample)+'},"iraab",0)');
 assert(packed.iraabTelegram&&packed.iraabSentences.length===3,JSON.stringify(packed.items));
 const txtPacked=await run('checkOne({name:"iraab_council_'+fixture.n+'_telegram.txt",text:async()=>'+JSON.stringify(local)+'},"iraab_text",0)');
 const both=run('crossCheck('+JSON.stringify([packed,txtPacked])+')');
 assert(both.some(i=>i.level==='ok'&&i.msg.includes("يطابق JSON")));
 const box=run('(()=>{const box=document.createElement("div");appendIraabTextActions(box,'+JSON.stringify(packed)+');return box})()');
 assert.equal(box.children[1].value,packed.iraabTelegram);
 await box.children[0].children[0].click();
 assert.equal(a.copied,packed.iraabTelegram);
 box.children[0].children[1].click();assert.equal(await downloads.at(-1).text(),packed.iraabTelegram);
 if(process.argv[4]){
  const actual=fs.readFileSync(process.argv[4],'utf8');
  const result=await run('checkOne({name:"iraab_council_8.json",text:async()=>'+JSON.stringify(actual)+'},"iraab",0)');
  assert(result.iraabSentences&&result.iraabSentences.length===5,JSON.stringify(result.items));
  assert.equal(result.iraabSentences.reduce((n,s)=>n+s.words.length,0),21);
  const parsed=run('parseIraabTelegram('+JSON.stringify(result.iraabTelegram)+')');
  assert.equal(run('compareIraabTelegram('+JSON.stringify(result.iraabSentences)+','+JSON.stringify(parsed)+')').length,0);
  assert.equal(parsed.length,5);console.log('Actual council: 5 sentences / 21 words; generated Telegram text exactly matches source details.');
 }
 if(process.argv[2]){
  const bytes=fs.readFileSync(process.argv[2]);
  const binary=Array.from(bytes);
  const actual=await run('(async()=>{const sheets=await readXlsx(Uint8Array.from('+JSON.stringify(binary)+').buffer);const data=sheets.find(x=>x.name==="التدريبات");const bad=reporter();checkPractice(bad,sheets);const head=data.rows[0][7],count=data.rows.length-1;data.rows[0][7]="الجواب الصحيح";const good=reporter();checkPractice(good,sheets);return {head,count,bad:bad.items,good:good.items}})()');
  assert.equal(actual.count,20);assert.equal(actual.head,'الجواب الصحيح (رقم)');
  assert(actual.bad.some(x=>x.level==='err'&&x.msg.includes('احذفي (رقم)')));
  assert(actual.good.some(x=>x.level==='ok'&&x.msg.includes('أعمدة التدريبات مطابقة لقالب البوت')));
  assert(actual.good.some(x=>x.level==='ok'&&x.msg.includes('المفتاح مطابق')));
  console.log('Actual workbook: original header rejected; canonical header and answer key accepted.');
  console.log('Other existing pedagogical checks:',actual.good.filter(x=>x.level==='err').map(x=>x.msg));
 }
 // Navigation and summary appear only within the selected output.
 a=createApp();({get,run,fill,check}=a);
 assert(get('commands').hidden);assert(get('board').hidden);assert(get('board-jump').hidden);
 assert.equal((html.match(/<main><nav[^>]*>(.*?)<\/nav>/s)[1].match(/<button /g)||[]).length,3);
 get('tab-commands').click();assert(!get('commands').hidden&&!get('settings').hidden&&get('templates').hidden);
 get('tab-templates').click();assert(!get('commands').hidden&&get('settings').hidden&&!get('templates').hidden);
 get('tab-work').click();assert(get('commands').hidden&&!get('work').hidden);
 get('tab-commands').click();assert(!get('templates').hidden);
 get('tab-settings').click();assert(!get('settings').hidden&&get('templates').hidden);
 get('tab-work').click();get('go-templates').click();assert(!get('commands').hidden&&!get('templates').hidden);
 get('tab-work').click();fill('source','SOURCE_BOARD');fill('lesson','مجلس تجريبي');
 check('board');assert(!get('board').hidden&&!get('board-jump').hidden);
 get('generate').click();assert.match(get('prompt').value,/صورة PNG عالية الدقة جاهزة للنشر/);
 assert.match(get('prompt').value,/بديل حصري عند تعذر إنشاء PNG/);
 run('commands.board="CUSTOM\\nسلّم ملف JSON واحدًا بالبنية المدرجة في آخر الطلب، لا صورة ولا تصميمًا."');
 get('generate').click();assert.match(get('prompt').value,/CUSTOM/);assert(!get('prompt').value.includes('لا صورة ولا تصميمًا'));
 get('review').click();assert.match(get('prompt').value,/صورة PNG عالية الدقة جاهزة للنشر/);
 get('board-file').files=[Object.assign(new Blob(['mock image'],{type:'image/png'}),{name:'summary.png'})];
 await get('board-file').emit('change');assert(!get('board-canvas').hidden&&!get('board-actions').hidden);
 assert.equal(get('board-canvas').width,192);assert.equal(run('boardImage'),true);
 get('board-png').click();assert.equal(await downloads.at(-1).text(),'mock PNG');
 get('board-file').files=[{name:'summary.json',text:async()=>JSON.stringify({council:'test',verses:[{sadr:'a',ajz:'b',benefit:'c'}]})}];
 await get('board-file').emit('change');assert(!get('board-canvas').hidden&&!get('board-actions').hidden);
 assert.equal(get('board-canvas').width,2160);assert.equal(run('boardImage'),false);
 get('board-file').files=[{name:'invalid.json',text:async()=>'{}'}];await get('board-file').emit('change');
 assert(get('board-actions').hidden&&get('board-canvas').hidden);
 get('mode-exam').click();assert(get('board').hidden);get('mode-lesson').click();assert(!get('board').hidden);
 get('none').click();assert(get('board').hidden);get('all').click();assert(!get('board').hidden);
 // The fixed action bar must expose a single production action.
 const barMarkup=html.match(/<div class="mobile-copy-bar"[^>]*>(.*?)<\/div>/s)[1];
 assert.equal((barMarkup.match(/<button\b/g)||[]).length,1);
 assert.match(barMarkup,/تجهيز طلب الإنتاج ونسخه/);
 assert(!barMarkup.includes("Claude"));
 const compactScript=html.split("<script>")[2];
 assert(!compactScript.includes("bar.prepend(gen)"));
 assert.match(compactScript,/revealProductionPreview=\(\)=>revealResult\(true\)/);
 // Simulate opening the preview BEFORE clipboard access, and verify the actual
 // production handler copies the freshly generated prompt exactly once.
 a=createApp();({get,run,fill,check}=a);
 fill('source','SINGLE_ACTION_SOURCE');fill('lesson','مجلس تجريبي');check('brief');
 run('var calls=[]; revealProductionPreview=()=>calls.push("preview"); navigator.clipboard.writeText=async text=>{calls.push("copy"); globalThis.captured=text}');
 await get('mobile-copy').click();
 assert.equal(run('calls.join(",")'),'preview,copy');
 assert.equal(run('captured'),get('prompt').value);
 assert.match(get('prompt').value,/SINGLE_ACTION_SOURCE/);
 assert.match(get('mobile-copy-status').textContent,/تم نسخ الطلب/);
 // Invalid selection: show the actual warning, leave clipboard unchanged.
 get('none').click();run('calls=[]');
 await get('mobile-copy').click();
 assert.equal(run('calls.join(",")'),'preview');
 assert(get('copy').disabled);assert(!get('prompt').value);
 assert.equal(get('mobile-copy-status').textContent,get('status').textContent);
 // A denied clipboard must not report successful copy or discard the prompt.
 check('brief');run('calls=[]; navigator.clipboard.writeText=async()=>{calls.push("denied");throw Error("denied")}; document.execCommand=()=>false');
 await get('mobile-copy').click();assert.equal(run('calls.join(",")'),'preview,denied');
 assert.match(get('mobile-copy-status').textContent,/انسخيه/);
 assert(!get('copy').disabled);assert.match(get('prompt').value,/SINGLE_ACTION_SOURCE/);
 // Grouped outputs and reusable presets; verify original ten output IDs.
 a=createApp();({get,run,fill,check}=a);
 assert.equal(get('tiles').children.length,4);
 assert.equal(a.query('#tiles input').length,10);
 const selectPreset=async key=>{get('output-preset').value=key;await get('output-preset').emit('change')};
 await selectPreset('summaries');assert.equal(run('checked().join(",")'),'detailed,brief,board');
 await selectPreset('study');assert.equal(run('checked().join(",")'),'homework,practice,iraab');
 await selectPreset('publish');assert.equal(run('checked().join(",")'),'board,cards,publish');
 get('none').click();check('iraab');check('publish');get('save-preset').click();
 assert.equal(run('JSON.parse(localStorage.getItem(HABIT_KEY)).join(",")'),'iraab,publish');
 a=createApp();({get,run,fill,check}=a);
 await selectPreset('habit');assert.equal(run('checked().join(",")'),'iraab,publish');
 get('mode-exam').click();assert.equal(run('checked().join(",")'),'exam');assert(get('lesson-output-actions').hidden);
 get('mode-lesson').click();assert.equal(run('checked().join(",")'),'iraab,publish');
 get('none').click();check('board');assert(get('font-options-wrap').hidden);
 check('brief');assert(!get('font-options-wrap').hidden);
 fill('source','SOURCE_SUMMARY');fill('lesson','مجلس ملخص');get('generate').click();
 assert(!get('request-summary').hidden);assert.match(get('request-summary').children.map(r=>r.children.map(x=>x.textContent).join(" ")).join(" "),/النص مضمّن في الطلب/);
 assert(!get('prompt-raw').open);
 fill('source','');assert(get('request-summary').hidden);run('attachments=["source.pdf"]');get('generate').click();
 assert.match(get('request-summary').children.map(r=>r.children.map(x=>x.textContent).join(" ")).join(" "),/اسم ملف — أرفقي الملفات بالمنصة/);
 // Invalid backups never mutate commands; old backups retain absent later sections.
 const before=run('JSON.stringify(commands)');
 get('backup-file').files=[{text:async()=>JSON.stringify({version:4,commands:{}})}];await get('backup-file').emit('change');
 assert.match(get('edit-status').textContent,/غير صالح/);assert.equal(run('JSON.stringify(commands)'),before);
 let legacy=JSON.parse(before);delete legacy.board;delete legacy.exam;
 get('backup-file').files=[{text:async()=>JSON.stringify({version:3,commands:legacy})}];await get('backup-file').emit('change');
 assert.match(get('edit-status').textContent,/احتُفظ بالأوامر الحالية/);
 assert.equal(run('commands.board'),JSON.parse(before).board);assert.equal(run('commands.exam'),JSON.parse(before).exam);
 let malformed=JSON.parse(before);malformed.practice=4;
 get('backup-file').files=[{text:async()=>JSON.stringify({version:4,commands:malformed})}];await get('backup-file').emit('change');
 assert.match(get('edit-status').textContent,/غير صالح/);assert.equal(run('JSON.stringify(commands)'),before);
 // Compare complete questions/options, not just counts or answer letters.
 const h={name:'واجب المجلس.xlsx',fileId:'h',type:'homework',qs:[{no:1,q:'السؤال العلمي الأول؟',options:['خيار أ','خيار ب','خيار ج'],ans:'أ',why:'تعليل أول'}]};
 const ex={name:'اختبار المرحلة.xlsx',fileId:'e',type:'exam',qs:[{no:1,q:'السؤال العلمي الثاني؟',options:['صح','خطأ'],ans:'ب',why:'تعليل ثان'}]};
 const cross=(...args)=>run('crossCheck('+JSON.stringify(args)+')');
 const text=(name,body,link='')=>({name,type:'telegram',sheetId:link,qs:run('parseTelegram('+JSON.stringify(body)+')')});
 const examText='**السؤال 1:** السؤال العلمي الثاني؟\nأ) صح\nب) خطأ'.replace(/\\n/g,'\n');
 const homeText='السؤال 1: السؤال العلمي الأول؟\nأ) خيار أ\nب) خيار ب\nج) خيار ج\nالإجابة الصحيحة: أ\nالتعليل: تعليل أول'.replace(/\\n/g,'\n');
 let result=cross(h,ex,text('اختبار.txt',examText));
 assert(result.some(x=>x.level==='ok'&&x.msg.includes('متطابقة'))&&!result.some(x=>x.level==='err'));
 result=cross(h,ex,text('واجب.txt',homeText));assert(result.some(x=>x.level==='ok'&&x.msg.includes('الإجابات'))&&!result.some(x=>x.level==='err'));
 result=cross(h,ex,text('اختبار.txt',examText.replace('الثاني','المغاير')));assert(result.some(x=>x.level==='err'&&x.msg.includes('نص السؤال')));
 result=cross(h,ex,text('اختبار.txt',examText.replace('أ) صح','أ) خطأ').replace('ب) خطأ','ب) صح')));assert(result.some(x=>x.level==='err'&&x.msg.includes('الخيارات')));
 result=cross(h,ex,text('واجب.txt',homeText.replace('الصحيحة: أ','الصحيحة: ب')));assert(result.some(x=>x.level==='err'&&x.msg.includes('الإجابات')));
 result=cross(h,ex,text('اختبار.txt','السؤال 1: سؤال بلا خيارات'));assert(result.some(x=>x.level==='warn'&&x.msg.includes('تعذر استخراج'))&&!result.some(x=>x.level==='ok'&&x.msg.includes('متطابقة')));
 const ex2={...ex,fileId:'e2',name:'اختبار آخر.xlsx'};
 result=cross(ex,ex2,text('اختبار.txt',examText));assert(result.some(x=>x.level==='warn'&&x.msg.includes('مطابقة وحيدة')));
 result=cross(ex,ex2,text('اختبار.txt',examText,'e2'));assert(result.some(x=>x.level==='ok'&&x.msg.includes('اختبار آخر.xlsx')));
 result=cross(ex,text('واجب.txt',homeText));assert(result.some(x=>x.level==='warn'&&x.msg.includes('أضيفي ملف Excel')));
 const bothChoices=run('parseTelegram('+JSON.stringify('السؤال 1: اختر إجابتين\nأ) أ\nب) ب\nج) ج\nالإجابة الصحيحة: ج، أ')+')');
 assert.equal(bothChoices[0].ans,'أ،ج');
 // Separate expected counts from the two modes.
 get('mode-lesson').click();fill('question-count','5');get('mode-exam').click();fill('question-count','20');
 assert.equal(run('expectedFor("homework")'),5);assert.equal(run('expectedFor("exam")'),20);
 // Technical PNG test on an actual PNG asset plus a non-image byte sequence.
 const pngBytes=Array.from(fs.readFileSync(require('node:path').join(__dirname,'../factory-assets/icon-192.png')));
 const pngResult=await run('checkOne({name:"test.png",arrayBuffer:async()=>Uint8Array.from('+JSON.stringify(pngBytes)+').buffer},"png",0)');
 assert(pngResult.items.some(x=>x.level==='ok'&&x.msg.includes('192 × 192')));
 assert(pngResult.items.some(x=>x.level==='warn'&&x.msg.includes('512')));
 const badPng=await run('checkOne({name:"bad.png",arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer},"png",0)');
 assert(badPng.items.some(x=>x.level==='err'));
 // Reusable templates: exact course precedence, general fallback, data isolation, persistent manual choices.
 a=createApp();({get,run,fill,check}=a);
 assert.equal(run('templates.length'),4);
 assert.equal(run('preferred("detailed").id'),'builtin-ubayd-detailed');
 fill('course','شرح المنظومة الجزرية');
 assert.equal(get('course-teacher').value,'الشيخة فتحية محمد');
 assert.equal(run('preferred("detailed").id'),'builtin-andalus-detailed');
 fill('course','دورة اختبار القوالب');assert.equal(get('course-teacher').value,'');
 fill('course-teacher','الشيخة مثال');fill('course-year','1448');fill('lesson','المجلس 3 — باب تجريبي');fill('source','SOURCE_TEMPLATE_TEST');
 run('applyPreset(["detailed","brief","transcript"])');get('generate').click();
 assert.match(get('prompt').value,/الشيخة مثال/);assert.match(get('prompt').value,/1448/);assert.match(get('prompt').value,/بيانات القالب المتغيّرة/);assert.match(get('prompt').value,/Noto Naskh Arabic/);assert(!get('prompt').value.includes('الشيخة فتحية محمد'));
 const customFile=new Blob(['template sample'],{type:'text/plain'});customFile.name='test.txt';
 get('template-scope').value='global';get('template-scope').emit('change');assert(get('template-course-wrap').hidden);
 get('template-name').value='عام تجريبي';get('template-output').value='brief';get('template-file').files=[customFile];await get('template-add').onclick();
 assert.equal(run('preferred("brief").name'),'عام تجريبي');const generalId=run('preferred("brief").id');
 get('template-scope').value='course';get('template-scope').emit('change');assert(!get('template-course-wrap').hidden);
 get('template-course').value='دورة اختبار القوالب';get('template-name').value='خاص تجريبي';get('template-file').files=[customFile];await get('template-add').onclick();
 assert.equal(run('preferred("brief").name'),'خاص تجريبي');
 fill('course','دورة أخرى');assert.equal(run('preferred("brief").id'),generalId);assert.equal(get('course-teacher').value,'');
 fill('course','دورة اختبار القوالب');assert.equal(get('course-teacher').value,'الشيخة مثال');assert.equal(run('preferred("brief").name'),'خاص تجريبي');
 run('selections[currentCourseKey()+"|brief"]="none";writeMap(TEMPLATE_SELECTION_KEY,selections)');assert.equal(run('chosenTemplate("brief")'),null);
 // Old records without scope remain course-specific; unrelated courses cannot accidentally select them.
 run('templates.push({id:"legacy-test",course:"دورة قديمة",output:"brief",name:"قديم",filename:"old.txt",size:1,blob:new Blob(["a"])})');
 fill('course','دورة قديمة');assert.equal(run('preferred("brief").id'),'legacy-test');
 fill('course','دورة أخرى');assert.equal(run('eligibleTemplates("brief").some(t=>t.id==="legacy-test")'),false);
 // Scope editing does not require uploading a replacement file.
 run('beginTemplateEdit(templates.find(t=>t.name==="خاص تجريبي"))');
 get('template-scope').value='global';get('template-file').files=[];await get('template-add').onclick();
 assert.equal(run('preferred("brief").name'),'خاص تجريبي');
 // Simulated restart: saved course metadata and explicit template-none choice persist.
 a=createApp();({get,run,fill,check}=a);fill('course','دورة اختبار القوالب');
 assert.equal(get('course-teacher').value,'الشيخة مثال');assert.equal(get('course-year').value,'1448');assert.equal(run('chosenTemplate("brief")'),null);
 // Reproduce the reported bug: reload WITHOUT retyping the previously selected course.
 assert.equal(get('course').value,'دورة اختبار القوالب');
 get('save-course-profile').click();
 assert(get('course-name-wrap').hidden);
 assert.match(get('course-profile-status').textContent,/حُفظت بيانات الدورة وآخر اختيار/);
 a=createApp();({get,run,fill,check}=a);
 assert.equal(get('course').value,'دورة اختبار القوالب');
 assert.equal(get('course-teacher').value,'الشيخة مثال');
 assert.equal(get('course-year').value,'1448');
 assert.equal(get('course-select').value,run('currentCourseKey()'));
 assert(get('course-name-wrap').hidden);
 assert(get('course-select').children.some(o=>o.textContent==='شرح المنظومة الجزرية'));
 // Existing course switch restores separate teacher and year.
 get('course-select').value=run('normCourse("شرح المنظومة الجزرية")');get('course-select').emit('change');
 assert.equal(get('course-teacher').value,'الشيخة فتحية محمد');assert.equal(get('course-year').value,'2026–2027');
 a=createApp();({get,run,fill,check}=a);assert.equal(get('course').value,'شرح المنظومة الجزرية');
 // New course with no teacher/year must still appear in the saved list.
 get('course-select').value='';get('course-select').emit('change');assert(!get('course-name-wrap').hidden);
 assert.equal(get('course').value,'');assert.equal(get('course-teacher').value,'');assert.equal(get('course-year').value,'');
 fill('course','دورة بالاسم فقط');get('course').emit('change');get('save-course-profile').click();
 assert(get('course-select').children.some(o=>o.textContent==='دورة بالاسم فقط'));
 assert(get('course-name-wrap').hidden);
 a=createApp();({get,run,fill,check}=a);assert.equal(get('course').value,'دورة بالاسم فقط');
 assert.equal(get('course-teacher').value,'');assert.equal(get('course-year').value,'');
 // Reload before the explicit save: active name restored, never retains an old course's metadata.
 get('course-select').value='';get('course-select').emit('change');fill('course','دورة قبل الحفظ');
 a=createApp();({get,run,fill,check}=a);assert.equal(get('course').value,'دورة قبل الحفظ');assert(get('course-select').children.some(o=>o.textContent==='دورة قبل الحفظ'));assert.equal(get('course-teacher').value,'');
 // Old course profile remains intact; edited metadata persists and appears in production prompt.
 get('course-select').value=run('normCourse("دورة اختبار القوالب")');get('course-select').emit('change');assert.equal(get('course-teacher').value,'الشيخة مثال');
 fill('course-teacher','الشيخة بعد التعديل');fill('course-year','1449');get('save-course-profile').click();
 a=createApp();({get,run,fill,check}=a);assert.equal(get('course').value,'دورة اختبار القوالب');assert.equal(get('course-teacher').value,'الشيخة بعد التعديل');assert.equal(get('course-year').value,'1449');
 fill('lesson','المجلس الأول');fill('source','نص اختبار');check('detailed');get('generate').click();assert.match(get('prompt').value,/الشيخة بعد التعديل/);assert.match(get('prompt').value,/1449/);assert(!get('prompt').value.includes('الشيخة فتحية محمد'));
 // A denied localStorage must not claim that course settings are saved.
 a=createApp({denyStorage:true});({get,run,fill,check}=a);get('course-select').value='';get('course-select').emit('change');fill('course','دورة دون تخزين');fill('course-teacher','اسم تجريبي');get('save-course-profile').click();assert.match(get('course-profile-status').textContent,/تعذر الحفظ/);
 console.log('PASS: restored last active course on reload, saved course dropdown, name-only course, no cross-course metadata, early reload, denied storage.');
 console.log('PASS: reusable scope, fallback, scope editing without reupload, old record isolation, metadata/request and selection persistence.');
 console.log('PASS: grouped outputs, preset persistence, summary accuracy, invalid/legacy backup handling, correct file pairing, question/option/answer comparison, ambiguity, separate counts, PNG header.');
 console.log('PASS: single fixed action, preview before copy, exact copy, validation, denied clipboard fallback.');
 console.log('PASS: merged navigation, image output prompt, legacy prompt compatibility, PNG and JSON handlers (mock canvas), selection and exam isolation.');
 console.log('PASS: counts 1–100, nine prior outputs, exam isolation and invalid inputs, archive persistence/merge, clipboard and TXT, mobile handler (simulated DOM).');
})().catch(e=>{console.error(e);process.exitCode=1});
