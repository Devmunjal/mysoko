package server

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Tiffin passes.
//
// A pass is a number of meals (days × meals per day), paid in advance. Meals are counted, not dates:
// a skipped or paused meal is not lost, the pass simply runs longer. Each meal slot has a cutoff
// (lunch 9:00, dinner 15:00, breakfast 21:00 the evening before); after it the meal is being cooked
// and can no longer be skipped, paused or refunded.
//
//   skip   — one meal on one day.
//   pause  — a run of days. Skip days + pause days together are capped per pass ("maxBreakDays").
//   cancel — any time; unused meals are refunded minus a small fee ("cancelFeePct").
//
// Delivery: after the cutoff the kitchen taps "Rider bulao" for a slot. Today's due tiffins are split into
// batches (max N drops, ordered by distance) that riders accept, pick up and deliver drop by drop.
// The kitchen can still deliver itself; a tiffin in a rider's batch can't be marked by the kitchen.

type passOffer struct {
	MinDays int     `json:"minDays"`
	Pct     float64 `json:"pct"`
}

type tiffinSettings struct {
	DeliveryPerMealPaise int               `json:"deliveryPerMealPaise"`
	LongPassOffers       []passOffer       `json:"longPassOffers"`
	AllowCod             bool              `json:"allowCod"`
	MaxBreakDays         int               `json:"maxBreakDays"`
	CancelFeePct         float64           `json:"cancelFeePct"`
	Cutoffs              map[string]string `json:"cutoffs"`
}

func (s *Server) tiffinSettings(ctx context.Context) tiffinSettings {
	ts := tiffinSettings{DeliveryPerMealPaise: 1500, MaxBreakDays: 15, CancelFeePct: 5,
		LongPassOffers: []passOffer{{MinDays: 14, Pct: 3}, {MinDays: 26, Pct: 5}},
		Cutoffs:        map[string]string{"breakfast": "21:00", "lunch": "09:00", "dinner": "15:00"}}
	m, _ := s.configMap(ctx, "user")["tiffin"].(map[string]any)
	if m == nil {
		return ts
	}
	if v, ok := num(m, "deliveryPerMealPaise"); ok && v >= 0 && v <= 100000 {
		ts.DeliveryPerMealPaise = int(v)
	}
	if raw, ok := m["longPassOffers"].([]any); ok {
		ts.LongPassOffers = ts.LongPassOffers[:0]
		for _, x := range raw {
			o, _ := x.(map[string]any)
			d, _ := num(o, "minDays")
			p, _ := num(o, "pct")
			if d >= 1 && p > 0 && p <= 50 {
				ts.LongPassOffers = append(ts.LongPassOffers, passOffer{MinDays: int(d), Pct: p})
			}
		}
	}
	if v, ok := m["allowCod"].(bool); ok {
		ts.AllowCod = v
	}
	if v, ok := num(m, "maxBreakDays"); ok && v >= 0 && v <= 365 {
		ts.MaxBreakDays = int(v)
	}
	if v, ok := num(m, "cancelFeePct"); ok && v >= 0 && v <= 50 {
		ts.CancelFeePct = v
	}
	if c, ok := m["cutoffs"].(map[string]any); ok {
		for slot, v := range c {
			if str, ok := v.(string); ok {
				if _, _, ok := parseHHMM(str); ok {
					ts.Cutoffs[slot] = str
				}
			}
		}
	}
	return ts
}

// offerPct is the long-pass discount for a plan of this many days (the best offer it qualifies for).
func (ts tiffinSettings) offerPct(days int) float64 {
	best := 0.0
	for _, o := range ts.LongPassOffers {
		if days >= o.MinDays && o.Pct > best {
			best = o.Pct
		}
	}
	return best
}

func parseHHMM(v string) (int, int, bool) {
	h, m, found := strings.Cut(v, ":")
	if !found {
		return 0, 0, false
	}
	hh, err1 := strconv.Atoi(h)
	mm, err2 := strconv.Atoi(m)
	if err1 != nil || err2 != nil || hh < 0 || hh > 23 || mm < 0 || mm > 59 {
		return 0, 0, false
	}
	return hh, mm, true
}

var mealSlots = []string{"breakfast", "lunch", "dinner"}

func slotsOf(mealType string) []string {
	if mealType == "lunch_dinner" {
		return []string{"lunch", "dinner"}
	}
	return []string{mealType}
}

const dateFmt = "2006-01-02"

func istDate(t time.Time) string { return t.In(ist).Format(dateFmt) }

func parseISTDate(d string) (time.Time, error) { return time.ParseInLocation(dateFmt, d, ist) }

// cutoffAt is the last moment a meal on day `date` (YYYY-MM-DD) can still be skipped/paused/cancelled.
func (ts tiffinSettings) cutoffAt(slot, date string) time.Time {
	day, _ := parseISTDate(date)
	h, m, _ := parseHHMM(ts.Cutoffs[slot])
	if slot == "breakfast" {
		day = day.AddDate(0, 0, -1) // breakfast is decided the evening before
	}
	return time.Date(day.Year(), day.Month(), day.Day(), h, m, 0, 0, ist)
}

func (ts tiffinSettings) changeable(slot, date string, now time.Time) bool {
	return now.Before(ts.cutoffAt(slot, date))
}

// earliestDate is the first day (from today) on which every given slot can still be changed.
func (ts tiffinSettings) earliestDate(slots []string, now time.Time) string {
	day, _ := parseISTDate(istDate(now))
	for i := 0; i < 3; i++ {
		d := day.AddDate(0, 0, i).Format(dateFmt)
		okAll := true
		for _, sl := range slots {
			if !ts.changeable(sl, d, now) {
				okAll = false
			}
		}
		if okAll {
			return d
		}
	}
	return day.AddDate(0, 0, 3).Format(dateFmt)
}

