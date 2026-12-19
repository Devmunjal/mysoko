package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/mysoko/backend/internal/auth"
)

// ---------- profile ----------

func (s *Server) userMe(w http.ResponseWriter, r *http.Request) error {
	raw, err := oneJSON(r.Context(), s.db, `SELECT id,phone,name,email,avatar_url,status,created_at FROM users WHERE id=$1`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) userUpdateMe(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name      string `json:"name"`
		Email     string `json:"email"`
		AvatarURL string `json:"avatar_url"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	in.Email = trimLen(in.Email, 120)
	if in.Email != "" && !strings.Contains(in.Email, "@") {
		return errBad("invalid email")
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE users SET name=$2,email=$3,avatar_url=$4,updated_at=now() WHERE id=$1`,
		principal(r).ID, trimLen(in.Name, 80), in.Email, trimLen(in.AvatarURL, 500)); err != nil {
		return err
	}
	return s.userMe(w, r)
}

// ---------- addresses ----------

type addressIn struct {
	Label     string   `json:"label"`
	Line1     string   `json:"line1"`
	Line2     string   `json:"line2"`
	Landmark  string   `json:"landmark"`
	City      string   `json:"city"`
	Pincode   string   `json:"pincode"`
	Lat       *float64 `json:"lat"`
	Lng       *float64 `json:"lng"`
	IsDefault bool     `json:"is_default"`
}

func (s *Server) listAddresses(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT * FROM addresses WHERE user_id=$1 ORDER BY is_default DESC, id DESC`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) addAddress(w http.ResponseWriter, r *http.Request) error {
	var in addressIn
	if err := decode(r, &in); err != nil {
		return err
	}
	if trimLen(in.Line1, 200) == "" || trimLen(in.City, 60) == "" {
		return errBad("address line and city are required")
	}
	uid := principal(r).ID
	ctx := r.Context()
	var count int
	s.db.QueryRow(ctx, `SELECT count(*) FROM addresses WHERE user_id=$1`, uid).Scan(&count)
	if count >= 20 {
		return errBad("address limit reached")
	}
	if count == 0 {
		in.IsDefault = true
	}
	if in.IsDefault {
		s.db.Exec(ctx, `UPDATE addresses SET is_default=false WHERE user_id=$1`, uid)
	}
	raw, err := oneJSON(ctx, s.db, `INSERT INTO addresses(user_id,label,line1,line2,landmark,city,pincode,lat,lng,is_default)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
		uid, trimLen(in.Label, 30), trimLen(in.Line1, 200), trimLen(in.Line2, 200), trimLen(in.Landmark, 100),
		trimLen(in.City, 60), trimLen(in.Pincode, 10), in.Lat, in.Lng, in.IsDefault)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) deleteAddress(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	ct, err := s.db.Exec(r.Context(), `DELETE FROM addresses WHERE id=$1 AND user_id=$2`, id, principal(r).ID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("address not found")
	}
	return ok(w, map[string]any{"ok": true})
}

func (s *Server) addressSnapshot(ctx context.Context, userID, addressID int64) (json.RawMessage, error) {
	raw, err := oneJSON(ctx, s.db, `SELECT a.label,a.line1,a.line2,a.landmark,a.city,a.pincode,a.lat,a.lng,u.name,u.phone
		FROM addresses a JOIN users u ON u.id=a.user_id WHERE a.id=$1 AND a.user_id=$2`, addressID, userID)
	if err == pgx.ErrNoRows {
		return nil, errBad("please choose a delivery address")
	}
	return raw, err
}

// ---------- coupons ----------

type couponResult struct {
	CouponID int64
	Discount int
	Title    string
}

