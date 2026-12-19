package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/mysoko/backend/internal/payments"
)

type paymentOut struct {
	ID  int64  `json:"id"`
	URL string `json:"url"`
}

// returnURL decides where the browser goes after checkout.
func (s *Server) returnURL(payerType, returnTo string, paymentID int64) string {
	q := "?pid=" + strconv.FormatInt(paymentID, 10)
	switch {
	case payerType == "partner" && returnTo == "web":
		return s.cfg.PartnerWebURL + "/billing" + q
	case payerType == "partner":
		return "mysokopartner://payment" + q
	default:
		return "mysoko://payment" + q
	}
}

func (s *Server) mockToken(id int64) string {
	m := hmac.New(sha256.New, s.cfg.JWTSecret)
	fmt.Fprintf(m, "mockpay:%d", id)
	return hex.EncodeToString(m.Sum(nil))[:32]
}

// startPayment creates a payment row and a hosted checkout URL (Razorpay Payment Link, or the dev mock).
func (s *Server) startPayment(ctx context.Context, purpose string, refID int64, payerType string, payerID int64, amount int, phone, desc, returnTo string, meta map[string]any) (*paymentOut, error) {
	if !s.cfg.PaymentsEnabled() {
		return nil, errBad("online payment is not configured yet")
	}
	if meta == nil {
		meta = map[string]any{}
	}
	meta["return"] = s.returnURL(payerType, returnTo, 0)
	gateway := "razorpay"
	if s.cfg.PaymentsMock {
		gateway = "mock"
	}
	mb, _ := json.Marshal(meta)
	var id int64
	if err := s.db.QueryRow(ctx, `INSERT INTO payments(purpose,ref_id,payer_type,payer_id,amount_paise,gateway,meta) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
		purpose, refID, payerType, payerID, amount, gateway, mb).Scan(&id); err != nil {
		return nil, err
	}
	// store the final return URL including the payment id
	ret := s.returnURL(payerType, returnTo, id)
	s.db.Exec(ctx, `UPDATE payments SET meta = meta || jsonb_build_object('return', $2::text) WHERE id=$1`, id, ret)

	var checkout, ref string
	if s.cfg.PaymentsMock {
		checkout = fmt.Sprintf("%s/api/v1/payments/mock/%d?t=%s", s.cfg.PublicBaseURL, id, s.mockToken(id))
	} else {
		link, err := s.rzp.CreateLink(ctx, payments.LinkRequest{
			AmountPaise: amount,
			ReferenceID: fmt.Sprintf("mysoko_%d", id),
			Description: desc,
			Phone:       phone,
			CallbackURL: fmt.Sprintf("%s/api/v1/payments/return?pid=%d", s.cfg.PublicBaseURL, id),
			ExpireIn:    40 * time.Minute,
		})
		if err != nil {
			slog.Error("razorpay create link", "err", err)
			s.db.Exec(ctx, `UPDATE payments SET status='failed' WHERE id=$1`, id)
			return nil, errBad("payment gateway is not responding, please try again")
		}
		checkout, ref = link.ShortURL, link.ID
	}
	if _, err := s.db.Exec(ctx, `UPDATE payments SET checkout_url=$2, gateway_ref=$3 WHERE id=$1`, id, checkout, ref); err != nil {
		return nil, err
	}
	return &paymentOut{ID: id, URL: checkout}, nil
}

// markPaid is idempotent: webhook, return-redirect and status polling may all call it.
func (s *Server) markPaid(ctx context.Context, paymentID int64, gatewayPaymentID string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var purpose string
	var refID, payerID int64
	var amount int
	var metaRaw []byte
	err = tx.QueryRow(ctx, `UPDATE payments SET status='paid', paid_at=now(), gateway_payment_id=$2 WHERE id=$1 AND status<>'paid'
		RETURNING purpose, ref_id, payer_id, amount_paise, meta`, paymentID, gatewayPaymentID).Scan(&purpose, &refID, &payerID, &amount, &metaRaw)
	if err == pgx.ErrNoRows {
		return nil // already processed
	} else if err != nil {
		return err
	}
	switch purpose {
	case "order":
		ct, err := tx.Exec(ctx, `UPDATE orders SET status='placed', payment_status='paid', updated_at=now() WHERE id=$1 AND status='payment_pending'`, refID)
		if err != nil {
			return err
		}
		if ct.RowsAffected() > 0 {
			tx.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,'placed','Paid online','system')`, refID)
		} else {
			// order was cancelled/expired before payment landed: keep money traceable for a refund
			tx.Exec(ctx, `UPDATE orders SET payment_status='paid' WHERE id=$1`, refID)
			slog.Warn("payment received for non-pending order; refund needed", "order", refID, "payment", paymentID)
		}
	case "subscription":
		if _, err := tx.Exec(ctx, `UPDATE subscriptions SET status=CASE WHEN status='payment_pending' THEN 'active' ELSE status END, payment_status='paid' WHERE id=$1`, refID); err != nil {
			return err
		}
	case "partner_fee":
		var meta struct {
			Months int `json:"months"`
		}
		json.Unmarshal(metaRaw, &meta)
		if meta.Months < 1 {
			meta.Months = 1
		}
		if _, err := extendPartner(ctx, tx, refID, meta.Months, amount, "razorpay", gatewayPaymentID, "Paid online", nil); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// extendPartner records a subscription payment, moves paid_until forward and lifts a dues-block.
