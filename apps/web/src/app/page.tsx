import { redirect } from 'next/navigation';

// The marketing site comes in a later slice; for now the root goes straight to the app
// (the proxy sends signed-out visitors on to /login).
export default function Home() {
  redirect('/app');
}
