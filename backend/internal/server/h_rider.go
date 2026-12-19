package server

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Delivery partners (riders). Flow:
//   kitchen accepts → order appears in "available" for online riders of that city → a rider accepts (max N active)
//   → kitchen marks ready → rider picks up (out_for_delivery) → rider delivers (COD collected, payout earned).
// While a rider is on an order their location also updates the order, so the customer's live map follows them.

func approvedRider(fn handler) handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		if principal(r).Status != "approved" {
			return errForbidden("your rider account is awaiting approval")
		}
		return fn(w, r)
	}
}

// ---------- profile ----------

func (s *Server) riderMe(w http.ResponseWriter, r *http.Request) error {
	raw, err := oneJSON(r.Context(), s.db, `SELECT id,phone,name,city,vehicle,vehicle_no,photo_url,status,block_reason,is_online,lat,lng,location_at,created_at
		FROM riders WHERE id=$1`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) riderUpdateMe(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name      string `json:"name"`
		City      string `json:"city"`
		Vehicle   string `json:"vehicle"`
		VehicleNo string `json:"vehicle_no"`
		PhotoURL  string `json:"photo_url"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if trimLen(in.Name, 60) == "" || trimLen(in.City, 60) == "" {
		return errBad("name and city are required")
	}
	if in.Vehicle == "" {
		in.Vehicle = "bike"
	}
	if !slices.Contains([]string{"bike", "scooter", "cycle", "ev", "other"}, in.Vehicle) {
		return errBad("invalid vehicle")
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE riders SET name=$2,city=$3,vehicle=$4,vehicle_no=$5,photo_url=$6,updated_at=now() WHERE id=$1`,
		principal(r).ID, trimLen(in.Name, 60), trimLen(in.City, 60), in.Vehicle, trimLen(in.VehicleNo, 20), trimLen(in.PhotoURL, 500)); err != nil {
		return err
	}
	return s.riderMe(w, r)
}

// POST /api/v1/rider/online {online}
func (s *Server) riderSetOnline(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Online bool `json:"online"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE riders SET is_online=$2, updated_at=now() WHERE id=$1`, principal(r).ID, in.Online); err != nil {
		return err
	}
	return ok(w, map[string]any{"is_online": in.Online, "settings": s.riderSettings(r.Context())})
}

func validCoord(lat, lng float64) bool {
	return !math.IsNaN(lat) && !math.IsNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat == 0 && lng == 0)
}

