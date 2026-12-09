import { serverEnvironment } from '@/lib/admin-console/commands/access';
import { publishedImage } from '@/lib/social/ig-hub';

export const dynamic = 'force-dynamic';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}) {
  const data=await publishedImage(serverEnvironment(),(await params).id).catch(()=>null);
  if (!data) return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return new Response(new Uint8Array(data),{headers:{
    'Content-Type':'image/webp','X-Content-Type-Options':'nosniff',
    'Cache-Control':'public, max-age=86400, immutable','X-Robots-Tag':'noindex',
  }});
}
