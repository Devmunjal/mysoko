package server

import (
	"encoding/json"
	"net/http"
	"strings"
)

// GET /api/v1/config/{app} — server-driven UI (theme, logo, features, home layout).
func (s *Server) getConfig(w http.ResponseWriter, r *http.Request) error {
	app := r.PathValue("app")
	if !validApp(app) {
		return errNotFound("unknown app")
	}
	raw, err := qJSON(r.Context(), s.db, `SELECT json_build_object('config', data, 'updatedAt', updated_at, 'paymentsEnabled', $2::bool) FROM app_config WHERE app=$1`, app, s.cfg.PaymentsEnabled())
	if err != nil {
		return err
	}
	return ok(w, raw)
}

const partnerCols = `p.id, p.business_name, p.type, p.description, p.logo_url, p.cover_url, p.address, p.city, p.cuisines,
	p.is_pure_veg, p.is_open, p.featured, p.rating, p.avg_prep_min, p.lat, p.lng`

// GET /api/v1/home — everything the user home screen needs in one round-trip.
func (s *Server) home(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	city := r.URL.Query().Get("city")
	raw, err := qJSON(ctx, s.db, `SELECT json_build_object(
	  'banners', (SELECT COALESCE(json_agg(b ORDER BY b.sort),'[]') FROM banners b WHERE b.app='user' AND b.active),
	  'stories', (SELECT COALESCE(json_agg(st ORDER BY st.sort),'[]') FROM stories st WHERE st.active AND (st.expires_at IS NULL OR st.expires_at>now())),
	  'categories', (SELECT COALESCE(json_agg(c ORDER BY c.sort),'[]') FROM categories c WHERE c.active AND c.scope='food'),
	  'tiffinPlans', (SELECT COALESCE(json_agg(x),'[]') FROM (
	       SELECT tp.*, p.business_name AS partner_name, p.city FROM tiffin_plans tp JOIN partners p ON p.id=tp.partner_id
	       WHERE tp.active AND p.status='approved' AND ($1='' OR p.city=$1) ORDER BY tp.price_paise LIMIT 10) x),
	  'restaurants', (SELECT COALESCE(json_agg(x),'[]') FROM (
	       SELECT `+partnerCols+` FROM partners p WHERE p.status='approved' AND p.type IN ('restaurant','home_kitchen') AND ($1='' OR p.city=$1)
	       ORDER BY p.featured DESC, p.is_open DESC, p.rating DESC LIMIT 30) x),
	  'stores', (SELECT COALESCE(json_agg(x),'[]') FROM (
	       SELECT `+partnerCols+` FROM partners p WHERE p.status='approved' AND p.type IN ('store','grocery') AND ($1='' OR p.city=$1)
	       ORDER BY p.rating DESC LIMIT 20) x),
	  'recipes', (SELECT COALESCE(json_agg(x),'[]') FROM (
	       SELECT id,title,description,cover_url,prep_min,cook_min,difficulty,is_veg FROM recipes WHERE published ORDER BY created_at DESC LIMIT 10) x),
	  'offers', (SELECT COALESCE(json_agg(x),'[]') FROM (
	       SELECT code,title,description FROM coupons WHERE active AND now() BETWEEN valid_from AND valid_to AND audience_phones='{}' AND inactive_days=0 ORDER BY created_at DESC LIMIT 10) x)
	)`, city)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/partners?type=&q=&city=&category=
func (s *Server) listPartners(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	types := q.Get("type")
	var typeList []string
	if types != "" {
		typeList = strings.Split(types, ",")
	}
	search := trimLen(q.Get("q"), 60)
	raw, err := listJSON(r.Context(), s.db, `SELECT `+partnerCols+` FROM partners p
		WHERE p.status='approved'
		  AND (cardinality($1::text[])=0 OR p.type = ANY($1))
		  AND ($2='' OR p.business_name ILIKE '%'||$2||'%' OR p.cuisines ILIKE '%'||$2||'%'
		       OR EXISTS(SELECT 1 FROM menu_items m WHERE m.partner_id=p.id AND m.available AND m.name ILIKE '%'||$2||'%'))
		  AND ($3='' OR p.city=$3)
		ORDER BY p.is_open DESC, p.featured DESC, p.rating DESC LIMIT 50`, typeList, search, q.Get("city"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/partners/{id} — store page with menu and tiffin plans.
func (s *Server) getPartner(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT `+partnerCols+`,
		(SELECT COALESCE(json_agg(m ORDER BY m.bestseller DESC, m.id),'[]') FROM (
		   SELECT m.*, c.name AS category_name FROM menu_items m LEFT JOIN categories c ON c.id=m.category_id WHERE m.partner_id=p.id) m) AS menu,
		(SELECT COALESCE(json_agg(tp),'[]') FROM tiffin_plans tp WHERE tp.partner_id=p.id AND tp.active) AS plans
		FROM partners p WHERE p.id=$1 AND p.status='approved'`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/tiffin-plans?city=
func (s *Server) listPlans(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT tp.*, p.business_name AS partner_name, p.city, p.rating
		FROM tiffin_plans tp JOIN partners p ON p.id=tp.partner_id
		WHERE tp.active AND p.status='approved' AND ($1='' OR p.city=$1) ORDER BY tp.price_paise`, r.URL.Query().Get("city"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/recipes?q=
func (s *Server) listRecipes(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT id,title,description,cover_url,prep_min,cook_min,servings,difficulty,is_veg,tags
		FROM recipes WHERE published AND ($1='' OR title ILIKE '%'||$1||'%' OR tags ILIKE '%'||$1||'%') ORDER BY created_at DESC LIMIT 100`,
		trimLen(r.URL.Query().Get("q"), 60))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/recipes/{id} — with ingredients linked to orderable grocery items.
func (s *Server) getRecipe(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT r.*,
		(SELECT COALESCE(json_agg(x ORDER BY x.sort),'[]') FROM (
		  SELECT ri.id, ri.name, ri.quantity, ri.sort, ri.menu_item_id,
		         CASE WHEN m.id IS NOT NULL AND m.available AND p.status='approved' THEN json_build_object(
		           'id',m.id,'name',m.name,'price_paise',m.price_paise,'mrp_paise',m.mrp_paise,'unit',m.unit,'image_url',m.image_url,
		           'partner_id',m.partner_id,'partner_name',p.business_name) END AS product
		  FROM recipe_ingredients ri LEFT JOIN menu_items m ON m.id=ri.menu_item_id LEFT JOIN partners p ON p.id=m.partner_id
		  WHERE ri.recipe_id=r.id) x) AS ingredients
		FROM recipes r WHERE r.id=$1 AND r.published`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/stories
func (s *Server) listStories(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT * FROM stories WHERE active AND (expires_at IS NULL OR expires_at>now()) ORDER BY sort`)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/categories?scope=
func (s *Server) listCategories(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT * FROM categories WHERE active AND ($1='' OR scope=$1) ORDER BY scope, sort`, r.URL.Query().Get("scope"))
	if err != nil {
		return err
	}
	return ok(w, raw)
}

// GET /api/v1/offers
func (s *Server) listOffers(w http.ResponseWriter, r *http.Request) error {
	raw, err := listJSON(r.Context(), s.db, `SELECT code,title,description,discount_type,value,max_discount_paise,min_order_paise,first_order_only,partner_id,valid_to
		FROM coupons WHERE active AND now() BETWEEN valid_from AND valid_to AND (usage_limit=0 OR used_count<usage_limit)
		  AND audience_phones='{}' AND inactive_days=0 ORDER BY created_at DESC`)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) loadConfig(r *http.Request, app string) (map[string]any, error) {
	var raw []byte
	if err := s.db.QueryRow(r.Context(), `SELECT data FROM app_config WHERE app=$1`, app).Scan(&raw); err != nil {
		return nil, err
	}
	m := map[string]any{}
	return m, json.Unmarshal(raw, &m)
}
