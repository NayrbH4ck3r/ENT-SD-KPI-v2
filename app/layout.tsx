import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'ENT KPI | ServiceDesk', description: 'Enterprise ServiceDesk KPI Monitoring System' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
