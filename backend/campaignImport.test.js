const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { parseRow, importRows } = require('./campaignImport');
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
  const result=await importRows(client,'test',[{__rowNum__:1,Name:'Asha'},{__rowNum__:2,Name:'Asha',Platform:'IG',Genre:'Sport'},{__rowNum__:3,...source}]);
  assert.equal(result.updated,1);
  assert.deepEqual(result.errors.map(e=>e.row),[2,4]);
});