func extendPartner(ctx context.Context, tx pgx.Tx, partnerID int64, months, amount int, method, reference, note string, adminID *int64) (time.Time, error) {
	var paidUntil time.Time
	if err := tx.QueryRow(ctx, `SELECT paid_until FROM partners WHERE id=$1 FOR UPDATE`, partnerID).Scan(&paidUntil); err != nil {
		return paidUntil, err
	}
	today := time.Now().Truncate(24 * time.Hour)
	from := paidUntil
	if from.Before(today) {
		from = today
	}
	to := from.AddDate(0, months, 0)
	if _, err := tx.Exec(ctx, `INSERT INTO partner_payments(partner_id,amount_paise,months,method,reference,note,period_from,period_to,admin_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		partnerID, amount, months, method, trimLen(reference, 80), trimLen(note, 300), from, to, adminID); err != nil {
		return to, err
	}
	_, err := tx.Exec(ctx, `UPDATE partners SET paid_until=$2, updated_at=now(),
		status=CASE WHEN blocked_for_dues AND status='blocked' THEN 'approved' ELSE status END,
		block_reason=CASE WHEN blocked_for_dues THEN '' ELSE block_reason END,
		blocked_for_dues=false WHERE id=$1`, partnerID, to)
	return to, err
}

// refreshFromGateway asks Razorpay for the link status (used when the webhook hasn't arrived yet).
func (s *Server) refreshFromGateway(ctx context.Context, paymentID int64) {
	var gateway, ref, status string
	if err := s.db.QueryRow(ctx, `SELECT gateway, gateway_ref, status FROM payments WHERE id=$1`, paymentID).Scan(&gateway, &ref, &status); err != nil {
		return
	}
	if gateway != "razorpay" || ref == "" || status != "created" || s.rzp == nil {
		return
	}
	link, err := s.rzp.GetLink(ctx, ref)
	if err != nil {
		slog.Warn("razorpay get link", "err", err)
		return
	}
	switch link.Status {
	case "paid":
		pid := ""
		for _, p := range link.Payments {
			if p.Status == "captured" {
				pid = p.PaymentID
			}
		}
		s.markPaid(ctx, paymentID, pid)
	case "expired", "cancelled":
		s.db.Exec(ctx, `UPDATE payments SET status='expired' WHERE id=$1 AND status='created'`, paymentID)
	}
}

// GET /api/v1/{user|partner}/payments/{id} — app polls this after returning from checkout.
func (s *Server) paymentStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	p := principal(r)
	var owner int64
	var ptype string
	if err := s.db.QueryRow(r.Context(), `SELECT payer_id, payer_type FROM payments WHERE id=$1`, id).Scan(&owner, &ptype); err != nil {
		return err
	}
	if owner != p.ID || ptype != p.Role {
		return errNotFound("payment not found")
	}
	s.refreshFromGateway(r.Context(), id)
	raw, err := oneJSON(r.Context(), s.db, `SELECT id,purpose,ref_id,amount_paise,status,checkout_url,created_at,paid_at FROM payments WHERE id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/payments/return?pid= — Razorpay redirects the browser here after checkout.
func (s *Server) paymentReturn(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.URL.Query().Get("pid"), 10, 64)
	ctx := r.Context()
	s.refreshFromGateway(ctx, id)
	var ret, status string
	if err := s.db.QueryRow(ctx, `SELECT COALESCE(meta->>'return',''), status FROM payments WHERE id=$1`, id).Scan(&ret, &status); err != nil || ret == "" {
		http.Error(w, "payment not found", http.StatusNotFound)
		return
	}
	http.Redirect(w, r, ret+"&status="+url.QueryEscape(status), http.StatusFound)
}

// POST /api/v1/payments/razorpay/webhook — source of truth for payment confirmation.
func (s *Server) razorpayWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil || s.rzp == nil || !s.rzp.VerifyWebhook(body, r.Header.Get("X-Razorpay-Signature")) {
		http.Error(w, "invalid signature", http.StatusUnauthorized)
		return
	}
	var ev struct {
		Event   string `json:"event"`
		Payload struct {
			PaymentLink struct {
				Entity struct {
					ID string `json:"id"`
				} `json:"entity"`
			} `json:"payment_link"`
			Payment struct {
				Entity struct {
					ID string `json:"id"`
				} `json:"entity"`
			} `json:"payment"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(body, &ev); err != nil {
		http.Error(w, "bad payload", http.StatusBadRequest)
		return
	}
	if ev.Event == "payment_link.paid" {
		var id int64
		if err := s.db.QueryRow(r.Context(), `SELECT id FROM payments WHERE gateway='razorpay' AND gateway_ref=$1`, ev.Payload.PaymentLink.Entity.ID).Scan(&id); err == nil {
			if err := s.markPaid(r.Context(), id, ev.Payload.Payment.Entity.ID); err != nil {
				slog.Error("webhook markPaid", "err", err)
				http.Error(w, "retry", http.StatusInternalServerError)
				return
			}
		}
	}
	w.WriteHeader(http.StatusOK)
}

// ---------- dev-only mock gateway ----------

func (s *Server) mockCheckout(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	tok := r.URL.Query().Get("t")
	if !hmac.Equal([]byte(tok), []byte(s.mockToken(id))) {
		http.Error(w, "invalid link", http.StatusForbidden)
		return
	}
	var amount int
	var purpose, ret, status string
	if err := s.db.QueryRow(r.Context(), `SELECT amount_paise, purpose, COALESCE(meta->>'return',''), status FROM payments WHERE id=$1`, id).Scan(&amount, &purpose, &ret, &status); err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if r.Method == http.MethodPost {
		if r.FormValue("action") == "pay" {
			if err := s.markPaid(r.Context(), id, fmt.Sprintf("mock_%d", time.Now().UnixNano())); err != nil {
				http.Error(w, "error", http.StatusInternalServerError)
				return
			}
			status = "paid"
		} else {
			s.db.Exec(r.Context(), `UPDATE payments SET status='failed' WHERE id=$1 AND status='created'`, id)
			status = "failed"
		}
		http.Redirect(w, r, ret+"&status="+status, http.StatusSeeOther)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' mysoko: mysokopartner: http: https:")
	fmt.Fprintf(w, `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Mock checkout</title>
<body style="font-family:system-ui;background:#FFF8F2;display:grid;place-items:center;min-height:100vh;margin:0">
<form method=post style="background:#fff;padding:28px;border-radius:22px;box-shadow:0 10px 40px #0002;width:300px;text-align:center">
<div style="font-size:13px;color:#8C8279">DEV MOCK GATEWAY · %s</div>
<div style="font-size:40px;font-weight:800;margin:10px 0">₹%.2f</div>
<div style="color:#8C8279;margin-bottom:18px">Payment #%d · %s</div>
<button name=action value=pay style="width:100%%;padding:14px;border:0;border-radius:14px;background:#2BB673;color:#fff;font-size:16px;font-weight:700">Pay (success)</button>
<button name=action value=fail style="width:100%%;padding:12px;margin-top:10px;border:1px solid #eee;border-radius:14px;background:#fff">Fail payment</button>
</form>`, html.EscapeString(purpose), float64(amount)/100, id, html.EscapeString(status))
}

// expireStalePayments cancels online orders/subscriptions whose checkout was abandoned, and frees their coupons.
func (s *Server) expireStalePayments(ctx context.Context) {
	rows, err := s.db.Query(ctx, `UPDATE orders SET status='cancelled', updated_at=now() WHERE status='payment_pending' AND created_at < now() - interval '45 minutes' RETURNING id`)
	if err != nil {
		slog.Error("expire orders", "err", err)
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	for _, id := range ids {
		s.db.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,'cancelled','Payment not completed','system')`, id)
		s.db.Exec(ctx, `WITH d AS (DELETE FROM coupon_redemptions WHERE order_id=$1 RETURNING coupon_id) UPDATE coupons SET used_count=GREATEST(used_count-1,0) WHERE id IN (SELECT coupon_id FROM d)`, id)
	}
	s.db.Exec(ctx, `UPDATE subscriptions SET status='cancelled' WHERE status='payment_pending' AND created_at < now() - interval '45 minutes'`)
	s.db.Exec(ctx, `UPDATE payments SET status='expired' WHERE status='created' AND created_at < now() - interval '45 minutes'`)
}

