package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

func (s *Server) audit(r *http.Request, adminID int64, action, entity string, entityID int64, meta map[string]any) {
	if meta == nil {
		meta = map[string]any{}
	}
	b, _ := json.Marshal(meta)
	eid := ""
	if entityID != 0 {
		eid = fmt.Sprint(entityID)
	}
	s.db.Exec(r.Context(), `INSERT INTO audit_logs(admin_id,action,entity,entity_id,meta,ip) VALUES($1,$2,$3,$4,$5,$6)`,
		adminID, action, entity, eid, b, clientIP(r))
}

func (s *Server) adminMe(w http.ResponseWriter, r *http.Request) error {
	raw, err := oneJSON(r.Context(), s.db, `SELECT id,email,name,role FROM admins WHERE id=$1`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) adminDashboard(w http.ResponseWriter, r *http.Request) error {
	raw, err := qJSON(r.Context(), s.db, `SELECT json_build_object(
	  'users', (SELECT count(*) FROM users),
	  'blockedUsers', (SELECT count(*) FROM users WHERE status='blocked'),
	  'partners', (SELECT count(*) FROM partners WHERE status='approved'),
	  'pendingPartners', (SELECT count(*) FROM partners WHERE status='pending'),
	  'ordersToday', (SELECT count(*) FROM orders WHERE created_at::date=CURRENT_DATE),
	  'gmvTodayPaise', (SELECT COALESCE(sum(total_paise),0) FROM orders WHERE created_at::date=CURRENT_DATE AND status NOT IN ('cancelled','rejected')),
	  'activeOrders', (SELECT count(*) FROM orders WHERE status IN ('placed','accepted','preparing','ready','out_for_delivery')),
	  'activeSubscriptions', (SELECT count(*) FROM subscriptions WHERE status='active'),
	  'openTickets', (SELECT count(*) FROM support_tickets WHERE status IN ('open','pending')),
	  'last14', (SELECT COALESCE(json_agg(x ORDER BY x.day),'[]') FROM (
	     SELECT d::date AS day,
	       (SELECT count(*) FROM orders WHERE created_at::date=d::date) AS orders,
	       (SELECT COALESCE(sum(total_paise),0) FROM orders WHERE created_at::date=d::date AND status NOT IN ('cancelled','rejected')) AS gmv_paise
	     FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d) x),
	  'recentOrders', (SELECT COALESCE(json_agg(x),'[]') FROM (
	     SELECT o.id,o.code,o.status,o.total_paise,o.created_at,p.business_name AS partner_name FROM orders o JOIN partners p ON p.id=o.partner_id
	     ORDER BY o.created_at DESC LIMIT 8) x)
	)`)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// ---------- users & partners: block / unblock / logout ----------

func (s *Server) revokeAll(r *http.Request, role string, id int64) error {
	_, err := s.db.Exec(r.Context(), `UPDATE sessions SET revoked_at=now() WHERE subject_type=$1 AND subject_id=$2 AND revoked_at IS NULL`, role, id)
	return err
}

func (s *Server) adminUserDetail(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT u.*,
	  (SELECT COALESCE(json_agg(a),'[]') FROM addresses a WHERE a.user_id=u.id) AS addresses,
	  (SELECT COALESCE(json_agg(x),'[]') FROM (SELECT o.id,o.code,o.status,o.total_paise,o.created_at FROM orders o WHERE o.user_id=u.id ORDER BY o.id DESC LIMIT 20) x) AS orders,
	  (SELECT COALESCE(json_agg(x),'[]') FROM (SELECT s.id,s.status,s.start_date,s.end_date,tp.name AS plan_name FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id WHERE s.user_id=u.id) x) AS subscriptions,
	  (SELECT count(*) FROM sessions WHERE subject_type='user' AND subject_id=u.id AND revoked_at IS NULL AND expires_at>now()) AS active_sessions
	  FROM users u WHERE u.id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) adminPartnerDetail(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT p.*,
	  (SELECT count(*) FROM menu_items m WHERE m.partner_id=p.id) AS menu_count,
	  (SELECT count(*) FROM orders o WHERE o.partner_id=p.id) AS order_count,
	  (SELECT COALESCE(sum(total_paise),0) FROM orders o WHERE o.partner_id=p.id AND o.status='delivered') AS delivered_paise,
	  (SELECT count(*) FROM sessions WHERE subject_type='partner' AND subject_id=p.id AND revoked_at IS NULL AND expires_at>now()) AS active_sessions
	  FROM partners p WHERE p.id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/admin/{kind}/{id}/{action}  kind: users|partners, action: block|unblock|logout|approve|reject
func (s *Server) adminAccountAction(w http.ResponseWriter, r *http.Request) error {
	kind, action := r.PathValue("kind"), r.PathValue("action")
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength > 0 {
		if err := decode(r, &in); err != nil {
			return err
		}
	}
	role, table := "user", "users"
	switch kind {
	case "users":
	case "partners":
		role, table = "partner", "partners"
	case "riders":
		role, table = "rider", "riders"
	default:
		return errNotFound("unknown kind")
	}
	ctx := r.Context()
	var q string
	switch action {
	case "block":
		q = `UPDATE ` + table + ` SET status='blocked', block_reason=$2, updated_at=now() WHERE id=$1`
	case "unblock":
		if role == "user" {
			q = `UPDATE users SET status='active', block_reason='', updated_at=now() WHERE id=$1 AND $2::text IS NOT NULL`
		} else if role == "rider" {
			q = `UPDATE riders SET status='approved', block_reason='', updated_at=now() WHERE id=$1 AND $2::text IS NOT NULL`
		} else {
			q = `UPDATE partners SET status='approved', block_reason='', blocked_for_dues=false, updated_at=now() WHERE id=$1 AND $2::text IS NOT NULL`
		}
	case "approve":
		if role == "user" {
			return errBad("only partners and riders can be approved")
		}
		q = `UPDATE ` + table + ` SET status='approved', block_reason='', updated_at=now() WHERE id=$1 AND $2::text IS NOT NULL`
	case "reject":
		if role == "user" {
			return errBad("only partners and riders can be rejected")
		}
		q = `UPDATE ` + table + ` SET status='rejected', block_reason=$2, updated_at=now() WHERE id=$1`
		if role == "partner" {
			q = `UPDATE partners SET status='rejected', is_open=false, block_reason=$2, updated_at=now() WHERE id=$1`
		}
	case "block_dues":
		if role != "partner" {
			return errBad("only partners have subscription dues")
		}
		q = `UPDATE partners SET status='blocked', is_open=false, blocked_for_dues=true, block_reason=$2, updated_at=now() WHERE id=$1`
		if in.Reason == "" {
			in.Reason = duesBlockReason
		}
	case "logout":
		q = ""
	default:
		return errNotFound("unknown action")
	}
	if q != "" {
		ct, err := s.db.Exec(ctx, q, id, trimLen(in.Reason, 300))
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return errNotFound("account not found")
		}
	}
	if action == "block" || action == "block_dues" || action == "logout" || action == "reject" {
		if err := s.revokeAll(r, role, id); err != nil {
			return err
		}
		if role == "partner" && (action == "block" || action == "block_dues") {
			s.db.Exec(ctx, `UPDATE partners SET is_open=false WHERE id=$1`, id)
		}
		if role == "rider" && action != "logout" {
			// Take the rider off the map and hand back orders they haven't picked up yet.
			s.db.Exec(ctx, `UPDATE riders SET is_online=false WHERE id=$1`, id)
			s.db.Exec(ctx, `UPDATE orders SET rider_id=NULL, rider_name='', rider_phone='', rider_assigned_at=NULL WHERE rider_id=$1 AND status IN ('accepted','preparing','ready')`, id)
		}
	}
	s.audit(r, principal(r).ID, action, table, id, map[string]any{"reason": in.Reason})
	return ok(w, map[string]any{"ok": true})
}

// ---------- orders ----------

func (s *Server) adminOrders(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit, offset := qInt(r, "limit", 50, 1, 200), qInt(r, "offset", 0, 0, 1_000_000)
	search := trimLen(q.Get("q"), 40)
	args := []any{q.Get("status"), search, q.Get("partner_id")}
	where := `WHERE ($1='' OR o.status=$1) AND ($2='' OR o.code ILIKE '%'||$2||'%' OR u.phone LIKE '%'||$2||'%') AND ($3='' OR o.partner_id::text=$3)`
	var total int
	if err := s.db.QueryRow(r.Context(), `SELECT count(*) FROM orders o JOIN users u ON u.id=o.user_id `+where, args...).Scan(&total); err != nil {
		return err
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT o.id,o.code,o.status,o.total_paise,o.discount_paise,o.coupon_code,o.payment_method,o.payment_status,o.created_at,
		u.phone AS user_phone, u.name AS user_name, p.business_name AS partner_name
		FROM orders o JOIN users u ON u.id=o.user_id JOIN partners p ON p.id=o.partner_id `+where+
		fmt.Sprintf(` ORDER BY o.created_at DESC LIMIT %d OFFSET %d`, limit, offset), args...)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"items": raw, "total": total})
}

func (s *Server) adminOrder(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.orderDetail(w, r, id, "admin", 0)
}

var orderStatuses = []string{"placed", "accepted", "preparing", "ready", "out_for_delivery", "delivered", "cancelled", "rejected"}

func (s *Server) adminOrderStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Status        string `json:"status"`
		Note          string `json:"note"`
		PaymentStatus string `json:"payment_status"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(orderStatuses, in.Status) {
		return errBad("invalid status")
	}
	if in.PaymentStatus != "" && !slices.Contains([]string{"pending", "paid", "refunded"}, in.PaymentStatus) {
		return errBad("invalid payment status")
	}
	ctx := r.Context()
	ct, err := s.db.Exec(ctx, `UPDATE orders SET status=$2, payment_status=COALESCE(NULLIF($3,''),payment_status), updated_at=now() WHERE id=$1`, id, in.Status, in.PaymentStatus)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("order not found")
	}
	s.db.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,$2,$3,'admin')`, id, in.Status, trimLen(in.Note, 200))
	s.audit(r, principal(r).ID, "status:"+in.Status, "orders", id, nil)
	if in.Status == "delivered" {
		s.onOrderDelivered(ctx, id)
	}
	return s.orderDetail(w, r, id, "admin", 0)
}

func (s *Server) adminSubscriptions(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT s.*, tp.name AS plan_name, p.business_name AS partner_name, u.phone AS user_phone, u.name AS user_name
		FROM subscriptions s JOIN tiffin_plans tp ON tp.id=s.plan_id JOIN partners p ON p.id=s.partner_id JOIN users u ON u.id=s.user_id
		WHERE ($1='' OR s.status=$1) ORDER BY s.created_at DESC LIMIT 200`, r.URL.Query().Get("status"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// ---------- app config (theme, logos, features) ----------

func (s *Server) adminGetConfig(w http.ResponseWriter, r *http.Request) error {
	return s.getConfig(w, r)
}

func (s *Server) adminPutConfig(w http.ResponseWriter, r *http.Request) error {
	app := r.PathValue("app")
	if !validApp(app) {
		return errNotFound("unknown app")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 256<<10))
	if err != nil {
		return err
	}
	var cfg map[string]any
	if err := json.Unmarshal(body, &cfg); err != nil {
		return errBad("config must be a JSON object")
	}
	if _, ok := cfg["theme"].(map[string]any); !ok {
		return errBad("config.theme is required")
	}
	if _, ok := cfg["features"].(map[string]any); !ok {
		return errBad("config.features is required")
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE app_config SET data=$2, updated_at=now() WHERE app=$1`, app, body); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "update", "app_config:"+app, 0, nil)
	return s.getConfig(w, r)
}

// ---------- recipes ingredients ----------

func (s *Server) adminRecipe(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT r.*, (SELECT COALESCE(json_agg(x ORDER BY x.sort),'[]') FROM (
		SELECT ri.*, m.name AS product_name, m.price_paise AS product_price_paise FROM recipe_ingredients ri LEFT JOIN menu_items m ON m.id=ri.menu_item_id WHERE ri.recipe_id=r.id) x) AS ingredients
		FROM recipes r WHERE r.id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// PUT /api/v1/admin/recipes/{id}/ingredients [{name,quantity,menu_item_id}]
func (s *Server) adminSetIngredients(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in []struct {
		Name       string `json:"name"`
		Quantity   string `json:"quantity"`
		MenuItemID *int64 `json:"menu_item_id"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if len(in) > 60 {
		return errBad("too many ingredients")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM recipe_ingredients WHERE recipe_id=$1`, id); err != nil {
		return err
	}
	for i, ing := range in {
		if trimLen(ing.Name, 100) == "" {
			continue
		}
		if ing.MenuItemID != nil && *ing.MenuItemID <= 0 {
			ing.MenuItemID = nil
		}
		if _, err := tx.Exec(ctx, `INSERT INTO recipe_ingredients(recipe_id,name,quantity,menu_item_id,sort) VALUES($1,$2,$3,$4,$5)`,
			id, trimLen(ing.Name, 100), trimLen(ing.Quantity, 50), ing.MenuItemID, i); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "ingredients", "recipes", id, nil)
	return s.adminRecipe(w, r)
}

// ---------- support ----------

func (s *Server) adminTickets(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT t.*,
		CASE WHEN t.opener_type='user' THEN (SELECT COALESCE(NULLIF(name,''),phone) FROM users WHERE id=t.opener_id)
		     ELSE (SELECT COALESCE(NULLIF(business_name,''),phone) FROM partners WHERE id=t.opener_id) END AS opener_name,
		(SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS last_message,
		(SELECT sender_type FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS last_sender
		FROM support_tickets t WHERE ($1='' OR t.status=$1) AND ($2='' OR t.opener_type=$2)
		ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, t.updated_at DESC LIMIT 200`,
		r.URL.Query().Get("status"), r.URL.Query().Get("opener_type"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) adminTicket(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.ticketDetail(w, r, id, false)
}

func (s *Server) adminTicketStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Status   string `json:"status"`
		Priority string `json:"priority"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains([]string{"open", "pending", "resolved", "closed"}, in.Status) {
		return errBad("invalid status")
	}
	if in.Priority != "" && !slices.Contains([]string{"low", "normal", "high"}, in.Priority) {
		return errBad("invalid priority")
	}
	ct, err := s.db.Exec(r.Context(), `UPDATE support_tickets SET status=$2, priority=COALESCE(NULLIF($3,''),priority), updated_at=now() WHERE id=$1`, id, in.Status, in.Priority)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("ticket not found")
	}
	s.audit(r, principal(r).ID, "status:"+in.Status, "ticket", id, nil)
	return s.ticketDetail(w, r, id, false)
}

// ---------- admins (super only) ----------

func (s *Server) adminList(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT id,email,name,role,status,created_at FROM admins ORDER BY id`)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) adminCreate(w http.ResponseWriter, r *http.Request) error {
	var in struct{ Email, Name, Password, Role string }
	if err := decode(r, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !strings.Contains(email, "@") || len(in.Password) < 10 {
		return errBad("valid email and a password of at least 10 characters are required")
	}
	if !slices.Contains([]string{"super", "ops", "support"}, in.Role) {
		return errBad("invalid role")
	}
	h, err := bcrypt.GenerateFromPassword([]byte(in.Password), 12)
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `INSERT INTO admins(email,name,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,email,name,role,status,created_at`,
		email, trimLen(in.Name, 80), string(h), in.Role)
	if err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "create", "admins", 0, map[string]any{"email": email, "role": in.Role})
	return ok(w, raw)
}

func (s *Server) adminUpdate(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct{ Status, Role, Password string }
	if err := decode(r, &in); err != nil {
		return err
	}
	if id == principal(r).ID && (in.Status == "blocked" || (in.Role != "" && in.Role != "super")) {
		return errBad("you can't lock yourself out")
	}
	ctx := r.Context()
	if in.Status != "" {
		if !slices.Contains([]string{"active", "blocked"}, in.Status) {
			return errBad("invalid status")
		}
		s.db.Exec(ctx, `UPDATE admins SET status=$2 WHERE id=$1`, id, in.Status)
		if in.Status == "blocked" {
			s.revokeAll(r, "admin", id)
		}
	}
	if in.Role != "" {
		if !slices.Contains([]string{"super", "ops", "support"}, in.Role) {
			return errBad("invalid role")
		}
		s.db.Exec(ctx, `UPDATE admins SET role=$2 WHERE id=$1`, id, in.Role)
	}
	if in.Password != "" {
		if len(in.Password) < 10 {
			return errBad("password must be at least 10 characters")
		}
		h, _ := bcrypt.GenerateFromPassword([]byte(in.Password), 12)
		s.db.Exec(ctx, `UPDATE admins SET password_hash=$2 WHERE id=$1`, id, string(h))
		s.revokeAll(r, "admin", id)
	}
	s.audit(r, principal(r).ID, "update", "admins", id, map[string]any{"status": in.Status, "role": in.Role, "password_changed": in.Password != ""})
	return s.adminList(w, r)
}

func (s *Server) auditLogs(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT l.*, a.email AS admin_email FROM audit_logs l LEFT JOIN admins a ON a.id=l.admin_id ORDER BY l.id DESC LIMIT 300`)
	if err != nil {
		return err
	}
	return ok(w, raw)
}
