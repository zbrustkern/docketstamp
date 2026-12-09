import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { firestoreDb as db } from '@/lib/firebase-admin';
import { assertNonFitnessEntity } from '@/src/lib/docket/guardrails';
import { getPublicTemplateAvailability } from '@/lib/template-policy-store';
import { getPubliclyEligibleSlugs } from '@/src/lib/docket/template-policy';
import { jobs, isPublicPlacement } from '@/lib/stats/social-touch';
import { igEnabled } from './ig-enabled';

export const buttons = new Map([
  ['bio_hub_deposit', '/send/security-deposit-letter'],
  ['bio_hub_letters', '/letters'],
]);
const idPattern = /^[a-f0-9]{32}$/;
const tile = z.object({
  title: z.string().trim().min(1).max(60),
  utm_content: z.string().regex(/^[a-z][a-z0-9]*(?:[_-][a-z0-9]+)*$/).max(48),
  posted_at: z.string().regex(/^20\d\d-\d\d-\d\d$/).refine(s =>
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s+'T')),
  image: z.string().regex(idPattern),
  destination: z.string().max(100),
}).strict();
const body = z.object({tiles: z.array(tile).min(1).max(9)}).strict();
export type Tile = z.infer<typeof tile>;
type Manifest = {revision:string; tiles:Tile[]};
type State = Manifest & {previous?: Manifest};
const head = (env:string) => db.collection('ig_hub_v1').doc(env);
const asset = (env:string,id:string) => db.collection('ig_hub_assets_v1').doc(env+'_'+id);
const history = (env:string,rev:string) => db.collection('ig_hub_revisions_v1').doc(env+'_'+rev);
const reservation = (env:string,code:string) => db.collection('ig_hub_codes_v1').doc(env+'_'+code);
const publisher = (env:string) => db.collection('ig_hub_publishers_v1').doc(env);
const reader = (env:string) => db.collection('social_readers_v1').doc(env);
const blank = {revision:'r0',tiles:[]};
const expiry = (hours:number) => new Date(Date.now()+hours*3600000);
const expired = (d:any) => d != null && !(Number(d.toMillis?.() ?? Date.parse(d)) > Date.now());

export async function readHub(env:string):Promise<Manifest> {
  const doc = (await head(env).get()).data();
  if (!doc) return blank;
  return {revision:doc.revision,tiles:body.parse({tiles:doc.tiles}).tiles};
}
export async function validSelection(env:string,revision:string,kind:string,content:string,destination:string) {
  if (!igEnabled(env) || !/^r(0|[1-9]\d{0,12})$/.test(revision)) return false;
  if (kind === 'button') {
    if (!buttons.has(content) || buttons.get(content) !== destination) return false;
    if (revision === 'r0') return true;
    const rendered = (await history(env,revision).get()).data();
    return !!rendered && !expired(rendered.expiresAt);
  }
  if (kind !== 'tile' || !isPublicPlacement(content)) return false;
  const data = (await history(env,revision).get()).data();
  return !!data && !expired(data.expiresAt) && data.tiles.some((t:Tile) =>
    t.utm_content === content && t.destination === destination);
}
export function allowedPaths(slugs:string[]) {
  return new Set(['/letters', ...Object.entries(jobs).filter(([,s])=>slugs.includes(s)).map(([j])=>'/send/'+j)]);
}

