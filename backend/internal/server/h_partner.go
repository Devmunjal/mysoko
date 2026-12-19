package server

import (
	"net/http"
	"slices"
	"strings"
	"time"
)

var partnerTypes = []string{"restaurant", "home_kitchen", "store", "grocery"}

func (s *Server) partnerMe(w http.ResponseWriter, r *http.Request) error {
	raw, err := oneJSON(r.Context(), s.db, `SELECT id,phone,owner_name,business_name,type,description,logo_url,cover_url,address,city,lat,lng,
		cuisines,is_pure_veg,fssai,status,block_reason,blocked_for_dues,is_open,rating,billing_plan,commission_pct,commission_cap_paise,avg_prep_min,monthly_fee_paise,paid_until,(paid_until-CURRENT_DATE) AS billing_days_left,created_at FROM partners WHERE id=$1`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// PUT /api/v1/partner/me — onboarding / profile update. Status stays as set by admin.
func (s *Server) partnerUpdateMe(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		OwnerName    string   `json:"owner_name"`
		BusinessName string   `json:"business_name"`
		Type         string   `json:"type"`
		Description  string   `json:"description"`
		LogoURL      string   `json:"logo_url"`
		CoverURL     string   `json:"cover_url"`
		Address      string   `json:"address"`
		City         string   `json:"city"`
		Lat          *float64 `json:"lat"`
		Lng          *float64 `json:"lng"`
		Cuisines     string   `json:"cuisines"`
		IsPureVeg    bool     `json:"is_pure_veg"`
		FSSAI        string   `json:"fssai"`
		AvgPrepMin   int      `json:"avg_prep_min"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(partnerTypes, in.Type) {
		return errBad("choose a business type")
	}
	if trimLen(in.BusinessName, 100) == "" || trimLen(in.City, 60) == "" {
		return errBad("business name and city are required")
	}
	if in.AvgPrepMin <= 0 || in.AvgPrepMin > 180 {
		in.AvgPrepMin = 25
	}
	_, err := s.db.Exec(r.Context(), `UPDATE partners SET owner_name=$2,business_name=$3,type=$4,description=$5,logo_url=$6,cover_url=$7,address=$8,city=$9,
		lat=$10,lng=$11,cuisines=$12,is_pure_veg=$13,fssai=$14,avg_prep_min=$15,updated_at=now(),
		status=CASE WHEN status='rejected' THEN 'pending' ELSE status END WHERE id=$1`,
		principal(r).ID, trimLen(in.OwnerName, 80), trimLen(in.BusinessName, 100), in.Type, trimLen(in.Description, 500),
		trimLen(in.LogoURL, 500), trimLen(in.CoverURL, 500), trimLen(in.Address, 300), trimLen(in.City, 60),
		in.Lat, in.Lng, trimLen(in.Cuisines, 200), in.IsPureVeg, trimLen(in.FSSAI, 30), in.AvgPrepMin)
	if err != nil {
		return err
	}
	return s.partnerMe(w, r)
}

func (s *Server) partnerSetOpen(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		IsOpen bool `json:"is_open"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE partners SET is_open=$2 WHERE id=$1`, principal(r).ID, in.IsOpen); err != nil {
		return err
	}
	return ok(w, map[string]any{"is_open": in.IsOpen})
}

// ---------- menu ----------

type menuIn struct {
	CategoryID  *int64 `json:"category_id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	PricePaise  int    `json:"price_paise"`
	MrpPaise    int    `json:"mrp_paise"`
	ImageURL    string `json:"image_url"`
	IsVeg       bool   `json:"is_veg"`
	Available   bool   `json:"available"`
	Bestseller  bool   `json:"bestseller"`
	Kind        string `json:"kind"`
	Unit        string `json:"unit"`
}

func (m *menuIn) validate() error {
	m.Name = trimLen(m.Name, 100)
	if m.Name == "" {
		return errBad("item name is required")
	}
	if m.PricePaise <= 0 || m.PricePaise > 10_000_000 {
		return errBad("enter a valid price")
	}
	if m.Kind == "" {
		m.Kind = "food"
	}
	if !slices.Contains([]string{"food", "grocery", "product"}, m.Kind) {
		return errBad("invalid item kind")
	}
	return nil
}

func (s *Server) partnerMenu(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT m.*, c.name AS category_name FROM menu_items m LEFT JOIN categories c ON c.id=m.category_id
		WHERE m.partner_id=$1 ORDER BY m.id DESC`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) partnerAddMenu(w http.ResponseWriter, r *http.Request) error {
	var in menuIn
	if err := decode(r, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `INSERT INTO menu_items(partner_id,category_id,name,description,price_paise,mrp_paise,image_url,is_veg,available,bestseller,kind,unit)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
		principal(r).ID, in.CategoryID, in.Name, trimLen(in.Description, 300), in.PricePaise, in.MrpPaise, trimLen(in.ImageURL, 500),
		in.IsVeg, in.Available, in.Bestseller, in.Kind, trimLen(in.Unit, 20))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) partnerUpdateMenu(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in menuIn
	if err := decode(r, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `UPDATE menu_items SET category_id=$3,name=$4,description=$5,price_paise=$6,mrp_paise=$7,image_url=$8,
		is_veg=$9,available=$10,bestseller=$11,kind=$12,unit=$13 WHERE id=$1 AND partner_id=$2 RETURNING *`,
		id, principal(r).ID, in.CategoryID, in.Name, trimLen(in.Description, 300), in.PricePaise, in.MrpPaise, trimLen(in.ImageURL, 500),
		in.IsVeg, in.Available, in.Bestseller, in.Kind, trimLen(in.Unit, 20))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) partnerToggleMenu(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Available bool `json:"available"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ct, err := s.db.Exec(r.Context(), `UPDATE menu_items SET available=$3 WHERE id=$1 AND partner_id=$2`, id, principal(r).ID, in.Available)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("item not found")
	}
	return ok(w, map[string]any{"ok": true})
}

func (s *Server) partnerDeleteMenu(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	ct, err := s.db.Exec(r.Context(), `DELETE FROM menu_items WHERE id=$1 AND partner_id=$2`, id, principal(r).ID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("item not found")
	}
	return ok(w, map[string]any{"ok": true})
}

// ---------- tiffin plans ----------

type planIn struct {
	Name         string `json:"name"`
	Description  string `json:"description"`
	MealType     string `json:"meal_type"`
	DurationDays int    `json:"duration_days"`
	MealsPerDay  int    `json:"meals_per_day"`
	PricePaise   int    `json:"price_paise"`
	MenuPreview  string `json:"menu_preview"`
	ImageURL     string `json:"image_url"`
	IsVeg        bool   `json:"is_veg"`
	Active       bool   `json:"active"`
}

func (p *planIn) validate() error {
	if trimLen(p.Name, 100) == "" || p.DurationDays <= 0 || p.DurationDays > 365 || p.PricePaise <= 0 {
		return errBad("name, duration and price are required")
	}
	if p.MealsPerDay <= 0 || p.MealsPerDay > 3 {
		p.MealsPerDay = 1
	}
	if !slices.Contains([]string{"breakfast", "lunch", "dinner", "lunch_dinner"}, p.MealType) {
		return errBad("invalid meal type")
	}
	return nil
}

func (s *Server) partnerPlans(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT tp.*, (SELECT count(*) FROM subscriptions s WHERE s.plan_id=tp.id AND s.status='active') AS active_subscribers
		FROM tiffin_plans tp WHERE tp.partner_id=$1 ORDER BY tp.id DESC`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) partnerSavePlan(w http.ResponseWriter, r *http.Request) error {
	var in planIn
	if err := decode(r, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	pid := principal(r).ID
	args := []any{pid, trimLen(in.Name, 100), trimLen(in.Description, 300), in.MealType, in.DurationDays, in.MealsPerDay, in.PricePaise,
		trimLen(in.MenuPreview, 500), trimLen(in.ImageURL, 500), in.IsVeg, in.Active}
	var q string
	if r.PathValue("id") == "" {
		q = `INSERT INTO tiffin_plans(partner_id,name,description,meal_type,duration_days,meals_per_day,price_paise,menu_preview,image_url,is_veg,active)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`
	} else {
		id, err := pathID(r, "id")
		if err != nil {
			return err
		}
		args = append(args, id)
		q = `UPDATE tiffin_plans SET name=$2,description=$3,meal_type=$4,duration_days=$5,meals_per_day=$6,price_paise=$7,menu_preview=$8,image_url=$9,is_veg=$10,active=$11
			WHERE id=$12 AND partner_id=$1 RETURNING *`
	}
	raw, err := oneJSON(r.Context(), s.db, q, args...)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// ---------- orders ----------

// GET /api/v1/partner/orders?status=active|placed|...|all
func (s *Server) partnerOrders(w http.ResponseWriter, r *http.Request) error {
	status := r.URL.Query().Get("status")
	var statuses []string
	switch status {
	case "", "active":
		statuses = []string{"placed", "accepted", "preparing", "ready", "out_for_delivery"}
	case "all":
	default:
		statuses = strings.Split(status, ",")
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT o.id,o.code,o.status,o.total_paise,o.payment_method,o.notes,o.created_at,o.address,o.rider_id,o.rider_name,o.rider_phone,
		(SELECT COALESCE(json_agg(json_build_object('name',i.name,'qty',i.qty,'price_paise',i.price_paise)),'[]') FROM order_items i WHERE i.order_id=o.id) AS items
		FROM orders o WHERE o.partner_id=$1 AND o.status<>'payment_pending' AND (cardinality($2::text[])=0 OR o.status=ANY($2))
		ORDER BY o.created_at DESC LIMIT 200`, principal(r).ID, statuses)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) partnerOrder(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.orderDetail(w, r, id, "partner", principal(r).ID)
}

var partnerTransitions = map[string][]string{
	"placed":           {"accepted", "rejected"},
	"accepted":         {"preparing", "cancelled"},
	"preparing":        {"ready"},
	"ready":            {"out_for_delivery"},
	"out_for_delivery": {"delivered"},
}

// POST /api/v1/partner/orders/{id}/status {status, note, rider_name, rider_phone}
func (s *Server) partnerOrderStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Status     string `json:"status"`
		Note       string `json:"note"`
		RiderName  string `json:"rider_name"`
		RiderPhone string `json:"rider_phone"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	pid := principal(r).ID
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var cur string
	var riderID *int64
	if err := tx.QueryRow(ctx, `SELECT status, rider_id FROM orders WHERE id=$1 AND partner_id=$2 FOR UPDATE`, id, pid).Scan(&cur, &riderID); err != nil {
		return err
	}
	if riderID != nil && (in.Status == "out_for_delivery" || in.Status == "delivered") {
		return errBad("a My Soko rider is delivering this order — they will update it")
	}
	if !slices.Contains(partnerTransitions[cur], in.Status) {
		return errBad("can't move order from " + cur + " to " + in.Status)
	}
	payment := ""
	if in.Status == "delivered" {
		payment = "paid" // COD collected on delivery
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET status=$2, updated_at=now(),
		rider_name=COALESCE(NULLIF($3,''),rider_name), rider_phone=COALESCE(NULLIF($4,''),rider_phone),
		payment_status=COALESCE(NULLIF($5,''),payment_status) WHERE id=$1`,
		id, in.Status, trimLen(in.RiderName, 60), trimLen(in.RiderPhone, 15), payment); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,$2,$3,'partner')`, id, in.Status, trimLen(in.Note, 200)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if in.Status == "delivered" {
		s.onOrderDelivered(ctx, id)
	}
	return s.orderDetail(w, r, id, "partner", pid)
}

// POST /api/v1/partner/orders/{id}/location {lat,lng} — live tracking from rider phone.
func (s *Server) partnerOrderLocation(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct{ Lat, Lng float64 }
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Lat < -90 || in.Lat > 90 || in.Lng < -180 || in.Lng > 180 {
		return errBad("invalid coordinates")
	}
	ct, err := s.db.Exec(r.Context(), `UPDATE orders SET rider_lat=$3,rider_lng=$4,rider_updated_at=now() WHERE id=$1 AND partner_id=$2 AND status='out_for_delivery'`,
		id, principal(r).ID, in.Lat, in.Lng)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errBad("order is not out for delivery")
	}
	return ok(w, map[string]any{"ok": true})
}

// GET /api/v1/partner/stats — earnings and counts for the dashboard.
func (s *Server) partnerStats(w http.ResponseWriter, r *http.Request) error {
	since := time.Now().AddDate(0, 0, -6).Format("2006-01-02")
	raw, err := qJSON(r.Context(), s.db, `SELECT json_build_object(
	  'todayOrders', (SELECT count(*) FROM orders WHERE partner_id=$1 AND created_at::date=CURRENT_DATE AND status NOT IN ('cancelled','rejected')),
	  'todayRevenuePaise', (SELECT COALESCE(sum(subtotal_paise),0) FROM orders WHERE partner_id=$1 AND created_at::date=CURRENT_DATE AND status='delivered'),
	  'activeOrders', (SELECT count(*) FROM orders WHERE partner_id=$1 AND status IN ('placed','accepted','preparing','ready','out_for_delivery')),
	  'pendingOrders', (SELECT count(*) FROM orders WHERE partner_id=$1 AND status='placed'),
	  'activeSubscribers', (SELECT count(*) FROM subscriptions WHERE partner_id=$1 AND status='active'),
	  'commissionPct', (SELECT CASE WHEN billing_plan='pro' AND paid_until < CURRENT_DATE THEN $3::numeric ELSE commission_pct END FROM partners WHERE id=$1),
	  'plan', (SELECT billing_plan FROM partners WHERE id=$1),
	  'week', (SELECT COALESCE(json_agg(x ORDER BY x.day),'[]') FROM (
	      SELECT d::date AS day,
	        (SELECT COALESCE(sum(subtotal_paise),0) FROM orders WHERE partner_id=$1 AND created_at::date=d::date AND status='delivered') AS revenue_paise,
	        (SELECT count(*) FROM orders WHERE partner_id=$1 AND created_at::date=d::date AND status='delivered') AS orders
	      FROM generate_series($2::date, CURRENT_DATE, interval '1 day') d) x)
	)`, principal(r).ID, since, s.plans(r.Context()).StandardPct)
	if err != nil {
		return err
	}
	return ok(w, raw)
}
