'use strict';
const $ = sel => document.querySelector(sel);
let endpoint = Board.endpoints[0], snapshot, busy = false, group = 'all';
const explorer = 'https://basescan.org/address/' + Board.address;
$('#contract').href = explorer;
$('#contract').textContent = Board.address + ' ↗';
$('#url').value = endpoint;
for (const s of Board.statuses.slice(1)) $('#status').add(new Option(s,s));

function sectionOf(t) {
  if (t.status === 'Open') return 'open';
  return ['Assigned','Submitted','Disputed'].includes(t.status) ? 'active' : 'closed';
}
function relative(ts) {
  const seconds = ts - Date.now()/1000;
  const [unit,size] = Math.abs(seconds)>=86400 ? ['day',86400] :
    Math.abs(seconds)>=3600 ? ['hour',3600] : Math.abs(seconds)>=60 ? ['minute',60] : ['second',1];
  return new Intl.RelativeTimeFormat('en').format(Math.trunc(seconds/size),unit);
}
function row(t) {
  const el = $('#task').content.firstElementChild.cloneNode(true);
  const put = (sel,txt) => { el.querySelector(sel).textContent = txt; };
  el.className = sectionOf(t);
  el.id = 'task-' + t.id;
  put('strong','Task #' + t.id);
  put('.badge', t.status);
  put('.amount b',Board.money(t.original));
  put('.amount small',t.original === null ? 'Posted amount unavailable' : 'Posted · ' + Board.money(t.amount) + ' in escrow');
  const iso = new Date(t.deadline*1000).toISOString();
  el.querySelector('time').dateTime = iso;
  put('time',iso.slice(0,19).replace('T',' ')+' UTC');
  put('.due small','Deadline · '+relative(t.deadline));
  const link = el.querySelector('a');
  link.href = t.tx ? 'https://basescan.org/tx/' + t.tx :
    explorer + '#readContract';
  link.title = t.tx ? 'View posting transaction' : 'Read getTask(' + t.id + ') on BaseScan';
  put('.people div:first-child code',t.poster);
  put('.people div:last-child code',/^0x0{40}$/.test(t.worker) ? 'Unassigned' : t.worker);
  put('.spec code',t.specHash);
  return el;
}
function render() {
  for (const button of $('#groups').children)
    button.setAttribute('aria-pressed',String(button.dataset.group===group));
  if (!snapshot) return;
  const {tasks,offset,total} = snapshot;
  const selected = tasks.filter(t => $('#status').value ? $('#status').value===t.status :
    group==='all' || sectionOf(t)===group);
  $('#list').replaceChildren(...selected.map(row));
  if (!selected.length) {
    const empty = document.createElement('p');
    empty.textContent = total ? 'No matching tasks on this page.' : 'No tasks have been posted yet.';
    $('#list').append(empty);
  }
  $('#results').textContent = selected.length + ' shown · ' + total + ' total' +
    (total>Board.pageSize ? ' · Page '+(offset/Board.pageSize+1)+' · Filters apply to this page' : '');
  $('#pages').hidden = total<=Board.pageSize;
  $('#newer').disabled = !offset || busy;
  $('#older').disabled = offset+tasks.length>=total || busy;
}
async function refresh(offset=0) {
  if (busy) return;
  busy=true;
  $('#list').setAttribute('aria-busy','true');
  for (const sel of ['#refresh','#newer','#older','#settings button','#reset']) $(sel).disabled=true;
  $('#notice').textContent='Reading a snapshot from Base…';
  try {
    const data=await Board.load(endpoint,offset);
    const {tasks,version,block,url,failures}=data;
    snapshot=data;
    $('#version').textContent=version;
    $('#height').textContent='Block '+block.toLocaleString('en-US')+' · Retrieved '+new Date().toISOString().slice(11,19)+' UTC';
    $('#source').textContent='RPC · '+new URL(url).hostname+' · Manual refresh only';
    $('#count').textContent=tasks.length;
    $('#open').textContent=tasks.filter(t=>t.status==='Open').length;
    const partial=tasks.some(t=>t.original===null);
    $('#posted').textContent=partial ? '—' : Board.money(tasks.reduce((s,t)=>s+t.original,0n));
    $('#held').textContent=Board.money(tasks.reduce((s,t)=>s+t.amount,0n));
    $('#notice').textContent=[
      failures.length ? 'Using fallback '+new URL(url).hostname+'. '+failures.join(' · ') : '',
      partial ? 'Some posting events are unavailable. The posted total is hidden until all amounts are known.' : ''
    ].filter(Boolean).join(' ');
  } catch(e) {
    if (!snapshot) $('#height').textContent='No snapshot available';
    $('#notice').textContent=(snapshot ? 'Showing the previous snapshot. ' : '') +
      'Could not refresh. Retry later or change the RPC. '+e.message;
  } finally {
    busy=false;
    $('#list').setAttribute('aria-busy','false');
    for (const sel of ['#refresh','#settings button','#reset']) $(sel).disabled=false;
    render();
  }
}
$('#groups').onclick=e=>{
  if (!e.target.dataset.group) return;
  group=e.target.dataset.group;
  $('#status').value='';
  render();
};
$('#status').onchange=()=>{group=$('#status').value ? '' : 'all';render()};
$('#newer').onclick=()=>refresh(snapshot.offset-Board.pageSize);
$('#older').onclick=()=>refresh(snapshot.offset+Board.pageSize);
$('#refresh').onclick=()=>refresh(snapshot?.offset||0);
$('#rpc').onclick=()=>{
  $('#settings').hidden=!$('#settings').hidden;
  $('#rpc').setAttribute('aria-expanded',String(!$('#settings').hidden));
};
$('#settings').onsubmit=e=>{
  e.preventDefault();
  const url=new URL($('#url').value);
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash) {
    $('#notice').textContent='Use a public HTTPS endpoint without credentials, query or fragment.';
    return;
  }
  endpoint=Board.endpoints.find(value=>new URL(value).href===url.href) || url.href;
  $('#rpc').click();
  refresh();
};
$('#reset').onclick=()=>{endpoint=Board.endpoints[0];$('#url').value=endpoint;refresh()};
setInterval(()=>{
  for (const t of document.querySelectorAll('time')) t.nextElementSibling.textContent='Deadline · '+relative(Date.parse(t.dateTime)/1000);
},30000);
refresh();
