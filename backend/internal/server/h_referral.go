package server

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/mysoko/backend/internal/auth"
)

// Referrals: every customer has a code. A new customer (no orders yet) can enter a friend's code once.
// When the new customer's first order is delivered, both get a personal flat-off coupon
// (only their own phone can use it). Rules live in the user app config under "referral".

type referralSettings struct {
	Enabled             bool `json:"enabled"`
	ReferrerRewardPaise int  `json:"referrerRewardPaise"`
	FriendRewardPaise   int  `json:"friendRewardPaise"`
	MinOrderPaise       int  `json:"minOrderPaise"`
	ValidDays           int  `json:"validDays"`
	MaxPerMonth         int  `json:"maxPerMonth"`
}

func (s *Server) referralSettings(ctx context.Context) referralSettings {
	rs := referralSettings{Enabled: true, ReferrerRewardPaise: 3000, FriendRewardPaise: 3000, MinOrderPaise: 14900, ValidDays: 30, MaxPerMonth: 20}
	m, _ := s.configMap(ctx, "user")["referral"].(map[string]any)
	if m == nil {
		return rs
	}
	if v, ok := m["enabled"].(bool); ok {
		rs.Enabled = v
	}
	set := func(key string, dst *int, max float64) {
		if v, ok := num(m, key); ok && v >= 0 && v <= max {
			*dst = int(v)
		}
	}
	set("referrerRewardPaise", &rs.ReferrerRewardPaise, 1000000)
	set("friendRewardPaise", &rs.FriendRewardPaise, 1000000)
	set("minOrderPaise", &rs.MinOrderPaise, 10000000)
	set("validDays", &rs.ValidDays, 365)
	set("maxPerMonth", &rs.MaxPerMonth, 10000)
	if rs.ValidDays < 1 {
		rs.ValidDays = 1
	}
	return rs
}

// ensureReferralCode returns the user's code, creating one on first use.
func (s *Server) ensureReferralCode(ctx context.Context, uid int64) (string, error) {
	var code *string
	if err := s.db.QueryRow(ctx, `SELECT referral_code FROM users WHERE id=$1`, uid).Scan(&code); err != nil {
		return "", err
	}
	if code != nil && *code != "" {
		return *code, nil
	}
	for i := 0; i < 5; i++ {
		c := "SOKO" + strings.ToUpper(auth.RandomHex(3))
		ct, err := s.db.Exec(ctx, `UPDATE users SET referral_code=$2 WHERE id=$1 AND referral_code IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE referral_code=$2)`, uid, c)
		if err != nil {
			return "", err
		}
		if ct.RowsAffected() == 1 {
			return c, nil
		}
		s.db.QueryRow(ctx, `SELECT referral_code FROM users WHERE id=$1`, uid).Scan(&code)
		if code != nil && *code != "" {
			return *code, nil
		}
	}
	return "", fmt.Errorf("could not create a referral code")
}

// GET /api/v1/user/referral — my code, the rules, whether I can still enter a friend's code, and my friends.
func (s *Server) userReferral(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := principal(r).ID
	rs := s.referralSettings(ctx)
	code, err := s.ensureReferralCode(ctx, uid)
	if err != nil {
		return err
	}
	raw, err := qJSON(ctx, s.db, `SELECT json_build_object(
		  'referredBy', (SELECT CASE WHEN u.referred_by IS NULL THEN NULL ELSE (SELECT COALESCE(NULLIF(f.name,''),'a friend') FROM users f WHERE f.id=u.referred_by) END),
		  'canApply', u.referred_by IS NULL AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id=u.id AND o.status NOT IN ('cancelled','rejected','payment_pending')),
		  'friends', (SELECT COALESCE(json_agg(json_build_object('name', COALESCE(NULLIF(f.name,''),'Friend'), 'phone', '******'||right(f.phone,4),
		        'joinedAt', f.referred_at, 'rewarded', f.referral_rewarded_at IS NOT NULL) ORDER BY f.referred_at DESC),'[]') FROM users f WHERE f.referred_by=u.id),
		  'rewards', (SELECT COALESCE(json_agg(json_build_object('code',c.code,'title',c.title,'value',c.value,'minOrderPaise',c.min_order_paise,'validTo',c.valid_to,
		        'used', EXISTS(SELECT 1 FROM coupon_redemptions cr WHERE cr.coupon_id=c.id)) ORDER BY c.id DESC),'[]')
		      FROM coupons c WHERE c.code LIKE 'REF%' AND u.phone = ANY(c.audience_phones)))
		FROM users u WHERE u.id=$1`, uid)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"code": code, "settings": rs, "me": raw})
}

