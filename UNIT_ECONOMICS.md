# My Soko: pricing and unit economics (Hisar launch plan)

This is the working plan for launching My Soko in Hisar, Haryana. It covers what each party pays or earns, the profit on one order and one tiffin meal, the city's monthly P&L, and how many riders we need.

- Every rate below is a default that can be changed in **Admin → App look & features** without a code change.
- Volumes (orders per day, subscribers) are planning assumptions. Replace them with real numbers once we are live.
- Last updated: December 2026.

---

## 1. Rate card

### Partners (restaurants, home kitchens, stores)

| Plan | Partner pays | Who can take it |
|---|---|---|
| **Standard** | **15% commission + GST**, delivery included. No monthly fee | Every partner. This is the default |
| **Pro** | **₹2,500/month + 10% commission + GST** | Partners with **200+ delivered orders** in the previous month. Admin can grant Pro to a known big restaurant at launch |

- Commission is charged on the food value (cart subtotal) of delivered orders.
- **Pro fee not paid:** the partner is charged 15% instead. We do not block them; admin can still block manually.
- **Pro orders drop:** a Pro partner below 200 orders for 2 months in a row moves back to Standard.
- **Which plan is cheaper for the partner** (₹200 average order): Pro costs less above **~250 orders a month**. At 200 orders Standard is ₹6,000 and Pro is ₹6,500. The partner app shows both costs, so the partner can see it.
- **Tiffin:** 12% commission on the tiffin's food price, on either plan. Tiffin meals do not count toward the 200-order Pro threshold.

### Customers

| Charge | Amount |
|---|---|
| GST on food | 5%, shown as its own line on the bill |
| Delivery fee | ₹30 under ₹200; **free from ₹200** |
| Platform fee | ₹5 under ₹200; **free from ₹200** |
| Tiffin delivery | ₹15 per meal, built into the pass price the customer sees (not shown as a separate charge) |
| Long-pass offer | 14+ day pass: 3% off, 26+ day pass: 5% off the kitchen's price. Kitchen-funded; commission and GST apply to the discounted price |
| First-order offer | Flat ₹50 off on orders of ₹199+ |
| Referral | ₹30 to the referrer + ₹30 to the friend, after the friend's first order |
| Payment | **Online only for now.** Cash on delivery is switched off; admins can turn it back on |

### Riders

| Work | Pay |
|---|---|
| Regular order, drop within 3 km | ₹25 |
| Each km beyond 3 km | +₹6 |
| Delivered between 7 pm and 10 pm | +₹5 |
| 15th regular delivery of the day | +₹50 bonus |
| Tiffin batch pickup | ₹20 per batch |
| Each tiffin drop | ₹10 |

- Base pay, base km, per-km rate, peak bonus and tiffin pickup/drop pay can be overridden per city in admin; an order or tiffin batch uses the rates of the city it is picked up in.
- Riders are paid weekly (Monday, UPI).
- A rider holding ₹2,000 or more in COD cash gets no new COD orders until they deposit it.

---

## Current setting: free delivery and no platform fee from ₹200 (December 2026)

The founder chose:
- Orders of ₹200+ pay no delivery fee and no platform fee; only 5% GST on food is added.
- Online payment only.
- Rider base pay is ₹25 (average rider cost ~₹30 per order with distance, peak and bonus).

Sections 2–7 below were written with paid delivery and ₹30 rider base; **the numbers in this section replace them.**

| ₹200 order, Standard plan, paid online | ₹ |
|---|---|
| Customer pays (200 + 10 GST) | 210.00 |
| Partner gets (200 − 30 commission − 5.40 GST − 0.20 TDS) | 164.40 |
| My Soko revenue (15% commission) | 30.00 |
| Rider pay (average) | −30.00 |
| Razorpay 2.36% × 210 | −4.96 |
| Offers, refunds, insurance, SMS/maps | −8.50 |
| **Per order** | **−13.46 (loss)** |

**Other order types:**
- **Pro plan (10%):** −₹23.46 per order.
- **Under-₹200 order** (₹150, pays ₹30 + ₹5): about +₹9.
- **Tiffin meal** (₹70 thali, month offer): about +₹5.89.

**Break-even food value on a Standard order with free fees: about ₹310.**

**Hisar P&L at ₹200 average order** (same volumes and fixed costs as section 6):

| Month | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| Current setting | −1.74 lakh | −1.78 lakh | −1.34 lakh | −1.39 lakh | −1.51 lakh | −1.81 lakh |
| Free delivery from ₹349 (+₹15.38/order) | −1.22 lakh | −91k | −4k | +35k | +65k | +79k |

**Reading the table:**
- **Current setting:** about ₹9.6 lakh lost in six months, and the loss grows with volume.
- **Free delivery from ₹349:** profitable from month 4; total launch loss about ₹38k.
- **Middle option:** ₹25 delivery on ₹200–349 orders (no platform fee) makes a ₹200 order about +₹7.

## 2. One regular order (₹200 food, Standard plan, online, 3 km)

### What the customer pays