func daysBetween(from, to string) int {
	a, _ := parseISTDate(from)
	b, _ := parseISTDate(to)
	return int(math.Round(b.Sub(a).Hours() / 24))
}

func addDays(d string, n int) string {
	t, _ := parseISTDate(d)
	return t.AddDate(0, 0, n).Format(dateFmt)
}

// dueWhere is the SQL condition for "subscription s (joined with tiffin_plans tp) owes a meal on day d, slot x".
// d and x are SQL placeholders such as "$2". A pass cancelled today still delivers the meals already being cooked;
// cancel() closes today's other slots with 'skipped' rows.
func dueWhere(d, x string) string {
	return `(s.status='active' OR (s.status='cancelled' AND (s.cancelled_at AT TIME ZONE 'Asia/Kolkata')::date = ` + d + `::date))
	  AND s.start_date <= ` + d + `::date
	  AND ` + x + `::text = ANY(CASE tp.meal_type WHEN 'lunch_dinner' THEN ARRAY['lunch','dinner'] ELSE ARRAY[tp.meal_type] END)
	  AND NOT (s.pause_from IS NOT NULL AND ` + d + `::date BETWEEN s.pause_from AND s.pause_until)
	  AND s.meals_delivered + (SELECT count(*) FROM tiffin_batch_drops bd WHERE bd.subscription_id=s.id AND bd.status='pending') < s.meals_total
	  AND NOT EXISTS (SELECT 1 FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.date=` + d + `::date AND sd.slot=` + x + `::text)`
}

// deliverMeal records one delivered meal and completes the pass when its last meal is delivered.
func deliverMeal(ctx context.Context, tx pgx.Tx, subID int64, date, slot, source string, batchID *int64) error {
	var delivered, total int
	var status string
	if err := tx.QueryRow(ctx, `SELECT meals_delivered, meals_total, status FROM subscriptions WHERE id=$1 FOR UPDATE`, subID).Scan(&delivered, &total, &status); err != nil {
		return err
	}
	ct, err := tx.Exec(ctx, `INSERT INTO subscription_deliveries(subscription_id,date,slot,status,source,batch_id) VALUES($1,$2,$3,'delivered',$4,$5) ON CONFLICT DO NOTHING`,
		subID, date, slot, source, batchID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errConflict("this meal is already marked")
	}
	if status == "active" && delivered+1 >= total {
		status = "completed"
	}
	_, err = tx.Exec(ctx, `UPDATE subscriptions SET meals_delivered=meals_delivered+1, status=$2 WHERE id=$1`, subID, status)
	return err
}

// =====================================================================
// Customer
// =====================================================================

// POST /api/v1/user/subscriptions {plan_id, address_id, start_date, payment_method}
func (s *Server) createSubscription(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		PlanID        int64  `json:"plan_id"`
		AddressID     int64  `json:"address_id"`
		StartDate     string `json:"start_date"`
		PaymentMethod string `json:"payment_method"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	ts := s.tiffinSettings(ctx)
	uid := principal(r).ID
	var partnerID int64
	var days, perDay, price int
	var mealType string
	err := s.db.QueryRow(ctx, `SELECT tp.partner_id,tp.duration_days,tp.meals_per_day,tp.price_paise,tp.meal_type FROM tiffin_plans tp JOIN partners p ON p.id=tp.partner_id
		WHERE tp.id=$1 AND tp.active AND p.status='approved'`, in.PlanID).Scan(&partnerID, &days, &perDay, &price, &mealType)
	if err == pgx.ErrNoRows {
		return errBad("plan not available")
	} else if err != nil {
		return err
	}
	start, err := parseISTDate(in.StartDate)
	if err != nil {
		return errBad("start_date must be YYYY-MM-DD")
	}
	now := time.Now()
	earliest := ts.earliestDate(slotsOf(mealType), now)
	if in.StartDate < earliest {
		return errBad("the kitchen needs notice — the earliest start is " + earliest)
	}
	if start.After(now.AddDate(0, 0, 30)) {
		return errBad("start date must be within the next 30 days")
	}
	addr, err := s.addressSnapshot(ctx, uid, in.AddressID)
	if err != nil {
		return err
	}
	cfg, err := s.loadConfig(r, "user")
	if err != nil {
		return err
	}
	features, _ := cfg["features"].(map[string]any)
	if in.PaymentMethod == "" {
		in.PaymentMethod = "online"
	}
	status := "active"
	switch in.PaymentMethod {
	case "cod":
		if v, _ := features["cod"].(bool); !v || !ts.AllowCod {
			return errBad("tiffin passes are paid in advance — please pay online")
		}
	case "online":
		if v, _ := features["onlinePayment"].(bool); !v || !s.cfg.PaymentsEnabled() {
			return errBad("online payment is not available right now")
		}
		status = "payment_pending"
	default:
		return errBad("invalid payment method")
	}
	meals := days * perDay
	// Long-pass offer comes off the kitchen's price; commission and GST then apply to what's left.
	offer := int(math.Round(float64(price) * ts.offerPct(days) / 100))
	food := price - offer
	delivery := meals * ts.DeliveryPerMealPaise
	gst := foodGST(food, gstPct(cfg))
	amount := food + gst + delivery
	var subID int64
	if err := s.db.QueryRow(ctx, `INSERT INTO subscriptions(user_id,plan_id,partner_id,address,start_date,end_date,meals_total,amount_paise,food_paise,delivery_paise,commission_pct,payment_method,status,gst_paise,offer_paise)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, uid, in.PlanID, partnerID, addr, in.StartDate, start.AddDate(0, 0, days-1).Format(dateFmt),
		meals, amount, food, delivery, s.plans(ctx).TiffinPct, in.PaymentMethod, status, gst, offer).Scan(&subID); err != nil {
		return err
	}
	out := map[string]any{"id": subID, "status": status, "amount_paise": amount, "food_paise": food, "offer_paise": offer, "gst_paise": gst, "delivery_paise": delivery}
	if status == "payment_pending" {
		var phone string
		s.db.QueryRow(ctx, `SELECT phone FROM users WHERE id=$1`, uid).Scan(&phone)
		pay, err := s.startPayment(ctx, "subscription", subID, "user", uid, amount, phone, "My Soko tiffin pass", "app", nil)
		if err != nil {
			s.db.Exec(ctx, `UPDATE subscriptions SET status='cancelled' WHERE id=$1`, subID)
			return err
		}
		out["payment"] = pay
	}
	return ok(w, out)
}

