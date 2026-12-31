const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { parseRow, importRows, previewRows, attachPreviewTokens, readRows } = require('./campaignImport');
test('ten labelled Excel hyperlinks resolve to existing profiles, including stored handles',async()=>{
  const sheet=XLSX.utils.aoa_to_sheet([['Campaign roster'],['Influencer','SM Link','Platform','Comments'],
    ...Array.from({length:10},(_,i)=>['Alias '+i,'Profile','IG','Ready'])]);
  const people=Array.from({length:10},(_,i)=>{
    XLSX.utils.cell_set_hyperlink(sheet['B'+(i+3)],'https://www.instagram.com/creator'+i+'/?ref=sheet');
    return {id:i+1,name:'Existing '+i,platform:'Instagram',platform_link:'@creator'+i};
  });
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,'Roster');
  const copy=XLSX.read(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
  const rows=require('./campaignImport').readRows(copy.Sheets.Roster);
  const ids=[];
  const client={query:async(sql,args)=>{
    if(sql.startsWith('SELECT'))return {rows:people};
    if(sql.startsWith('INSERT INTO campaign_influencers')){ids.push(args[1]);return {rows:[{inserted:true}]};}
    if(sql.includes('INTO influencers')) throw Error('Unexpected new profile');
  }};
  const result=await importRows(client,'campaign',rows);
  assert.deepEqual(result,{added:10,updated:0,skipped:0,errors:[]});
  assert.deepEqual(ids,people.map(p=>p.id));
});
const source = { Name:'Asha', 'SM Link':'https://instagram.com/asha', Platform:'Instagram',
  Deliverables:'Reel ×2', Genre:'Education', Status:'Live', 'UTM Link':'https://example.org/utm',
  'Live Content Link':'https://example.org/post','Live Date':'31/01/2027', Comments:'Check', 'Agreed Rate':'₹25,000', Notes:'Draft' };
for (const bookType of ['csv','xlsx','xls']) test(bookType+' maps every campaign column', () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([source]),'Import');
  const sheet = XLSX.read(XLSX.write(book,{bookType,type:'buffer'}),{type:'buffer',raw:true});
  const row = parseRow(XLSX.utils.sheet_to_json(sheet.Sheets[sheet.SheetNames[0]])[0]);
  assert.deepEqual(row,{name:'Asha',link:source['SM Link'],platform:'Instagram',fields:{
    content_type:'Reel',deliverable_count:2,genre:'Education',status:'content_live',utm_link:source['UTM Link'],
    live_url:source['Live Content Link'],live_date:'2027-01-31',comments:'Check',agreed_rate:25000,notes:'Draft'}});
});
test('partial updates, Excel dates, aliases and validation',()=>{
  assert.deepEqual(parseRow({name:'A',Deliverables:'3 stories',live_date:45292}).fields,{content_type:'stories',deliverable_count:3,live_date:'2024-01-01'});
  assert.deepEqual(parseRow({name:'A',comments:'Updated',status:''}).fields,{comments:'Updated'});
  for(const row of [{Status:'other'},{live_date:'31/02/2027'},{'SM Link':'javascript:bad'}]) assert.throws(()=>parseRow({name:'A',...row}));
});
test('reports duplicates, ambiguous profiles and updates without erasing blanks',async()=>{
  const client={query:async sql=>{
    if(sql.startsWith('SELECT'))return {rows:[{id:1,name:'Asha',platform:'Instagram',platform_link:source['SM Link']},{id:2,name:'Asha',platform:'YT'}]};
    if(sql.startsWith('INSERT')){assert.doesNotMatch(sql,/comments/);return {rows:[{inserted:false}]};}
  }};
  const result=await importRows(client,'test',[{__rowNum__:1,Name:'Asha'},{__rowNum__:2,Name:'Asha',Platform:'IG',Genre:'Sport'},{__rowNum__:3,Name:'Asha',Platform:'IG','SM Link':source['SM Link'],Genre:'Sports'}]);
  assert.equal(result.updated,1);
  assert.deepEqual(result.errors.map(e=>e.row),[2,3]);
});

