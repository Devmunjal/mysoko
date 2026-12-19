package server

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"time"
)

// Partner plans (see UNIT_ECONOMICS.md):
//
//   standard — no monthly fee, 15% commission on food value (delivery included).
//   pro      — monthly fee (₹2,500) + 10% commission. Open to partners with 200+ delivered orders last month
//              (admin can grant it to anyone). The Pro rate only applies while the fee is paid: an unpaid
//              Pro partner is charged the Standard rate instead of being blocked.
//
// Tiffin meals pay their own commission (12%) on either plan and don't count toward the Pro threshold.
// All numbers live in the partner app config under "billing".

var ist = time.FixedZone("IST", 5*3600+30*60)

type planSettings struct {
	StandardPct     float64 `json:"standardCommissionPct"`
	ProFeePaise     int     `json:"proFeePaise"`
	ProPct          float64 `json:"proCommissionPct"`
	ProMinOrders    int     `json:"proMinOrders"`
	TiffinPct       float64 `json:"tiffinCommissionPct"`
	GraceDays       int     `json:"graceDays"`
	SwitchEveryDays int     `json:"switchEveryDays"`
}

func (s *Server) configMap(ctx context.Context, app string) map[string]any {
	var raw []byte
	m := map[string]any{}
	if err := s.db.QueryRow(ctx, `SELECT data FROM app_config WHERE app=$1`, app).Scan(&raw); err == nil {
		json.Unmarshal(raw, &m)
	}
	return m
}

func num(m map[string]any, key string) (float64, bool) {
	v, ok := m[key].(float64)
	return v, ok
}

func (s *Server) plans(ctx context.Context) planSettings {
	ps := planSettings{StandardPct: 15, ProFeePaise: 250000, ProPct: 10, ProMinOrders: 200, TiffinPct: 12, GraceDays: 3, SwitchEveryDays: 30}
	b, _ := s.configMap(ctx, "partner")["billing"].(map[string]any)
	if b == nil {
		return ps
	}
	pct := func(key string, dst *float64) {
		if v, ok := num(b, key); ok && v >= 0 && v <= 50 {
			*dst = v
		}
	}
	whole := func(key string, dst *int, max float64) {
		if v, ok := num(b, key); ok && v >= 0 && v <= max {
			*dst = int(v)
		}
	}
	pct("standardCommissionPct", &ps.StandardPct)
	pct("proCommissionPct", &ps.ProPct)
	pct("tiffinCommissionPct", &ps.TiffinPct)
	whole("proFeePaise", &ps.ProFeePaise, 10000000)
	whole("proMinOrders", &ps.ProMinOrders, 100000)
	whole("graceDays", &ps.GraceDays, 60)
	whole("switchEveryDays", &ps.SwitchEveryDays, 365)
	return ps
}

// ---------- statements ----------

type monthStat struct {
	Month                 string `json:"month"`
	Orders                int    `json:"orders"`
	GMVPaise              int64  `json:"gmvPaise"`
	CommissionPaise       int64  `json:"commissionPaise"`
	CapReached            bool   `json:"capReached"`
	TiffinMeals           int    `json:"tiffinMeals"`
	TiffinCommissionPaise int64  `json:"tiffinCommissionPaise"`
	FeesPaidPaise         int64  `json:"feesPaidPaise"`
}

func monthBounds(t time.Time) (time.Time, time.Time) {
	t = t.In(ist)
	from := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, ist)
	return from, from.AddDate(0, 1, 0)
}

func capped(raw int64, cap int) (int64, bool) {
	if cap > 0 && raw > int64(cap) {
		return int64(cap), true
	}
	return raw, false
}

// tiffinMealCommission is the SQL for one delivered meal's commission (s = subscriptions).
const tiffinMealCommission = `round(s.food_paise::numeric / GREATEST(s.meals_total,1) * s.commission_pct / 100)`

