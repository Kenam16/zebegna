import type { Metadata } from 'next';
import { ShopNav } from './shop';
import { getT } from '@/lib/i18n';
import './shop.css';

export const metadata: Metadata = { title: 'Buna Bet (demo shop)', robots: { index: false, follow: false } };

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const { t } = await getT();
  return (
    <div className="shop">
      <p className="shop-banner">🧪 {t.demoShop.banner} <a href="/">Zebegna</a></p>
      <ShopNav />
      <main className="shop-main">{children}</main>
    </div>
  );
}