// GET /api/v1/user/subscriptions
func (s *Server) userSubscriptions(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	ts := s.tiffinSettings(ctx)
	today := istDate(time.Now())
	raw, err := listJSON(ctx, s.db, `SELECT s.id, s.plan_id, s.partner_id, s.address, s.start_date, s.end_date, s.status, s.meals_total, s.meals_delivered,
		s.amount_paise, s.food_paise, s.delivery_paise, s.payment_method, s.payment_status, s.created_at,
		s.pause_from, s.pause_until, s.pause_days_used, s.cancelled_at, s.refund_paise,
		tp.name AS plan_name, tp.meal_type, tp.duration_days, p.business_name AS partner_name,
		(s.meals_total - s.meals_delivered) AS meals_left,
		(s.pause_from IS NOT NULL AND $2::date BETWEEN s.pause_from AND s.pause_until) AS paused_now,
		(SELECT COALESCE(json_agg(json_build_object('date',sd.date,'slot',sd.slot,'source',sd.source) ORDER BY sd.date, sd.slot),'[]')
		   FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.status='skipped' AND sd.date >= $2::date) AS skips,
		(SELECT count(DISTINCT sd.date) FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.source='customer') AS skip_days_used,
		(SELECT json_build_object('status',rf.status,'amount_paise',rf.amount_paise,'processed_at',rf.processed_at) FROM refunds rf
		   WHERE rf.purpose='subscription' AND rf.ref_id=s.id ORDER BY rf.id DESC LIMIT 1) AS refund
		FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id JOIN partners p ON p.id=s.partner_id
		WHERE s.user_id=$1 ORDER BY s.created_at DESC`, principal(r).ID, today)
	if err != nil {
		return err
	}
	// Add the derived fields the app shows: next date that can still be changed, break days left, rough end date.
	var subs []map[string]any
	if err := json.Unmarshal(raw, &subs); err != nil {
		return err
	}
	now := time.Now()
	for _, sub := range subs {
		mealType, _ := sub["meal_type"].(string)
		slots := slotsOf(mealType)
		sub["slots"] = slots
		earliest := ts.earliestDate(slots, now)
		if st, _ := sub["start_date"].(string); len(st) >= 10 && st[:10] > earliest {
			earliest = st[:10]
		}
		sub["next_change_date"] = earliest
		used := int(toF(sub["pause_days_used"]) + toF(sub["skip_days_used"]))
		sub["break_days_left"] = max(ts.MaxBreakDays-used, 0)
		left := int(toF(sub["meals_left"]))
		if st, _ := sub["status"].(string); st == "active" && left > 0 {
			from := today
			if st, _ := sub["start_date"].(string); len(st) >= 10 && st[:10] > from {
				from = st[:10]
			}
			extra := 0
			if pu, _ := sub["pause_until"].(string); len(pu) >= 10 && pu[:10] >= today {
				pf, _ := sub["pause_from"].(string)
				extra += daysBetween(maxStr(pf[:10], today), pu[:10]) + 1
			}
			if sk, _ := sub["skips"].([]any); sk != nil {
				extra += len(sk) / len(slots)
			}
			sub["expected_end"] = addDays(from, int(math.Ceil(float64(left)/float64(len(slots))))-1+extra)
		}
	}
	return ok(w, map[string]any{"items": subs, "rules": ts})
}

func toF(v any) float64 {
	f, _ := v.(float64)
	return f
}

func maxStr(a, b string) string {
	if a > b {
		return a
	}
	return b
}

type subRow struct {
	id, partnerID                      int64
	status, mealType, payStatus        string
	start                              string
	total, delivered, amount, usedDays int
	pauseFrom, pauseUntil              *time.Time
}

func (s *Server) loadSub(ctx context.Context, tx pgx.Tx, id, uid int64) (*subRow, error) {
	var sr subRow
	var start time.Time
	err := tx.QueryRow(ctx, `SELECT s.id, s.partner_id, s.status, tp.meal_type, s.payment_status, s.start_date, s.meals_total, s.meals_delivered, s.amount_paise,
		s.pause_days_used + (SELECT count(DISTINCT sd.date) FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.source='customer'),
		s.pause_from, s.pause_until
		FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id WHERE s.id=$1 AND s.user_id=$2 FOR UPDATE OF s`, id, uid).
		Scan(&sr.id, &sr.partnerID, &sr.status, &sr.mealType, &sr.payStatus, &start, &sr.total, &sr.delivered, &sr.amount, &sr.usedDays, &sr.pauseFrom, &sr.pauseUntil)
	if err == pgx.ErrNoRows {
		return nil, errNotFound("pass not found")
	}
	sr.start = start.Format(dateFmt)
	return &sr, err
}