// POST /api/v1/partner/billing/pay {months, return_to: app|web}
func (s *Server) partnerPayFee(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Months   int    `json:"months"`
		ReturnTo string `json:"return_to"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Months < 1 || in.Months > 12 {
		return errBad("choose 1 to 12 months")
	}
	p := principal(r)
	var fee int
	var phone, name, plan string
	if err := s.db.QueryRow(r.Context(), `SELECT monthly_fee_paise, phone, business_name, billing_plan FROM partners WHERE id=$1`, p.ID).Scan(&fee, &phone, &name, &plan); err != nil {
		return err
	}
	if plan != "pro" {
		return errBad("the Standard plan has no monthly fee")
	}
	if fee <= 0 {
		return errBad("no subscription fee is set for your account")
	}
	pay, err := s.startPayment(r.Context(), "partner_fee", p.ID, "partner", p.ID, fee*in.Months, phone,
		fmt.Sprintf("My Soko partner subscription · %d month(s) · %s", in.Months, name), in.ReturnTo, map[string]any{"months": in.Months})
	if err != nil {
		return err
	}
	return ok(w, pay)
}

// GET /api/v1/admin/payments — online payments ledger.
func (s *Server) adminPayments(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT id,purpose,ref_id,payer_type,payer_id,amount_paise,gateway,gateway_ref,gateway_payment_id,status,created_at,paid_at
		FROM payments WHERE ($1='' OR status=$1) AND ($2='' OR purpose=$2) ORDER BY id DESC LIMIT 300`, r.URL.Query().Get("status"), r.URL.Query().Get("purpose"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}
