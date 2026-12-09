import { serverEnvironment } from '@/lib/admin-console/commands/access';
import { handleHub, reject } from '@/lib/social/ig-hub';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const POST = (req:Request) => handleHub(serverEnvironment(),req,true);
export { reject as GET, reject as PUT, reject as PATCH, reject as DELETE, reject as HEAD, reject as OPTIONS };