// POST /api/v1/user/subscriptions/{id}/{action}
//
//	skip   {date, slot}      unskip {date, slot}
//	pause  {days}            resume
//	cancel                   (refunds unused meals)
func (s *Server) subscriptionAction(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Date string `json:"date"`
		Slot string `json:"slot"`
		Days int    `json:"days"`
	}
	if r.ContentLength != 0 {
		if err := decode(r, &in); err != nil {
			return err
		}
	}
	action := r.PathValue("action")
	ctx := r.Context()
	ts := s.tiffinSettings(ctx)
	uid := principal(r).ID
	now := time.Now()
	today := istDate(now)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	sub, err := s.loadSub(ctx, tx, id, uid)
	if err != nil {
		return err
	}
	if sub.status != "active" {
		return errBad("this pass is " + strings.ReplaceAll(sub.status, "_", " "))
	}
	slots := slotsOf(sub.mealType)
	pauseActive := sub.pauseUntil != nil && sub.pauseUntil.Format(dateFmt) >= today
	out := map[string]any{"ok": true}

	switch action {
	case "skip", "unskip":
		if !slices.Contains(slots, in.Slot) {
			return errBad("this pass has no " + in.Slot)
		}
		if _, err := parseISTDate(in.Date); err != nil {
			return errBad("date must be YYYY-MM-DD")
		}
		if !ts.changeable(in.Slot, in.Date, now) {
			return errBad(fmt.Sprintf("too late — %s for %s can be changed until %s", in.Slot, in.Date, ts.cutoffAt(in.Slot, in.Date).Format("2 Jan 15:04")))
		}
		if action == "unskip" {
			ct, err := tx.Exec(ctx, `DELETE FROM subscription_deliveries WHERE subscription_id=$1 AND date=$2 AND slot=$3 AND status='skipped' AND source='customer'`, id, in.Date, in.Slot)
			if err != nil {
				return err
			}
			if ct.RowsAffected() == 0 {
				return errBad("that meal isn't skipped")
			}
			break
		}
		if in.Date < sub.start || in.Date > addDays(today, 30) {
			return errBad("you can skip meals in the next 30 days of your pass")
		}
		if sub.pauseFrom != nil && in.Date >= sub.pauseFrom.Format(dateFmt) && in.Date <= sub.pauseUntil.Format(dateFmt) {
			return errBad("your pass is already paused that day")
		}
		var dayUsed bool
		tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM subscription_deliveries WHERE subscription_id=$1 AND date=$2 AND source='customer')`, id, in.Date).Scan(&dayUsed)
		if !dayUsed && sub.usedDays+1 > ts.MaxBreakDays {
			return errBad(fmt.Sprintf("you have used all %d break days on this pass", ts.MaxBreakDays))
		}
		ct, err := tx.Exec(ctx, `INSERT INTO subscription_deliveries(subscription_id,date,slot,status,source) VALUES($1,$2,$3,'skipped','customer') ON CONFLICT DO NOTHING`, id, in.Date, in.Slot)
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return errConflict("that meal is already skipped")
		}

	case "pause":
		if pauseActive {
			return errBad("your pass already has a break planned — resume it first")
		}
		if in.Days < 1 {
			return errBad("choose how many days to pause")
		}
		if sub.usedDays+in.Days > ts.MaxBreakDays {
			return errBad(fmt.Sprintf("you have %d break days left on this pass", max(ts.MaxBreakDays-sub.usedDays, 0)))
		}
		from := maxStr(ts.earliestDate(slots, now), sub.start)
		until := addDays(from, in.Days-1)
		// customer skips inside the pause no longer count separately
		if _, err := tx.Exec(ctx, `DELETE FROM subscription_deliveries WHERE subscription_id=$1 AND status='skipped' AND source='customer' AND date BETWEEN $2 AND $3`, id, from, until); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE subscriptions SET pause_from=$2, pause_until=$3, pause_days_used=pause_days_used+$4 WHERE id=$1`, id, from, until, in.Days); err != nil {
			return err
		}
		out["pause_from"], out["pause_until"] = from, until

	case "resume":
		if !pauseActive {
			return errBad("your pass isn't paused")
		}
		pf, pu := sub.pauseFrom.Format(dateFmt), sub.pauseUntil.Format(dateFmt)
		restart := ts.earliestDate(slots, now) // meals before this are already being cooked (or skipped)
		newUntil := addDays(restart, -1)
		if newUntil < pf {
			// the break hasn't started: cancel it and give all its days back
			_, err = tx.Exec(ctx, `UPDATE subscriptions SET pause_from=NULL, pause_until=NULL, pause_days_used=GREATEST(pause_days_used-$2,0) WHERE id=$1`, id, daysBetween(pf, pu)+1)
		} else {
			_, err = tx.Exec(ctx, `UPDATE subscriptions SET pause_until=$2, pause_days_used=GREATEST(pause_days_used-$3,0) WHERE id=$1`, id, newUntil, daysBetween(newUntil, pu))
		}
		if err != nil {
			return err
		}
		out["resumes_on"] = restart

	case "cancel":
		refund, meals, fee, err := s.cancelPass(ctx, tx, sub, ts, now)
		if err != nil {
			return err
		}
		out["refund_paise"], out["meals_refunded"], out["fee_paise"] = refund, meals, fee

	default:
		return errNotFound("unknown action")
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if action == "cancel" && out["refund_paise"].(int) > 0 && sub.payStatus == "paid" {
		s.refundForSubscription(ctx, id, uid, out["refund_paise"].(int))
	}
	return ok(w, out)
}