| | ₹ |
|---|---|
| Food (menu price) | 200.00 |
| GST on food, 5% (see note) | 10.00 |
| Delivery fee | 30.00 |
| Platform fee | 5.00 |
| **Total** | **245.00** |

**Note on food GST:** food-delivery platforms collect and pay this 5% to the government. It passes straight through and does not change our margin. **The app does not add it to the bill yet. Confirm the treatment with a CA before launch.**

### Where the ₹245 goes

| To | ₹ |
|---|---|
| Government: GST on food | 10.00 |
| Government: GST inside the delivery and platform fees | 5.34 |
| Government: GST on our commission (partner can claim it as input credit) | 5.40 |
| Government: TDS 0.1%, credited to the partner | 0.20 |
| **Partner payout** (200 − 30 commission − 5.40 GST − 0.20 TDS) | **164.40** |
| **My Soko revenue** (commission 30 + delivery 25.42 + platform 4.24) | **59.66** |

### My Soko's cost on that order

| Cost | ₹ |
|---|---|
| Rider pay (average across distance, peak and bonus) | 35.00 |
| Razorpay 2.36% (2% + GST) × ₹245, on the 60% of orders paid online | 3.47 |
| Offers and coupons, averaged over all orders | 4.00 |
| Cancellations and refunds | 2.00 |
| Rider insurance and gig-worker welfare fund | 1.50 |
| SMS, maps, server | 1.00 |
| COD cash leakage | 0.50 |
| **Total cost** | **47.47** |
| **Contribution per order** | **₹12.19** |

**Pro plan order:** revenue is 20 + 25.42 + 4.24 = ₹49.66 and cost is ₹47.47, so the contribution is **~₹2.19**. The ₹2,500 monthly fee is the profit. Pro exists to keep big partners from leaving, not to earn on each order.

---

## 3. One tiffin meal (₹70 thali, pass paid online)

