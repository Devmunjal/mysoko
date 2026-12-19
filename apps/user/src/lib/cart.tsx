import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

export type CartItem = { id: number; name: string; price_paise: number; qty: number; is_veg?: boolean; unit?: string };
type Cart = { partnerId: number | null; partnerName: string; items: CartItem[] };
type Product = Omit<CartItem, 'qty'>;

type Ctx = Cart & {
  count: number;
  subtotal: number;
  qtyOf: (id: number) => number;
  add: (partner: { id: number; name: string }, item: Product) => void;
  addMany: (partner: { id: number; name: string }, items: Product[]) => void;
  remove: (id: number) => void;
  clear: () => void;
};

const CartCtx = createContext<Ctx>(null as any);
const KEY = 'mysoko_cart';
const empty: Cart = { partnerId: null, partnerName: '', items: [] };

// One store per cart (like most delivery apps): adding from another store asks to replace.
export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>(empty);
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => v && setCart(JSON.parse(v))).catch(() => {}); }, []);
  useEffect(() => { AsyncStorage.setItem(KEY, JSON.stringify(cart)).catch(() => {}); }, [cart]);

  const confirmSwitch = (partnerName: string) =>
    new Promise<boolean>((resolve) =>
      Alert.alert('Replace cart?', `Your cart has items from ${cart.partnerName}. Start a new cart from ${partnerName}?`, [
        { text: 'No', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Replace', style: 'destructive', onPress: () => resolve(true) },
      ]),
    );

  const merge = (base: Cart, partner: { id: number; name: string }, items: Product[]): Cart => {
    const next = base.partnerId === partner.id ? [...base.items] : [];
    for (const p of items) {
      const i = next.findIndex((x) => x.id === p.id);
      if (i >= 0) next[i] = { ...next[i], qty: Math.min(next[i].qty + 1, 50) };
      else next.push({ ...p, qty: 1 });
    }
    return { partnerId: partner.id, partnerName: partner.name, items: next };
  };

  const addMany = async (partner: { id: number; name: string }, items: Product[]) => {
    if (cart.partnerId && cart.partnerId !== partner.id && cart.items.length) {
      if (!(await confirmSwitch(partner.name))) return;
      return setCart(merge(empty, partner, items));
    }
    setCart((c) => merge(c, partner, items));
  };

  const value = useMemo<Ctx>(() => ({
    ...cart,
    count: cart.items.reduce((a, i) => a + i.qty, 0),
    subtotal: cart.items.reduce((a, i) => a + i.qty * i.price_paise, 0),
    qtyOf: (id) => cart.items.find((i) => i.id === id)?.qty ?? 0,
    add: (partner, item) => addMany(partner, [item]),
    addMany,
    remove: (id) => setCart((c) => {
      const items = c.items.map((i) => (i.id === id ? { ...i, qty: i.qty - 1 } : i)).filter((i) => i.qty > 0);
      return items.length ? { ...c, items } : empty;
    }),
    clear: () => setCart(empty),
  }), [cart]);

  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>;
}

export const useCart = () => useContext(CartCtx);