// passRefund works out what cancelling now would return. Meals already past today's cutoff are being
// cooked: they are still delivered and not refunded.
func (s *Server) passRefund(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, sub *subRow, ts tiffinSettings, now time.Time) (refund, meals, fee int, committed []string, open []string) {
	today := istDate(now)
	paused := sub.pauseFrom != nil && today >= sub.pauseFrom.Format(dateFmt) && today <= sub.pauseUntil.Format(dateFmt)
	for _, sl := range slotsOf(sub.mealType) {
		var closed bool
		q.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM subscription_deliveries WHERE subscription_id=$1 AND date=$2 AND slot=$3)`, sub.id, today, sl).Scan(&closed)
		if closed || paused || sub.start > today {
			continue
		}
		if ts.changeable(sl, today, now) {
			open = append(open, sl)
		} else {
			committed = append(committed, sl)
		}
	}
	meals = max(sub.total-sub.delivered-len(committed), 0)
	if sub.total > 0 {
		gross := int(math.Round(float64(sub.amount) * float64(meals) / float64(sub.total)))
		fee = int(math.Round(float64(gross) * ts.CancelFeePct / 100))
		refund = gross - fee
	}
	if sub.payStatus != "paid" {
		refund, fee = 0, 0
	}
	return
}

func (s *Server) cancelPass(ctx context.Context, tx pgx.Tx, sub *subRow, ts tiffinSettings, now time.Time) (int, int, int, error) {
	refund, meals, fee, _, open := s.passRefund(ctx, tx, sub, ts, now)
	today := istDate(now)
	for _, sl := range open { // today's meals that aren't being cooked yet won't be made
		if _, err := tx.Exec(ctx, `INSERT INTO subscription_deliveries(subscription_id,date,slot,status,source) VALUES($1,$2,$3,'skipped','cancel') ON CONFLICT DO NOTHING`, sub.id, today, sl); err != nil {
			return 0, 0, 0, err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE subscriptions SET status='cancelled', cancelled_at=now(), refund_paise=$2 WHERE id=$1`, sub.id, refund); err != nil {
		return 0, 0, 0, err
	}
	return refund, meals, fee, nil
}

// GET /api/v1/user/subscriptions/{id}/cancel-preview
func (s *Server) subscriptionCancelPreview(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	sub, err := s.loadSub(ctx, tx, id, principal(r).ID)
	if err != nil {
		return err
	}
	ts := s.tiffinSettings(ctx)
	refund, meals, fee, committed, _ := s.passRefund(ctx, tx, sub, ts, time.Now())
	return ok(w, map[string]any{"refund_paise": refund, "meals_refunded": meals, "fee_paise": fee, "fee_pct": ts.CancelFeePct,
		"still_delivered_today": committed, "paid": sub.payStatus == "paid"})
}

// PUT /api/v1/user/subscriptions/{id}/address {address_id} — deliver future meals somewhere else.
func (s *Server) subscriptionAddress(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		AddressID int64 `json:"address_id"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	uid := principal(r).ID
	addr, err := s.addressSnapshot(ctx, uid, in.AddressID)
	if err != nil {
		return err
	}
	var onTheWay bool
	s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tiffin_batch_drops d JOIN tiffin_batches b ON b.id=d.batch_id WHERE d.subscription_id=$1 AND d.status='pending' AND b.status='picked')`, id).Scan(&onTheWay)
	if onTheWay {
		return errBad("today's tiffin is already on the way — change the address after it arrives")
	}
	ct, err := s.db.Exec(ctx, `UPDATE subscriptions SET address=$3 WHERE id=$1 AND user_id=$2 AND status IN ('active','payment_pending')`, id, uid, addr)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errBad("this pass can't be changed")
	}
	return ok(w, map[string]any{"ok": true})
}

// =====================================================================
// Partner (kitchen)
// =====================================================================

// GET /api/v1/partner/subscriptions/today — today's tiffins per subscriber, and today's rider batches.
func (s *Server) partnerTodayTiffins(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	pid := principal(r).ID
	today := istDate(time.Now())
	subs, err := listJSON(ctx, s.db, `SELECT s.id, s.address, s.meals_total, s.meals_delivered, s.end_date, s.status, tp.name AS plan_name, tp.meal_type,
		u.name AS customer_name, u.phone AS customer_phone,
		(s.pause_from IS NOT NULL AND $2::date BETWEEN s.pause_from AND s.pause_until) AS paused_today,
		(SELECT COALESCE(json_agg(sd.slot),'[]') FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.date=$2::date AND sd.status='delivered') AS done_slots,
		(SELECT COALESCE(json_agg(sd.slot),'[]') FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.date=$2::date AND sd.status='skipped') AS skipped_slots,
		(SELECT COALESCE(json_agg(json_build_object('slot',bd.slot,'status',bd.status,'batch_id',b.id,'batch_status',b.status,'rider_name',b.rider_name,'rider_phone',b.rider_phone)),'[]')
		   FROM tiffin_batch_drops bd JOIN tiffin_batches b ON b.id=bd.batch_id WHERE bd.subscription_id=s.id AND bd.date=$2::date) AS with_rider
		FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id JOIN users u ON u.id=s.user_id
		WHERE s.partner_id=$1 AND s.start_date <= $2::date
		  AND (s.status='active' OR EXISTS (SELECT 1 FROM subscription_deliveries sd WHERE sd.subscription_id=s.id AND sd.date=$2::date)
		       OR (s.status='cancelled' AND (s.cancelled_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date))
		ORDER BY s.id`, pid, today)
	if err != nil {
		return err
	}
	batches, err := listJSON(ctx, s.db, `SELECT b.id, b.slot, b.status, b.rider_name, b.rider_phone, b.created_at, b.picked_at, b.done_at,
		(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id) AS drops,
		(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id AND d.status='delivered') AS delivered
		FROM tiffin_batches b WHERE b.partner_id=$1 AND b.date=$2::date ORDER BY b.id`, pid, today)
	if err != nil {
		return err
	}
	ts := s.tiffinSettings(ctx)
	cutoffs := map[string]string{}
	for _, sl := range mealSlots {
		cutoffs[sl] = ts.cutoffAt(sl, today).Format(time.RFC3339)
	}
	return ok(w, map[string]any{"date": today, "subscribers": subs, "batches": batches, "cutoffs": cutoffs})
}

