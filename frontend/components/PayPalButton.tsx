'use client';
import { useEffect, useRef, useState } from 'react';

declare global { interface Window { paypal?: { Buttons: (o: object) => { render: (el: HTMLElement) => Promise<void>; close?: () => void } } } }

/** Bouton officiel PayPal (SDK chargé uniquement sur la boutique). La validation du paiement est faite côté serveur. */
export function PayPalButton({ clientId, createOrder, onApprove, onError }: {
  clientId: string; createOrder: () => Promise<string>; onApprove: () => Promise<void>; onError: (m: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(!!(typeof window !== 'undefined' && window.paypal));
  useEffect(() => {
    if (window.paypal) return setReady(true);
    const s = document.createElement('script');
    s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=EUR&intent=capture&components=buttons`;
    s.onload = () => setReady(true);
    s.onerror = () => onError('PayPal n’a pas pu être chargé');
    document.head.appendChild(s);
  }, [clientId, onError]);
  useEffect(() => {
    if (!ready || !ref.current || !window.paypal) return;
    ref.current.innerHTML = '';
    const b = window.paypal.Buttons({
      style: { layout: 'vertical', color: 'gold', shape: 'rect', label: 'pay' },
      createOrder, onApprove: () => onApprove(), onError: () => onError('Paiement PayPal interrompu'),
    });
    void b.render(ref.current);
    return () => b.close?.();
  }, [ready, createOrder, onApprove, onError]);
  return <div ref={ref} className="min-h-12">{!ready && <p className="text-sm text-slate-400">Chargement de PayPal…</p>}</div>;
}