// POST /api/v1/user/referral/apply {code}
func (s *Server) userApplyReferral(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Code string `json:"code"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	uid := principal(r).ID
	rs := s.referralSettings(ctx)
	if !rs.Enabled {
		return errBad("referrals are paused right now")
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		return errBad("enter your friend's code")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var referrer int64
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE referral_code=$1 AND status='active'`, code).Scan(&referrer); err == pgx.ErrNoRows {
		return errBad("this referral code doesn't exist")
	} else if err != nil {
		return err
	}
	if referrer == uid {
		return errBad("you can't use your own code")
	}
	var already *int64
	var hasOrders bool
	if err := tx.QueryRow(ctx, `SELECT referred_by, EXISTS(SELECT 1 FROM orders o WHERE o.user_id=u.id AND o.status NOT IN ('cancelled','rejected','payment_pending')) FROM users u WHERE u.id=$1 FOR UPDATE`,
		uid).Scan(&already, &hasOrders); err != nil {
		return err
	}
	if already != nil {
		return errBad("you have already used a referral code")
	}
	if hasOrders {
		return errBad("referral codes work only before your first order")
	}
	if rs.MaxPerMonth > 0 {
		var n int
		tx.QueryRow(ctx, `SELECT count(*) FROM users WHERE referred_by=$1 AND referred_at > now() - interval '30 days'`, referrer).Scan(&n)
		if n >= rs.MaxPerMonth {
			return errBad("this code has reached its limit for this month")
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET referred_by=$2, referred_at=now() WHERE id=$1`, uid, referrer); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return s.userReferral(w, r)
}

// onOrderDelivered runs side effects of a delivered order (after its transaction committed).
// Errors are logged, never returned: delivery itself already succeeded.
func (s *Server) onOrderDelivered(ctx context.Context, orderID int64) {
	if err := s.rewardReferral(ctx, orderID); err != nil {
		slog.Error("referral reward", "order", orderID, "err", err)
	}
}

// rewardReferral gives both people their coupon when a referred customer's first order is delivered.
func (s *Server) rewardReferral(ctx context.Context, orderID int64) error {
	rs := s.referralSettings(ctx)
	if !rs.Enabled {
		return nil
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var uid int64
	var referrer *int64
	var rewarded *time.Time
	var friendPhone string
	err = tx.QueryRow(ctx, `SELECT u.id, u.referred_by, u.referral_rewarded_at, u.phone FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=$1 AND o.status='delivered' FOR UPDATE OF u`,
		orderID).Scan(&uid, &referrer, &rewarded, &friendPhone)
	if err == pgx.ErrNoRows || (err == nil && (referrer == nil || rewarded != nil)) {
		return nil
	} else if err != nil {
		return err
	}
	var referrerPhone, referrerStatus, friendName string
	if err := tx.QueryRow(ctx, `SELECT phone, status FROM users WHERE id=$1`, *referrer).Scan(&referrerPhone, &referrerStatus); err != nil {
		return err
	}
	tx.QueryRow(ctx, `SELECT COALESCE(NULLIF(name,''),'your friend') FROM users WHERE id=$1`, uid).Scan(&friendName)
	give := func(phone string, amount int, title, desc string) error {
		if amount <= 0 {
			return nil
		}
		_, err := tx.Exec(ctx, `INSERT INTO coupons(code,title,description,discount_type,value,min_order_paise,usage_limit,per_user_limit,audience_phones,valid_to)
			VALUES($1,$2,$3,'flat',$4,$5,1,1,ARRAY[$6::text],now() + make_interval(days => $7))`,
			"REF"+strings.ToUpper(auth.RandomHex(4)), title, desc, amount, rs.MinOrderPaise, phone, rs.ValidDays)
		return err
	}
	minTxt := ""
	if rs.MinOrderPaise > 0 {
		minTxt = fmt.Sprintf(" on orders of ₹%d+", rs.MinOrderPaise/100)
	}
	if err := give(friendPhone, rs.FriendRewardPaise, fmt.Sprintf("₹%d referral reward", rs.FriendRewardPaise/100), "Welcome to My Soko!"+minTxt); err != nil {
		return err
	}
	if referrerStatus == "active" {
		if err := give(referrerPhone, rs.ReferrerRewardPaise, fmt.Sprintf("₹%d referral reward", rs.ReferrerRewardPaise/100), "Thanks for inviting "+friendName+minTxt); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET referral_rewarded_at=now() WHERE id=$1`, uid); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// GET /api/v1/user/offers — public offers plus the ones made only for me (targeted or referral coupons).
func (s *Server) userOffers(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT c.code,c.title,c.description,c.discount_type,c.value,c.max_discount_paise,c.min_order_paise,c.first_order_only,c.partner_id,c.valid_to,
		(c.audience_phones <> '{}' OR c.inactive_days > 0) AS personal, c.cities
		FROM coupons c, users u
		WHERE u.id=$1 AND c.active AND now() BETWEEN c.valid_from AND c.valid_to AND (c.usage_limit=0 OR c.used_count<c.usage_limit)
		  AND (c.audience_phones='{}' OR u.phone = ANY(c.audience_phones))
		  AND (c.inactive_days=0 OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id=u.id AND o.status NOT IN ('cancelled','rejected','payment_pending') AND o.created_at > now() - make_interval(days => c.inactive_days)))
		  AND (c.per_user_limit=0 OR (SELECT count(*) FROM coupon_redemptions cr WHERE cr.coupon_id=c.id AND cr.user_id=u.id) < c.per_user_limit)
		  AND (NOT c.first_order_only OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id=u.id AND o.status NOT IN ('cancelled','rejected')))
		ORDER BY personal DESC, c.created_at DESC LIMIT 100`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}