// applyCoupon validates a coupon for a user/partner/subtotal. With lock=true it locks the coupon row (use inside tx).
func applyCoupon(ctx context.Context, q pgx.Tx, code string, userID, partnerID int64, subtotal int) (*couponResult, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	var (
		id                                                  int64
		title, dtype                                        string
		value, maxDisc, minOrder, usageLimit, perUser, used int
		firstOnly, active                                   bool
		couponPartner                                       *int64
		validFrom, validTo                                  time.Time
		phones, cities                                      []string
		inactiveDays                                        int
	)
	err := q.QueryRow(ctx, `SELECT id,title,discount_type,value,max_discount_paise,min_order_paise,usage_limit,per_user_limit,used_count,first_order_only,active,partner_id,valid_from,valid_to,
		audience_phones,cities,inactive_days
		FROM coupons WHERE code=$1 FOR UPDATE`, code).Scan(&id, &title, &dtype, &value, &maxDisc, &minOrder, &usageLimit, &perUser, &used, &firstOnly, &active, &couponPartner, &validFrom, &validTo,
		&phones, &cities, &inactiveDays)
	if err == pgx.ErrNoRows {
		return nil, errBad("invalid coupon code")
	} else if err != nil {
		return nil, err
	}
	now := time.Now()
	switch {
	case !active || now.Before(validFrom) || now.After(validTo):
		return nil, errBad("this coupon has expired")
	case usageLimit > 0 && used >= usageLimit:
		return nil, errBad("this coupon is fully redeemed")
	case couponPartner != nil && *couponPartner != partnerID:
		return nil, errBad("coupon not valid for this store")
	case subtotal < minOrder:
		return nil, errBad(fmt.Sprintf("add items worth ₹%d more to use this coupon", (minOrder-subtotal+99)/100))
	}
	if err := couponAudienceOK(ctx, q, phones, cities, inactiveDays, userID, partnerID); err != nil {
		return nil, err
	}
	var mine int
	if err := q.QueryRow(ctx, `SELECT count(*) FROM coupon_redemptions WHERE coupon_id=$1 AND user_id=$2`, id, userID).Scan(&mine); err != nil {
		return nil, err
	}
	if perUser > 0 && mine >= perUser {
		return nil, errBad("you have already used this coupon")
	}
	if firstOnly {
		var n int
		q.QueryRow(ctx, `SELECT count(*) FROM orders WHERE user_id=$1 AND status NOT IN ('cancelled','rejected')`, userID).Scan(&n)
		if n > 0 {
			return nil, errBad("coupon valid on first order only")
		}
	}
	d := value
	if dtype == "percent" {
		d = subtotal * value / 100
		if maxDisc > 0 && d > maxDisc {
			d = maxDisc
		}
	}
	if d > subtotal {
		d = subtotal
	}
	return &couponResult{CouponID: id, Discount: d, Title: title}, nil
}

// couponAudienceOK checks a targeted coupon: only listed phones, only stores in listed cities,
// only customers with no order in the last N days.
func couponAudienceOK(ctx context.Context, q pgx.Tx, phones, cities []string, inactiveDays int, userID, partnerID int64) error {
	if len(phones) > 0 {
		var phone string
		q.QueryRow(ctx, `SELECT phone FROM users WHERE id=$1`, userID).Scan(&phone)
		if !slices.Contains(phones, phone) {
			return errBad("this coupon is not available on your account")
		}
	}
	if len(cities) > 0 {
		var city string
		q.QueryRow(ctx, `SELECT city FROM partners WHERE id=$1`, partnerID).Scan(&city)
		if !slices.ContainsFunc(cities, func(c string) bool { return strings.EqualFold(c, city) }) {
			return errBad("this coupon is not valid in this city")
		}
	}
	if inactiveDays > 0 {
		var recent bool
		q.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM orders WHERE user_id=$1 AND status NOT IN ('cancelled','rejected','payment_pending') AND created_at > now() - make_interval(days => $2))`,
			userID, inactiveDays).Scan(&recent)
		if recent {
			return errBad("this offer is for customers we haven't seen in a while")
		}
	}
	return nil
}

// POST /api/v1/user/coupons/validate {code, partner_id, subtotal_paise}
func (s *Server) validateCoupon(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Code      string `json:"code"`
		PartnerID int64  `json:"partner_id"`
		Subtotal  int    `json:"subtotal_paise"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	res, err := applyCoupon(r.Context(), tx, in.Code, principal(r).ID, in.PartnerID, in.Subtotal)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"code": strings.ToUpper(in.Code), "title": res.Title, "discount_paise": res.Discount})
}

// ---------- orders ----------

type orderItemIn struct {
	MenuItemID int64 `json:"menu_item_id"`
	Qty        int   `json:"qty"`
}

