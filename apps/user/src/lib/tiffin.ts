import type { AppConfig } from './config';

type Plan = { price_paise: number; duration_days: number; meals_per_day: number };

/** Meals in a tiffin plan. */
export const planMeals = (p: { duration_days: number; meals_per_day: number }) => p.duration_days * p.meals_per_day;

/** Long-pass offer this plan qualifies for (e.g. 26+ days → 5% off the kitchen's price). */
export function planOffer(p: Plan, config: AppConfig) {
  const pct = Math.max(0, ...(config.tiffin?.longPassOffers ?? [{ minDays: 14, pct: 3 }, { minDays: 26, pct: 5 }])
    .filter((o) => p.duration_days >= o.minDays).map((o) => o.pct));
  return { pct, offPaise: Math.round((p.price_paise * pct) / 100) };
}

/** Food value after the long-pass offer (GST is charged on this). */
export const foodAfterOffer = (p: Plan, config: AppConfig) => p.price_paise - planOffer(p, config).offPaise;

/**
 * What the customer sees for a pass: food after the offer, with delivery already included
 * (no separate delivery line). GST is added at checkout. Mirrors the server's createSubscription.
 */
export function passPrice(p: Plan, config: AppConfig) {
  return foodAfterOffer(p, config) + planMeals(p) * (config.tiffin?.deliveryPerMealPaise ?? 1500);
}

/** Per-meal price for display, rounded to whole rupees. */
export const perMealPrice = (p: Plan, config: AppConfig) => Math.round(passPrice(p, config) / planMeals(p) / 100) * 100;

/**
 * How much cheaper per meal this plan is than the kitchen's priciest plan for the same meal (e.g. monthly vs weekly).
 * Returns 0 when there is nothing to compare against.
 */
export function savePctVsShortest(p: Plan & { partner_id: number; meal_type: string }, all: (Plan & { partner_id: number; meal_type: string })[], config: AppConfig) {
  const same = all.filter((x) => x.partner_id === p.partner_id && x.meal_type === p.meal_type);
  if (same.length < 2) return 0;
  const per = (x: Plan) => passPrice(x, config) / planMeals(x);
  const top = Math.max(...same.map(per));
  const pct = Math.round((1 - per(p) / top) * 100);
  return pct >= 3 ? pct : 0;
}
