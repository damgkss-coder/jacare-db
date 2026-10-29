import { createHmac,scryptSync,timingSafeEqual,randomBytes } from 'node:crypto';
export function createAuth({password,secret,secure}){
  if(!password||password.length<16||!secret||secret.length<32)throw Error('Configura ADMIN_PASSWORD (16+ caracteres) y SESSION_SECRET (32+).');
  const hash=scryptSync(password,'jacare-admin-v4',32),attempts=new Map();
  const sign=s=>createHmac('sha256',secret).update(s).digest('base64url');
  const same=(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
  const cookie=(token,maxAge)=>`jacare_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure?'; Secure':''}`;
  return {
    login(value,ip){
      const now=Date.now();for(const [k,v]of attempts)if(v.until<now)attempts.delete(k);
      if(attempts.size>1000)throw Error('Demasiados intentos. Inténtalo más tarde.');
      const a=attempts.get(ip)||{count:0,until:now+900000};if(a.count>=10)throw Error('Espera 15 minutos antes de volver a intentar.');a.count++;attempts.set(ip,a);
      if(typeof value!=='string'||value.length>256||!timingSafeEqual(scryptSync(value,'jacare-admin-v4',32),hash))throw Error('Contraseña incorrecta.');
      attempts.delete(ip);const payload=Buffer.from(JSON.stringify({exp:now+8*3600000,nonce:randomBytes(16).toString('hex')})).toString('base64url');return cookie(payload+'.'+sign(payload),8*3600);
    },
    valid(req){try{const token=(req.headers.cookie||'').split('; ').find(c=>c.startsWith('jacare_session='))?.slice(15);if(!token)return false;const [p,s]=token.split('.');return s&&same(sign(p),s)&&JSON.parse(Buffer.from(p,'base64url')).exp>Date.now();}catch{return false;}},
    logout(){return cookie('',0);}
  };
}