// POST /api/v1/rider/location {lat,lng,heading,speed,battery}
func (s *Server) riderLocation(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Lat     float64  `json:"lat"`
		Lng     float64  `json:"lng"`
		Heading *float64 `json:"heading"`
		Speed   *float64 `json:"speed"`
		Battery *int     `json:"battery"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if !validCoord(in.Lat, in.Lng) {
		return errBad("invalid location")
	}
	id := principal(r).ID
	if !s.lim.allow(fmt.Sprintf("rloc:%d", id), 30, time.Minute) {
		return errTooMany("location updates too frequent")
	}
	ctx := r.Context()
	if _, err := s.db.Exec(ctx, `UPDATE riders SET lat=$2,lng=$3,heading=$4,speed=$5,battery=$6,location_at=now(),last_seen_at=now() WHERE id=$1`,
		id, in.Lat, in.Lng, in.Heading, in.Speed, in.Battery); err != nil {
		return err
	}
	// Customers only see the rider once their food is on the way.
	if _, err := s.db.Exec(ctx, `UPDATE orders SET rider_lat=$2,rider_lng=$3,rider_updated_at=now() WHERE rider_id=$1 AND status='out_for_delivery'`, id, in.Lat, in.Lng); err != nil {
		return err
	}
	return ok(w, map[string]any{"ok": true})
}

// ---------- orders ----------

const riderOrderCols = `o.id, o.code, o.status, o.total_paise, o.payment_method, o.payment_status, o.notes, o.created_at, o.rider_assigned_at, o.picked_up_at, o.delivered_at,
	o.rider_payout_paise, o.cod_collected_paise, o.rider_pay, o.distance_m,
	json_build_object('id',p.id,'name',p.business_name,'phone',p.phone,'address',p.address,'city',p.city,'lat',p.lat,'lng',p.lng) AS pickup`

// GET /api/v1/rider/orders/available — unassigned orders the kitchen has accepted, in the rider's city.
// The drop shows only area + city until the rider accepts. payout_paise uses the pickup city's pay rules.
func (s *Server) riderAvailable(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rs := s.riderSettings(ctx)
	cash := s.riderCashInHand(ctx, principal(r).ID)
	raw, err := listJSON(ctx, s.db, `SELECT `+riderOrderCols+`,
		json_build_object('area',o.address->>'line2','city',o.address->>'city','lat',o.address->'lat','lng',o.address->'lng') AS drop,
		(SELECT count(*) FROM order_items i WHERE i.order_id=o.id) AS item_count,
		(o.payment_method='cod' AND $2::bigint >= $3::bigint) AS cod_blocked
		FROM orders o JOIN partners p ON p.id=o.partner_id, riders rd
		WHERE rd.id=$1 AND o.rider_id IS NULL AND o.status IN ('accepted','preparing','ready')
		  AND o.created_at > now() - interval '6 hours' AND (rd.city='' OR lower(p.city)=lower(rd.city))
		ORDER BY (o.status='ready') DESC, o.created_at ASC LIMIT 50`,
		principal(r).ID, cash, int64(rs.CodCashLimitPaise))
	if err != nil {
		return err
	}
	var items []map[string]any
	if err := json.Unmarshal(raw, &items); err != nil {
		return err
	}
	now := time.Now()
	for _, it := range items {
		city := ""
		if p, ok := it["pickup"].(map[string]any); ok {
			city, _ = p["city"].(string)
		}
		var dist *int
		if d, ok := it["distance_m"].(float64); ok {
			n := int(d)
			dist = &n
		}
		it["payout_paise"] = rs.forCity(city).estimate(dist, now)
	}
	return ok(w, items)
}

// riderCashInHand = COD collected − cash deposited.
func (s *Server) riderCashInHand(ctx context.Context, riderID int64) int64 {
	var cash int64
	s.db.QueryRow(ctx, `SELECT (SELECT COALESCE(sum(cod_collected_paise),0) FROM orders WHERE rider_id=$1 AND status='delivered')
		- (SELECT COALESCE(sum(amount_paise),0) FROM rider_settlements WHERE rider_id=$1 AND kind='cash_deposit')`, riderID).Scan(&cash)
	return cash
}

// riderActiveJobs counts open orders + open tiffin batches (a batch is one job).
func riderActiveJobs(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, riderID int64) int {
	var n int
	q.QueryRow(ctx, `SELECT (SELECT count(*) FROM orders WHERE rider_id=$1 AND status IN ('accepted','preparing','ready','out_for_delivery'))
		+ (SELECT count(*) FROM tiffin_batches WHERE rider_id=$1 AND status IN ('assigned','picked'))`, riderID).Scan(&n)
	return n
}

const riderFullCols = riderOrderCols + `,
	o.address AS drop, json_build_object('name',u.name,'phone',u.phone) AS customer,
	(SELECT COALESCE(json_agg(json_build_object('name',i.name,'qty',i.qty)),'[]') FROM order_items i WHERE i.order_id=o.id) AS items`

// GET /api/v1/rider/orders?status=active|done
func (s *Server) riderOrders(w http.ResponseWriter, r *http.Request) error {
	cond := `o.status IN ('accepted','preparing','ready','out_for_delivery')`
	order := `o.rider_assigned_at ASC`
	if r.URL.Query().Get("status") == "done" {
		cond, order = `o.status IN ('delivered','cancelled','rejected')`, `o.updated_at DESC`
	}
	raw, err := listJSON(r.Context(), s.db, `SELECT `+riderFullCols+`
		FROM orders o JOIN partners p ON p.id=o.partner_id JOIN users u ON u.id=o.user_id
		WHERE o.rider_id=$1 AND `+cond+` ORDER BY `+order+` LIMIT 100`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) riderOrder(ctx context.Context, w http.ResponseWriter, riderID, orderID int64) error {
	raw, err := oneJSON(ctx, s.db, `SELECT `+riderFullCols+`
		FROM orders o JOIN partners p ON p.id=o.partner_id JOIN users u ON u.id=o.user_id WHERE o.id=$1 AND o.rider_id=$2`, orderID, riderID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/rider/orders/{id}/{action}  action = accept | release | pickup | deliver
func (s *Server) riderOrderAction(w http.ResponseWriter, r *http.Request) error {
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

	// Lock the rider first so concurrent actions (and the daily-bonus count) are serialised per rider.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM riders WHERE id=$1 FOR UPDATE`, rid); err != nil {
		return err
	}
	var status, payMethod string
	var assigned *int64
	var total int
	var distanceM *int
	if err := tx.QueryRow(ctx, `SELECT status, rider_id, payment_method, total_paise, distance_m FROM orders WHERE id=$1 FOR UPDATE`, id).Scan(&status, &assigned, &payMethod, &total, &distanceM); err != nil {
		return err
	}
	mine := assigned != nil && *assigned == rid
	event, note := "", ""

	switch action {
	case "accept":
		if assigned != nil {
			if mine {
				return errConflict("you already have this order")
			}
			return errConflict("another rider took this order")
		}
		if !slices.Contains([]string{"accepted", "preparing", "ready"}, status) {
			return errBad("this order can't be picked right now")
		}
		var online bool
		var name, phone, city, pcity string
		if err := tx.QueryRow(ctx, `SELECT rd.is_online, rd.name, rd.phone, rd.city, p.city FROM riders rd, orders o JOIN partners p ON p.id=o.partner_id WHERE rd.id=$1 AND o.id=$2`,
			rid, id).Scan(&online, &name, &phone, &city, &pcity); err != nil {
			return err
		}
		if !online {
			return errBad("go online to accept orders")
		}
		if city != "" && !strings.EqualFold(city, pcity) {
			return errBad("this order is in another city")
		}
		if riderActiveJobs(ctx, tx, rid) >= rs.MaxActiveOrders {
			return errBad(fmt.Sprintf("you can carry at most %d orders at a time", rs.MaxActiveOrders))
		}
		if payMethod == "cod" && rs.CodCashLimitPaise > 0 && s.riderCashInHand(ctx, rid) >= int64(rs.CodCashLimitPaise) {
			return errConflict(fmt.Sprintf("you are holding ₹%d+ in cash — deposit it to take more cash orders", rs.CodCashLimitPaise/100))
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET rider_id=$2, rider_name=$3, rider_phone=$4, rider_assigned_at=now(), updated_at=now() WHERE id=$1`, id, rid, name, phone); err != nil {
			return err
		}
		event, note = status, "Rider "+name+" assigned"
	case "release":
		if !mine {
			return errForbidden("not your order")
		}
		if status == "out_for_delivery" {
			return errBad("order is already picked up — contact support")
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET rider_id=NULL, rider_name='', rider_phone='', rider_assigned_at=NULL, updated_at=now() WHERE id=$1`, id); err != nil {
			return err
		}
		event, note = status, "Rider released the order"
	case "pickup":
		if !mine {
			return errForbidden("not your order")
		}
		if status != "ready" {
			return errBad("wait for the kitchen to mark the order ready")
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET status='out_for_delivery', picked_up_at=now(), updated_at=now() WHERE id=$1`, id); err != nil {
			return err
		}
		event = "out_for_delivery"
	case "deliver":
		if !mine {
			return errForbidden("not your order")
		}
		if status != "out_for_delivery" {
			return errBad("pick up the order first")
		}
		cod := 0
		if payMethod == "cod" {
			cod = total
		}
		now := time.Now()
		var doneToday int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM orders WHERE rider_id=$1 AND status='delivered' AND delivered_at >= $2`, rid, istDayStart(now)).Scan(&doneToday); err != nil {
			return err
		}
		var pickupCity string
		if err := tx.QueryRow(ctx, `SELECT p.city FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.id=$1`, id).Scan(&pickupCity); err != nil {
			return err
		}
		pay := rs.forCity(pickupCity).orderPay(distanceM, now, rs.DailyTarget > 0 && doneToday+1 == rs.DailyTarget)
		if _, err := tx.Exec(ctx, `UPDATE orders SET status='delivered', payment_status='paid', delivered_at=now(), cod_collected_paise=$2, rider_payout_paise=$3, rider_pay=$4, updated_at=now() WHERE id=$1`,
			id, cod, pay.TotalPaise, pay); err != nil {
			return err
		}
		event = "delivered"
	default:
		return errNotFound("unknown action")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,$2,$3,'rider')`, id, event, note); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if action == "deliver" {
		s.onOrderDelivered(ctx, id)
	}
	if action == "release" {
		return ok(w, map[string]any{"released": true})
	}
	return s.riderOrder(ctx, w, rid, id)
}

// GET /api/v1/rider/earnings — orders and tiffin work together (see the rider_earning_lines view).
func (s *Server) riderEarnings(w http.ResponseWriter, r *http.Request) error {
	raw, err := qJSON(r.Context(), s.db, `WITH e AS (SELECT * FROM rider_earning_lines WHERE rider_id=$1),
		  today AS (SELECT * FROM e WHERE at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'),
		  week AS (SELECT * FROM e WHERE at > now() - interval '7 days')
		SELECT json_build_object(
		  'today', json_build_object('deliveries', (SELECT count(*) FROM today WHERE kind='order'), 'tiffinDrops', (SELECT count(*) FROM today WHERE kind='tiffin_drop'),
		                             'payoutPaise', (SELECT COALESCE(sum(pay_paise),0) FROM today)),
		  'week', json_build_object('deliveries', (SELECT count(*) FROM week WHERE kind='order'), 'tiffinDrops', (SELECT count(*) FROM week WHERE kind='tiffin_drop'),
		                            'payoutPaise', (SELECT COALESCE(sum(pay_paise),0) FROM week)),
		  'total', json_build_object('deliveries', (SELECT count(*) FROM e WHERE kind='order'), 'tiffinDrops', (SELECT count(*) FROM e WHERE kind='tiffin_drop'),
		                             'payoutPaise', (SELECT COALESCE(sum(pay_paise),0) FROM e)),
		  'weekBreakdown', (SELECT json_build_object(
		      'basePaise', COALESCE(sum((o.rider_pay->>'basePaise')::int),0), 'distancePaise', COALESCE(sum((o.rider_pay->>'distancePaise')::int),0),
		      'peakPaise', COALESCE(sum((o.rider_pay->>'peakPaise')::int),0), 'bonusPaise', COALESCE(sum((o.rider_pay->>'bonusPaise')::int),0),
		      'tiffinPaise', (SELECT COALESCE(sum(pay_paise),0) FROM week WHERE kind<>'order'))
		    FROM orders o WHERE o.rider_id=$1 AND o.status='delivered' AND o.delivered_at > now() - interval '7 days'),
		  'payoutDuePaise', (SELECT COALESCE(sum(pay_paise),0) FROM e) - (SELECT COALESCE(sum(amount_paise),0) FROM rider_settlements WHERE rider_id=$1 AND kind='payout'),
		  'cashInHandPaise', (SELECT COALESCE(sum(cod_paise),0) FROM e) - (SELECT COALESCE(sum(amount_paise),0) FROM rider_settlements WHERE rider_id=$1 AND kind='cash_deposit'),
		  'settlements', (SELECT COALESCE(json_agg(x ORDER BY x.id DESC),'[]') FROM (SELECT id,kind,amount_paise,note,created_at FROM rider_settlements WHERE rider_id=$1 ORDER BY id DESC LIMIT 30) x),
		  'week_days', (SELECT COALESCE(json_agg(x ORDER BY x.day),'[]') FROM (
		      SELECT g::date AS day, (SELECT count(*) FROM e WHERE kind<>'tiffin_pickup' AND (at AT TIME ZONE 'Asia/Kolkata')::date = g::date) AS deliveries
		      FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') g) x)
		)`, principal(r).ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// ---------- admin ----------

// GET /api/v1/admin/riders/live — every approved rider with last position, plus their active orders.
func (s *Server) adminRidersLive(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT rd.id, rd.name, rd.phone, rd.city, rd.vehicle, rd.vehicle_no, rd.is_online, rd.lat, rd.lng, rd.heading, rd.battery, rd.location_at,
		EXTRACT(EPOCH FROM (now()-rd.location_at))::int AS location_age_sec,
		(SELECT COALESCE(json_agg(json_build_object('id',o.id,'code',o.code,'status',o.status,'pickup',json_build_object('name',p.business_name,'lat',p.lat,'lng',p.lng),
		   'drop',json_build_object('area',o.address->>'line2','city',o.address->>'city','lat',o.address->'lat','lng',o.address->'lng')) ORDER BY o.rider_assigned_at),'[]')
		 FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.rider_id=rd.id AND o.status IN ('accepted','preparing','ready','out_for_delivery')) AS orders,
		(SELECT COALESCE(json_agg(json_build_object('id',b.id,'slot',b.slot,'status',b.status,'partner_name',p.business_name,
		   'drops',(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id),'pending',(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id AND d.status='pending'))),'[]')
		 FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.rider_id=rd.id AND b.status IN ('assigned','picked')) AS batches
		FROM riders rd WHERE rd.status='approved' ORDER BY rd.is_online DESC, rd.location_at DESC NULLS LAST LIMIT 500`)
	if err != nil {
		return err
	}
	unassigned, err := listJSON(r.Context(), s.db, `SELECT o.id, o.code, o.status, o.created_at, p.business_name AS partner_name, p.city, p.lat, p.lng
		FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.rider_id IS NULL AND o.status IN ('accepted','preparing','ready') ORDER BY o.created_at LIMIT 200`)
	if err != nil {
		return err
	}
	batches, err := listJSON(r.Context(), s.db, `SELECT b.id, b.slot, b.date, b.status, b.created_at, p.business_name AS partner_name, p.city, p.lat, p.lng,
		(SELECT count(*) FROM tiffin_batch_drops d WHERE d.batch_id=b.id) AS drops
		FROM tiffin_batches b JOIN partners p ON p.id=b.partner_id WHERE b.status='open' ORDER BY b.created_at LIMIT 200`)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"riders": raw, "unassigned": unassigned, "unassignedBatches": batches, "settings": s.riderSettings(r.Context())})
}