| Customer pays | ₹ |
|---|---|
| Thali (partner's price) | 70.00 |
| GST on food, 5% | 3.50 |
| Delivery | 15.00 |
| **Total** | **88.50** |

| Where it goes | ₹ |
|---|---|
| Government: food GST, delivery GST, commission GST, TDS | 7.37 |
| Partner payout | 60.02 |
| **My Soko revenue** (12% commission 8.40 + delivery 12.71) | **21.11** |

| My Soko cost | ₹ |
|---|---|
| Rider (10-drop batch: (₹20 + 10 × ₹10) / 10) | 12.00 |
| Razorpay 2.36% | 2.09 |
| Missed-meal refunds | 0.50 |
| Insurance and welfare | 0.30 |
| **Total cost** | **14.89** |
| **Contribution per meal** | **₹6.22** |

A subscriber taking lunch and dinner for 26 days (52 meals) brings in **~₹320 a month**.

### Batch size decides tiffin profit

| Drops per batch | Rider pay per meal | Our contribution per meal |
|---|---|---|
| 4 | ₹15.00 | ₹3.22 |
| 6 | ₹13.33 | ₹4.89 |
| **10** | **₹12.00** | **₹6.22** |
| 15 | ₹11.33 | ₹6.89 |

To keep batches at 10 or more drops:
- Launch tiffin area by area. Start in a cluster only after it has 8+ subscribers: hostels and PGs near GJU and HAU, Urban Estate, Model Town.
- Use a kitchen close to each cluster.
- Sell group passes to offices and coaching centres.

---

## 4. Customer journey: where cost is incurred

| Step | Cost | Size |
|---|---|---|
| Install (poster, ad, referral) | Marketing | ~₹100–125 per new customer during launch |
| OTP login | SMS | ~₹0.25 per OTP (estimate) |
| Browse menu and map | Server | Fixed cost |
| Place order and pay | Razorpay | 2.36% on online payments. COD has no fee but carries cash risk |
| Partner accepts and cooks | — | ₹0 |
| Rider pickup and drop | Rider pay | ~₹35 average. The rider pays for petrol |
| Live tracking | Server | Fixed cost |
| Weekly partner payout | Bank transfer | ~₹0.10 per order |
| Complaint or refund | Support staff, refund | Staff is a fixed cost; refunds ~₹2 per order |
| Repeat order | Offers, referral | ~₹4 per order |

---

## 5. Fixed costs in Hisar (per month)

| | ₹ |
|---|---|
| City manager (partner sales and onboarding) | 25,000 |
| Ops, dispatch and support: 2 people, 12 noon to 11 pm | 34,000 |
| Server, SMS, maps | 7,500 |
| Small office and rider hub | 8,000 |
| Rider bags and T-shirts (spread over 6 months) | 2,500 |
| CA and GST filing | 3,000 |
| Phone, travel, printing | 4,000 |
| **Total** | **84,000** |

Founder salary and app development are not included.

### Marketing

**Launch, months 1–2: ~₹75,000 a month.**
- Posters on the back of 40 autos
- 20,000 pamphlets in Dainik Bhaskar / Amar Ujala
- Instagram ads targeted at Hisar
- 2–3 local food pages
- First-order offers for ~400 new customers
- Referrals
- Tiffin trials in hostels and PGs

**After month 2: ~₹35,000 a month.**

**Rider guarantee:** ₹15,000 a month in months 1–2 only, to recruit riders before there is enough volume.

**Lean option:** the founder acts as city manager, ops is one person, and there is no office. Fixed cost falls to ~₹50,000 and the launch loss to ~₹1.7 lakh.

---

## 6. City P&L (Hisar, with tiffin)

| Month | Orders/day | Tiffin subscribers | Contribution | Costs | **Profit** |
|---|---|---|---|---|---|
| 1 | 60 | 80 | 47.5k | 174k | **−1.27 lakh** |
| 2 | 100 | 120 | 75k | 174k | **−99k** |
| 3 | 150 | 150 | 103k | 119k | **−16k** |
| 4 | 200 | 200 | 137k | 119k | **+18k** |
| 6 | 300 | 250 | 190k | 136k (one more ops person) | **+54k** |

- Each order and each meal makes money from day one. The city as a whole breaks even around **month 4**.
- Total launch loss is **~₹2.5 lakh**. Keep **₹4 lakh** of runway.
- Fully loaded profit at month 6 is ~₹6 per regular order.

### Without tiffin (for comparison)

| Month | Orders/day | Profit |
|---|---|---|
| 1 | 60 | −1.47 lakh |
| 3 | 150 | −64k |
| 6 | 300 | −26k |
| 8 | 400 | +10k |

- Break-even needs **~375 orders a day**, around month 8.
- Total launch loss is ~₹4.5 lakh; keep ₹6 lakh of runway.
- **Tiffin is what makes the city profitable early.**

### Ways to reduce the launch loss

1. Sell 100 tiffin passes before launch. The cash comes in advance and the subscribers are ready on day one.
2. Sign 5–10 big restaurants to Pro, with the monthly fee paid in advance.
3. Use Razorpay's new-merchant offer: no platform fee for 90 days, up to ₹5 lakh of payments.
4. Batch orders: give two orders from the same restaurant or lane to one rider. This saves ~₹4 per order.

---

## 7. Rider fleet for Hisar

**Assumptions:**
- 18% of the day's orders arrive in the 8–9 pm peak.
- A rider completes about 2 orders an hour in peak.
- Add a 25% buffer for leave and breakdowns.
- Tiffin batches hold 10–15 drops.
- Dinner tiffin goes out at 6:30–7:30 pm, before the 8–9 pm rush. This cuts the fleet needed by ~20%.

| Month | Peak-hour orders | Riders on the road at peak | **Fleet** |
|---|---|---|---|
| 1 | 11 | ~8 (including tiffin) | **10** (6 full-time + 4 part-time) |
| 3 | 27 | ~16 | **20** (8 + 12) |
| 6 | 54 | ~29 | **36** (14 + 22) |

**Rider earnings:**
- **Full-time** (lunch tiffin and orders, evening orders): **~₹15,000/month** after petrol. Haryana's semi-skilled minimum wage is ₹16,781.
- **Part-time** (students, 6–11 pm): ~₹350 an evening.
- **Tiffin vs regular orders:** a 10-drop batch takes ~75 min and ~12 km, so the rider keeps ~₹89, about ₹70 an hour. Regular orders net about ₹45 an hour.

**Launch zone:** within 5 km of Red Square Market and Rajguru Market, covering Model Town, Urban Estate and the sectors. For tiffin, also the area around GJU and HAU.

---

## 8. Inputs and sources

| Input | Value used | Source |
|---|---|---|
| Petrol in Hisar | ~₹104/litre (Dec 2026) | [v3cars](https://www.v3cars.com/ambala/petrol-price-in-hisar) |
| Haryana minimum wage (from 1 Apr 2026) | ₹15,221 unskilled, ₹16,781 semi-skilled per month | [GKToday](https://www.gktoday.in/haryana-notifies-revised-minimum-wages-from-1-april-2026/) |
| Hisar population | ~3.9–4.5 lakh (estimates; last census 2011) | [census2011.co.in](https://www.census2011.co.in/data/town/800405-hisar-haryana.html), [Macrotrends](https://www.macrotrends.net/global-metrics/cities/21271/hisar/population) |
| Razorpay | 2% + 18% GST; 90-day new-merchant offer | [Razorpay pricing](https://razorpay.com/pricing), [offer](https://razorpay.com/blog/razorpay-0-percent-platform-fee-offer-90-days-new-merchants-2026/) |
| Zomato/Swiggy commission | Reported 18–28% + GST (national; Hisar rate not verified) | [DineOpen](https://www.dineopen.com/blog/swiggy-zomato-commission-calculator-guide), [StartupTalky](https://startuptalky.com/food-delivery-apps-charges) |
| Average order value | ₹200 | Assumption |
| Average drop distance | 3 km | Assumption |
| Share of orders paid online | 60% | Assumption |

**To confirm with a CA before launch:**
- 5% GST on food collected by the platform
- 18% GST on delivery and platform fees
- TDS under section 194-O
- Gig-worker welfare contribution under the Code on Social Security