test('campaign identity requires a profile, preserves different proof URLs and distinguishes same-name creators',()=>{
  const people=[{id:'a',name:'Same',platform:'YT',platform_link:'https://youtube.com/@a'}, {id:'legacy',name:'Legacy',platform:'YT',platform_link:null}];
  const rows=[
    {Name:'Same',Platform:'YT'},
    {Name:'Proof A',Platform:'YT','SM Link':'https://youtube.com/watch?v=abc'},
    {Name:'Proof B',Platform:'YT','SM Link':'https://youtube.com/watch?v=def'},
    {Name:'Same',Platform:'YT','SM Link':'https://youtube.com/@a','Live Content Link':'https://youtube.com/watch?v=abc'},
    {Name:'Same',Platform:'YT','SM Link':'https://youtube.com/@b','Live Content Link':'https://youtube.com/watch?v=def'},
    {Name:'Legacy',Platform:'YT','SM Link':'https://youtube.com/@legacy'},
    {Name:'Bad',Platform:'YT','SM Link':'https://youtube.com.evil.example/@a'},
  ].map((r,i)=>({...r,source:'A'+i}));
  const got=previewRows(people,rows,false);
  assert.deepEqual(got.map(r=>r.status),['review','review','review','match','new','review','review']);
  assert.equal(got[3].fields.live_url,'https://youtube.com/watch?v=abc');
  assert.equal(got[4].fields.live_url,'https://youtube.com/watch?v=def');
  const alias=previewRows(people,[{Name:'Different', 'SM Link':'https://youtube.com/@a'}])[0];
  assert.equal(alias.profileId,'a');assert.equal(alias.requiresIndividual,true);
});
test('duplicate normalized claims and conflicting source columns require review',()=>{
  const rows=[{Name:'A',Platform:'YT','SM Link':'https://youtube.com/@%E0%A4%85'},{Name:'A',Platform:'YT','SM Link':'@अ'}];
  assert.deepEqual(previewRows([],rows).map(r=>r.status),['duplicate','duplicate']);
  const sheet=XLSX.utils.aoa_to_sheet([['Name','Platform','SM Link','Profile Link'],['A','YT','https://youtube.com/@a','https://youtube.com/@b']]);
  assert.equal(previewRows([],readRows(sheet))[0].status,'review');
});
test('preview snapshot protects only overwritten fields and exact file, campaign and plan',()=>{
  const people=[{id:'a',name:'A',platform:'YT',platform_link:'https://youtube.com/@a'}];
  const row={Name:'A','SM Link':'https://youtube.com/@a',Status:'Live','Live Content Link':'https://youtube.com/watch?v=one',source:'A2'};
  const preview=previewRows(people,[row],false,new Set(['a']));
  const a={id:'assignment',influencer_id:'a',status:'outreach',live_url:null,notes:'independent'};
  const token=(assignment,file='file',plan='Plan',campaign='campaign')=>attachPreviewTokens(preview,[assignment],Buffer.from(file),plan,campaign)[0].previewToken;
  assert.equal(token(a),token({...a,notes:'corrected'}));
  for(const change of [{status:'paid'},{live_url:'https://youtube.com/watch?v=two'},{id:'other'}]) assert.notEqual(token(a),token({...a,...change}));
  assert.notEqual(token(a),token(a,'different'));
  assert.notEqual(token(a),token(a,'file','Other'));
  assert.notEqual(token(a),token(a,'file','Plan','Other'));
});

test('archive is recognized in campaign previews and commit, never recreated',async()=>{const people=[{id:'a',name:'Asha',platform:'Instagram',platform_link:'https://instagram.com/asha',archived_at:'2026-12-31'}];const rows=[{Name:'Asha','SM Link':'https://instagram.com/asha','Platform':'IG',source:'A2',__rowNum__:1}];const p=previewRows(people,rows);assert.equal(p[0].status,'review');assert.match(p[0].message,/archived/); const writes=[];const client={query:async(sql)=>{if(sql.startsWith('SELECT'))return {rows:people};if(sql.startsWith('INSERT'))writes.push(sql);}};const result=await importRows(client,'campaign',rows,false,new Map([['A2','a']]));assert.equal(result.skipped,1);assert.deepEqual(writes,[]);});