func (s *Server) partnerMonth(ctx context.Context, partnerID int64, at time.Time, cap int) (monthStat, error) {
	from, to := monthBounds(at)
	st := monthStat{Month: from.Format("2006-01")}
	var raw int64
	err := s.db.QueryRow(ctx, `SELECT count(*), COALESCE(sum(subtotal_paise),0), COALESCE(sum(round(subtotal_paise*commission_pct/100)),0)::bigint
		FROM orders WHERE partner_id=$1 AND status='delivered' AND created_at>=$2 AND created_at<$3`, partnerID, from, to).Scan(&st.Orders, &st.GMVPaise, &raw)
	if err != nil {
		return st, err
	}
	st.CommissionPaise, st.CapReached = capped(raw, cap)
	err = s.db.QueryRow(ctx, `SELECT count(*), COALESCE(sum(`+tiffinMealCommission+`),0)::bigint
		FROM subscription_deliveries d JOIN subscriptions s ON s.id=d.subscription_id
		WHERE s.partner_id=$1 AND d.status='delivered' AND d.date>=$2::date AND d.date<$3::date`,
		partnerID, from.Format("2006-01-02"), to.Format("2006-01-02")).Scan(&st.TiffinMeals, &st.TiffinCommissionPaise)
	if err != nil {
		return st, err
	}
	err = s.db.QueryRow(ctx, `SELECT COALESCE(sum(amount_paise),0)::bigint FROM partner_payments WHERE partner_id=$1 AND created_at>=$2 AND created_at<$3`,
		partnerID, from, to).Scan(&st.FeesPaidPaise)
	return st, err
}

// partnerRate is the commission % a new order is charged: the partner's own rate, except that an unpaid
// Pro partner pays the Standard rate until the fee is paid.
func partnerRate(plan string, pct float64, proPaid bool, ps planSettings) float64 {
	if plan == "pro" && !proPaid {
		return ps.StandardPct
	}
	return pct
}

// GET /api/v1/partner/plan — the partner's plan, this/last month statement and what each plan would cost.
func (s *Server) partnerPlan(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := principal(r).ID
	ps := s.plans(ctx)
	var plan string
	var pct float64
	var capP, fee int
	var changed *time.Time
	var paidUntil time.Time
	var proPaid bool
	if err := s.db.QueryRow(ctx, `SELECT billing_plan, commission_pct::float8, commission_cap_paise, monthly_fee_paise, plan_changed_at, paid_until, paid_until >= CURRENT_DATE
		FROM partners WHERE id=$1`, id).Scan(&plan, &pct, &capP, &fee, &changed, &paidUntil, &proPaid); err != nil {
		return err
	}
	now := time.Now()
	this, err := s.partnerMonth(ctx, id, now, capP)
	if err != nil {
		return err
	}
	last, err := s.partnerMonth(ctx, id, now.AddDate(0, -1, 0), capP)
	if err != nil {
		return err
	}
	// What each plan would have cost on last month's real orders (tiffin is the same on both, so it's left out).
	standardCost := int64(math.Round(float64(last.GMVPaise) * ps.StandardPct / 100))
	proFee := ps.ProFeePaise
	if plan == "pro" {
		proFee = fee
	}
	proCost := int64(proFee) + int64(math.Round(float64(last.GMVPaise)*ps.ProPct/100))
	var canSwitchAt *time.Time
	if changed != nil {
		t := changed.AddDate(0, 0, ps.SwitchEveryDays)
		if t.After(now) {
			canSwitchAt = &t
		}
	}
	// Monthly orders at which Pro starts costing less, at this partner's average order value.
	var avgOrder float64
	s.db.QueryRow(ctx, `SELECT COALESCE(avg(subtotal_paise),20000)::float8 FROM orders WHERE partner_id=$1 AND status='delivered' AND created_at > now()-interval '90 days'`, id).Scan(&avgOrder)
	breakEven := 0
	if diff := ps.StandardPct - ps.ProPct; diff > 0 && avgOrder > 0 {
		breakEven = int(math.Ceil(float64(proFee) / (avgOrder * diff / 100)))
	}
	return ok(w, map[string]any{
		"plan": plan, "commissionPct": pct, "effectivePct": partnerRate(plan, pct, proPaid, ps),
		"commissionCapPaise": capP, "monthlyFeePaise": fee, "paidUntil": paidUntil.Format("2006-01-02"), "proPaid": plan == "pro" && proPaid,
		"planChangedAt": changed, "canSwitchAt": canSwitchAt,
		"proEligible": last.Orders >= ps.ProMinOrders,
		"thisMonth":   this, "lastMonth": last,
		"options": ps,
		"compare": map[string]any{"standardPaise": standardCost, "proPaise": proCost, "basedOn": last.Month, "orders": last.Orders,
			"avgOrderPaise": int(avgOrder), "breakEvenOrders": breakEven},
	})
}