class Problem extends Error {
  constructor(public status:number, code:string, public extra:Record<string,unknown>={}) { super(code); }
}
const reply = (status:number,data:object,headers:Record<string,string>={}) => Response.json(data,{
  status, headers:{'Cache-Control':'private, no-store',Vary:'Authorization','X-Robots-Tag':'noindex',...headers},
});
const etag = (rev:string) => '"'+rev.slice(1)+'"';
const result = (m:Manifest) => reply(200,{tiles:m.tiles},{ETag:etag(m.revision)});
export const reject = () => reply(405,{error:'method_not_allowed'});
function verify(hash:Buffer,config:any,stats:any) {
  if (config?.enabled !== true || !/^[a-f0-9]{64}$/.test(config.keySha256) ||
    config.keySha256 === stats?.keySha256 || !timingSafeEqual(hash,Buffer.from(config.keySha256,'hex')))
    throw new Problem(401,'unauthorized');
}
async function authorize(env:string,req:Request) {
  const key = /^Bearer ([a-zA-Z0-9_-]{43,128})$/.exec(req.headers.get('authorization') || '')?.[1];
  if (!key) throw new Problem(401,'unauthorized');
  const hash = createHash('sha256').update(key).digest();
  const quota = db.collection('ig_hub_quota_v1').doc(env);
  await db.runTransaction(async tx=>{
    const [a,b] = await Promise.all([tx.get(publisher(env)),tx.get(reader(env))]);
    verify(hash,a.data(),b.data());
    const prior = (await tx.get(quota)).data();
    const minute = Math.floor(Date.now()/60000);
    const count = prior?.minute === minute ? prior.count+1 : 1;
    if (count>60) throw new Problem(429,'rate_limited');
    tx.set(quota,{minute,count});
  });
  return async (tx:FirebaseFirestore.Transaction) => {
    const [a,b] = await Promise.all([tx.get(publisher(env)),tx.get(reader(env))]);
    verify(hash,a.data(),b.data());
  };
}
async function bytes(req:Request,max:number) {
  if (Number(req.headers.get('content-length'))>max) throw new Problem(413,'too_large');
  const stream = req.body?.getReader();
  if (!stream) throw new Problem(400,'missing_body');
  const parts:Uint8Array[] = [];
  let size=0;
  while (true) {
    const {done,value} = await stream.read();
    if (done) break;
    if ((size+=value.length)>max) { await stream.cancel(); throw new Problem(413,'too_large'); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
let decoding=0;
async function thumbnail(input:Buffer,type:string) {
  if (decoding>=2) throw new Problem(429,'busy');
  decoding++;
  try {
    const sharp = (await import('sharp')).default;
    const img = sharp(input,{limitInputPixels:16000000,failOn:'warning'});
    const meta = await img.metadata();
    if (type!=='image/'+meta.format || (meta.pages||1)!==1 ||
      (meta.format==='png' && input.includes(Buffer.from('acTL')))) throw Error();
    // Preserve text and disclosures at the edges of portrait carousel covers.
    const out=await img.rotate().resize(600,600,{fit:'contain',background:'#0F172A'})
      .webp({quality:80}).timeout({seconds:5}).toBuffer();
    if (out.length>250000) throw Error();
    return out.toString('base64');
  } catch { throw new Problem(400,'invalid_image'); }
  finally { decoding--; }
}
export async function publishedImage(env:string,id:string) {
  if (!igEnabled(env) || !idPattern.test(id)) return null;
  const a=(await asset(env,id).get()).data();
  return a?.published === true && !expired(a.expiresAt) ? Buffer.from(a.payload,'base64') : null;
}
const privateTitle = /[<>@\p{C}]|(?:https?:|www\.|\b\w+\.(?:com|org|net|io)\b)|(?:\d[\s().+-]*){7}|\b(?:ds[-_ ]?\d|order|tracking|docket|ssn|guarantee\w*|100%|legal advice|we represent|we win)\b/iu;
export function parseList(input:unknown,paths:Set<string>) {
  const parsed=body.safeParse(input);
  if (!parsed.success) throw new Problem(400,'invalid_list');
  const {tiles}=parsed.data;
  const codes=new Set<string>();
  for (const [index,t] of tiles.entries()) {
    const code=t.utm_content;
    const text=t.title.normalize('NFKC');
    try { assertNonFitnessEntity(text.replace(/[_-]/g,' ')); assertNonFitnessEntity(code.replace(/[_-]/g,' ')); }
    catch { throw new Problem(400,'restricted_content',{index}); }
    // Permit generic educational wording without allowing appended order or tracking identifiers.
    const educational = /^(?:how (?:usps )?tracking works|(?:usps )?tracking explained|how to track your order|what is a docket)\s*[?.!]?$/iu.test(text);
    if ((!educational && privateTitle.test(text)) || !paths.has(t.destination) || codes.has(code) || buttons.has(code) ||
        code==='bio_hub' || code==='other' || code.startsWith('hash_') ||
        (index && tiles[index-1].posted_at<t.posted_at)) throw new Problem(400,'invalid_tile',{index});
    if (!isPublicPlacement(code)) throw new Problem(400,'unsupported_placement',{index});
    codes.add(code);
  }
  return tiles;
}

async function replace(env:string,req:Request,check:Awaited<ReturnType<typeof authorize>>) {
  const match=req.headers.get('if-match');
  if (!match) throw new Problem(428,'revision_required');
  const raw=await bytes(req,65536);
  let input:any;
  try { input=JSON.parse(raw.toString('utf8')); } catch { throw new Problem(400,'invalid_json'); }
  const paths=allowedPaths(getPubliclyEligibleSlugs(await getPublicTemplateAvailability()));
  let tiles:Tile[];
  try { tiles=parseList(input,paths); }
  catch(e) {
    if (e instanceof Problem && e.message==='unsupported_placement') {
      const prefix='post_'+input.tiles[Number(e.extra.index)].posted_at.replaceAll('-','')+'_';
      const used=new Set(input.tiles.map((t:Tile)=>t.utm_content));
      const choices=Array.from({length:99},(_,i)=>prefix+String(i+1).padStart(2,'0')).filter(c=>!used.has(c));
      for (let i=0;i<choices.length;i+=10) {
        const free=(await Promise.all(choices.slice(i,i+10).map(async c=>(await reservation(env,c).get()).exists?null:c))).find(Boolean);
        if (free) { e.extra.suggested=free; break; }
      }
    }
    throw e;
  }
  return db.runTransaction(async tx=>{
    await check(tx);
    const current=((await tx.get(head(env))).data() || blank) as State;
    if (match!==etag(current.revision)) throw new Problem(412,'stale_revision');
    const next={revision:'r'+(Number(current.revision.slice(1))+1),tiles};
    const ids=new Set(tiles.map(t=>t.image));
    const fresh=tiles.filter(t=>!current.tiles.some(old=>old.utm_content===t.utm_content));
    await Promise.all(fresh.map(async t=>{
      if ((await tx.get(reservation(env,t.utm_content))).exists) throw new Problem(409,'retired_placement');
    }));
    await Promise.all([...ids].map(async id=>{
      const data=(await tx.get(asset(env,id))).data();
      if (!data || expired(data.expiresAt)) throw new Problem(400,'unknown_image');
    }));
    const previous={revision:current.revision,tiles:current.tiles};
    // No media bytes on the hot page read. Two live revisions protect rollback.
    if (current.previous && current.previous.revision!=='r0') {
      const expiresAt=expiry(48);
      tx.update(history(env,current.previous.revision),{expiresAt});
      const keep=new Set([...ids,...current.tiles.map(t=>t.image)]);
      for (const id of new Set(current.previous.tiles.map(t=>t.image))) {
        if (!keep.has(id)) tx.update(asset(env,id),{expiresAt});
      }
    }
    for (const id of ids) tx.update(asset(env,id),{published:true,expiresAt:null});
    for (const t of fresh) tx.create(reservation(env,t.utm_content),{firstRevision:next.revision});
    tx.create(history(env,next.revision),{...next,expiresAt:null});
    tx.set(head(env),{...next,previous});
    return next;
  });
}

export async function handleHub(env:string,req:Request,image=false) {
  if (!igEnabled(env)) return reply(404,{error:'unavailable'});
  try {
    const check=await authorize(env,req);
    if (new URL(req.url).search) throw new Problem(400,'unexpected_query');
    const mime=req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
    if (image && req.method==='POST') {
      if (!['image/jpeg','image/png'].includes(mime)) throw new Problem(415,'unsupported_format');
      const payload=await thumbnail(await bytes(req,2000000),mime);
      const id=randomBytes(16).toString('hex');
      await db.runTransaction(async tx=>{
        await check(tx);
        tx.create(asset(env,id),{payload,published:false,expiresAt:expiry(24)});
      });
      return reply(201,{image:id});
    }
    if (!image && req.method==='GET') return result(await readHub(env));
    if (!image && req.method==='PUT') {
      if (mime!=='application/json') throw new Problem(415,'expected_json');
      return result(await replace(env,req,check));
    }
    return reject();
  } catch(e) {
    return e instanceof Problem ? reply(e.status,{error:e.message,...e.extra}) : reply(503,{error:'hub_unavailable'});
  }
}
