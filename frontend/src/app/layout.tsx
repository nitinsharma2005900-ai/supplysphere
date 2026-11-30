import type { Metadata } from 'next';
import { Providers } from '@/components/Providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'SupplySphere | Enterprise Manufacturing & Supply Chain ERP',
  description:
    'Procurement, Supplier Portal, Warehouse Ledger, MRP Planning, Quality Assurance, Dispatch & Finance Reconciliation.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
