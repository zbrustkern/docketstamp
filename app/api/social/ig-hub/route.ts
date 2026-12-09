import { serverEnvironment } from '@/lib/admin-console/commands/access';
import { handleHub, reject } from '@/lib/social/ig-hub';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = (req:Request) => handleHub(serverEnvironment(),req);
export const PUT = GET;
export { reject as POST, reject as PATCH, reject as DELETE, reject as HEAD, reject as OPTIONS };
