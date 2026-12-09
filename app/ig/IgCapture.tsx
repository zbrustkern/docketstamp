import { installIgEarly } from '@/lib/social/ig-early';
import { placementWords, jobs } from '@/lib/stats/social-touch';
import { igEnabled } from '@/lib/social/ig-enabled';
import { serverEnvironment } from '@/lib/admin-console/commands/access';

export default function IgCapture() {
  if (!igEnabled(serverEnvironment())) return null;
  const args = JSON.stringify([placementWords, ['/letters', ...Object.keys(jobs).map(p => '/send/' + p)]]).replace(/</g, '\\u003c');
  return <script dangerouslySetInnerHTML={{ __html: `(${installIgEarly.toString()})(...${args});` }} />;
}
