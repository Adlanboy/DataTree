import {createHmac,randomBytes} from 'node:crypto';

// Short-lived, per-process counters. Never log or persist message fingerprints.
// Only use on ordinary text and after checking any idempotency receipts.
export function createRepetitionFilter({clock=Date.now,capacity=20000}={}) {
  const secret=randomBytes(32);
  const buckets=new Map();
  const windowMs=120000;
  return (author,text)=>{
    const normalized=text.normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{Cf}\s]+/gu,'');
    if (normalized.length<32 && !/(https?:\/\/|www\.)/.test(normalized)) return 0;
    const now=clock();
    for (const [key,entry] of buckets) {
      if (entry.until>now) break;
      buckets.delete(key);
    }
    const key=createHmac('sha256',secret).update(author).update('\0').update(normalized).digest('hex');
    const entry=buckets.get(key);
    if (!entry) {
      if (buckets.size>=capacity) buckets.delete(buckets.keys().next().value);
      buckets.set(key,{count:1,until:now+windowMs});
      return 0;
    }
    if (entry.count>=5) return Math.ceil((entry.until-now)/1000);
    entry.count++;
    return 0;
  };
}

export function rejectRepeated(res,seconds) {
  return res.set('Retry-After',String(seconds)).status(429).json({
    code:'REPEATED_TEXT',error:'Esse texto já foi enviado várias vezes. Aguarde antes de repetir.'
  });
}
