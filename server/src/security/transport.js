import express from 'express';
import { randomUUID } from 'node:crypto';
import compression from 'compression';

// Fixed windows, bounded memory. For multiple replicas enforce shared quotas upstream too.
export function limiter(limit, period, key = req => req.ip) {
  const entries = new Map();
  let sweep = 0;
  return (req,res,next) => {
    const now = Date.now();
    if (now >= sweep) {
      for (const [k,bucket] of entries) if (bucket.end <= now) entries.delete(k);
      sweep = now + 30000;
    }
    const id = key(req);
    let bucket = entries.get(id);
    if (!bucket || bucket.end <= now) {
      if (entries.size >= 20000) return res.status(429).json({error:'Serviço ocupado.'});
      entries.set(id, bucket = {end: now + period, count:0});
    }
    if (++bucket.count <= limit) return next();
    res.set('Retry-After',String(Math.ceil((bucket.end-now)/1000)));
    res.status(429).json({error:'Limite de solicitações atingido. Aguarde e tente novamente.'});
  };
}

export function installTransport(app) {
  app.disable('x-powered-by');
  if (process.env.TRUST_LOOPBACK === '1') app.set('trust proxy','loopback');
  app.use((req,res,next)=>{
    const started = Date.now();
    res.set({
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'X-Frame-Options':'SAMEORIGIN',
      'Permissions-Policy':'camera=(self), microphone=(self), geolocation=(self)',
      'Content-Security-Policy':"default-src 'self'; script-src 'self' https://accounts.google.com; frame-src 'self' blob: https://accounts.google.com; connect-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; img-src 'self' blob: data: https:; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'; object-src 'none'"
    });
    if (req.secure) res.set('Strict-Transport-Security','max-age=31536000');
    if (req.path.startsWith('/api/')) {
      const id = randomUUID();
      res.set({'Cache-Control':'private, no-store','X-Request-ID':id});
      res.once('close',()=>{
        if (process.env.ACCESS_LOG === '1' || res.statusCode >= 500 || !res.writableFinished)
          console.log(JSON.stringify({event:'api_request',at:new Date().toISOString(),id,method:req.method,
            route:req.route?.path ?? res.locals.featureRoute ?? null,
            status:res.writableFinished ? res.statusCode : null,ms:Date.now()-started}));
      });
    }
    next();
  });
  app.use('/api/shared-files',limiter(50,60000));
  app.use('/api',limiter(1800,60000));
  app.use(['/api/auth/login','/api/auth/recover','/api/auth/google','/api/auth/appeal','/api/auth/reset','/api/auth/passkey'],limiter(30,60000));
  if (process.env.NODE_ENV === 'production') app.use('/api/auth/register',limiter(30,60000));
  app.use('/api/me/security',limiter(60,60000));
  // Enforce IP limits even for malformed or oversized requests.
  app.use(express.json({limit:'2mb'}));
  app.use('/api/auth/login',limiter(10,300000,req=>String(req.body?.email||'').trim().toLowerCase().slice(0,254)));
  app.use(compression({filter:(req,res) => !req.path.startsWith('/api/auth/') && !req.path.includes('/security') && compression.filter(req,res)}));
}
