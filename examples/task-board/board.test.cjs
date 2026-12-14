const { test } = require('node:test');
const assert = require('node:assert/strict');
const board = require('./board.js');
const word = n => BigInt(n).toString(16).padStart(64,'0');
const packed = (...args) => '0x'+args.map(word).join('');
const version = 'SICEscrow-0.3.0';
const encoded = packed(32,version.length)+Buffer.from(version).toString('hex').padEnd(64,'0');
const task = (status,amount=0) => packed(1,2,amount,1730300000,1730200000,0,50,status,3,4,5);
function fake({total=2, history=true, chain='0x2105', wrongSpec=false}={}) {
  const calls=[];
  const send=async (url,opts)=>{
    const requests=JSON.parse(opts.body);
    calls.push(requests);
    const answer=({method,params})=>{
      if (method==='eth_chainId') return chain;
      if (method==='eth_getBlockByNumber')
        return params[0]==='latest' ? {number:'0x100000',timestamp:'0x67222500'} :
          {number:params[0],timestamp:'0x6721d6e0'};
      if (method==='eth_getLogs') {
        if (!history) return null;
        return [{address:board.address,topics:[params[0].topics[0],packed(1),packed(1)],
          data:packed(5000000,1730300000,wrongSpec?9:3,50)}];
      }
      assert.equal(method,'eth_call');
      assert.equal(params[1],'0x100000');
      assert.equal(params[0].to,board.address);
      const data=params[0].data;
      if (data==='0xffa1ad74') return encoded;
      if (data==='0xfdc3d8d7') return packed(total+1);
      assert.equal(data.slice(0,10),'0x1d65e77e');
      return data.endsWith(word(1)) ? task(5) : task(1,15001234);
    };
    const results=requests.map(req=>({id:req.id,result:answer(req)})).reverse();
    return {ok:true,json:async()=>results};
  };
  return {send,calls};
}
test('decodes the ABI, status range and exact six-decimal amounts',()=>{
  assert.equal(board.money(1n),'0.000001');
  assert.equal(board.money(9999999999999999999n),'9999999999999.999999');
  assert.equal(board.money(0n),'0.00');
  for(let n=1;n<=8;n++) assert.equal(board.decode(1,task(n)).status,board.statuses[n]);
  for(const raw of ['0x',task(0),task(9)]) assert.throws(()=>board.decode(1,raw));
});
test('pins calls, reorders batch replies and separates original amounts from escrow',async()=>{
  const {send,calls}=fake();
  const d=await board.snapshot(board.endpoints[0],0,send);
  assert.deepEqual(d.tasks.map(t=>[t.id,t.status,t.amount,t.original]),[
    [2,'Open',15001234n,15001234n],[1,'Accepted',0n,5000000n]
  ]);
  assert.equal(calls.length,5);
});
test('missing logs and mismatched hashes never fabricate a zero reward',async()=>{
  for(const cfg of [{history:false},{wrongSpec:true}]){
    const d=await board.snapshot(board.endpoints[0],0,fake(cfg).send);
    assert.equal(d.tasks[1].original,null);
    assert.equal(d.tasks[1].amount,0n);
  }
});
test('bounded pages, including an empty contract',async()=>{
  for(const [total,offset,len] of [[0,0,0],[39,0,20],[39,20,19]]) {
    const f=fake({total});
    const d=await board.snapshot(board.endpoints[0],offset,f.send);
    assert.equal(d.tasks.length,len);
    assert(f.calls.every(batch=>batch.length<=board.pageSize));
  }
});
test('wrong network and HTTP 429 each advance once, without a retry loop',async()=>{
  const seen=[];
  const d=await board.load('https://test.invalid',0,async (url,opts)=>{
    seen.push(url);
    if(seen.length===1) return {ok:false,status:429};
    return fake({chain:seen.length===2?'0x1':'0x2105'}).send(url,opts);
  });
  assert.equal(d.url,board.endpoints[1]);
  assert.equal(d.failures.length,2);
  assert.equal(seen.length,7);
});
test('optional live read on Base', {skip:process.env.SIC_LIVE!=='1'},async()=>{
  const s=await board.load(board.endpoints[0],0);
  assert(s.total>=4);
  const page=s.total>20 ? await board.snapshot(s.url,Math.floor((s.total-1)/20)*20) : s;
  assert(page.tasks.some(t=>t.id===1));
  console.log(s.version,'block',s.block,'task count',s.total);
});