// POST /api/v1/partner/subscriptions/{id}/deliver {slot} — the kitchen delivered it with its own staff.
func (s *Server) partnerMarkTiffin(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Slot string `json:"slot"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(mealSlots, in.Slot) {
		return errBad("invalid slot")
	}
	ctx := r.Context()
	today := istDate(time.Now())
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var due, withRider bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id WHERE s.id=$1 AND s.partner_id=$2 AND `+dueWhere("$3", "$4")+`),
		EXISTS(SELECT 1 FROM tiffin_batch_drops WHERE subscription_id=$1 AND date=$3::date AND slot=$4 AND status IN ('pending','delivered'))`,
		id, principal(r).ID, today, in.Slot).Scan(&due, &withRider); err != nil {
		return err
	}
	if withRider {
		return errConflict("a My Soko rider is delivering this tiffin")
	}
	if !due {
		return errBad("this tiffin isn't due now (skipped, paused or already delivered)")
	}
	if err := deliverMeal(ctx, tx, id, today, in.Slot, "partner", nil); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return ok(w, map[string]any{"ok": true})
}

// POST /api/v1/partner/tiffin/batches {slot} — "Rider bulao": split today's remaining tiffins for a slot
// into rider batches, nearest-first from the kitchen.
func (s *Server) partnerCallRider(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Slot string `json:"slot"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(mealSlots, in.Slot) {
		return errBad("invalid slot")
	}
	ctx := r.Context()
	pid := principal(r).ID
	now := time.Now()
	today := istDate(now)
	ts := s.tiffinSettings(ctx)
	if ts.changeable(in.Slot, today, now) {
		return errBad(fmt.Sprintf("customers can still skip %s until %s — call a rider after that", in.Slot, ts.cutoffAt(in.Slot, today).Format("15:04")))
	}
	rs := s.riderSettings(ctx)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT 1 FROM partners WHERE id=$1 FOR UPDATE`, pid); err != nil { // one batching run at a time per kitchen
		return err
	}
	var kLat, kLng *float64
	tx.QueryRow(ctx, `SELECT lat, lng FROM partners WHERE id=$1`, pid).Scan(&kLat, &kLng)
	rows, err := tx.Query(ctx, `SELECT s.id, (s.address->>'lat')::float8, (s.address->>'lng')::float8
		FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id
		WHERE s.partner_id=$1 AND `+dueWhere("$2", "$3")+`
		  AND NOT EXISTS (SELECT 1 FROM tiffin_batch_drops bd WHERE bd.subscription_id=s.id AND bd.date=$2::date AND bd.slot=$3)
		ORDER BY s.id`, pid, today, in.Slot)
	if err != nil {
		return err
	}
	type stop struct {
		id       int64
		lat, lng *float64
	}
	var stops []stop
	for rows.Next() {
		var st stop
		if err := rows.Scan(&st.id, &st.lat, &st.lng); err != nil {
			rows.Close()
			return err
		}
		stops = append(stops, st)
	}
	rows.Close()
	if len(stops) == 0 {
		return errBad("no " + in.Slot + " tiffins left to send today")
	}
	// Nearest-neighbour route from the kitchen; tiffins without a map pin go last.
	var ordered []stop
	var noPin []stop
	for _, st := range stops {
		if st.lat == nil || st.lng == nil {
			noPin = append(noPin, st)
		} else {
			ordered = append(ordered, st)
		}
	}
	if kLat != nil && kLng != nil && len(ordered) > 1 {
		curLat, curLng := *kLat, *kLng
		route := make([]stop, 0, len(ordered))
		left := ordered
		for len(left) > 0 {
			best := 0
			for i, st := range left {
				if haversineM(curLat, curLng, *st.lat, *st.lng) < haversineM(curLat, curLng, *left[best].lat, *left[best].lng) {
					best = i
				}
			}
			route = append(route, left[best])
			curLat, curLng = *left[best].lat, *left[best].lng
			left = append(left[:best], left[best+1:]...)
		}
		ordered = route
	}
	ordered = append(ordered, noPin...)
	var ids []int64
	for start := 0; start < len(ordered); start += rs.MaxBatchDrops {
		end := min(start+rs.MaxBatchDrops, len(ordered))
		var bid int64
		if err := tx.QueryRow(ctx, `INSERT INTO tiffin_batches(partner_id,date,slot) VALUES($1,$2,$3) RETURNING id`, pid, today, in.Slot).Scan(&bid); err != nil {
			return err
		}
		for i, st := range ordered[start:end] {
			if _, err := tx.Exec(ctx, `INSERT INTO tiffin_batch_drops(batch_id,subscription_id,date,slot,seq) VALUES($1,$2,$3,$4,$5)`, bid, st.id, today, in.Slot, i+1); err != nil {
				return err
			}
		}
		ids = append(ids, bid)
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return ok(w, map[string]any{"batches": ids, "tiffins": len(ordered)})
}

// POST /api/v1/partner/tiffin/close {date, slot} — kitchen closed: nobody's meal is lost, every pass runs a meal longer.
func (s *Server) partnerCloseSlot(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Date string `json:"date"`
		Slot string `json:"slot"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(mealSlots, in.Slot) {
		return errBad("invalid slot")
	}
	if _, err := parseISTDate(in.Date); err != nil {
		return errBad("date must be YYYY-MM-DD")
	}
	today := istDate(time.Now())
	if in.Date < today || in.Date > addDays(today, 60) {
		return errBad("choose a date in the next 60 days")
	}
	ctx := r.Context()
	pid := principal(r).ID
	var batched bool
	s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tiffin_batches WHERE partner_id=$1 AND date=$2 AND slot=$3 AND status<>'cancelled')`, pid, in.Date, in.Slot).Scan(&batched)
	if batched {
		return errBad("riders are already delivering this meal")
	}
	ct, err := s.db.Exec(ctx, `INSERT INTO subscription_deliveries(subscription_id,date,slot,status,source)
		SELECT s.id, $2::date, $3, 'skipped', 'kitchen_closed' FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id
		WHERE s.partner_id=$1 AND `+dueWhere("$2", "$3")+` ON CONFLICT DO NOTHING`, pid, in.Date, in.Slot)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"skipped": ct.RowsAffected()})
}

