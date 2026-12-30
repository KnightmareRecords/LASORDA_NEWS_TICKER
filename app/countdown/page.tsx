import type { Metadata } from 'next';
import { Countdown } from './countdown';

export const metadata: Metadata = { title: 'Show countdown' };

/** /countdown — OBS browser source: daily countdown to the 4 PM Pacific show. */
export default function CountdownPage() {
  return <Countdown />;
}
