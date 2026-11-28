// The demo coffee shop's ready-made journeys. One of them visits the shop with a planted bug,
// so people can see what a real failure, screenshot and bug report look like.
import type { Journey } from '@zebegna/journey-schema';

const buy = (bug: boolean): Journey => ({
  version: 1,
  name: bug ? 'Checkout with a planted bug' : 'Find and buy a coffee',
  steps: [
    { id: 'open', kind: 'goto', path: bug ? '/?bug=checkout' : '/' },
    { id: 'search', kind: 'fill', target: { by: 'label', value: 'Search coffee' }, value: { text: 'Harar' } },
    { id: 'found', kind: 'expect-visible', target: { by: 'role', role: 'heading', name: 'Harar Longberry' } },
    { id: 'add', kind: 'click', target: { by: 'role', role: 'button', name: 'Add Harar Longberry to cart' } },
    { id: 'cart', kind: 'click', target: { by: 'role', role: 'link', name: 'Cart (1)' } },
    { id: 'checkout', kind: 'click', target: { by: 'role', role: 'button', name: 'Checkout' } },
    { id: 'name', kind: 'fill', target: { by: 'label', value: 'Full name' }, value: { text: 'Demo Customer' } },
    { id: 'phone', kind: 'fill', target: { by: 'label', value: 'Phone' }, value: { text: '0911000000' } },
    { id: 'pay', kind: 'click', target: { by: 'role', role: 'button', name: 'Pay now' } },
    { id: 'done', kind: 'expect-visible', target: { by: 'role', role: 'heading', name: 'Order confirmed' } },
    { id: 'url', kind: 'expect-url', contains: '/demo/shop/done' },
  ],
});

export const DEMO_PASSWORD = 'coffee123';

export const DEMO_JOURNEYS: Journey[] = [
  buy(false),
  {
    version: 1,
    name: 'Sign in to the shop',
    steps: [
      { id: 'open', kind: 'goto', path: '/login' },
      { id: 'email', kind: 'fill', target: { by: 'label', value: 'Email' }, value: { text: 'demo@zebegna.app' } },
      { id: 'pass', kind: 'fill', target: { by: 'label', value: 'Password' }, value: { secret: 'DEMO_PASSWORD' } },
      { id: 'go', kind: 'click', target: { by: 'role', role: 'button', name: 'Sign in' } },
      { id: 'hello', kind: 'expect-text', target: { by: 'role', role: 'heading' }, contains: 'Welcome back' },
      { id: 'url', kind: 'expect-url', contains: '/account' },
    ],
  },
  buy(true),
];