// =====================================================================
// Rider
// =====================================================================

const batchCols = `b.id, b.date, b.slot, b.status, b.assigned_at, b.picked_at, b.done_at, b.pickup_paise,
	json_build_object('id',p.id,'name',p.business_name,'phone',p.phone,'address',p.address,'city',p.city,'lat',p.lat,'lng',p.lng) AS pickup,
	(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id) AS drops,
	(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id AND d.status='delivered') AS delivered,
	(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id AND d.status='pending') AS pending`

// GET /api/v1/rider/tiffin/available — open batches in the rider's city.
func (s *Server) riderTiffinAvailable(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rs := s.riderSettings(ctx)
	raw, err := listJSON(ctx, s.db, `SELECT `+batchCols+`,
		(SELECT COALESCE(json_agg(DISTINCT s.address->>'line2'),'[]') FROM tiffin_batch_drops d JOIN subscriptions s ON s.id=d.subscription_id WHERE d.batch_id=b.id) AS areas
		FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id, riders rd
		WHERE rd.id=$1 AND b.status='open' AND b.date=$2::date AND (rd.city='' OR lower(p.city)=lower(rd.city))
		ORDER BY b.created_at LIMIT 50`, principal(r).ID, istDate(time.Now()))
	if err != nil {
		return err
	}
	// pay uses the kitchen city's tiffin rates: pickup + per drop
	var items []map[string]any
	if err := json.Unmarshal(raw, &items); err != nil {
		return err
	}
	for _, it := range items {
		city := ""
		if p, ok := it["pickup"].(map[string]any); ok {
			city, _ = p["city"].(string)
		}
		c := rs.forCity(city)
		drops, _ := it["drops"].(float64)
		it["payout_paise"] = c.TiffinPickupPaise + int(drops)*c.TiffinDropPaise
	}
	return ok(w, items)
}

// GET /api/v1/rider/tiffin/batches?status=active|done
func (s *Server) riderTiffinBatches(w http.ResponseWriter, r *http.Request) error {
	cond, order := `b.status IN ('assigned','picked')`, `b.assigned_at`
	if r.URL.Query().Get("status") == "done" {
		cond, order = `b.status IN ('done','cancelled')`, `b.done_at DESC NULLS LAST`
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT `+batchCols+`,
		b.pickup_paise + (SELECT COALESCE(sum(d.payout_paise),0) FROM tiffin_batch_drops d WHERE d.batch_id=b.id)::int AS earned_paise
		FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.rider_id=$1 AND `+cond+` ORDER BY `+order+` LIMIT 100`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) riderBatch(ctx context.Context, w http.ResponseWriter, riderID, batchID int64) error {
	var city string
	s.db.QueryRow(ctx, `SELECT p.city FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.id=$1`, batchID).Scan(&city)
	rs := s.riderSettings(ctx).forCity(city)
	raw, err := oneJSON(ctx, s.db, `SELECT `+batchCols+`,
		$3::int AS drop_paise, $4::int AS pickup_rate_paise,
		b.pickup_paise + (SELECT COALESCE(sum(d.payout_paise),0) FROM tiffin_batch_drops d WHERE d.batch_id=b.id)::int AS earned_paise,
		(SELECT COALESCE(json_agg(json_build_object('id',d.id,'seq',d.seq,'status',d.status,'note',d.note,'done_at',d.done_at,'subscription_id',s.id,
		    'address',s.address,'customer',json_build_object('name',u.name,'phone',u.phone),'plan',tp.name) ORDER BY d.seq),'[]')
		   FROM tiffin_batch_drops d JOIN subscriptions s ON s.id=d.subscription_id JOIN users u ON u.id=s.user_id JOIN tiffin_plans tp ON tp.id=s.plan_id
		   WHERE d.batch_id=b.id) AS stops
		FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.id=$1 AND b.rider_id=$2`, batchID, riderID, rs.TiffinDropPaise, rs.TiffinPickupPaise)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/rider/tiffin/batches/{id}
func (s *Server) riderTiffinBatch(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.riderBatch(r.Context(), w, principal(r).ID, id)
}

// POST /api/v1/rider/tiffin/batches/{id}/{action}  action = accept | release | pickup | finish
func (s *Server) riderTiffinBatchAction(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	action := r.PathValue("action")
	rid := principal(r).ID
	ctx := r.Context()
	rs := s.riderSettings(ctx)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT 1 FROM riders WHERE id=$1 FOR UPDATE`, rid); err != nil {
		return err
	}
	var status, pcity, date string
	var assigned *int64
	var bdate time.Time
	if err := tx.QueryRow(ctx, `SELECT b.status, b.rider_id, p.city, b.date FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.id=$1 FOR UPDATE OF b`, id).
		Scan(&status, &assigned, &pcity, &bdate); err != nil {
		return err
	}
	date = bdate.Format(dateFmt)
	mine := assigned != nil && *assigned == rid
	switch action {
	case "accept":
		if status != "open" {
			if mine {
				return errConflict("you already have this batch")
			}
			return errConflict("another rider took this batch")
		}
		if date != istDate(time.Now()) {
			return errBad("this batch is not for today")
		}
		var online bool
		var name, phone, city string
		if err := tx.QueryRow(ctx, `SELECT is_online, name, phone, city FROM riders WHERE id=$1`, rid).Scan(&online, &name, &phone, &city); err != nil {
			return err
		}
		if !online {
			return errBad("go online to accept work")
		}
		if city != "" && !strings.EqualFold(city, pcity) {
			return errBad("this batch is in another city")
		}
		if riderActiveJobs(ctx, tx, rid) >= rs.MaxActiveOrders {
			return errBad(fmt.Sprintf("you can carry at most %d jobs at a time", rs.MaxActiveOrders))
		}
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='assigned', rider_id=$2, rider_name=$3, rider_phone=$4, assigned_at=now() WHERE id=$1`, id, rid, name, phone)
	case "release":
		if !mine {
			return errForbidden("not your batch")
		}
		if status != "assigned" {
			return errBad("the batch is already picked up — finish it or contact support")
		}
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='open', rider_id=NULL, rider_name='', rider_phone='', assigned_at=NULL WHERE id=$1`, id)
	case "pickup":
		if !mine {
			return errForbidden("not your batch")
		}
		if status != "assigned" {
			return errBad("batch can't be picked up now")
		}
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='picked', picked_at=now(), pickup_paise=$2 WHERE id=$1`, id, rs.forCity(pcity).TiffinPickupPaise)
	case "finish":
		if !mine {
			return errForbidden("not your batch")
		}
		if status != "picked" {
			return errBad("pick up the batch first")
		}
		if _, err := tx.Exec(ctx, `UPDATE tiffin_batch_drops SET status='failed', note=CASE WHEN note='' THEN 'not delivered' ELSE note END, done_at=now() WHERE batch_id=$1 AND status='pending'`, id); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='done', done_at=now() WHERE id=$1`, id)
	default:
		return errNotFound("unknown action")
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if action == "release" {
		return ok(w, map[string]any{"released": true})
	}
	return s.riderBatch(ctx, w, rid, id)
}

