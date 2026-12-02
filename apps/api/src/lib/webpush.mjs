// Standards-based Web Push: RFC 8291 aes128gcm and RFC 8292 VAPID.
export const encode64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function decode64(value){if(typeof value!=='string'||!value.length||value.length>4096||!/^[a-zA-Z0-9_-]+=*$/.test(value))throw Error('Invalid base64url');return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
const text=s=>new TextEncoder().encode(s);
export function concat(...arrays){const bytes=new Uint8Array(arrays.reduce((n,b)=>n+b.byteLength,0));let at=0;for(const a of arrays){bytes.set(new Uint8Array(a),at);at+=a.byteLength;}return bytes;}
async function hkdf(ikm,salt,info,length){const key=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8));}
export async function encryptionKeys(shared,auth,salt,receiverPublic,senderPublic){const ikm=await hkdf(shared,auth,concat(text('WebPush: info\0'),receiverPublic,senderPublic),32);return {key:await hkdf(ikm,salt,text('Content-Encoding: aes128gcm\0'),16),nonce:await hkdf(ikm,salt,text('Content-Encoding: nonce\0'),12)};}
export async function encryptPush(payload,subscription,options={}){
 const plain=typeof payload==='string'?text(payload):new Uint8Array(payload);if(plain.length>3000)throw Error('Push payload too large');
 const receiverPublic=decode64(subscription.p256dh),auth=decode64(subscription.auth);if(receiverPublic.length!==65||receiverPublic[0]!==4||auth.length!==16)throw Error('Invalid subscription keys');
 const receiver=await crypto.subtle.importKey('raw',receiverPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const pair=options.keyPair||await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const senderPublic=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)),shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:receiver},pair.privateKey,256)),salt=options.salt||crypto.getRandomValues(new Uint8Array(16));
 const keys=await encryptionKeys(shared,auth,salt,receiverPublic,senderPublic),key=await crypto.subtle.importKey('raw',keys.key,'AES-GCM',false,['encrypt']);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:keys.nonce,tagLength:128},key,concat(plain,new Uint8Array([2])));
 const header=new Uint8Array(21);header.set(salt);new DataView(header.buffer).setUint32(16,4096);header[20]=65;return concat(header,senderPublic,ciphertext);
}
export async function vapidHeader(endpoint,env,now=Date.now()){
 const pub=decode64(env.FORU_VAPID_PUBLIC_KEY),d=decode64(env.FORU_VAPID_PRIVATE_KEY);if(pub.length!==65||pub[0]!==4||d.length!==32)throw Error('Invalid VAPID configuration');
 const key=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:encode64(pub.slice(1,33)),y:encode64(pub.slice(33)),d:encode64(d),ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const head=encode64(text(JSON.stringify({typ:'JWT',alg:'ES256'}))),claims=encode64(text(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+43200,sub:env.FORU_VAPID_SUBJECT||env.FORU_SITE_ORIGIN}))),input=head+'.'+claims;
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,text(input));return 'vapid t='+input+'.'+encode64(signature)+', k='+env.FORU_VAPID_PUBLIC_KEY;
}
export function validateEndpoint(endpoint){
 const u=new URL(endpoint),h=u.hostname;const allowed=h==='fcm.googleapis.com'||h==='push.services.mozilla.com'||h.endsWith('.push.services.mozilla.com')||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com');
 if(u.protocol!=='https:'||!allowed||u.username||u.password||u.hash||u.port&&u.port!=='443'||endpoint.length>2048)throw Error('Unsupported push service');return u;
}
export async function sendPush(subscription,payload,env,{fetchImpl=fetch,now=Date.now()}={}){
 validateEndpoint(subscription.endpoint);const body=await encryptPush(JSON.stringify(payload),subscription),authorization=await vapidHeader(subscription.endpoint,env,now);
 return fetchImpl(subscription.endpoint,{method:'POST',redirect:'error',headers:{authorization,TTL:'3600',Urgency:'normal','content-encoding':'aes128gcm','content-type':'application/octet-stream'},body,signal:AbortSignal.timeout(6000)});
}
