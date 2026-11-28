'use client';
// The demo coffee shop: a small, deliberately ordinary website for practising with Zebegna.
// State lives in sessionStorage, so every test browser starts with an empty cart.
// Visiting with ?bug=checkout plants a bug: "Pay now" throws and the order never confirms.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

export const PRODUCTS = [
  { id: 'yirga', name: 'Yirgacheffe', note: 'Floral, lemon, bright', price: 450 },
  { id: 'harar', name: 'Harar Longberry', note: 'Blueberry, wine, bold', price: 420 },
  { id: 'sidamo', name: 'Sidamo', note: 'Peach, honey, smooth', price: 400 },
  { id: 'guji', name: 'Guji', note: 'Jasmine, apricot, sweet', price: 480 },
  { id: 'limu', name: 'Limu', note: 'Spice, cocoa, balanced', price: 380 },
  { id: 'jimma', name: 'Jimma', note: 'Earthy, nutty, classic', price: 350 },
];

const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = sessionStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    sessionStorage.setItem(k, JSON.stringify(v));
  } catch {
    // storage unavailable: the shop still works for this page
  }
  window.dispatchEvent(new Event('shop-change'));
};

function useShop() {
  const [cart, setCart] = useState<string[]>([]);
  const [user, setUser] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => {
      setCart(read('zb_cart', []));
      setUser(read('zb_user', null));
    };
    sync();
    const q = new URLSearchParams(location.search).get('bug');
    if (q) write('zb_bug', q);
    window.addEventListener('shop-change', sync);
    return () => window.removeEventListener('shop-change', sync);
  }, []);
  return { cart, user };
}

export function ShopNav() {
  const { cart, user } = useShop();
  return (
    <nav className="shop-nav" aria-label="Shop">
      <Link href="/demo/shop" className="shop-brand">☕ Buna Bet</Link>
      <span className="grow" />
      <Link href="/demo/shop">Shop</Link>
      {user ? <Link href="/demo/shop/account">Account</Link> : <Link href="/demo/shop/login">Sign in</Link>}
      <Link href="/demo/shop/cart" className="shop-cart">Cart ({cart.length})</Link>
    </nav>
  );
}

export function Catalogue() {
  const [q, setQ] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const list = PRODUCTS.filter((p) => `${p.name} ${p.note}`.toLowerCase().includes(q.toLowerCase().trim()));
  return (
    <>
      <h1>Ethiopian coffee, roasted this week</h1>
      <label className="shop-search">
        Search coffee
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Harar, Sidamo…" />
      </label>
      <ul className="shop-grid">
        {list.map((p) => (
          <li key={p.id} className="shop-card">
            <div className={`bean bean-${p.id}`} aria-hidden="true" />
            <h2>{p.name}</h2>
            <p>{p.note}</p>
            <p className="shop-price">{p.price} Birr</p>
            <button
              aria-label={`Add ${p.name} to cart`}
              onClick={() => {
                write('zb_cart', [...read<string[]>('zb_cart', []), p.id]);
                setAdded(p.id);
              }}
            >
              {added === p.id ? 'Added ✓' : 'Add to cart'}
            </button>
          </li>
        ))}
        {!list.length ? <li className="shop-empty">No coffee matches “{q}”.</li> : null}
      </ul>
    </>
  );
}

export function Cart() {
  const { cart } = useShop();
  const router = useRouter();
  const items = cart.map((id) => PRODUCTS.find((p) => p.id === id)!).filter(Boolean);
  const total = items.reduce((s, p) => s + p.price, 0);
  return (
    <>
      <h1>Your cart</h1>
      {items.length ? (
        <section aria-label="Cart items" className="shop-panel">
          <ul>{items.map((p, i) => <li key={i}>{p.name} <span>{p.price} Birr</span></li>)}</ul>
          <p className="shop-total">Total: <b>{total} Birr</b></p>
          <button onClick={() => router.push('/demo/shop/checkout')}>Checkout</button>
        </section>
      ) : <p>Your cart is empty. <Link href="/demo/shop">Find a coffee</Link>.</p>}
    </>
  );
}

export function Checkout() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1>Checkout</h1>
      <form
        className="shop-panel shop-form"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          if (read('zb_bug', null) === 'checkout') {
            // The planted bug: the payment call is missing, so nothing happens after "Pay now".
            const provider = undefined as unknown as { confirm: () => void };
            setTimeout(() => provider.confirm(), 0);
            return;
          }
          write('zb_cart', []);
          setTimeout(() => router.push('/demo/shop/done'), 400);
        }}
      >
        <label>Full name<input required autoComplete="off" /></label>
        <label>Phone<input required inputMode="tel" autoComplete="off" /></label>
        <button disabled={busy && read('zb_bug', null) !== 'checkout'}>{busy ? 'Paying…' : 'Pay now'}</button>
      </form>
    </>
  );
}

export function Done() {
  const [n, setN] = useState('');
  useEffect(() => setN(String(Math.floor(100000 + Math.random() * 900000))), []);
  return (
    <section className="shop-panel shop-done">
      <h1>Order confirmed</h1>
      <p>Thank you! Order number <b>#{n}</b>. (This is a demo; no coffee will arrive.)</p>
      <Link href="/demo/shop">Back to the shop</Link>
    </section>
  );
}

export function Login() {
  const router = useRouter();
  const [error, setError] = useState('');
  return (
    <>
      <h1>Sign in</h1>
      <form
        className="shop-panel shop-form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (f.get('email') === 'demo@zebegna.app' && f.get('password') === 'coffee123') {
            write('zb_user', 'Demo customer');
            router.push('/demo/shop/account');
          } else setError('Wrong email or password.');
        }}
      >
        <label>Email<input name="email" type="email" required /></label>
        <label>Password<input name="password" type="password" required /></label>
        {error ? <p role="alert" className="shop-error">{error}</p> : null}
        <button>Sign in</button>
        <p className="shop-hint">Demo account: demo@zebegna.app / coffee123</p>
      </form>
    </>
  );
}

export function Account() {
  const { user } = useShop();
  return user ? (
    <section className="shop-panel">
      <h1>Welcome back, {user}</h1>
      <p>You have no past orders yet.</p>
      <button onClick={() => write('zb_user', null)}>Sign out</button>
    </section>
  ) : (
    <p>
      Please <Link href="/demo/shop/login">sign in</Link>.
    </p>
  );
}