// POST /api/v1/user/orders
func (s *Server) createOrder(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		PartnerID     int64         `json:"partner_id"`
		AddressID     int64         `json:"address_id"`
		Items         []orderItemIn `json:"items"`
		CouponCode    string        `json:"coupon_code"`
		PaymentMethod string        `json:"payment_method"`
		Notes         string        `json:"notes"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if len(in.Items) == 0 || len(in.Items) > 50 {
		return errBad("cart is empty")
	}
	if in.PaymentMethod == "" {
		in.PaymentMethod = "cod"
	}
	cfg, err := s.loadConfig(r, "user")
	if err != nil {
		return err
	}
	features, _ := cfg["features"].(map[string]any)
	switch in.PaymentMethod {
	case "cod":
		if v, _ := features["cod"].(bool); !v {
			return errBad("cash on delivery is not available right now")
		}
	case "online":
		if v, _ := features["onlinePayment"].(bool); !v || !s.cfg.PaymentsEnabled() {
			return errBad("online payment is not available right now")
		}
	default:
		return errBad("invalid payment method")
	}
	if m, _ := cfg["maintenance"].(map[string]any); m != nil {
		if on, _ := m["enabled"].(bool); on {
			return errBad("ordering is paused for maintenance")
		}
	}

	uid := principal(r).ID
	ctx := r.Context()
	addr, err := s.addressSnapshot(ctx, uid, in.AddressID)
	if err != nil {
		return err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var pStatus, plan string
	var isOpen, proPaid bool
	var commissionPct float64
	var pLat, pLng *float64
	if err := tx.QueryRow(ctx, `SELECT status,is_open,billing_plan,commission_pct::float8,paid_until >= CURRENT_DATE,lat,lng FROM partners WHERE id=$1`, in.PartnerID).
		Scan(&pStatus, &isOpen, &plan, &commissionPct, &proPaid, &pLat, &pLng); err != nil {
		return errBad("store not found")
	}
	if pStatus != "approved" || !isOpen {
		return errBad("this store is closed right now")
	}

	// Price everything server-side; never trust client prices.
	qty := map[int64]int{}
	ids := []int64{}
	for _, it := range in.Items {
		if it.Qty <= 0 || it.Qty > 50 {
			return errBad("invalid quantity")
		}
		if _, seen := qty[it.MenuItemID]; !seen {
			ids = append(ids, it.MenuItemID)
		}
		qty[it.MenuItemID] += it.Qty
	}
	rows, err := tx.Query(ctx, `SELECT id,name,price_paise FROM menu_items WHERE id=ANY($1) AND partner_id=$2 AND available`, ids, in.PartnerID)
	if err != nil {
		return err
	}
	type line struct {
		id    int64
		name  string
		price int
	}
	var lines []line
	subtotal := 0
	for rows.Next() {
		var l line
		if err := rows.Scan(&l.id, &l.name, &l.price); err != nil {
			rows.Close()
			return err
		}
		lines = append(lines, l)
		subtotal += l.price * qty[l.id]
	}
	rows.Close()
	if len(lines) != len(ids) {
		return errBad("some items are no longer available, please refresh your cart")
	}

	delivery, platformFee, gst := customerFees(cfg, subtotal)
	discount := 0
	var couponID int64
	code := strings.ToUpper(strings.TrimSpace(in.CouponCode))
	if code != "" {
		res, err := applyCoupon(ctx, tx, code, uid, in.PartnerID, subtotal)
		if err != nil {
			return err
		}
		discount, couponID = res.Discount, res.CouponID
	}
	total := subtotal + gst + delivery + platformFee - discount

	orderCode := "MS" + strings.ToUpper(auth.RandomHex(4))
	initial := "placed"
	if in.PaymentMethod == "online" {
		if total <= 0 {
			in.PaymentMethod = "cod" // fully discounted: nothing to pay
		} else {
			initial = "payment_pending" // kitchen sees it only after the gateway confirms
		}
	}
	// The order keeps the commission rate it was placed at (an unpaid Pro partner pays the Standard rate).
	commissionPct = partnerRate(plan, commissionPct, proPaid, s.plans(ctx))
	var orderID int64
	if err := tx.QueryRow(ctx, `INSERT INTO orders(code,user_id,partner_id,address,subtotal_paise,delivery_paise,platform_fee_paise,discount_paise,total_paise,coupon_code,payment_method,notes,status,commission_pct,distance_m,gst_paise)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
		orderCode, uid, in.PartnerID, addr, subtotal, delivery, platformFee, discount, total, code, in.PaymentMethod, trimLen(in.Notes, 300), initial, commissionPct,
		roadDistanceM(pLat, pLng, addr), gst).Scan(&orderID); err != nil {
		return err
	}
	for _, l := range lines {
		if _, err := tx.Exec(ctx, `INSERT INTO order_items(order_id,menu_item_id,name,price_paise,qty) VALUES($1,$2,$3,$4,$5)`, orderID, l.id, l.name, l.price, qty[l.id]); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_events(order_id,status,actor) VALUES($1,$2,'user')`, orderID, initial); err != nil {
		return err
	}
	if couponID != 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO coupon_redemptions(coupon_id,user_id,order_id) VALUES($1,$2,$3)`, couponID, uid, orderID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE coupons SET used_count=used_count+1 WHERE id=$1`, couponID); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if initial == "payment_pending" {
		var phone string
		s.db.QueryRow(ctx, `SELECT phone FROM users WHERE id=$1`, uid).Scan(&phone)
		pay, err := s.startPayment(ctx, "order", orderID, "user", uid, total, phone, "My Soko order "+orderCode, "app", nil)
		if err != nil {
			s.db.Exec(ctx, `UPDATE orders SET status='cancelled' WHERE id=$1`, orderID)
			s.db.Exec(ctx, `WITH d AS (DELETE FROM coupon_redemptions WHERE order_id=$1 RETURNING coupon_id) UPDATE coupons SET used_count=GREATEST(used_count-1,0) WHERE id IN (SELECT coupon_id FROM d)`, orderID)
			return err
		}
		return s.withPayment(w, r, orderID, uid, pay)
	}
	return s.orderDetail(w, r, orderID, "user", uid)
}

// withPayment returns the order JSON plus {"payment": {id,url}} for the app to open checkout.
func (s *Server) withPayment(w http.ResponseWriter, r *http.Request, orderID, uid int64, pay *paymentOut) error {
	raw, err := oneJSON(r.Context(), s.db, orderSelect+` WHERE o.id=$1 AND o.user_id=$2`, orderID, uid)
	if err != nil {
		return err
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return err
	}
	m["payment"] = pay
	return ok(w, m)
}

const orderSelect = `SELECT o.*, p.business_name AS partner_name, p.phone AS partner_phone, p.lat AS partner_lat, p.lng AS partner_lng,
	(SELECT COALESCE(json_agg(i ORDER BY i.id),'[]') FROM order_items i WHERE i.order_id=o.id) AS items,
	(SELECT COALESCE(json_agg(e ORDER BY e.id),'[]') FROM order_events e WHERE e.order_id=o.id) AS events
	FROM orders o JOIN partners p ON p.id=o.partner_id`

func (s *Server) orderDetail(w http.ResponseWriter, r *http.Request, orderID int64, role string, ownerID int64) error {
	where := ` WHERE o.id=$1`
	args := []any{orderID}
	switch role {
	case "user":
		where += ` AND o.user_id=$2`
		args = append(args, ownerID)
	case "partner":
		where += ` AND o.partner_id=$2`
		args = append(args, ownerID)
	}
	raw, err := oneJSON(r.Context(), s.db, orderSelect+where, args...)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) userOrders(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT o.id,o.code,o.status,o.total_paise,o.created_at,p.business_name AS partner_name,
		(SELECT string_agg(i.qty||' x '||i.name, ', ') FROM order_items i WHERE i.order_id=o.id) AS summary
		FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 100`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) userOrder(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.orderDetail(w, r, id, "user", principal(r).ID)
}

func (s *Server) userCancelOrder(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	ctx := r.Context()
	ct, err := s.db.Exec(ctx, `UPDATE orders SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('placed','payment_pending')`, id, principal(r).ID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errBad("order can't be cancelled now — the kitchen has already accepted it")
	}
	s.db.Exec(ctx, `INSERT INTO order_events(order_id,status,actor) VALUES($1,'cancelled','user')`, id)
	return s.orderDetail(w, r, id, "user", principal(r).ID)
}