// POST /api/v1/partner/plan {plan: standard|pro}
func (s *Server) partnerSwitchPlan(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Plan string `json:"plan"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Plan != "standard" && in.Plan != "pro" {
		return errBad("plan must be standard or pro")
	}
	if err := s.switchPlan(r.Context(), principal(r).ID, in.Plan, "partner"); err != nil {
		return err
	}
	return s.partnerPlan(w, r)
}

// switchPlan applies the public plan terms. by = partner | admin | system; only partners are held to the
// once-per-N-days rule and the Pro order threshold.
func (s *Server) switchPlan(ctx context.Context, id int64, plan, by string) error {
	ps := s.plans(ctx)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var cur string
	var changed *time.Time
	if err := tx.QueryRow(ctx, `SELECT billing_plan, plan_changed_at FROM partners WHERE id=$1 FOR UPDATE`, id).Scan(&cur, &changed); err != nil {
		return err
	}
	if cur == plan {
		return errBad("you are already on this plan")
	}
	if by == "partner" {
		if changed != nil && time.Since(*changed) < time.Duration(ps.SwitchEveryDays)*24*time.Hour {
			return errConflict(fmt.Sprintf("plan can be changed once every %d days", ps.SwitchEveryDays))
		}
		if plan == "pro" {
			from, to := monthBounds(time.Now().AddDate(0, -1, 0))
			var n int
			tx.QueryRow(ctx, `SELECT count(*) FROM orders WHERE partner_id=$1 AND status='delivered' AND created_at>=$2 AND created_at<$3`, id, from, to).Scan(&n)
			if n < ps.ProMinOrders {
				return errBad(fmt.Sprintf("Pro is for partners with %d+ delivered orders in a month — you had %d last month", ps.ProMinOrders, n))
			}
		}
	}
	if plan == "pro" {
		// The Pro rate starts once the first month's fee is paid (paid_until in the future); until then orders pay Standard.
		// paid_until only counts if it was bought with a real payment (new partners get a default date).
		_, err = tx.Exec(ctx, `UPDATE partners SET billing_plan='pro', commission_pct=$2, monthly_fee_paise=$3, plan_changed_at=now(), updated_at=now(),
			paid_until=CASE WHEN EXISTS (SELECT 1 FROM partner_payments pp WHERE pp.partner_id=$1 AND pp.period_to >= CURRENT_DATE) THEN paid_until ELSE CURRENT_DATE-1 END
			WHERE id=$1`, id, ps.ProPct, ps.ProFeePaise)
	} else {
		// Standard has no fee, so any dues-block is lifted.
		_, err = tx.Exec(ctx, `UPDATE partners SET billing_plan='standard', commission_pct=$2, plan_changed_at=now(), updated_at=now(),
			status=CASE WHEN blocked_for_dues AND status='blocked' THEN 'approved' ELSE status END,
			block_reason=CASE WHEN blocked_for_dues THEN '' ELSE block_reason END, blocked_for_dues=false WHERE id=$1`, id, ps.StandardPct)
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs(action,entity,entity_id,meta) VALUES('switch_plan','partners',$1,$2)`, fmt.Sprint(id), map[string]any{"from": cur, "to": plan, "by": by}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// autoDowngradePro moves Pro partners back to Standard after two full months below the Pro threshold.
// Partners who became Pro recently are left alone until they have two full months on the plan.
func (s *Server) autoDowngradePro(ctx context.Context) (int, error) {
	ps := s.plans(ctx)
	thisMonth, _ := monthBounds(time.Now())
	prev2 := thisMonth.AddDate(0, -2, 0)
	prev1 := thisMonth.AddDate(0, -1, 0)
	rows, err := s.db.Query(ctx, `SELECT p.id FROM partners p
		WHERE p.billing_plan='pro' AND p.plan_changed_at < $1
		  AND (SELECT count(*) FROM orders o WHERE o.partner_id=p.id AND o.status='delivered' AND o.created_at>=$1 AND o.created_at<$2) < $4
		  AND (SELECT count(*) FROM orders o WHERE o.partner_id=p.id AND o.status='delivered' AND o.created_at>=$2 AND o.created_at<$3) < $4`,
		prev2, prev1, thisMonth, ps.ProMinOrders)
	if err != nil {
		return 0, err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	for _, id := range ids {
		if err := s.switchPlan(ctx, id, "standard", "system"); err != nil {
			slog.Error("auto-downgrade pro", "partner", id, "err", err)
		}
	}
	return len(ids), nil
}

// POST /api/v1/admin/partners/{id}/plan {plan}
func (s *Server) adminSwitchPlan(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Plan string `json:"plan"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Plan != "standard" && in.Plan != "pro" {
		return errBad("plan must be standard or pro")
	}
	if err := s.switchPlan(r.Context(), id, in.Plan, "admin"); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "switch_plan", "partners", id, map[string]any{"plan": in.Plan})
	return ok(w, map[string]any{"plan": in.Plan})
}

// GET /api/v1/admin/commissions?month=YYYY-MM — per-partner statement for a month.
func (s *Server) adminCommissions(w http.ResponseWriter, r *http.Request) error {
	at := time.Now()
	if m := r.URL.Query().Get("month"); m != "" {
		t, err := time.ParseInLocation("2006-01", m, ist)
		if err != nil {
			return errBad("month must look like 2026-12")
		}
		at = t
	}
	from, to := monthBounds(at)
	raw, err := listJSON(r.Context(), s.db, `WITH m AS (
		  SELECT partner_id, count(*) AS orders, sum(subtotal_paise) AS gmv, sum(round(subtotal_paise*commission_pct/100))::bigint AS raw
		  FROM orders WHERE status='delivered' AND created_at>=$1 AND created_at<$2 GROUP BY partner_id),
		t AS (
		  SELECT s.partner_id, count(*) AS meals, sum(`+tiffinMealCommission+`)::bigint AS commission
		  FROM subscription_deliveries d JOIN subscriptions s ON s.id=d.subscription_id
		  WHERE d.status='delivered' AND d.date>=$3::date AND d.date<$4::date GROUP BY s.partner_id),
		f AS (
		  SELECT partner_id, sum(amount_paise)::bigint AS fees FROM partner_payments WHERE created_at>=$1 AND created_at<$2 GROUP BY partner_id)
		SELECT p.id, p.business_name, p.city, p.type, p.billing_plan, p.commission_pct, p.commission_cap_paise, p.monthly_fee_paise, p.paid_until,
		  COALESCE(m.orders,0) AS orders, COALESCE(m.gmv,0) AS gmv_paise,
		  CASE WHEN p.commission_cap_paise>0 THEN LEAST(COALESCE(m.raw,0), p.commission_cap_paise) ELSE COALESCE(m.raw,0) END AS commission_paise,
		  (p.commission_cap_paise>0 AND COALESCE(m.raw,0)>p.commission_cap_paise) AS cap_reached,
		  COALESCE(t.meals,0) AS tiffin_meals, COALESCE(t.commission,0) AS tiffin_commission_paise, COALESCE(f.fees,0) AS fees_paid_paise
		FROM partners p LEFT JOIN m ON m.partner_id=p.id LEFT JOIN t ON t.partner_id=p.id LEFT JOIN f ON f.partner_id=p.id
		WHERE p.status IN ('approved','blocked') AND (m.partner_id IS NOT NULL OR t.partner_id IS NOT NULL OR f.partner_id IS NOT NULL OR p.billing_plan='pro')
		ORDER BY COALESCE(m.raw,0) + COALESCE(t.commission,0) + COALESCE(f.fees,0) DESC, COALESCE(m.orders,0) DESC LIMIT 1000`,
		from, to, from.Format("2006-01-02"), to.Format("2006-01-02"))
	if err != nil {
		return err
	}
	var standard, pro int
	s.db.QueryRow(r.Context(), `SELECT count(*) FILTER (WHERE billing_plan='standard'), count(*) FILTER (WHERE billing_plan='pro') FROM partners WHERE status IN ('approved','blocked')`).Scan(&standard, &pro)
	return ok(w, map[string]any{"month": from.Format("2006-01"), "items": raw, "standardPartners": standard, "proPartners": pro, "plans": s.plans(r.Context())})
}
