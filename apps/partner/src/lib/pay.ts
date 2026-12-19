import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { api, APP } from './api';

export type PayResult = 'paid' | 'failed' | 'pending';

/**
 * Opens the hosted Razorpay checkout (UPI / cards / netbanking) in an in-app browser.
 * In store builds the gateway redirects back to mysoko://payment and the browser closes by itself;
 * in Expo Go the user closes it. Either way we confirm the result with the server — never trust the redirect alone.
 */
export async function checkout(url: string, paymentId: number): Promise<PayResult> {
  try {
    await WebBrowser.openAuthSessionAsync(url, Linking.createURL('payment'));
  } catch { /* browser unavailable: fall through to status check */ }
  return waitForPayment(paymentId);
}

export async function waitForPayment(paymentId: number, tries = 8): Promise<PayResult> {
  for (let i = 0; i < tries; i++) {
    try {
      const p = await api<{ status: string }>(`/${APP}/payments/${paymentId}`);
      if (p.status === 'paid') return 'paid';
      if (p.status === 'failed' || p.status === 'expired') return 'failed';
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return 'pending';
}
