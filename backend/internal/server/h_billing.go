package server

import (
	"context"
	"log/slog"
	"net/http"
	"slices"
	"time"
)

// Pro plan monthly fee paid by restaurants / kitchens / stores to My Soko.
// An unpaid Pro partner is simply charged the Standard rate; blocking for dues only happens when
// "autoBlock" is switched on in the partner app config (off by default) or an admin does it.

const duesBlockReason = "Monthly My Soko subscription is due. Please pay to continue receiving orders."

func (s *Server) billingSettings(ctx context.Context) (grace int, autoBlock bool) {
	grace = 3
	var g *int
	var ab *bool
	err := s.db.QueryRow(ctx, `SELECT (data->'billing'->>'graceDays')::int, (data->'billing'->>'autoBlock')::bool FROM app_config WHERE app='partner'`).Scan(&g, &ab)
	if err != nil {
		return
	}
	if g != nil && *g >= 0 {
		grace = *g
	}
	if ab != nil {
		autoBlock = *ab
	}
	return
}

// autoBlockUnpaid blocks approved partners whose paid_until + grace days has passed.
func (s *Server) autoBlockUnpaid(ctx context.Context, force bool) (int, error) {
	grace, auto := s.billingSettings(ctx)
	if !auto && !force {
		return 0, nil
	}
	rows, err := s.db.Query(ctx, `UPDATE partners SET status='blocked', is_open=false, blocked_for_dues=true, block_reason=$2, updated_at=now()
		WHERE status='approved' AND billing_plan='pro' AND paid_until + $1::int < CURRENT_DATE RETURNING id`, grace, duesBlockReason)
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
		s.db.Exec(ctx, `UPDATE sessions SET revoked_at=now() WHERE subject_type='partner' AND subject_id=$1 AND revoked_at IS NULL`, id)
		s.db.Exec(ctx, `INSERT INTO audit_logs(action,entity,entity_id,meta) VALUES('auto_block_dues','partners',$1,'{}')`, id)
	}
	if len(ids) > 0 {
		slog.Info("auto-blocked partners for unpaid subscription", "count", len(ids))
	}
	return len(ids), nil
}

// StartJobs runs background jobs until ctx is cancelled.
func (s *Server) StartJobs(ctx context.Context) {
	go func() {
		t := time.NewTicker(5 * time.Minute)
		defer t.Stop()
		for {
			s.expireStalePayments(ctx)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
	go func() {
		t := time.NewTicker(time.Hour)
		defer t.Stop()
		for {
			if _, err := s.autoBlockUnpaid(ctx, false); err != nil && ctx.Err() == nil {
				slog.Error("auto-block job", "err", err)
			}
			if n, err := s.autoDowngradePro(ctx); err != nil && ctx.Err() == nil {
				slog.Error("pro auto-downgrade job", "err", err)
			} else if n > 0 {
				slog.Info("moved pro partners below the order threshold to standard", "count", n)
			}
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
}

// GET /api/v1/admin/billing?filter=overdue|due_soon|all
func (s *Server) adminBilling(w http.ResponseWriter, r *http.Request) error {
	grace, auto := s.billingSettings(r.Context())
	filter := r.URL.Query().Get("filter")
	cond := "TRUE"
	switch filter {
	case "", "overdue":
		cond = "p.paid_until < CURRENT_DATE"
	case "due_soon":
		cond = "p.paid_until BETWEEN CURRENT_DATE AND CURRENT_DATE + 7"
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT p.id, p.business_name, p.owner_name, p.phone, p.city, p.type, p.status, p.blocked_for_dues,
		p.monthly_fee_paise, p.paid_until, (CURRENT_DATE - p.paid_until) AS days_overdue,
		(SELECT max(created_at) FROM partner_payments pp WHERE pp.partner_id=p.id) AS last_payment_at
		FROM partners p WHERE p.status IN ('approved','blocked') AND p.billing_plan='pro' AND `+cond+` ORDER BY p.paid_until ASC LIMIT 500`)
	if err != nil {
		return err
	}
	var overdue, dueSoon int
	var pending int64
	s.db.QueryRow(r.Context(), `SELECT count(*) FILTER (WHERE paid_until < CURRENT_DATE), count(*) FILTER (WHERE paid_until BETWEEN CURRENT_DATE AND CURRENT_DATE+7),
		COALESCE(sum(monthly_fee_paise) FILTER (WHERE paid_until < CURRENT_DATE),0) FROM partners WHERE status IN ('approved','blocked') AND billing_plan='pro'`).Scan(&overdue, &dueSoon, &pending)
	return ok(w, map[string]any{"items": raw, "overdue": overdue, "dueSoon": dueSoon, "overduePaise": pending, "graceDays": grace, "autoBlock": auto})
}

// POST /api/v1/admin/billing/run — run the auto-block now (ignores the autoBlock switch).
func (s *Server) adminRunAutoBlock(w http.ResponseWriter, r *http.Request) error {
	n, err := s.autoBlockUnpaid(r.Context(), true)
	if err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "run_auto_block", "partners", 0, map[string]any{"blocked": n})
	return ok(w, map[string]any{"blocked": n})
}

// GET /api/v1/admin/partners/{id}/payments
func (s *Server) adminPartnerPayments(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT pp.*, a.email AS admin_email FROM partner_payments pp LEFT JOIN admins a ON a.id=pp.admin_id
		WHERE pp.partner_id=$1 ORDER BY pp.id DESC`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/admin/partners/{id}/payments {months, amount_paise, method, reference, note}
// Extends paid_until and lifts a dues-block automatically.
func (s *Server) adminRecordPayment(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Months      int    `json:"months"`
		AmountPaise *int   `json:"amount_paise"`
		Method      string `json:"method"`
		Reference   string `json:"reference"`
		Note        string `json:"note"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Months < 1 || in.Months > 24 {
		return errBad("months must be between 1 and 24")
	}
	if in.Method == "" {
		in.Method = "upi"
	}
	if !slices.Contains([]string{"upi", "cash", "bank", "card", "other"}, in.Method) {
		return errBad("invalid payment method")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var fee int
	if err := tx.QueryRow(ctx, `SELECT monthly_fee_paise FROM partners WHERE id=$1`, id).Scan(&fee); err != nil {
		return err
	}
	amount := fee * in.Months
	if in.AmountPaise != nil {
		if *in.AmountPaise < 0 {
			return errBad("invalid amount")
		}
		amount = *in.AmountPaise
	}
	adminID := principal(r).ID
	if _, err := extendPartner(ctx, tx, id, in.Months, amount, in.Method, in.Reference, in.Note, &adminID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "record_payment", "partners", id, map[string]any{"months": in.Months, "amount_paise": amount})
	return s.adminPartnerPayments(w, r)
}

// GET /api/v1/partner/billing — partner sees own plan status and payment history.
func (s *Server) partnerBilling(w http.ResponseWriter, r *http.Request) error {
	raw, err := qJSON(r.Context(), s.db, `SELECT json_build_object(
		'plan', p.billing_plan, 'monthlyFeePaise', p.monthly_fee_paise, 'paidUntil', p.paid_until, 'daysLeft', p.paid_until - CURRENT_DATE,
		'payments', (SELECT COALESCE(json_agg(x ORDER BY x.id DESC),'[]') FROM (SELECT id,amount_paise,months,method,period_from,period_to,created_at FROM partner_payments WHERE partner_id=p.id) x))
		FROM partners p WHERE p.id=$1`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}
