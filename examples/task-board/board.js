// SICEscrow v0.3.0 on Base. No provider injection or signing methods.
const Board = (() => {
  const address = '0x6a156bb17046cb941b79ac7691b242163f98a472';
  const endpoints = ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'];
  const statuses = ['None', 'Open', 'Assigned', 'Submitted', 'Disputed',
    'Accepted', 'Refunded', 'Resolved', 'Cancelled'];
  const posted = '0x07de8ee6900cae3cc430b65d983b76e725019e9352ace666ad09cfbafe5c0c96';
  const pageSize = 20;
  const hex = n => '0x' + n.toString(16);
  const word = n => n.toString(16).padStart(64, '0');
  const quantity = s => {
    if (!/^0x[0-9a-f]+$/i.test(s) || !Number.isSafeInteger(Number(s))) throw Error('Invalid quantity');
    return Number(s);
  };
  function words(s, count) {
    if (typeof s !== 'string' || s.length !== count * 64 + 2 || !/^0x[0-9a-f]+$/i.test(s))
      throw Error('Unexpected contract response');
    return s.slice(2).toLowerCase().match(/.{64}/g);
  }
  function decode(id, data) {
    const w = words(data, 11);
    const status = statuses[quantity('0x' + w[7])];
    if (!status || status === 'None') throw Error('Unexpected task status');
    const amount = BigInt('0x' + w[2]);
    return {
      id, status, poster: '0x' + w[0].slice(24), worker: '0x' + w[1].slice(24),
      amount, original: amount || null, deadline: quantity('0x' + w[3]),
      postedAt: quantity('0x' + w[4]), specHash: '0x' + w[8]
    };
  }
  function money(n) {
    if (n == null) return 'Unknown';
    const frac = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
    return String(n / 1000000n) + '.' + frac.padEnd(2, '0');
  }
  const call = (data, block) => ['eth_call', [{to: address, data}, block]];
  const blockAt = n => ['eth_getBlockByNumber', [n, false]];
  async function batch(url, requests, send = fetch) {
    const resp = await send(url, {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(requests.map(([method, params], i) =>
        ({jsonrpc:'2.0', id:i+1, method, params})))
    });
    if (!resp.ok) throw Error('RPC HTTP ' + resp.status);
    const rows = await resp.json();
    if (!Array.isArray(rows)) throw Error('RPC does not support batches');
    const map = new Map(rows.map(r => [r.id, r]));
    return requests.map((_, i) => {
      const r = map.get(i+1);
      if (!r || r.error || r.result == null) throw Error('Missing or rejected RPC result');
      return r.result;
    });
  }
  // Closing a task clears amount. Look up the immutable posting event instead
  // of reporting a zero reward. Estimate the block using two observed headers.
  async function recover(rpc, head, tasks) {
    if (!tasks.length) return;
    const n = quantity(head.number), ts = quantity(head.timestamp);
    const [prior] = await rpc([blockAt(hex(n-10000))]);
    const elapsed = ts - quantity(prior.timestamp);
    if (elapsed <= 0) return;
    const ranges = [];
    for (const task of tasks.slice().sort((a,b) => a.postedAt-b.postedAt)) {
      const near = Math.round(n-(ts-task.postedAt)*10000/elapsed);
      if (near < 0 || near > n) continue;
      const lo = Math.max(0, near-100), hi = Math.min(n, near+100);
      const last = ranges.at(-1);
      if (last && lo <= last.hi && hi-last.lo < 800) last.hi = hi;
      else ranges.push({lo, hi});
    }
    const byId = new Map(tasks.map(t => [t.id,t]));
    for (let i=0; i<ranges.length; i+=5) {
      const logs = await rpc(ranges.slice(i,i+5).map(({lo,hi}) => ['eth_getLogs', [{
        address, fromBlock:hex(lo), toBlock:hex(hi), topics:[posted]
      }]]));
      for (const log of logs.flat()) {
        if (log.removed || log.address.toLowerCase() !== address || log.topics[0] !== posted) continue;
        const t = byId.get(quantity(log.topics[1]));
        if (!t || '0x'+log.topics[2].slice(-40).toLowerCase() !== t.poster) continue;
        const [amount,deadline,spec] = words(log.data,4);
        if ('0x'+spec !== t.specHash || quantity('0x'+deadline) !== t.deadline) continue;
        t.original = BigInt('0x'+amount);
        t.tx = /^0x[0-9a-f]{64}$/i.test(log.transactionHash) ? log.transactionHash : null;
      }
    }
  }
  async function snapshot(url, offset=0, send) {
    const rpc = req => batch(url, req, send);
    const [chain, head] = await rpc([['eth_chainId',[]],blockAt('latest')]);
    if (quantity(chain) !== 8453) throw Error('Expected Base mainnet');
    const block = hex(quantity(head.number));
    const [versionData, next] = await rpc([call('0xffa1ad74', block), call('0xfdc3d8d7', block)]);
    const [start,len,body] = words(versionData,3);
    const version = String.fromCharCode(...body.match(/../g).slice(0,quantity('0x'+len)).map(x=>parseInt(x,16)));
    if (start !== word(32) || version !== 'SICEscrow-0.3.0') throw Error('Unsupported escrow version');
    words(next,1);
    const total = quantity(next)-1;
    if (total < 0 || (offset && offset >= total)) throw Error('Invalid task range');
    const ids = Array.from({length:Math.min(pageSize,total-offset)}, (_,i)=>total-offset-i);
    const data = ids.length ? await rpc(ids.map(id=>call('0x1d65e77e'+word(id),block))) : [];
    const tasks = data.map((d,i)=>decode(ids[i],d));
    try { await recover(rpc, head, tasks); } catch { /* Optional history, keep current state. */ }
    return {url, version, block:quantity(block), total, tasks, offset};
  }
  async function load(preferred, offset, send) {
    const failures = [];
    for (const url of new Set([preferred,...endpoints])) {
      try { return {...await snapshot(url,offset,send), failures}; }
      catch (e) { failures.push(new URL(url).hostname + ' — ' + e.message); }
    }
    throw Error(failures.join(' · '));
  }
  return {address,endpoints,statuses,pageSize,decode,money,load,snapshot};
})();
if (typeof module !== 'undefined') module.exports = Board;
