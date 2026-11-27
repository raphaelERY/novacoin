import type { Metadata } from 'next';
import { Transparency } from './view';

export const metadata: Metadata = { title: 'Transparence — NovaCoin (NVC)', description: 'Part du créateur : ce qui est verrouillé, libéré et dépensé, en direct depuis la blockchain' };
export default function Page() { return <Transparency />; }