// GET /api/v1/admin/riders/{id}
func (s *Server) adminRiderDetail(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT rd.*,
		(SELECT count(*) FROM orders WHERE rider_id=rd.id AND status='delivered') AS deliveries,
		(SELECT count(*) FROM rider_earning_lines e WHERE e.rider_id=rd.id AND e.kind='tiffin_drop') AS tiffin_drops,
		(SELECT COALESCE(sum(pay_paise),0) FROM rider_earning_lines e WHERE e.rider_id=rd.id)
		  - (SELECT COALESCE(sum(amount_paise),0) FROM rider_settlements WHERE rider_id=rd.id AND kind='payout') AS payout_due_paise,
		(SELECT COALESCE(sum(cod_collected_paise),0) FROM orders WHERE rider_id=rd.id AND status='delivered')
		  - (SELECT COALESCE(sum(amount_paise),0) FROM rider_settlements WHERE rider_id=rd.id AND kind='cash_deposit') AS cash_in_hand_paise,
		(SELECT COALESCE(json_agg(x ORDER BY x.id DESC),'[]') FROM (SELECT s.*, a.email AS admin_email FROM rider_settlements s LEFT JOIN admins a ON a.id=s.admin_id WHERE s.rider_id=rd.id ORDER BY s.id DESC LIMIT 50) x) AS settlements,
		(SELECT COALESCE(json_agg(x ORDER BY x.id DESC),'[]') FROM (SELECT o.id,o.code,o.status,o.total_paise,o.payment_method,o.cod_collected_paise,o.rider_payout_paise,o.delivered_at,p.business_name AS partner_name
		   FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.rider_id=rd.id ORDER BY o.id DESC LIMIT 50) x) AS orders,
		(SELECT count(*) FROM sessions WHERE subject_type='rider' AND subject_id=rd.id AND revoked_at IS NULL AND expires_at>now()) AS active_sessions
		FROM riders rd WHERE rd.id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// POST /api/v1/admin/riders/{id}/settlements {kind: payout|cash_deposit, amount_paise, note}
func (s *Server) adminRiderSettlement(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Kind        string `json:"kind"`
		AmountPaise int    `json:"amount_paise"`
		Note        string `json:"note"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	if in.Kind != "payout" && in.Kind != "cash_deposit" {
		return errBad("kind must be payout or cash_deposit")
	}
	if in.AmountPaise <= 0 || in.AmountPaise > 100000000 {
		return errBad("invalid amount")
	}
	if _, err := s.db.Exec(r.Context(), `INSERT INTO rider_settlements(rider_id,kind,amount_paise,note,admin_id) VALUES($1,$2,$3,$4,$5)`,
		id, in.Kind, in.AmountPaise, trimLen(in.Note, 200), principal(r).ID); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "rider_"+in.Kind, "riders", id, map[string]any{"amount_paise": in.AmountPaise})
	return s.adminRiderDetail(w, r)
}

// POST /api/v1/admin/orders/{id}/assign {rider_id: number|null}
func (s *Server) adminAssignRider(w http.ResponseWriter, r *http.Request) error {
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
	if err := tx.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, id).Scan(&status); err != nil {
		return err
	}
	if !slices.Contains([]string{"placed", "accepted", "preparing", "ready", "out_for_delivery"}, status) {
		return errBad("order is already closed")
	}
	note := "Rider unassigned by support"
	if in.RiderID == nil {
		if status == "out_for_delivery" {
			return errBad("order is on the way — reassign it to another rider instead")
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET rider_id=NULL, rider_name='', rider_phone='', rider_assigned_at=NULL, updated_at=now() WHERE id=$1`, id); err != nil {
			return err
		}
	} else {
		var name, phone, rstatus string
		if err := tx.QueryRow(ctx, `SELECT name, phone, status FROM riders WHERE id=$1`, *in.RiderID).Scan(&name, &phone, &rstatus); err != nil {
			return errBad("rider not found")
		}
		if rstatus != "approved" {
			return errBad("rider is not active")
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET rider_id=$2, rider_name=$3, rider_phone=$4, rider_assigned_at=now(), updated_at=now() WHERE id=$1`, id, *in.RiderID, name, phone); err != nil {
			return err
		}
		note = "Rider " + name + " assigned by support"
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_events(order_id,status,note,actor) VALUES($1,$2,$3,'admin')`, id, status, note); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "assign_rider", "orders", id, map[string]any{"rider_id": in.RiderID})
	return s.adminOrder(w, r)
}
