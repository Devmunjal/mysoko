import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';
import { checkout } from '../lib/pay';
import { Button, Card, Ionicons, Pressy, Skeleton, T, useToast } from './ui';

const rupees = (p: number) => '₹' + Math.round((p || 0) / 100).toLocaleString('en-IN');

/** Plan card (Standard 15% / Pro fee + 10%), Pro fee payment and the month's statement. Also the dues-blocked screen. */
export function BillingView({ blocked }: { blocked?: boolean }) {
  const { me, reload } = useAuth();
  const { theme } = useConfig();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);
  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api('/partner/billing').then(setD).catch(() => {}); api('/partner/plan').then(setPlan).catch(() => {}); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pay = async () => {
    setBusy(true);
    try {
      const r = await api('/partner/billing/pay', { body: { months, return_to: 'app' } });
      const res = await checkout(r.url, r.id);
      if (res === 'paid') { toast('Payment received — thank you! 🎉'); await reload(); load(); }
      else toast(res === 'failed' ? 'Payment failed' : 'Payment pending — we’ll update once the bank confirms', res === 'failed' ? 'err' : 'ok');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  if (!d) return <View style={{ padding: 16, gap: 12 }}><Skeleton h={170} /><Skeleton h={140} /></View>;
  const pro = d.plan === 'pro';
  const proPaid = !!plan?.proPaid;
  const overdue = pro && d.daysLeft < 0;
  const o = plan?.options;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
      {blocked && (
        <Animated.View style={{ backgroundColor: theme.danger + '1A', borderRadius: 18, padding: 16, flexDirection: 'row', gap: 12 }}>
          <Ionicons name="pause-circle" size={26} color={theme.danger} />
          <View style={{ flex: 1 }}><T v="h3">Your store is paused</T><T v="small" muted>{me?.block_reason || 'Pro plan fee is due.'} Pay below — you go live again instantly.</T></View>
        </Animated.View>
      )}
      <Animated.View>
        <LinearGradient colors={[theme.primary, theme.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 24, padding: 20, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name={pro ? 'rocket' : 'storefront'} size={20} color="#fff" />
            <T v="h3" color="#fff" style={{ flex: 1 }}>{pro ? 'Pro plan' : 'Standard plan'}</T>
            <View style={{ backgroundColor: '#fff3', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 }}><T v="tiny" color="#fff">{pro ? (proPaid ? 'ACTIVE' : 'FEE DUE') : 'ACTIVE'}</T></View>
          </View>
          <T v="hero" color="#fff">{plan ? `${plan.effectivePct}%` : ''}<T color="#fffc"> per order{pro ? ` + ${rupees(d.monthlyFeePaise)}/month` : ''}</T></T>
          <T color="#fffe">
            {pro
              ? proPaid ? `Pro rate active till ${d.paidUntil} · ${d.daysLeft} days left` : `Pay ${rupees(d.monthlyFeePaise)} to unlock ${plan?.commissionPct}% — until then orders are charged the Standard rate`
              : 'Delivery included · no monthly fee · weekly payouts'}
          </T>
        </LinearGradient>
      </Animated.View>

      {pro && (
        <Animated.View>
          <Card style={{ gap: 12 }}>
            <T v="h3">{overdue || !proPaid ? 'Pay Pro fee' : 'Pay in advance'}</T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[1, 3, 6, 12].map((m) => (
                <Pressy key={m} onPress={() => setMonths(m)} style={{ flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: 'center', borderWidth: 1.5, borderColor: months === m ? theme.primary : theme.line, backgroundColor: months === m ? theme.soft : theme.surface }}>
                  <T bold>{m} mo</T><T v="tiny" muted>{rupees(d.monthlyFeePaise * m)}</T>
                </Pressy>
              ))}
            </View>
            <Button title={`Pay ${rupees(d.monthlyFeePaise * months)}`} icon="card" loading={busy} onPress={pay} />
            <T v="tiny" muted center>UPI · Cards · Netbanking — secured by Razorpay</T>
          </Card>
        </Animated.View>
      )}

      {plan && o && (
        <Animated.View>
          <Card style={{ gap: 8 }}>
            <T v="h3">Which plan is cheaper for you?</T>
            <T v="small" muted>Last month ({plan.compare.basedOn}) you had {plan.compare.orders} delivered orders:</T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[['Standard', `${o.standardCommissionPct}%`, plan.compare.standardPaise], ['Pro', `${rupees(o.proFeePaise)} + ${o.proCommissionPct}%`, plan.compare.proPaise]].map(([n, t, v]) => {
                const best = (n === 'Pro') === (plan.compare.proPaise < plan.compare.standardPaise);
                return (
                  <View key={n as string} style={{ flex: 1, padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: best ? theme.success : theme.line }}>
                    <T bold>{n}</T><T v="tiny" muted>{t}</T><T v="h2" style={{ marginTop: 4 }}>{rupees(v as number)}</T>
                    {best && plan.compare.orders > 0 && <T v="tiny" color={theme.success} bold>cheaper</T>}
                  </View>
                );
              })}
            </View>
            <T v="tiny" muted>Pro is open to partners with {o.proMinOrders}+ delivered orders a month and pays off above ~{plan.compare.breakEvenOrders} orders. Switch from the partner website → Plan & billing.</T>
          </Card>
        </Animated.View>
      )}

      {plan && (
        <Animated.View>
          <Card style={{ gap: 10 }}>
            <T v="h3">This month</T>
            <View style={{ flexDirection: 'row' }}>
              {[['Orders', String(plan.thisMonth.orders)], ['Sales', rupees(plan.thisMonth.gmvPaise)], ['Commission', rupees(plan.thisMonth.commissionPaise)], ...(plan.thisMonth.tiffinMeals ? [['Tiffin meals', String(plan.thisMonth.tiffinMeals)]] : [])].map(([l, v]) => (
                <View key={l} style={{ flex: 1 }}><T v="tiny" muted>{l}</T><T v="h2">{v}</T></View>
              ))}
            </View>
            {plan.thisMonth.tiffinMeals > 0 && <T v="tiny" muted>Tiffin commission ({o?.tiffinCommissionPct}%): {rupees(plan.thisMonth.tiffinCommissionPaise)}</T>}
          </Card>
        </Animated.View>
      )}

      {d.payments.length > 0 && (
        <Card style={{ gap: 4 }}>
          <T v="h3" style={{ marginBottom: 4 }}>Payment history</T>
          {d.payments.slice(0, 12).map((p: any) => (
            <View key={p.id} style={{ flexDirection: 'row', paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.line }}>
              <Ionicons name="checkmark-circle" size={18} color={theme.success} />
              <T style={{ flex: 1, marginLeft: 8 }} bold>{rupees(p.amount_paise)}</T>
              <T v="small" muted>{p.period_from} → {p.period_to}</T>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
