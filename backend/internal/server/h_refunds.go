package server

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
)

// Refunds go back to the original online payment through Razorpay. If that isn't possible (no online payment,
// gateway error) the refund stays pending/failed in the admin Refunds list to retry or settle by hand.

// refundForSubscription records and sends the refund for a cancelled tiffin pass.
func (s *Server) refundForSubscription(ctx context.Context, subID, userID int64, amount int) {
	var id int64
	if err := s.db.QueryRow(ctx, `INSERT INTO refunds(purpose,ref_id,user_id,payment_id,amount_paise,note)
		VALUES('subscription',$1,$2,(SELECT id FROM payments WHERE purpose='subscription' AND ref_id=$1 AND status='paid' ORDER BY id DESC LIMIT 1),$3,'Tiffin pass cancelled')
		RETURNING id`, subID, userID, amount).Scan(&id); err != nil {
		slog.Error("create refund", "subscription", subID, "err", err)
		return
	}
	s.sendRefund(ctx, id)
}

// sendRefund pushes a pending/failed refund to the gateway.
func (s *Server) sendRefund(ctx context.Context, id int64) error {
	var amount int
	var gateway, gatewayPayment *string
	var status string
	if err := s.db.QueryRow(ctx, `SELECT r.amount_paise, r.status, p.gateway, p.gateway_payment_id FROM refunds r LEFT JOIN payments p ON p.id=r.payment_id WHERE r.id=$1`, id).
		Scan(&amount, &status, &gateway, &gatewayPayment); err != nil {
		return err
	}
	if status == "processed" {
		return errBad("already refunded")
	}
	switch {
	case gateway == nil:
		return errBad("no online payment to refund to — pay the customer directly and mark it processed")
	case *gateway == "mock":
		_, err := s.db.Exec(ctx, `UPDATE refunds SET status='processed', gateway_refund_id='mock_'||id, processed_at=now() WHERE id=$1`, id)
		return err
	case s.rzp == nil || gatewayPayment == nil || *gatewayPayment == "":
		s.db.Exec(ctx, `UPDATE refunds SET status='failed', note=note||' · gateway not configured' WHERE id=$1`, id)
		return errBad("Razorpay is not configured for refunds")
	}
	rf, err := s.rzp.Refund(ctx, *gatewayPayment, amount, fmt.Sprintf("mysoko_refund_%d", id))
	if err != nil {
		slog.Error("razorpay refund", "refund", id, "err", err)
		s.db.Exec(ctx, `UPDATE refunds SET status='failed' WHERE id=$1`, id)
		return errBad("the payment gateway refused the refund — try again later")
	}
	// Razorpay accepts the refund now and settles it to the customer in 5–7 working days.
	_, err = s.db.Exec(ctx, `UPDATE refunds SET status='processed', gateway_refund_id=$2, processed_at=now() WHERE id=$1`, id, rf.ID)
	return err
}

// GET /api/v1/admin/refunds?status=pending|processed|failed
func (s *Server) adminRefunds(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT r.*, u.name AS user_name, u.phone AS user_phone, p.gateway
		FROM refunds r LEFT JOIN users u ON u.id=r.user_id LEFT JOIN payments p ON p.id=r.payment_id
		WHERE ($1='' OR r.status=$1) ORDER BY r.id DESC LIMIT 300`, r.URL.Query().Get("status"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/admin/refunds/{id}/{action}  action = retry | mark_processed {note}
func (s *Server) adminRefundAction(w http.ResponseWriter, r *http.Request) error {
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
	ctx := r.Context()
	switch r.PathValue("action") {
	case "retry":
		if err := s.sendRefund(ctx, id); err != nil {
			return err
		}
	case "mark_processed":
		ct, err := s.db.Exec(ctx, `UPDATE refunds SET status='processed', processed_at=now(), note=CASE WHEN $2='' THEN note ELSE note||' · '||$2 END WHERE id=$1 AND status<>'processed'`, id, trimLen(in.Note, 200))
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return errBad("already processed")
		}
	default:
		return errNotFound("unknown action")
	}
	s.audit(r, principal(r).ID, "refund_"+r.PathValue("action"), "refunds", id, nil)
	return ok(w, map[string]any{"ok": true})
}