// POST /api/v1/rider/tiffin/drops/{id}/{action} {note}  action = deliver | fail
func (s *Server) riderTiffinDrop(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Note string `json:"note"`
	}
	if r.ContentLength != 0 {
		if err := decode(r, &in); err != nil {
			return err
		}
	}
	action := r.PathValue("action")
	if action != "deliver" && action != "fail" {
		return errNotFound("unknown action")
	}
	rid := principal(r).ID
	ctx := r.Context()
	rs := s.riderSettings(ctx)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var batchID, subID int64
	var dstatus, bstatus, slot, city string
	var rider *int64
	var ddate time.Time
	if err := tx.QueryRow(ctx, `SELECT d.batch_id, d.subscription_id, d.status, d.date, d.slot, b.status, b.rider_id, p.city
		FROM tiffin_batch_drops d JOIN tiffin_batches b ON b.id=d.batch_id JOIN partners p ON p.id=b.partner_id WHERE d.id=$1 FOR UPDATE OF d, b`, id).
		Scan(&batchID, &subID, &dstatus, &ddate, &slot, &bstatus, &rider, &city); err != nil {
		return err
	}
	if rider == nil || *rider != rid {
		return errForbidden("not your batch")
	}
	if bstatus != "picked" {
		return errBad("pick up the batch first")
	}
	if dstatus != "pending" {
		return errConflict("this tiffin is already " + dstatus)
	}
	if action == "deliver" {
		if _, err := tx.Exec(ctx, `UPDATE tiffin_batch_drops SET status='delivered', payout_paise=$2, done_at=now() WHERE id=$1`, id, rs.forCity(city).TiffinDropPaise); err != nil {
			return err
		}
		if err := deliverMeal(ctx, tx, subID, ddate.Format(dateFmt), slot, "rider", &batchID); err != nil {
			return err
		}
	} else {
		// Not delivered (nobody home, wrong address…): the meal isn't counted, the pass keeps it.
		if _, err := tx.Exec(ctx, `UPDATE tiffin_batch_drops SET status='failed', note=$2, done_at=now() WHERE id=$1`, id, trimLen(in.Note, 200)); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE tiffin_batches SET status='done', done_at=now() WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM tiffin_batch_drops WHERE batch_id=$1 AND status='pending')`, batchID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return s.riderBatch(ctx, w, rid, batchID)
}

// =====================================================================
// Admin
// =====================================================================

// GET /api/v1/admin/tiffin/batches?date=YYYY-MM-DD
func (s *Server) adminTiffinBatches(w http.ResponseWriter, r *http.Request) error {
	date := r.URL.Query().Get("date")
	if date == "" {
		date = istDate(time.Now())
	}
	if _, err := parseISTDate(date); err != nil {
		return errBad("date must be YYYY-MM-DD")
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT `+batchCols+`, b.rider_id, b.rider_name, b.rider_phone, p.business_name AS partner_name
		FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.date=$1::date ORDER BY b.slot, b.id LIMIT 500`, date)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/admin/tiffin/batches/{id}/assign {rider_id: number|null}
func (s *Server) adminAssignBatch(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		RiderID *int64 `json:"rider_id"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM tiffin_batches WHERE id=$1 FOR UPDATE`, id).Scan(&status); err != nil {
		return err
	}
	if status != "open" && status != "assigned" {
		return errBad("this batch is already picked up")
	}
	if in.RiderID == nil {
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='open', rider_id=NULL, rider_name='', rider_phone='', assigned_at=NULL WHERE id=$1`, id)
	} else {
		var name, phone, rstatus string
		if err := tx.QueryRow(ctx, `SELECT name, phone, status FROM riders WHERE id=$1`, *in.RiderID).Scan(&name, &phone, &rstatus); err != nil {
			return errBad("rider not found")
		}
		if rstatus != "approved" {
			return errBad("rider is not active")
		}
		_, err = tx.Exec(ctx, `UPDATE tiffin_batches SET status='assigned', rider_id=$2, rider_name=$3, rider_phone=$4, assigned_at=now() WHERE id=$1`, id, *in.RiderID, name, phone)
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "assign_batch", "tiffin_batches", id, map[string]any{"rider_id": in.RiderID})
	return ok(w, map[string]any{"ok": true})
}
